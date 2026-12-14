import path from 'node:path';
import { EventEmitter } from 'node:events';
import config from './config.js';
import { createApp } from './app.js';
import { createLogger } from './lib/logger.js';
import { createCacheStore } from './services/cache.js';
import { createTasksStore } from './services/tasks.js';
import { createRefresher } from './services/refresh.js';
import { createLauncher } from './services/launcher.js';
import { createBoot } from './services/boot.js';
import { createScheduler } from './services/scheduler.js';

const logger = createLogger({ dir: config.logDir });
const bus = new EventEmitter();
bus.setMaxListeners(50);

const cache = createCacheStore({ dataDir: config.dataDir });
const tasks = createTasksStore({
  file: path.join(config.dataDir, 'tasks.json'),
  timezone: config.timezone,
  logger,
  onRollover: () => bus.emit('tasks', { state: 'rollover' }),
});
const refresher = createRefresher({ config, cache, bus, logger });
const launcher = createLauncher({ config, logger });
const boot = createBoot({ config, bus, cache, tasks, launcher, refresher, logger });
const scheduler = createScheduler({ config, refresher, tasks, bus, logger });

let server;
function shutdown() {
  logger.info('Encerrando o servidor.');
  scheduler.stop();
  server?.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

const app = createApp({ config, logger, bus, cache, tasks, refresher, boot, launcher, onShutdown: shutdown });

server = app.listen(config.port, config.host, () => {
  logger.info(`Meuapp rodando em http://${config.host}:${config.port}`);
  scheduler.start();
  boot.run().catch((err) => logger.error('Boot falhou', err));
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    // R1.3: ja ha uma instancia; esta sai sem alarde.
    logger.info(`Porta ${config.port} em uso; assumindo que o app já está rodando.`);
    process.exit(0);
  }
  logger.error('Erro no servidor', err);
  process.exit(1);
});

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (err) => logger.error('unhandledRejection', err));
process.on('uncaughtException', (err) => logger.error('uncaughtException', err));
