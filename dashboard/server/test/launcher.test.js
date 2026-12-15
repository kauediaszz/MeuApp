import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createLauncher, safeExternalUrl } from '../services/launcher.js';

const silent = { info() {}, warn() {}, error() {} };
const fakeSpawn = () =>
  vi.fn(() => {
    const child = new EventEmitter();
    child.unref = () => {};
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
const make = (config = {}, spawnImpl = fakeSpawn()) => ({ spawnImpl, launcher: createLauncher({ config: { launchEnabled: true, shortcuts: {}, externalBrowser: '', ...config }, logger: silent, spawnImpl }) });

describe('safeExternalUrl', () => {
  it('aceita http/https e normaliza', () => {
    expect(safeExternalUrl('https://www.glassdoor.com.br/Vaga/x?a=1&b=2')).toBe('https://www.glassdoor.com.br/Vaga/x?a=1&b=2');
    expect(safeExternalUrl('  http://exemplo.com  ')).toBe('http://exemplo.com/');
  });
  it('recusa qualquer outra coisa (scripts, arquivos locais, credenciais, lixo)', () => {
    for (const bad of ['javascript:alert(1)', 'file:///C:/Windows/System32/calc.exe', 'ftp://x.com', 'data:text/html,hi', 'https://user:senha@x.com', 'não é url', '', null, 42, `https://x.com/${'a'.repeat(2100)}`]) {
      expect(safeExternalUrl(bad)).toBeNull();
    }
  });
});

describe('openExternal', () => {
  it('abre no navegador padrao do Windows (Opera GX) sem shell: o link vai como argumento unico', async () => {
    const { launcher, spawnImpl } = make();
    const url = 'https://www.glassdoor.com.br/Vaga/rj?q=dev&loc=Rio&x=a b';
    expect(await launcher.openExternal(url)).toBe(true);
    const [cmd, args, opts] = spawnImpl.mock.calls[0];
    expect(cmd).toBe('rundll32.exe');
    expect(args).toEqual(['url.dll,FileProtocolHandler', 'https://www.glassdoor.com.br/Vaga/rj?q=dev&loc=Rio&x=a%20b']);
    expect(opts).toMatchObject({ detached: true, stdio: 'ignore', windowsHide: false });
    expect(opts.shell).toBeUndefined();
  });

  it('com EXTERNAL_BROWSER configurado, usa esse executavel', async () => {
    const { launcher, spawnImpl } = make({ externalBrowser: 'C:\\Opera GX\\opera.exe' });
    await launcher.openExternal('https://app.inhire.com.br/vagas');
    expect(spawnImpl.mock.calls[0].slice(0, 2)).toEqual(['C:\\Opera GX\\opera.exe', ['https://app.inhire.com.br/vagas']]);
  });

  it('link invalido: erro de validacao e nada e executado', async () => {
    const { launcher, spawnImpl } = make();
    await expect(launcher.openExternal('javascript:alert(1)')).rejects.toThrow(/Link inválido/);
    await expect(launcher.openExternal('file:///C:/x')).rejects.toThrow(/Link inválido/);
    expect(spawnImpl).not.toHaveBeenCalled();
  });

  it('abertura desativada (fora do Windows): devolve false e nao executa nada', async () => {
    const { launcher, spawnImpl } = make({ launchEnabled: false });
    expect(await launcher.openExternal('https://exemplo.com')).toBe(false);
    expect(spawnImpl).not.toHaveBeenCalled();
  });

  it('falha ao iniciar o processo vira erro', async () => {
    const spawnImpl = vi.fn(() => {
      const c = new EventEmitter();
      c.unref = () => {};
      queueMicrotask(() => c.emit('error', new Error('ENOENT')));
      return c;
    });
    const { launcher } = make({ externalBrowser: 'C:\\nao\\existe.exe' }, spawnImpl);
    await expect(launcher.openExternal('https://exemplo.com')).rejects.toThrow('ENOENT');
  });
});
