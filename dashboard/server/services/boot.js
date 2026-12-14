/**
 * Sequencia de inicializacao exibida na tela de carregamento.
 * O estado fica em memoria e e enviado ao frontend por SSE.
 */
const STEPS = [
  { id: 'storage', label: 'Preparando arquivos de dados' },
  { id: 'tasks', label: 'Verificando a virada do dia' },
  { id: 'trello', label: 'Abrindo o Trello' },
  { id: 'news', label: 'Buscando notícias' },
  { id: 'jobs', label: 'Buscando vagas de TI' },
];

export function createBoot({ config, bus, cache, tasks, launcher, refresher, logger }) {
  const state = {
    done: false,
    maxWaitMs: config.boot.maxWaitMs,
    steps: STEPS.map((s) => ({ ...s, status: 'pending', detail: '' })),
  };

  const publish = () => bus.emit('boot', state);

  function setStep(id, status, detail = '') {
    const step = state.steps.find((s) => s.id === id);
    if (!step) return;
    step.status = status;
    step.detail = detail;
    publish();
  }

  async function guarded(id, fn) {
    setStep(id, 'running');
    try {
      const detail = await fn();
      setStep(id, 'done', detail || '');
    } catch (err) {
      logger.error(`Boot: etapa "${id}" falhou`, err);
      setStep(id, 'error', err.message);
    }
  }

  async function run() {
    publish();
    await guarded('storage', async () => {
      await cache.get();
    });
    await guarded('tasks', async () => {
      await tasks.getState();
    });
    await guarded('trello', async () => {
      // R3.1: so na inicializacao do backend; o cron nunca reabre.
      const opened = await launcher.openUrl(config.trelloUrl);
      return opened ? '' : 'Abertura automática desativada neste ambiente';
    });
    await refresher.run({
      reason: 'boot',
      onStep: (id, status, detail) => setStep(id, status, detail),
    });
    state.done = true;
    publish();
    logger.info('Boot concluído.');
  }

  return { run, getState: () => state };
}
