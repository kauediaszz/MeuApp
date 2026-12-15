import { spawn } from 'node:child_process';
import { ValidationError } from './tasks.js';

/** So http/https, sem usuario:senha, tamanho razoavel. Retorna o link normalizado ou null. */
export function safeExternalUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  return u.href;
}

/**
 * Executa programas locais (Kiro, Terminal Ubuntu) SOMENTE a pedido do usuario, por clique.
 * O sistema nao abre paginas externas sozinho. Nunca usa shell com texto vindo do usuario:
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

  /**
   * Abre um link http(s) no navegador do usuario (o padrao do Windows, hoje o Opera GX; ou o
   * EXTERNAL_BROWSER, se configurado). So acontece quando o usuario clica num link no painel.
   * Retorna false quando a abertura esta desativada (fora do Windows).
   */
  async function openExternal(raw) {
    const url = safeExternalUrl(raw);
    if (!url) throw new ValidationError('Link inválido. Só http e https.');
    if (!config.launchEnabled) {
      logger.info('(launch desativado) abriria um link externo');
      return false;
    }
    // Sem shell: o link vai como argumento unico. windowsHide:false para a janela do navegador aparecer.
    if (config.externalBrowser) await run(config.externalBrowser, [url], { windowsHide: false });
    else await run('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: false });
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

  return { runShortcut, openExternal };
}
