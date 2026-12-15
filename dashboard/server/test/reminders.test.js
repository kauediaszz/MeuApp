import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanReminder, createRemindersStore } from '../services/reminders.js';

describe('cleanReminder', () => {
  it('limpa o motivo, usa azul por padrao e valida data e cor', () => {
    expect(cleanReminder({ date: '2026-12-25', text: '  Natal \n em familia ' })).toEqual({ date: '2026-12-25', text: 'Natal em familia', color: 'blue' });
    expect(cleanReminder({ date: '2026-12-25', text: 'x'.repeat(200) }).text).toHaveLength(80);
    expect(() => cleanReminder({ date: '2026-12-25', text: '   ' })).toThrow(/motivo/);
    expect(() => cleanReminder({ date: '25/12/2026', text: 'a' })).toThrow(/Data/);
    expect(() => cleanReminder({ date: '2026-02-30', text: 'a' })).toThrow(/Data/);
    expect(() => cleanReminder({ date: '2026-12-25', text: 'a', color: 'rosa-choque' })).toThrow(/Cor/);
  });
});

describe('reminders store', () => {
  let dir;
  let file;
  const store = () => createRemindersStore({ file });
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meuapp-rem-'));
    file = path.join(dir, 'reminders.json');
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('comeca vazio com a paleta, sem criar arquivo', async () => {
    const r = await store().list();
    expect(r.items).toEqual([]);
    expect(r.palette.length).toBeGreaterThan(3);
    await expect(fs.access(file)).rejects.toThrow();
  });

  it('cria varios no mesmo dia, ordena por data e persiste', async () => {
    const s = store();
    await s.add({ date: '2026-12-20', text: 'B', color: 'red' });
    await s.add({ date: '2026-12-10', text: 'A', color: 'green' });
    const r = await s.add({ date: '2026-12-20', text: 'C' });
    expect(r.items.map((i) => [i.date, i.text, i.color])).toEqual([['2026-12-10', 'A', 'green'], ['2026-12-20', 'B', 'red'], ['2026-12-20', 'C', 'blue']]);
    expect((await store().list()).items).toHaveLength(3);
  });

  it('atualiza, exclui e recusa id inexistente', async () => {
    const s = store();
    const id = (await s.add({ date: '2026-12-20', text: 'B' })).items[0].id;
    expect((await s.update(id, { text: 'B2', color: 'pink' })).items[0]).toMatchObject({ text: 'B2', color: 'pink', date: '2026-12-20' });
    expect((await s.remove(id)).items).toEqual([]);
    await expect(s.remove(id)).rejects.toThrow(/encontrado/);
    await expect(s.update('nada', { text: 'x' })).rejects.toThrow(/encontrado/);
  });

  it('arquivo corrompido vira lista vazia com copia .bak; itens ruins sao ignorados', async () => {
    await fs.writeFile(file, '{ quebrado');
    expect((await store().list()).items).toEqual([]);
    expect(await fs.readFile(file + '.bak', 'utf8')).toBe('{ quebrado');
    await fs.writeFile(file, JSON.stringify({ items: [{ id: 'a', date: '2026-01-01', text: 'ok', color: 'xx' }, { id: 'b', date: 'lixo', text: 'ruim' }, { text: 'sem id', date: '2026-01-01' }] }));
    expect((await store().list()).items).toEqual([{ id: 'a', date: '2026-01-01', text: 'ok', color: 'blue' }]);
  });

  it('criacoes simultaneas nao se perdem', async () => {
    const s = store();
    await Promise.all(Array.from({ length: 15 }, (_, i) => s.add({ date: '2026-12-20', text: 'n' + i })));
    expect((await s.list()).items).toHaveLength(15);
  });
});