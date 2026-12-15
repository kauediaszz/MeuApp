import { randomUUID } from 'node:crypto';
import { atomicWriteJson, backupCorrupt, readJson } from '../lib/fsutil.js';
import { NotFoundError, ValidationError } from './tasks.js';

/** Cores dos lembretes (hex = fundo, ink = cor do texto por cima). */
export const REMINDER_COLORS = [
  { key: 'blue', hex: '#0A47A9', ink: '#FFFFFF' },
  { key: 'red', hex: '#EB5A46', ink: '#000000' },
  { key: 'orange', hex: '#FF9F1A', ink: '#000000' },
  { key: 'yellow', hex: '#F2D600', ink: '#000000' },
  { key: 'green', hex: '#61BD4F', ink: '#000000' },
  { key: 'sky', hex: '#00C2E0', ink: '#000000' },
  { key: 'purple', hex: '#C377E0', ink: '#000000' },
  { key: 'pink', hex: '#FF78CB', ink: '#000000' },
];
const COLOR_KEYS = new Set(REMINDER_COLORS.map((c) => c.key));
const MAX_ITEMS = 1000;

const oneLine = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

function validDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ValidationError('Data inválida. Use o formato AAAA-MM-DD.');
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new ValidationError('Data inválida.');
  return v;
}

/** Valida os campos de um lembrete. `partial` permite atualizar so alguns. */
export function cleanReminder(input, { partial = false } = {}) {
  const out = {};
  if (!partial || 'date' in input) out.date = validDate(input?.date);
  if (!partial || 'text' in input) {
    const text = oneLine(input?.text, 80);
    if (!text) throw new ValidationError('O lembrete precisa de um motivo.');
    out.text = text;
  }
  if (!partial || 'color' in input) {
    const color = input?.color ?? 'blue';
    if (!COLOR_KEYS.has(color)) throw new ValidationError('Cor inválida.');
    out.color = color;
  }
  return out;
}

function normalize(raw) {
  if (!Array.isArray(raw?.items)) return null;
  const items = [];
  const seen = new Set();
  for (const it of raw.items) {
    if (!it || typeof it.id !== 'string' || seen.has(it.id)) continue;
    try {
      items.push({ id: it.id, ...cleanReminder({ date: it.date, text: it.text, color: COLOR_KEYS.has(it.color) ? it.color : 'blue' }) });
      seen.add(it.id);
    } catch {
      /* item invalido no arquivo: ignora */
    }
  }
  return items;
}

/** Lembretes do calendario (reminders.json). Escrita atomica e em fila, como os outros stores. */
export function createRemindersStore({ file, logger }) {
  let queue = Promise.resolve();
  const enqueue = (fn) => {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  };

  async function load() {
    const { status, data } = await readJson(file);
    if (status === 'ok') {
      const items = normalize(data);
      if (items) return items;
    }
    if (status !== 'missing') {
      await backupCorrupt(file);
      logger?.warn(`reminders.json inválido; cópia salva em ${file}.bak`);
    }
    return [];
  }

  const sorted = (items) => [...items].sort((a, b) => a.date.localeCompare(b.date));
  const view = (items) => ({ items: sorted(items), palette: REMINDER_COLORS });

  return {
    list: () => enqueue(async () => view(await load())),

    add: (input) =>
      enqueue(async () => {
        const items = await load();
        if (items.length >= MAX_ITEMS) throw new ValidationError('Limite de lembretes atingido.');
        items.push({ id: randomUUID(), ...cleanReminder(input ?? {}) });
        await atomicWriteJson(file, { items });
        return view(items);
      }),

    update: (id, input) =>
      enqueue(async () => {
        const items = await load();
        const item = items.find((i) => i.id === id);
        if (!item) throw new NotFoundError('Lembrete não encontrado.');
        Object.assign(item, cleanReminder(input ?? {}, { partial: true }));
        await atomicWriteJson(file, { items });
        return view(items);
      }),

    remove: (id) =>
      enqueue(async () => {
        const items = await load();
        if (!items.some((i) => i.id === id)) throw new NotFoundError('Lembrete não encontrado.');
        const next = items.filter((i) => i.id !== id);
        await atomicWriteJson(file, { items: next });
        return view(next);
      }),
  };
}
