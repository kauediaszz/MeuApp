import { collectNews } from './rss.js';
import { collectJobs, loadCompanies } from './sources/index.js';

/**
 * Rotina de coleta (vagas + noticias). Tem trava em memoria: se ja ha uma
 * execucao em andamento, novos disparos sao ignorados (R5.4).
 */
export function createRefresher({ config, cache, bus, logger, fetchImpl = fetch, sleep }) {
  let running = false;

  async function collectJobsStep(onStep) {
    onStep?.('jobs', 'running');
    try {
      const companies = await loadCompanies(config.companiesFile);
      const previous = (await cache.get()).jobs;
      const { jobs, sources } = await collectJobs({ companies, config, previousJobs: previous, fetchImpl, sleep, logger });
      const active = sources.filter((s) => s.status !== 'disabled' && s.status !== 'skipped');
      const failed = active.filter((s) => s.status === 'error');
      const allFailed = active.length > 0 && failed.length === active.length;
      await cache.update({
        jobs,
        jobsMeta: {
          configured: true,
          sources,
          checkedAt: new Date().toISOString(),
          error: allFailed ? 'Nenhuma fonte de vagas respondeu.' : null,
        },
      });
      const detail = `${jobs.length} vagas`.concat(failed.length ? `, ${failed.length} fonte(s) com problema` : '');
      onStep?.('jobs', allFailed ? 'error' : 'done', detail);
    } catch (err) {
      // Mantem o ultimo resultado valido em cache.
      logger.error('Falha ao buscar vagas', err);
      await cache.update((c) => ({ jobsMeta: { ...c.jobsMeta, error: err.message } }));
      onStep?.('jobs', 'error', err.message);
    }
  }

  async function collectNewsStep(onStep) {
    onStep?.('news', 'running');
    try {
      const previous = (await cache.get()).news;
      const { news, errors } = await collectNews(config.news.topics, {
        limit: config.news.perTopicLimit,
        timeoutMs: config.news.timeoutMs,
        fetchImpl,
        sleep,
        previous,
      });
      await cache.update({ news, newsErrors: errors });
      const failed = Object.keys(errors).length;
      onStep?.('news', failed ? 'error' : 'done', failed ? `${failed} tópico(s) com problema` : undefined);
    } catch (err) {
      logger.error('Falha ao buscar noticias', err);
      onStep?.('news', 'error', err.message);
    }
  }

  async function run({ onStep, reason = 'manual' } = {}) {
    if (running) {
      logger.info(`Coleta ignorada (${reason}): já existe uma em andamento.`);
      return { skipped: true };
    }
    running = true;
    bus.emit('refresh', { state: 'start', reason });
    logger.info(`Coleta iniciada (${reason}).`);
    try {
      await Promise.all([collectNewsStep(onStep), collectJobsStep(onStep)]);
      await cache.update({ updatedAt: new Date().toISOString() });
      bus.emit('refresh', { state: 'done', reason });
      logger.info('Coleta concluída.');
      return { skipped: false };
    } catch (err) {
      logger.error('Coleta falhou', err);
      bus.emit('refresh', { state: 'error', reason, error: err.message });
      return { skipped: false, error: err.message };
    } finally {
      running = false;
    }
  }

  return { run, isRunning: () => running };
}
