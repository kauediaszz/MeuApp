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
import { createAppliedStore } from '../services/applied.js';
import { createBoardStore } from '../services/board.js';
import { MediaError } from '../services/media.js';
import { createRefresher } from '../services/refresh.js';
import { createBoot } from '../services/boot.js';
import { createLauncher } from '../services/launcher.js';
import { SpotifyError, playPlaylist, sanitizePlaylist } from '../services/spotify.js';

const silent = { info() {}, warn() {}, error() {} };

const teamGet = vi.fn(async (id, { refresh } = {}) => (id === 'celtics' ? { id, name: 'Boston Celtics', refreshed: refresh } : null));
const fakeTeams = { list: () => [{ id: 'celtics', label: 'Boston Celtics' }], get: teamGet };
const weatherGet = vi.fn(async () => ({ location: 'Rio de Janeiro, RJ', current: { temp: 30 } }));
const fakeWeather = { get: weatherGet };
const mediaCommand = vi.fn(async (cmd) => {
  if (!['toggle', 'next', 'prev'].includes(cmd)) throw new MediaError('Comando desconhecido.', 400);
  if (cmd === 'prev') throw new MediaError('O Spotify ainda não está tocando nada.', 409);
});
const fakeMedia = {
  getState: () => ({ supported: true, available: true, status: 'playing', title: 'Upside Down', artist: 'Diana Ross', art: '/api/media/art?v=abc' }),
  getArt: () => ({ buffer: Buffer.from('PNGDATA'), mime: 'image/png', hash: 'abc' }),
  command: mediaCommand,
};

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
    const applied = createAppliedStore({ file: path.join(dir, 'applied.json'), logger: silent });
    const board = createBoardStore({ file: path.join(dir, 'board.json'), logger: silent });
    const refresher = createRefresher({ config, cache, bus, logger: silent, fetchImpl: async () => { throw new Error('offline'); } });
    const launcher = createLauncher({ config, logger: silent });
    const boot = createBoot({ config, bus, cache, tasks, launcher, refresher, logger: silent });
    const app = createApp({ config, logger: silent, bus, cache, tasks, applied, board, teams: fakeTeams, weather: fakeWeather, media: fakeMedia, refresher, boot, launcher, onShutdown, spotifyPlay });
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

  it('candidaturas: marcar, listar, repetir sem duplicar, desmarcar e validar', async () => {
    const vaga = { url: 'https://jobs.exemplo.com/vaga/9', title: 'Dev React Pleno', company: 'Acme', location: 'Remoto', mode: 'Remoto' };
    let r = await call('/api/applied', { method: 'PUT', body: vaga });
    expect(r.status).toBe(200);
    expect((await r.json()).items).toHaveLength(1);
    r = await call('/api/applied', { method: 'PUT', body: vaga });
    expect((await r.json()).items).toHaveLength(1);
    const list = await (await call('/api/applied')).json();
    expect(list.items[0]).toMatchObject({ title: 'Dev React Pleno', company: 'Acme' });
    expect(list.items[0].appliedAt).toBeTruthy();
    expect((await call('/api/applied', { method: 'PUT', body: { ...vaga, url: 'javascript:alert(1)' } })).status).toBe(400);
    expect((await call('/api/applied', { method: 'DELETE', body: { url: 'lixo' } })).status).toBe(400);
    r = await call('/api/applied', { method: 'DELETE', body: { url: vaga.url } });
    expect((await r.json()).items).toEqual([]);
  });

  it('player: estado, capa, comandos e erros', async () => {
    const st = await (await call('/api/media')).json();
    expect(st).toMatchObject({ available: true, title: 'Upside Down', artist: 'Diana Ross' });

    const art = await fetch(`${base}/api/media/art?v=abc`);
    expect(art.status).toBe(200);
    expect(art.headers.get('content-type')).toContain('image/png');
    expect(art.headers.get('cache-control')).toContain('max-age');
    expect(Buffer.from(await art.arrayBuffer()).toString()).toBe('PNGDATA');

    expect((await call('/api/media/toggle', { method: 'POST' })).status).toBe(200);
    expect((await call('/api/media/next', { method: 'POST' })).status).toBe(200);
    const prev = await call('/api/media/prev', { method: 'POST' });
    expect(prev.status).toBe(409);
    expect((await prev.json()).error).toMatch(/não está tocando/);
    expect((await call('/api/media/volume', { method: 'POST' })).status).toBe(400);
    // de outro site: bloqueado antes de chegar no player
    const n = mediaCommand.mock.calls.length;
    const cross = await call('/api/media/toggle', { method: 'POST', headers: { Origin: 'https://evil.com' } });
    expect(cross.status).toBe(403);
    expect(mediaCommand.mock.calls.length).toBe(n);
  });

  it('times: lista, busca, refresh=1 repassa a nova consulta e time desconhecido da 404', async () => {
    expect((await (await call('/api/teams')).json()).teams[0].label).toBe('Boston Celtics');
    expect((await (await call('/api/teams/celtics')).json()).refreshed).toBe(false);
    expect((await (await call('/api/teams/celtics?refresh=1')).json()).refreshed).toBe(true);
    expect((await call('/api/teams/nao-existe')).status).toBe(404);
  });

  it('clima: cada GET dispara uma nova consulta; erro vira 500 sem vazar detalhes', async () => {
    const before = weatherGet.mock.calls.length;
    await call('/api/weather');
    await call('/api/weather');
    expect(weatherGet.mock.calls.length - before).toBe(2);
    weatherGet.mockRejectedValueOnce(new Error('segredo interno'));
    const r = await call('/api/weather');
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain('segredo');
  });

  it('quadro: criar, editar, mover (drag and drop) e excluir cards', async () => {
    let r = await call('/api/board', {});
    const empty = await r.json();
    expect(empty.columns.map((c) => c.id)).toEqual(['todo', 'doing', 'review', 'done']);

    r = await call('/api/board/cards', { method: 'POST', body: { title: 'Proposta', description: 'Enviar', client: 'Acme', dueDate: '2026-12-31' } });
    expect(r.status).toBe(201);
    r = await call('/api/board/cards', { method: 'POST', body: { title: 'Contrato', column: 'doing' } });
    const b = await r.json();
    const proposta = b.cards.find((c) => c.title === 'Proposta');
    expect(b.cards.find((c) => c.title === 'Contrato').column).toBe('doing');

    r = await call(`/api/board/cards/${proposta.id}`, { method: 'PATCH', body: { client: 'Beta' } });
    expect((await r.json()).cards.find((c) => c.id === proposta.id)).toMatchObject({ client: 'Beta', title: 'Proposta' });

    r = await call(`/api/board/cards/${proposta.id}/move`, { method: 'POST', body: { column: 'review', index: 0 } });
    expect((await r.json()).cards.find((c) => c.id === proposta.id).column).toBe('review');

    expect((await call('/api/board/cards', { method: 'POST', body: { title: '' } })).status).toBe(400);
    expect((await call(`/api/board/cards/${proposta.id}/move`, { method: 'POST', body: { column: 'xyz' } })).status).toBe(400);
    expect((await call('/api/board/cards/nao-existe', { method: 'PATCH', body: { title: 'x' } })).status).toBe(404);

    r = await call(`/api/board/cards/${proposta.id}`, { method: 'DELETE' });
    expect((await r.json()).cards.map((c) => c.title)).toEqual(['Contrato']);
  });

  it('quadro: colunas e etiquetas pela API (criar, renomear, mover, excluir, aplicar nos cards)', async () => {
    let r = await call('/api/board/columns', { method: 'POST', body: { title: 'Aguardando cliente' } });
    expect(r.status).toBe(201);
    let b = await r.json();
    expect(b.columns).toHaveLength(5);
    const col = b.columns[4];

    r = await call(`/api/board/columns/${col.id}`, { method: 'PATCH', body: { title: 'Bloqueado' } });
    expect((await r.json()).columns[4].title).toBe('Bloqueado');
    r = await call(`/api/board/columns/${col.id}/move`, { method: 'POST', body: { index: 0 } });
    expect((await r.json()).columns[0].id).toBe(col.id);

    r = await call('/api/board/labels', { method: 'POST', body: { name: 'Urgente' } });
    expect(r.status).toBe(201);
    b = await r.json();
    expect(b.labels[0]).toMatchObject({ name: 'Urgente', color: 'green' });
    expect(b.palette).toHaveLength(10);
    const label = b.labels[0];

    r = await call('/api/board/cards', { method: 'POST', body: { title: 'Card com etiqueta', column: col.id, labels: [label.id, 'fantasma'] } });
    b = await r.json();
    const card = b.cards.find((c) => c.title === 'Card com etiqueta');
    expect(card).toMatchObject({ column: col.id, labels: [label.id] });

    r = await call(`/api/board/labels/${label.id}`, { method: 'PATCH', body: { name: 'Muito urgente', color: 'red' } });
    expect((await r.json()).labels[0]).toMatchObject({ name: 'Muito urgente', color: 'red' });

    expect((await call('/api/board/labels', { method: 'POST', body: { name: '' } })).status).toBe(400);
    expect((await call('/api/board/labels', { method: 'POST', body: { name: 'x', color: 'xyz' } })).status).toBe(400);
    expect((await call('/api/board/columns', { method: 'POST', body: { title: '' } })).status).toBe(400);
    expect((await call('/api/board/columns/nao-existe', { method: 'DELETE' })).status).toBe(404);
    expect((await call('/api/board/cards', { method: 'POST', body: { title: 'x', column: 'coluna-fantasma' } })).status).toBe(400);

    r = await call(`/api/board/labels/${label.id}`, { method: 'DELETE' });
    expect((await r.json()).cards.find((c) => c.id === card.id).labels).toEqual([]);
    r = await call(`/api/board/columns/${col.id}`, { method: 'DELETE' });
    b = await r.json();
    expect(b.columns).toHaveLength(4);
    expect(b.cards.find((c) => c.id === card.id).column).toBe('todo'); // card nao se perde
    await call(`/api/board/cards/${card.id}`, { method: 'DELETE' });
  });

  it('dashboard sem chave Gemini: configured=false e topicos listados', async () => {
    const d = await (await call('/api/dashboard')).json();
    expect(d.jobsMeta.geminiConfigured).toBe(false);
    expect(d.jobsMeta.searchLinks.map((l) => l.label)).toEqual(['Vagas.com', 'Glassdoor', 'InHire', 'Jobii']);
    expect(d.topics.map((t) => t.label)).toContain('Fórmula 1');
    expect(d.shortcuts.map((s) => s.key)).toEqual(['kiro', 'ubuntu']);
    expect(d.quickPlaylists.map((q) => q.name)).toEqual(['Músicas curtidas', 'DJ', '80s']);
    expect(d.quickPlaylists.map((q) => q.cover)).toEqual(['liked', 'dj', '80s']);
  });

  it('refresh dispara, nao quebra com rede fora e termina', async () => {
    const r = await call('/api/refresh', { method: 'POST' });
    expect(r.status).toBe(202);
    await vi.waitFor(async () => {
      expect((await (await call('/api/dashboard')).json()).refreshing).toBe(false);
    });
    const d = await (await call('/api/dashboard')).json();
    expect(d.updatedAt).not.toBeNull();
    expect(Object.keys(d.newsErrors)).toHaveLength(8);
    expect(d.topics.map((t) => t.label)).toContain('Nerd');
    expect(d.topics.map((t) => t.label)).not.toContain('Melted');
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

  it('links externos: so http(s); com launch desativado responde opened=false e o front cai no window.open', async () => {
    expect(await (await call('/api/open', { method: 'POST', body: { url: 'https://www.glassdoor.com.br/Vaga/x' } })).json()).toEqual({ ok: true, opened: false });
    for (const url of ['javascript:alert(1)', 'file:///C:/Windows/notepad.exe', '', undefined]) {
      expect((await call('/api/open', { method: 'POST', body: { url } })).status).toBe(400);
    }
    const cross = await call('/api/open', { method: 'POST', headers: { Origin: 'https://evil.com' }, body: { url: 'https://exemplo.com' } });
    expect(cross.status).toBe(403);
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

  it('devolve de onde tocou (biblioteca/busca) e se confirmou que esta tocando', async () => {
    const exec = vi.fn((c, a, o, cb) => cb(null, '{"ok": true, "source": "biblioteca", "playing": true}\n', ''));
    expect(await playPlaylist('80s', { config: cfg, execFileImpl: exec })).toEqual({ ok: true, source: 'biblioteca', playing: true });
  });

  it('uma automacao por vez: o 2o clique enquanto a 1a roda recebe 409, e depois libera', async () => {
    let finish;
    const slow = vi.fn((c, a, o, cb) => { finish = () => cb(null, '{"ok":true}', ''); });
    const first = playPlaylist('DJ', { config: cfg, execFileImpl: slow });
    await expect(playPlaylist('80s', { config: cfg, execFileImpl: slow })).rejects.toMatchObject({ status: 409 });
    expect(slow).toHaveBeenCalledTimes(1);
    finish();
    await first;
    const quick = vi.fn((c, a, o, cb) => cb(null, '{"ok":true}', ''));
    await expect(playPlaylist('80s', { config: cfg, execFileImpl: quick })).resolves.toMatchObject({ ok: true });
  });

  it('falha no script tambem libera a trava', async () => {
    const bad = vi.fn((c, a, o, cb) => cb(new Error('exit 1'), '{"ok":false,"error":"nao achei"}', ''));
    await expect(playPlaylist('x', { config: cfg, execFileImpl: bad })).rejects.toThrow('nao achei');
    const good = vi.fn((c, a, o, cb) => cb(null, '{"ok":true}', ''));
    await expect(playPlaylist('x', { config: cfg, execFileImpl: good })).resolves.toMatchObject({ ok: true });
  });

  it('timeout vira erro 504 claro; falha do script mostra a mensagem dele', async () => {
    const killed = vi.fn((c, a, o, cb) => cb(Object.assign(new Error('x'), { killed: true }), '', ''));
    await expect(playPlaylist('a', { config: cfg, execFileImpl: killed })).rejects.toMatchObject({ status: 504 });
    const failed = vi.fn((c, a, o, cb) => cb(new Error('exit 1'), '{"ok":false,"error":"Playlist não encontrada"}', ''));
    await expect(playPlaylist('a', { config: cfg, execFileImpl: failed })).rejects.toThrow(/Playlist não encontrada/);
  });
});
