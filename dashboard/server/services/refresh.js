import { fetchJobs } from './gemini.js';
import { collectNews } from './rss.js';
import { todayInTz } from '../lib/dates.js';

/**
 * Rotina de coleta (vagas + noticias). Tem trava em memoria: se ja ha uma
 * execucao em andamento, novos disparos sao ignorados (R5.4).
 */
export function createRefresher({ config, cache, bus, logger, fetchImpl = fetch }) {
  let running = false;

  async function collectJobs(onStep) {
    if (!config.gemini.apiKey) {
      onStep?.('jobs', 'skipped', 'Chave do Gemini não configurada');
      await cache.update((c) => ({
        jobsMeta: { ...c.jobsMeta, configured: false, error: null },
      }));
      return;
    }
    onStep?.('jobs', 'running');
    try {
      const { jobs, grounded } = await fetchJobs({
        config: config.gemini,
        profile: config.jobProfile,
        fetchImpl,
        today: todayInTz(config.timezone),
      });
      await cache.update({ jobs, jobsMeta: { configured: true, error: null, grounded } });
      onStep?.('jobs', 'done', `${jobs.length} vagas`);
    } catch (err) {
      // Mantem o ultimo resultado valido em cache (R6.2).
      logger.error('Falha ao buscar vagas', err);
      await cache.update((c) => ({
        jobsMeta: { ...c.jobsMeta, configured: true, error: err.message },
      }));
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
      await Promise.all([collectNewsStep(onStep), collectJobs(onStep)]);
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
