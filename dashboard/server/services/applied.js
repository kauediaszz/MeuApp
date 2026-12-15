import { atomicWriteJson, backupCorrupt, readJson } from '../lib/fsutil.js';
import { ValidationError } from './tasks.js';

const MAX_ITEMS = 1000;
const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

function safeUrl(v) {
  try {
    const u = new URL(String(v ?? '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Valida e limpa a vaga recebida do frontend. */
export function cleanJob(job) {
  const url = safeUrl(job?.url);
  const title = clip(job?.title, 200);
  if (!url) throw new ValidationError('Link da vaga inválido.');
  if (!title) throw new ValidationError('A vaga precisa de um título.');
  return { url, title, company: clip(job?.company, 100), location: clip(job?.location, 120), mode: clip(job?.mode, 30) };
}

function normalizeItems(raw) {
  if (!Array.isArray(raw?.items)) return null;
  const items = [];
  for (const it of raw.items) {
    const url = safeUrl(it?.url);
    if (!url || typeof it.title !== 'string') continue;
    const at = Date.parse(it.appliedAt);
    items.push({
      url,
      title: clip(it.title, 200),
      company: clip(it.company, 100),
      location: clip(it.location, 120),
      mode: clip(it.mode, 30),
      appliedAt: Number.isNaN(at) ? new Date(0).toISOString() : new Date(at).toISOString(),
    });
  }
  return items;
}

/**
 * Candidaturas marcadas (applied.json). Guarda uma copia da vaga: o historico
 * continua valendo mesmo depois que a vaga some das fontes. Escrita atomica e em fila.
 */
export function createAppliedStore({ file, now = () => new Date(), logger }) {
  let queue = Promise.resolve();
  const enqueue = (fn) => {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  };

  async function load() {
    const { status, data } = await readJson(file);
    if (status === 'ok') {
      const items = normalizeItems(data);
      if (items) return items;
    }
    if (status !== 'missing') {
      await backupCorrupt(file);
      logger?.warn(`applied.json inválido; cópia salva em ${file}.bak`);
    }
    return [];
  }

  const sorted = (items) => [...items].sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));

  return {
    list: () => enqueue(async () => sorted(await load())),

    /** Marca como candidatado. Repetir nao muda a data original. */
    add: (job) =>
      enqueue(async () => {
        const clean = cleanJob(job);
        const items = await load();
        if (!items.some((i) => i.url === clean.url)) {
          items.push({ ...clean, appliedAt: now().toISOString() });
          await atomicWriteJson(file, { items: sorted(items).slice(0, MAX_ITEMS) });
        }
        return sorted(items).slice(0, MAX_ITEMS);
      }),

    remove: (url) =>
      enqueue(async () => {
        const target = safeUrl(url);
        if (!target) throw new ValidationError('Link da vaga inválido.');
        const items = await load();
        const next = items.filter((i) => i.url !== target);
        if (next.length !== items.length) await atomicWriteJson(file, { items: next });
        return sorted(next);
      }),
  };
}
