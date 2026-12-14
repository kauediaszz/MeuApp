import { spawn } from 'node:child_process';

/**
 * Abre URLs e programas locais. Nunca usa shell com texto vindo do usuario:
 * comando e argumentos vem sempre da config (R8.4).
 */
export function createLauncher({ config, logger, spawnImpl = spawn }) {
  function run(command, args, { windowsHide = true } = {}) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const child = spawnImpl(command, args, { detached: true, stdio: 'ignore', windowsHide });
      child.once('error', (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      });
      child.once('spawn', () => {
        if (settled) return;
        settled = true;
        child.unref();
        resolve();
      });
    });
  }

  /** Abre a URL no navegador padrao. Retorna false se a abertura estiver desativada. */
  async function openUrl(url) {
    if (!/^https?:\/\//i.test(url)) throw new Error('URL inválida.');
    if (!config.launchEnabled) {
      logger.info(`(launch desativado) abriria ${url}`);
      return false;
    }
    await run('rundll32.exe', ['url.dll,FileProtocolHandler', url]);
    return true;
  }

  /** Executa um atalho local cadastrado em config.shortcuts. */
  async function runShortcut(key) {
    const sc = Object.hasOwn(config.shortcuts, key) ? config.shortcuts[key] : null;
    if (!sc) return { found: false };
    if (!config.launchEnabled) {
      logger.info(`(launch desativado) executaria atalho "${key}"`);
      return { found: true, launched: false };
    }
    await run(sc.command, sc.args, { windowsHide: sc.windowsHide });
    logger.info(`Atalho "${key}" executado.`);
    return { found: true, launched: true };
  }

  return { openUrl, runShortcut };
}
