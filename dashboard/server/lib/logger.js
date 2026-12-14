import fs from 'node:fs';
import path from 'node:path';

/** Logger em arquivo com rotacao simples (RNF5). Nunca lanca excecao. */
export function createLogger({ dir, maxBytes = 1_000_000, echo = true } = {}) {
  const file = dir ? path.join(dir, 'app.log') : null;
  if (dir) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      /* sem log em arquivo */
    }
  }

  function rotate() {
    try {
      if (fs.statSync(file).size > maxBytes) fs.renameSync(file, `${file}.1`);
    } catch {
      /* arquivo ainda nao existe */
    }
  }

  function write(level, msg, extra) {
    const detail = extra instanceof Error ? extra.stack || extra.message : extra;
    const line = `${new Date().toISOString()} [${level}] ${msg}${detail ? ` ${detail}` : ''}`;
    if (echo) (level === 'error' ? console.error : console.log)(line);
    if (!file) return;
    try {
      rotate();
      fs.appendFileSync(file, `${line}\n`);
    } catch {
      /* ignora */
    }
  }

  return {
    info: (m, e) => write('info', m, e),
    warn: (m, e) => write('warn', m, e),
    error: (m, e) => write('error', m, e),
  };
}
