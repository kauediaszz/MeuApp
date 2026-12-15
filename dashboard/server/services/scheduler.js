import cron from 'node-cron';

/**
 * Agendamento em memoria (R5.1, R5.2, R12.1). Sem catch-up: se o PC estiver
 * desligado no horario, nada roda depois. A coleta ao abrir fica no boot.
 */
export function createScheduler({ config, refresher, tasks, board, bus, logger, cronImpl = cron }) {
  const jobs = [];
  const opts = { timezone: config.timezone };

  function start() {
    for (const expr of config.schedule.collect) {
      jobs.push(cronImpl.schedule(expr, () => refresher.run({ reason: `cron ${expr}` }), opts));
    }
    jobs.push(
      cronImpl.schedule(
        config.schedule.midnight,
        async () => {
          try {
            await tasks.getState(); // aplica a virada se a data mudou
            bus.emit('tasks', { state: 'rollover' });
          } catch (err) {
            logger.error('Virada de dia (cron) falhou', err);
          }
          try {
            const count = (await board?.sweep()) ?? 0;
            if (count > 0) bus.emit('board', { state: 'archived', count });
          } catch (err) {
            logger.error('Arquivamento em Conclu\u00eddos (cron) falhou', err);
          }
        },
        opts,
      ),
    );
    logger.info(`Agendamentos ativos (${config.timezone}): ${config.schedule.collect.join(' | ')} | ${config.schedule.midnight}`);
  }

  function stop() {
    jobs.forEach((j) => j.stop());
    jobs.length = 0;
  }

  return { start, stop };
}
