import { spawn } from 'node:child_process';
import readline from 'node:readline';

const COMMANDS = new Set(['toggle', 'next', 'prev']);
const ACK_TIMEOUT_MS = 4000;

export class MediaError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

/**
 * Player de midia do Spotify. Mantem um processo Python (media_bridge.py) rodando que le as
 * "Controles de midia do sistema" do Windows e avisa a cada mudanca (musica, pausa, capa).
 * O estado vai para o painel por SSE (evento "media"); comandos (pausar, proxima, anterior) voltam
 * pelo stdin da ponte. Se a ponte cair, ela e reiniciada com espera crescente.
 */
export function createMediaService({ config, bus, logger, spawnImpl = spawn, setTimeoutImpl = setTimeout }) {
  const supported = Boolean(config.launchEnabled && config.media?.script);
  let child = null;
  let stopped = false;
  let restarts = 0;
  let restartTimer = null;
  let startedAt = 0;
  let nextId = 1;
  const pending = new Map();
  let state = { available: false };
  let art = null; // { buffer, mime, hash }

  /** Estado enviado ao painel. `receivedAt` e a referencia para o painel contar o tempo da musica. */
  function publicState() {
    return {
      supported,
      ...state,
      art: state.available && art ? `/api/media/art?v=${art.hash}` : null,
      receivedAt: Date.now(),
    };
  }

  function failPending(message) {
    for (const [id, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new MediaError(message, 503));
      pending.delete(id);
    }
  }

  function onLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return; // linha que nao e JSON (ruido): ignora
    }
    if (msg.type === 'state') {
      state = msg.state && typeof msg.state === 'object' ? msg.state : { available: false };
      if (msg.art) {
        art = { buffer: Buffer.from(msg.art, 'base64'), mime: msg.artMime || 'image/jpeg', hash: String(state.artHash || Date.now()) };
      }
      bus.emit('media', publicState());
    } else if (msg.type === 'ack') {
      const p = pending.get(msg.id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(msg.id);
      if (msg.ok) p.resolve(true);
      else p.reject(new MediaError(msg.error || 'O Spotify não aceitou o comando.', 409));
    } else if (msg.type === 'error') {
      logger?.warn(`Ponte de mídia: ${msg.error}`);
    }
  }

  function scheduleRestart() {
    if (stopped) return;
    // Se rodou bem por 1 minuto, zera a espera; senao dobra (2 s, 4 s, ... ate 30 s).
    if (Date.now() - startedAt > 60_000) restarts = 0;
    const wait = Math.min(30_000, 2000 * 2 ** restarts);
    restarts += 1;
    restartTimer = setTimeoutImpl(start, wait);
    restartTimer?.unref?.();
  }

  function start() {
    if (!supported || stopped || child) return;
    startedAt = Date.now();
    let proc;
    try {
      proc = spawnImpl(config.media.python, [config.media.script], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      });
    } catch (err) {
      logger?.error('Não consegui iniciar a ponte de mídia', err);
      return scheduleRestart();
    }
    child = proc;
    readline.createInterface({ input: proc.stdout }).on('line', onLine);
    let lastErr = '';
    proc.stderr?.on('data', (d) => {
      lastErr = String(d).trim().slice(-300) || lastErr;
    });
    proc.stdin?.on('error', () => {}); // EPIPE se a ponte morrer no meio de um comando
    proc.on('error', (err) => {
      logger?.error('Ponte de mídia falhou ao iniciar', err);
    });
    proc.on('exit', (code) => {
      child = null;
      failPending('A ponte de mídia reiniciou. Tente de novo.');
      state = { available: false };
      bus.emit('media', publicState());
      if (!stopped) {
        logger?.warn(`Ponte de mídia encerrou (código ${code}). ${lastErr}`);
        scheduleRestart();
      }
    });
    logger?.info('Ponte de mídia iniciada.');
  }

  function stop() {
    stopped = true;
    clearTimeout(restartTimer);
    failPending('Encerrando.');
    if (child) {
      try {
        child.stdin?.end(); // a ponte sai sozinha quando o stdin fecha
        setTimeoutImpl(() => child?.kill(), 1000).unref?.();
      } catch {
        /* ja saiu */
      }
    }
  }

  /** Envia toggle | next | prev e espera a confirmacao da ponte. */
  function command(cmd) {
    if (!COMMANDS.has(cmd)) return Promise.reject(new MediaError('Comando desconhecido.', 400));
    if (!child) return Promise.reject(new MediaError('O player de mídia não está disponível.', 503));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeoutImpl(() => {
        pending.delete(id);
        reject(new MediaError('O Spotify não respondeu ao comando.', 504));
      }, ACK_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      try {
        child.stdin.write(`${JSON.stringify({ id, cmd })}\n`);
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(new MediaError(`Não consegui enviar o comando: ${err.message}`, 503));
      }
    });
  }

  return {
    start,
    stop,
    command,
    getState: publicState,
    getArt: () => art,
    isSupported: () => supported,
  };
}
