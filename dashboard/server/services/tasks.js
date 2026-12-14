import { randomUUID } from 'node:crypto';
import { atomicWriteJson, backupCorrupt, readJson } from '../lib/fsutil.js';
import { todayInTz } from '../lib/dates.js';

const MAX_TITLE = 200;

export function emptyState(today) {
  return { lastActiveDate: today, recurringTasks: [], dailyTasks: [] };
}

/**
 * Virada de dia (R10.3, R11.2, R11.3, R12.1, R12.2). Funcao pura e idempotente:
 * chamada de novo no mesmo dia, nao muda nada. Varios dias sem abrir = uma virada.
 */
export function rollover(state, today) {
  if (state.lastActiveDate === today) return { state, changed: false };
  return {
    changed: true,
    state: {
      lastActiveDate: today,
      recurringTasks: state.recurringTasks.map((t) => ({ ...t, completed: false })),
      dailyTasks: state.dailyTasks
        .filter((t) => !t.completed)
        .map((t) => ({ ...t, carriedOver: true })),
    },
  };
}

/** Valida o formato lido do disco; devolve null se estiver fora do esperado. */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.lastActiveDate !== 'string') return null;
  if (!Array.isArray(raw.recurringTasks) || !Array.isArray(raw.dailyTasks)) return null;
  const okId = (t) => t && typeof t.id === 'string' && typeof t.title === 'string';
  if (![...raw.recurringTasks, ...raw.dailyTasks].every(okId)) return null;
  return {
    lastActiveDate: raw.lastActiveDate,
    recurringTasks: raw.recurringTasks.map((t) => ({
      id: t.id,
      title: t.title,
      completed: Boolean(t.completed),
    })),
    dailyTasks: raw.dailyTasks.map((t) => ({
      id: t.id,
      title: t.title,
      completed: Boolean(t.completed),
      carriedOver: Boolean(t.carriedOver),
    })),
  };
}

export class ValidationError extends Error {}
export class NotFoundError extends Error {}

function cleanTitle(title) {
  if (typeof title !== 'string') throw new ValidationError('Título inválido.');
  const t = title.replace(/\s+/g, ' ').trim();
  if (!t) throw new ValidationError('O título não pode ficar vazio.');
  if (t.length > MAX_TITLE) throw new ValidationError(`O título passa de ${MAX_TITLE} caracteres.`);
  return t;
}

/**
 * Armazena tasks.json. Toda operacao passa por uma fila (sem escritas concorrentes),
 * carrega o arquivo, aplica a virada se preciso e so entao muda o estado.
 */
export function createTasksStore({ file, timezone = 'America/Sao_Paulo', now = () => new Date(), onRollover, logger }) {
  let queue = Promise.resolve();
  const enqueue = (fn) => {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  };

  async function load() {
    const today = todayInTz(timezone, now());
    const { status, data } = await readJson(file);
    let state = status === 'ok' ? normalizeState(data) : null;
    let dirty = false;
    if (!state) {
      if (status === 'corrupt' || status === 'ok') {
        await backupCorrupt(file);
        logger?.warn(`tasks.json inválido; cópia salva em ${file}.bak`);
      }
      state = emptyState(today);
      dirty = true;
    }
    const r = rollover(state, today);
    if (r.changed) {
      logger?.info(`Virada de dia aplicada (${state.lastActiveDate} -> ${today}).`);
      onRollover?.(r.state);
    }
    return { state: r.state, dirty: dirty || r.changed };
  }

  /** Executa mutate(state) sobre o estado atual e persiste se houve mudanca. */
  function transact(mutate) {
    return enqueue(async () => {
      const { state, dirty } = await load();
      const result = mutate ? mutate(state) : undefined;
      const changed = dirty || (mutate && result?.changed !== false);
      if (changed) await atomicWriteJson(file, state);
      return result?.value ?? state;
    });
  }

  const find = (list, id) => {
    const item = list.find((t) => t.id === id);
    if (!item) throw new NotFoundError('Item não encontrado.');
    return item;
  };
  const listOf = (state, type) => {
    if (type === 'recurring') return state.recurringTasks;
    if (type === 'daily') return state.dailyTasks;
    throw new ValidationError('Tipo de tarefa inválido.');
  };

  return {
    getState: () => transact(null),
    addRecurring: (title) =>
      transact((s) => {
        s.recurringTasks.push({ id: randomUUID(), title: cleanTitle(title), completed: false });
      }).then((s) => s),
    removeRecurring: (id) =>
      transact((s) => {
        find(s.recurringTasks, id);
        s.recurringTasks = s.recurringTasks.filter((t) => t.id !== id);
      }),
    addDaily: (title) =>
      transact((s) => {
        s.dailyTasks.push({ id: randomUUID(), title: cleanTitle(title), completed: false, carriedOver: false });
      }),
    removeDaily: (id) =>
      transact((s) => {
        find(s.dailyTasks, id);
        s.dailyTasks = s.dailyTasks.filter((t) => t.id !== id);
      }),
    toggle: (type, id, completed) =>
      transact((s) => {
        const item = find(listOf(s, type), id);
        item.completed = typeof completed === 'boolean' ? completed : !item.completed;
      }),
  };
}
