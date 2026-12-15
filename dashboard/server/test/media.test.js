import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaError, createMediaService } from '../services/media.js';

const silent = { info() {}, warn() {}, error() {} };
const config = { launchEnabled: true, media: { python: 'python', script: 'media_bridge.py' } };

/** Processo falso: stdout/stdin sao streams que o teste controla. */
function fakeProc() {
  const proc = new EventEmitter();
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.stdin = new PassThrough();
  proc.written = [];
  proc.stdin.on('data', (d) => proc.written.push(...String(d).trim().split('\n').map((l) => JSON.parse(l))));
  proc.kill = vi.fn();
  proc.say = (obj) => proc.stdout.write(`${JSON.stringify(obj)}\n`);
  return proc;
}
const flush = () => new Promise((r) => setTimeout(r, 15));

const playing = { available: true, status: 'playing', title: 'Upside Down', artist: 'Diana Ross', album: '', positionMs: 3000, durationMs: 244000, canNext: true, canPrev: true, canToggle: true, artHash: 'abc123' };

describe('servico de midia', () => {
  let bus;
  let proc;
  let spawnImpl;
  let svc;
  beforeEach(() => {
    bus = new EventEmitter();
    proc = fakeProc();
    spawnImpl = vi.fn(() => proc);
    svc = createMediaService({ config, bus, logger: silent, spawnImpl });
  });
  afterEach(() => svc.stop());

  it('inicia a ponte com python + script, sem shell', () => {
    svc.start();
    expect(spawnImpl).toHaveBeenCalledTimes(1);
    const [cmd, args, opts] = spawnImpl.mock.calls[0];
    expect([cmd, args]).toEqual(['python', ['media_bridge.py']]);
    expect(opts.shell).toBeUndefined();
    svc.start(); // chamar de novo nao cria outro processo
    expect(spawnImpl).toHaveBeenCalledTimes(1);
  });

  it('estado: publica o que a ponte manda (sem capa ate chegar) e avisa por evento', async () => {
    const seen = [];
    bus.on('media', (s) => seen.push(s));
    svc.start();
    expect(svc.getState()).toMatchObject({ supported: true, available: false });
    proc.say({ type: 'state', state: { ...playing, artHash: undefined } });
    await flush();
    expect(seen.at(-1)).toMatchObject({ available: true, status: 'playing', title: 'Upside Down', artist: 'Diana Ross', art: null });
    expect(typeof seen.at(-1).receivedAt).toBe('number');
  });

  it('capa: guarda os bytes, publica o endereco com hash e serve o conteudo', async () => {
    svc.start();
    proc.say({ type: 'state', state: playing, art: Buffer.from('PNGDATA').toString('base64'), artMime: 'image/png' });
    await flush();
    expect(svc.getState().art).toBe('/api/media/art?v=abc123');
    expect(svc.getArt().buffer.toString()).toBe('PNGDATA');
    expect(svc.getArt().mime).toBe('image/png');
    // proxima faixa sem capa nova mantem a anterior ate a ponte mandar outra
    proc.say({ type: 'state', state: { ...playing, status: 'paused' } });
    await flush();
    expect(svc.getState()).toMatchObject({ status: 'paused', art: '/api/media/art?v=abc123' });
  });

  it('sem sessao do Spotify: available=false e a capa some do estado', async () => {
    svc.start();
    proc.say({ type: 'state', state: playing, art: Buffer.from('x').toString('base64') });
    await flush();
    proc.say({ type: 'state', state: { available: false } });
    await flush();
    expect(svc.getState()).toMatchObject({ available: false, art: null });
  });

  it('ignora linhas que nao sao JSON', async () => {
    svc.start();
    proc.stdout.write('lixo no stdout\n');
    proc.say({ type: 'state', state: playing });
    await flush();
    expect(svc.getState().title).toBe('Upside Down');
  });

  it('comandos: escreve JSON no stdin e resolve quando a ponte confirma', async () => {
    svc.start();
    const p = svc.command('toggle');
    await flush();
    expect(proc.written).toEqual([{ id: 1, cmd: 'toggle' }]);
    proc.say({ type: 'ack', id: 1, ok: true, error: null });
    await expect(p).resolves.toBe(true);
    const n = svc.command('next');
    await flush();
    proc.say({ type: 'ack', id: 2, ok: true });
    await n;
    expect(proc.written.map((w) => w.cmd)).toEqual(['toggle', 'next']);
  });

  it('comando recusado pelo Spotify vira erro 409 com a mensagem dele', async () => {
    svc.start();
    const p = svc.command('prev');
    await flush();
    proc.say({ type: 'ack', id: 1, ok: false, error: 'O Spotify ainda não está tocando nada (toque uma playlist primeiro).' });
    await expect(p).rejects.toMatchObject({ status: 409, message: expect.stringContaining('ainda não está tocando') });
  });

  it('so aceita toggle, next e prev (nada vai para a ponte se for outra coisa)', async () => {
    svc.start();
    for (const bad of ['seek', 'volume', '../x', '', undefined]) await expect(svc.command(bad)).rejects.toMatchObject({ status: 400 });
    expect(proc.written).toEqual([]);
  });

  it('sem ponte rodando: erro 503 claro', async () => {
    await expect(svc.command('toggle')).rejects.toMatchObject({ status: 503, message: expect.stringContaining('não está disponível') });
  });

  it('timeout sem confirmacao: erro 504', async () => {
    vi.useFakeTimers();
    try {
      const local = createMediaService({ config, bus, logger: silent, spawnImpl: vi.fn(() => proc) });
      local.start();
      const p = local.command('toggle');
      const assertion = expect(p).rejects.toMatchObject({ status: 504 });
      await vi.advanceTimersByTimeAsync(4100);
      await assertion;
      local.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('se a ponte morre: comandos pendentes falham, estado vira indisponivel e ela reinicia', async () => {
    vi.useFakeTimers();
    try {
      const procs = [fakeProc(), fakeProc()];
      let i = 0;
      const sp = vi.fn(() => procs[i++]);
      const local = createMediaService({ config, bus, logger: silent, spawnImpl: sp });
      local.start();
      procs[0].say({ type: 'state', state: playing });
      await vi.advanceTimersByTimeAsync(20);
      expect(local.getState().available).toBe(true);
      const pending = local.command('toggle');
      const assertion = expect(pending).rejects.toMatchObject({ status: 503 });
      procs[0].emit('exit', 1);
      await assertion;
      expect(local.getState().available).toBe(false);
      await vi.advanceTimersByTimeAsync(2100); // 1a espera = 2 s
      expect(sp).toHaveBeenCalledTimes(2);
      local.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stop fecha o stdin (a ponte sai sozinha) e nao reinicia', async () => {
    svc.start();
    const ended = vi.fn();
    proc.stdin.on('end', ended);
    svc.stop();
    await flush();
    expect(ended).toHaveBeenCalled();
    proc.emit('exit', 0);
    await flush();
    expect(spawnImpl).toHaveBeenCalledTimes(1);
  });

  it('fora do Windows (launch desativado): nao inicia nada e informa supported=false', () => {
    const off = createMediaService({ config: { ...config, launchEnabled: false }, bus, logger: silent, spawnImpl });
    off.start();
    expect(spawnImpl).not.toHaveBeenCalled();
    expect(off.getState()).toMatchObject({ supported: false, available: false });
    expect(off.isSupported()).toBe(false);
  });

  it('MediaError carrega o status HTTP', () => {
    expect(new MediaError('x', 418).status).toBe(418);
  });
});
