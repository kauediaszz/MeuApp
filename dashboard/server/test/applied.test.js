import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanJob, createAppliedStore } from '../services/applied.js';

const job = (n, extra = {}) => ({ url: `https://jobs.exemplo.com/vaga/${n}`, title: `Dev ${n} Pleno`, company: 'Acme', location: 'Rio de Janeiro, RJ', mode: 'Híbrido', ...extra });

describe('cleanJob', () => {
  it('limpa espacos, limita tamanhos e exige link http(s) e titulo', () => {
    expect(cleanJob({ ...job(1), title: '  Dev \n  Pleno  ' }).title).toBe('Dev Pleno');
    expect(cleanJob({ ...job(1), title: 'x'.repeat(500) }).title).toHaveLength(200);
    expect(() => cleanJob({ ...job(1), url: 'javascript:alert(1)' })).toThrow(/Link/);
    expect(() => cleanJob({ ...job(1), url: 'não é url' })).toThrow(/Link/);
    expect(() => cleanJob({ ...job(1), title: '   ' })).toThrow(/título/);
    expect(() => cleanJob(null)).toThrow();
  });
});

describe('applied store', () => {
  let dir;
  let file;
  let clock;
  const store = () => createAppliedStore({ file, now: () => clock });

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meuapp-applied-'));
    file = path.join(dir, 'applied.json');
    clock = new Date('2026-12-14T12:00:00Z');
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('arquivo ausente: lista vazia e nada criado', async () => {
    expect(await store().list()).toEqual([]);
    await expect(fs.access(file)).rejects.toThrow();
  });

  it('marca, ordena do mais recente para o mais antigo e guarda a data', async () => {
    const s = store();
    await s.add(job(1));
    clock = new Date('2026-12-15T09:00:00Z');
    const items = await s.add(job(2));
    expect(items.map((i) => i.title)).toEqual(['Dev 2 Pleno', 'Dev 1 Pleno']);
    expect(items[1].appliedAt).toBe('2026-12-14T12:00:00.000Z');
    // persistiu em disco
    expect((await createAppliedStore({ file }).list()).map((i) => i.url)).toEqual([job(2).url, job(1).url]);
  });

  it('marcar de novo e idempotente e nao muda a data original', async () => {
    const s = store();
    await s.add(job(1));
    clock = new Date('2027-01-01T00:00:00Z');
    const items = await s.add(job(1));
    expect(items).toHaveLength(1);
    expect(items[0].appliedAt).toBe('2026-12-14T12:00:00.000Z');
  });

  it('desmarca; desmarcar o que nao existe nao quebra; link invalido e recusado', async () => {
    const s = store();
    await s.add(job(1));
    await s.add(job(2));
    expect((await s.remove(job(1).url)).map((i) => i.title)).toEqual(['Dev 2 Pleno']);
    expect(await s.remove('https://nao.existe/x')).toHaveLength(1);
    await expect(s.remove('lixo')).rejects.toThrow(/Link/);
  });

  it('arquivo corrompido: comeca vazio e preserva o antigo em .bak', async () => {
    await fs.writeFile(file, '{ quebrado');
    expect(await store().list()).toEqual([]);
    expect(await fs.readFile(`${file}.bak`, 'utf8')).toBe('{ quebrado');
  });

  it('ignora entradas invalidas do arquivo sem perder as validas', async () => {
    await fs.writeFile(file, JSON.stringify({ items: [{ url: 'javascript:x', title: 'ruim' }, { url: job(1).url, title: 'Boa', appliedAt: '2026-12-01T00:00:00Z' }] }));
    const items = await store().list();
    expect(items.map((i) => i.title)).toEqual(['Boa']);
  });

  it('marcacoes simultaneas nao se perdem', async () => {
    const s = store();
    await Promise.all(Array.from({ length: 20 }, (_, i) => s.add(job(i))));
    expect(await s.list()).toHaveLength(20);
    expect((await fs.readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
});
