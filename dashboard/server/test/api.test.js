import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { createCacheStore } from '../services/cache.js';
import { createTasksStore } from '../services/tasks.js';
import { createRefresher } from '../services/refresh.js';
import { createBoot } from '../services/boot.js';
import { createLauncher } from '../services/launcher.js';
import { SpotifyError, playPlaylist, sanitizePlaylist } from '../services/spotify.js';

const silent = { info() {}, warn() {}, error() {} };

describe('API (integracao com diretorio temporario)', () => {
  let dir;
  let server;
  let base;
  let port;
  const onShutdown = vi.fn();
  const spotifyPlay = vi.fn(async (name) => {
    if (name === 'falha') throw new SpotifyError('Playlist não encontrada.', 502);
  });
  const call = (p, opts = {}) =>
    fetch(`${base}${p}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meuapp-api-'));
    // porta livre: sobe um servidor temporario so para descobrir uma
    const net = await import('node:net');
    port = await new Promise((resolve) => {
      const s = net.createServer().listen(0, '127.0.0.1', () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
    });
    const config = loadConfig({ dataDir: dir, clientDist: path.join(dir, 'nao-existe'), launchEnabled: false, port }, { PORT: String(port) });
    config.gemini.apiKey = '';
    const bus = new EventEmitter();
    const cache = createCacheStore({ dataDir: dir });
    const tasks = createTasksStore({ file: path.join(dir, 'tasks.json'), logger: silent });
    const refresher = createRefresher({ config, cache, bus, logger: silent, fetchImpl: async () => { throw new Error('offline'); } });
    const launcher = createLauncher({ config, logger: silent });
    const boot = createBoot({ config, bus, cache, tasks, launcher, refresher, logger: silent });
    const app = createApp({ config, logger: silent, bus, cache, tasks, refresher, boot, launcher, onShutdown, spotifyPlay });
    await new Promise((resolve) => {
      server = app.listen(port, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('health e escuta so em 127.0.0.1', async () => {
    expect((await (await call('/api/health')).json()).ok).toBe(true);
    expect(server.address().address).toBe('127.0.0.1');
  });

  it('bloqueia Host desconhecido (DNS rebinding) e Origin de outro site', async () => {
    // fetch ignora o cabecalho Host, entao usamos http.request.
    const badStatus = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/health', headers: { Host: 'evil.com' } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    expect(badStatus).toBe(403);
    const cross = await call('/api/shutdown', { method: 'POST', headers: { Origin: 'https://evil.com' } });
    expect(cross.status).toBe(403);
    expect(onShutdown).not.toHaveBeenCalled();
  });

  it('tasks: CRUD e toggle', async () => {
    let r = await call('/api/tasks/recurring', { method: 'POST', body: { title: 'Estudar' } });
    expect(r.status).toBe(201);
    r = await call('/api/tasks/daily', { method: 'POST', body: { title: 'Enviar CV' } });
    const state = await r.json();
    const id = state.dailyTasks[0].id;
    r = await call(`/api/tasks/daily/${id}`, { method: 'PATCH', body: {} });
    expect((await r.json()).dailyTasks[0].completed).toBe(true);
    r = await call(`/api/tasks/daily/${id}`, { method: 'PATCH', body: { completed: false } });
    expect((await r.json()).dailyTasks[0].completed).toBe(false);
    r = await call('/api/tasks/daily', { method: 'POST', body: { title: '' } });
    expect(r.status).toBe(400);
    r = await call('/api/tasks/daily/nao-existe', { method: 'PATCH', body: {} });
    expect(r.status).toBe(404);
    r = await call(`/api/tasks/daily/${id}`, { method: 'DELETE' });
    expect((await r.json()).dailyTasks).toHaveLength(0);
  });

  it('dashboard sem chave Gemini: configured=false e topicos listados', async () => {
    const d = await (await call('/api/dashboard')).json();
    expect(d.jobsMeta.configured).toBe(false);
    expect(d.topics.map((t) => t.label)).toContain('Fórmula 1');
    expect(d.shortcuts.map((s) => s.key)).toEqual(['kiro', 'ubuntu']);
  });

  it('refresh dispara, nao quebra com rede fora e termina', async () => {
    const r = await call('/api/refresh', { method: 'POST' });
    expect(r.status).toBe(202);
    await vi.waitFor(async () => {
      expect((await (await call('/api/dashboard')).json()).refreshing).toBe(false);
    });
    const d = await (await call('/api/dashboard')).json();
    expect(d.updatedAt).not.toBeNull();
    expect(Object.keys(d.newsErrors)).toHaveLength(7);
    expect(d.topics[0].label).toBe('CNN Brasil');
  });

  it('spotify: sucesso guarda a playlist, falha devolve erro claro', async () => {
    let r = await call('/api/spotify/play', { method: 'POST', body: { playlist: 'Minha Playlist' } });
    expect(r.status).toBe(200);
    expect((await (await call('/api/dashboard')).json()).lastPlaylist).toBe('Minha Playlist');
    r = await call('/api/spotify/play', { method: 'POST', body: { playlist: 'falha' } });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/não encontrada/);
  });

  it('atalhos: desconhecido = 404; conhecido nao executa quando launch esta desativado', async () => {
    expect((await call('/api/shortcuts/rm-rf', { method: 'POST' })).status).toBe(404);
    expect((await call('/api/shortcuts/__proto__', { method: 'POST' })).status).toBe(404);
    const r = await (await call('/api/shortcuts/kiro', { method: 'POST' })).json();
    expect(r).toEqual({ ok: true, launched: false });
  });

  it('shutdown responde e aciona o encerramento', async () => {
    const r = await call('/api/shutdown', { method: 'POST' });
    expect((await r.json()).ok).toBe(true);
    await vi.waitFor(() => expect(onShutdown).toHaveBeenCalled());
  });
});

describe('spotify service', () => {
  it('sanitiza o nome', () => {
    expect(sanitizePlaylist('  Rock\u0000 \n Clássico  ')).toBe('Rock Clássico');
    expect(sanitizePlaylist('')).toBeNull();
    expect(sanitizePlaylist('x'.repeat(101))).toBeNull();
    expect(sanitizePlaylist(42)).toBeNull();
  });

  const cfg = { python: 'python', script: 's.py', timeoutMs: 20000, launchEnabled: true };

  it('passa o nome literal como argumento (sem shell)', async () => {
    const exec = vi.fn((cmd, args, opts, cb) => cb(null, '{"ok":true}\n', ''));
    await playPlaylist('Foo & "bar"; rm -rf /', { config: cfg, execFileImpl: exec });
    expect(exec.mock.calls[0][1]).toEqual(['s.py', 'Foo & "bar"; rm -rf /']);
    expect(exec.mock.calls[0][2].timeout).toBe(20000);
  });

  it('timeout vira erro 504 claro; falha do script mostra a mensagem dele', async () => {
    const killed = vi.fn((c, a, o, cb) => cb(Object.assign(new Error('x'), { killed: true }), '', ''));
    await expect(playPlaylist('a', { config: cfg, execFileImpl: killed })).rejects.toMatchObject({ status: 504 });
    const failed = vi.fn((c, a, o, cb) => cb(new Error('exit 1'), '{"ok":false,"error":"Playlist não encontrada"}', ''));
    await expect(playPlaylist('a', { config: cfg, execFileImpl: failed })).rejects.toThrow(/Playlist não encontrada/);
  });
});
