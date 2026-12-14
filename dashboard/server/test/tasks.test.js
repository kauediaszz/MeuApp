import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTasksStore, emptyState, rollover } from '../services/tasks.js';
import { todayInTz } from '../lib/dates.js';

const base = () => ({
  lastActiveDate: '2026-12-14',
  recurringTasks: [
    { id: 'r1', title: 'Estudar', completed: true },
    { id: 'r2', title: 'Treinar', completed: false },
  ],
  dailyTasks: [
    { id: 'd1', title: 'Enviar CV', completed: true, carriedOver: false },
    { id: 'd2', title: 'Pagar conta', completed: false, carriedOver: false },
  ],
});

describe('rollover', () => {
  it('nao muda nada no mesmo dia', () => {
    const s = base();
    const r = rollover(s, '2026-12-14');
    expect(r.changed).toBe(false);
    expect(r.state).toBe(s);
  });

  it('dia seguinte: desmarca fixas, remove concluidas e transporta pendentes', () => {
    const r = rollover(base(), '2026-12-15');
    expect(r.changed).toBe(true);
    expect(r.state.lastActiveDate).toBe('2026-12-15');
    expect(r.state.recurringTasks).toEqual([
      { id: 'r1', title: 'Estudar', completed: false },
      { id: 'r2', title: 'Treinar', completed: false },
    ]);
    expect(r.state.dailyTasks).toEqual([{ id: 'd2', title: 'Pagar conta', completed: false, carriedOver: true }]);
  });

  it('varios dias depois: aplica uma unica vez', () => {
    const r = rollover(base(), '2026-12-30');
    expect(r.state.dailyTasks).toHaveLength(1);
    const again = rollover(r.state, '2026-12-30');
    expect(again.changed).toBe(false);
    expect(again.state.dailyTasks).toHaveLength(1);
  });

  it('nao muta o estado de entrada', () => {
    const s = base();
    rollover(s, '2026-12-15');
    expect(s.recurringTasks[0].completed).toBe(true);
  });
});

describe('todayInTz', () => {
  it('usa o fuso America/Sao_Paulo (23:30 em SP ainda e o mesmo dia)', () => {
    expect(todayInTz('America/Sao_Paulo', new Date('2026-12-15T02:30:00Z'))).toBe('2026-12-14');
    expect(todayInTz('America/Sao_Paulo', new Date('2026-12-15T03:00:00Z'))).toBe('2026-12-15');
  });
});

describe('tasks store (arquivo)', () => {
  let dir;
  let file;
  let clock;
  const now = () => clock;
  const store = (extra = {}) => createTasksStore({ file, timezone: 'America/Sao_Paulo', now, ...extra });

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meuapp-tasks-'));
    file = path.join(dir, 'tasks.json');
    clock = new Date('2026-12-14T15:00:00Z');
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('arquivo ausente: cria estrutura vazia sem .bak', async () => {
    const s = await store().getState();
    expect(s).toEqual(emptyState('2026-12-14'));
    expect(JSON.parse(await fs.readFile(file, 'utf8')).lastActiveDate).toBe('2026-12-14');
    await expect(fs.access(`${file}.bak`)).rejects.toThrow();
  });

  it('arquivo corrompido: recria vazio e preserva o antigo em .bak', async () => {
    await fs.writeFile(file, '{ isso nao e json');
    const s = await store().getState();
    expect(s.recurringTasks).toEqual([]);
    expect(await fs.readFile(`${file}.bak`, 'utf8')).toBe('{ isso nao e json');
  });

  it('formato invalido tambem vai para .bak', async () => {
    await fs.writeFile(file, JSON.stringify({ foo: 1 }));
    await store().getState();
    expect(await fs.readFile(`${file}.bak`, 'utf8')).toContain('foo');
  });

  it('fluxo completo: adicionar, marcar, remover', async () => {
    const st = store();
    await st.addRecurring('  Estudar  ');
    await st.addDaily('Enviar CV');
    let s = await st.getState();
    expect(s.recurringTasks[0].title).toBe('Estudar');
    await st.toggle('recurring', s.recurringTasks[0].id);
    await st.toggle('daily', s.dailyTasks[0].id, true);
    s = await st.getState();
    expect(s.recurringTasks[0].completed).toBe(true);
    expect(s.dailyTasks[0].completed).toBe(true);
    await st.removeRecurring(s.recurringTasks[0].id);
    await st.removeDaily(s.dailyTasks[0].id);
    s = await st.getState();
    expect(s.recurringTasks).toHaveLength(0);
    expect(s.dailyTasks).toHaveLength(0);
  });

  it('rejeita titulo vazio e id inexistente', async () => {
    const st = store();
    await expect(st.addDaily('   ')).rejects.toThrow(/vazio/);
    await expect(st.toggle('daily', 'nao-existe')).rejects.toThrow(/não encontrado/);
    await expect(st.toggle('outro', 'x')).rejects.toThrow(/inválido/);
  });

  it('virada ao abrir no dia seguinte e avisa onRollover uma unica vez', async () => {
    const onRollover = vi.fn();
    const st = store({ onRollover });
    await st.addRecurring('Estudar');
    await st.addDaily('Concluida');
    await st.addDaily('Pendente');
    let s = await st.getState();
    await st.toggle('recurring', s.recurringTasks[0].id, true);
    await st.toggle('daily', s.dailyTasks[0].id, true);

    clock = new Date('2026-12-15T15:00:00Z');
    s = await st.getState();
    expect(onRollover).toHaveBeenCalledTimes(1);
    expect(s.lastActiveDate).toBe('2026-12-15');
    expect(s.recurringTasks[0].completed).toBe(false);
    expect(s.dailyTasks.map((t) => t.title)).toEqual(['Pendente']);
    expect(s.dailyTasks[0].carriedOver).toBe(true);

    await st.getState();
    expect(onRollover).toHaveBeenCalledTimes(1);
  });

  it('escritas concorrentes nao perdem dados', async () => {
    const st = store();
    await Promise.all(Array.from({ length: 15 }, (_, i) => st.addDaily(`tarefa ${i}`)));
    const s = await st.getState();
    expect(s.dailyTasks).toHaveLength(15);
    // nenhum arquivo temporario sobrando
    const left = (await fs.readdir(dir)).filter((f) => f.endsWith('.tmp'));
    expect(left).toEqual([]);
  });
});
