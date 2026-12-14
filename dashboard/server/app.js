import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import express from 'express';
import { NotFoundError, ValidationError } from './services/tasks.js';
import { SpotifyError, playPlaylist } from './services/spotify.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * Monta o app Express. Todas as dependencias chegam por parametro para
 * permitir testes com diretorios e servicos falsos.
 */
export function createApp({ config, logger, bus = new EventEmitter(), cache, tasks, refresher, boot, launcher, onShutdown, spotifyPlay }) {
  const app = express();
  app.disable('x-powered-by');
  const allowedHosts = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);
  const allowedOrigins = new Set([...allowedHosts].map((h) => `http://${h}`));
  const allowedDev = new Set(['127.0.0.1:5173', 'localhost:5173']);

  // Defesa contra DNS rebinding e requisicoes cross-site vindas de outras paginas.
  app.use((req, res, next) => {
    const host = req.headers.host || '';
    if (!allowedHosts.has(host) && !allowedDev.has(host)) return res.status(403).json({ ok: false, error: 'Host não permitido.' });
    const origin = req.headers.origin;
    if (origin && req.method !== 'GET' && !allowedOrigins.has(origin) && !origin.startsWith('http://127.0.0.1:5173') && !origin.startsWith('http://localhost:5173')) {
      return res.status(403).json({ ok: false, error: 'Origem não permitida.' });
    }
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  // ---------- sistema ----------
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/boot', (req, res) => res.json(boot.getState()));

  // SSE: boot, refresh e virada de dia.
  app.get('/api/events', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
    res.flushHeaders();
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const onBoot = (d) => send('boot', d);
    const onRefresh = (d) => send('refresh', d);
    const onTasks = (d) => send('tasks', d);
    bus.on('boot', onBoot);
    bus.on('refresh', onRefresh);
    bus.on('tasks', onTasks);
    send('boot', boot.getState());
    send('refresh', { state: refresher.isRunning() ? 'start' : 'idle' });
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      bus.off('boot', onBoot);
      bus.off('refresh', onRefresh);
      bus.off('tasks', onTasks);
    });
  });

  // "Fechar o app por hoje": encerra o backend residente.
  app.post('/api/shutdown', (req, res) => {
    res.json({ ok: true });
    logger.info('Encerramento solicitado pelo usuário.');
    setTimeout(() => onShutdown?.(), 300);
  });

  // ---------- dados ----------
  app.get('/api/dashboard', wrap(async (req, res) => {
    const c = await cache.get();
    res.json({
      updatedAt: c.updatedAt,
      jobs: c.jobs,
      jobsMeta: { ...c.jobsMeta, configured: Boolean(config.gemini.apiKey) },
      news: c.news,
      newsErrors: c.newsErrors,
      topics: config.news.topics.map(({ key, label }) => ({ key, label })),
      lastPlaylist: c.lastPlaylist,
      refreshing: refresher.isRunning(),
      shortcuts: Object.entries(config.shortcuts).map(([key, s]) => ({ key, label: s.label })),
    });
  }));

  app.post('/api/refresh', (req, res) => {
    if (refresher.isRunning()) return res.status(202).json({ ok: true, started: false });
    refresher.run({ reason: 'manual' });
    res.status(202).json({ ok: true, started: true });
  });

  // ---------- tarefas ----------
  app.get('/api/tasks', wrap(async (req, res) => res.json(await tasks.getState())));
  app.post('/api/tasks/recurring', wrap(async (req, res) => res.status(201).json(await tasks.addRecurring(req.body?.title))));
  app.delete('/api/tasks/recurring/:id', wrap(async (req, res) => res.json(await tasks.removeRecurring(req.params.id))));
  app.post('/api/tasks/daily', wrap(async (req, res) => res.status(201).json(await tasks.addDaily(req.body?.title))));
  app.delete('/api/tasks/daily/:id', wrap(async (req, res) => res.json(await tasks.removeDaily(req.params.id))));
  app.patch('/api/tasks/:type/:id', wrap(async (req, res) => {
    const completed = typeof req.body?.completed === 'boolean' ? req.body.completed : undefined;
    res.json(await tasks.toggle(req.params.type, req.params.id, completed));
  }));

  // ---------- acoes ----------
  app.post('/api/spotify/play', wrap(async (req, res) => {
    const play = spotifyPlay || ((name) => playPlaylist(name, { config: { ...config.spotify, launchEnabled: config.launchEnabled }, logger }));
    await play(req.body?.playlist);
    const playlist = String(req.body.playlist).trim();
    await cache.update({ lastPlaylist: playlist });
    res.json({ ok: true });
  }));

  // Lembra a playlist digitada mesmo que a reproducao falhe (pre-preenchimento, R4.1).
  app.put('/api/spotify/last', wrap(async (req, res) => {
    const name = typeof req.body?.playlist === 'string' ? req.body.playlist.trim().slice(0, 100) : '';
    await cache.update({ lastPlaylist: name });
    res.json({ ok: true });
  }));

  app.post('/api/shortcuts/:key', wrap(async (req, res) => {
    const r = await launcher.runShortcut(req.params.key);
    if (!r.found) return res.status(404).json({ ok: false, error: 'Atalho desconhecido.' });
    res.json({ ok: true, launched: r.launched });
  }));

  app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'Rota não encontrada.' }));

  // ---------- frontend (build do Vite) ----------
  const indexHtml = path.join(config.clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(config.clientDist));
    app.get('*', (req, res) => res.sendFile(indexHtml));
  } else {
    app.get('/', (req, res) => res.status(503).type('text').send('Frontend não compilado. Rode: npm run build'));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ValidationError) return res.status(400).json({ ok: false, error: err.message });
    if (err instanceof NotFoundError) return res.status(404).json({ ok: false, error: err.message });
    if (err instanceof SpotifyError) return res.status(err.status).json({ ok: false, error: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'JSON inválido.' });
    logger.error(`Erro em ${req.method} ${req.path}`, err);
    res.status(500).json({ ok: false, error: 'Erro interno.' });
  });

  return app;
}
