import { execFile } from 'node:child_process';

export class SpotifyError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

/** Limpa o nome da playlist: sem caracteres de controle, ate 100 caracteres. */
export function sanitizePlaylist(name) {
  if (typeof name !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 100) return null;
  return clean;
}

function parseResult(stdout) {
  const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      return JSON.parse(lines[i]);
    } catch {
      /* tenta a linha anterior */
    }
  }
  return null;
}

// Uma automacao por vez: dois cliques seguidos nao podem brigar pelo mouse/janela do Spotify.
let busy = false;

/**
 * Chama spotify.py com o nome literal da playlist. execFile: sem shell (3.8).
 * Passado o timeout o processo e encerrado e o erro volta para a UI (R4.4).
 * Resolve { ok: true, source: 'biblioteca'|'busca', playing: boolean }.
 */
export function playPlaylist(name, { config, logger, execFileImpl = execFile }) {
  const playlist = sanitizePlaylist(name);
  if (!playlist) return Promise.reject(new SpotifyError('Informe o nome da playlist (até 100 caracteres).', 400));
  if (!config.launchEnabled) {
    return Promise.reject(new SpotifyError('A automação do Spotify só funciona no Windows.', 501));
  }
  if (busy) return Promise.reject(new SpotifyError('Já estou abrindo uma playlist no Spotify. Aguarde alguns segundos.', 409));
  busy = true;

  return new Promise((resolve, reject) => {
    const done = (fn, value) => {
      busy = false;
      fn(value);
    };
    try {
      execFileImpl(
        config.python,
        [config.script, playlist],
        {
          timeout: config.timeoutMs,
          windowsHide: true,
          encoding: 'utf8',
          env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
        },
        (err, stdout, stderr) => {
          const result = parseResult(stdout);
          if (!err && result?.ok) return done(resolve, { ok: true, source: result.source ?? null, playing: Boolean(result.playing) });
          if (err?.killed || err?.signal) {
            return done(reject, new SpotifyError(`O Spotify não respondeu em ${Math.round(config.timeoutMs / 1000)} segundos.`, 504));
          }
          if (err?.code === 'ENOENT') {
            return done(reject, new SpotifyError('Python não encontrado. Rode o setup-windows.ps1 novamente.', 500));
          }
          logger?.error(`spotify.py falhou: ${stderr || err?.message || ''}`);
          return done(reject, new SpotifyError(result?.error || 'Não foi possível tocar a playlist no Spotify.', 502));
        },
      );
    } catch (err) {
      done(reject, new SpotifyError(`Não consegui iniciar a automação: ${err.message}`, 500));
    }
  });
}
