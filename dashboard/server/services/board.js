import { randomUUID } from 'node:crypto';
import { atomicWriteJson, backupCorrupt, readJson } from '../lib/fsutil.js';
import { NotFoundError, ValidationError } from './tasks.js';

/** Colunas iniciais. O usuario pode criar, renomear, reordenar e excluir (ids dessas 4 sao fixos). */
export const DEFAULT_COLUMNS = [
  { id: 'todo', title: 'Tarefas' },
  { id: 'doing', title: 'Em execução' },
  { id: 'review', title: 'Fila para finalização' },
  { id: 'done', title: 'Finalizado' },
];
export const COLUMNS = DEFAULT_COLUMNS;

/**
 * Concluidos: arquivo dos cards ja feitos. Coluna fixa (nao pode ser renomeada, movida nem excluida).
 * Cards que ficam ARCHIVE_AFTER_DAYS dias em "Finalizado" (id "done") vao para ca sozinhos.
 */
export const ARCHIVE = { id: 'archive', title: 'Concluídos' };
export const DONE_ID = 'done';
export const DEFAULT_ARCHIVE_AFTER_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Cores das etiquetas (cada etiqueta usa uma; novas pegam a primeira ainda livre). */
export const PALETTE = [
  { key: 'green', hex: '#61BD4F', ink: '#000000' },
  { key: 'yellow', hex: '#F2D600', ink: '#000000' },
  { key: 'orange', hex: '#FF9F1A', ink: '#000000' },
  { key: 'red', hex: '#EB5A46', ink: '#000000' },
  { key: 'purple', hex: '#C377E0', ink: '#000000' },
  { key: 'blue', hex: '#0079BF', ink: '#FFFFFF' },
  { key: 'sky', hex: '#00C2E0', ink: '#000000' },
  { key: 'lime', hex: '#51E898', ink: '#000000' },
  { key: 'pink', hex: '#FF78CB', ink: '#000000' },
  { key: 'gray', hex: '#B3BAC5', ink: '#000000' },
];
const COLOR_KEYS = new Set(PALETTE.map((p) => p.key));

const MAX_CARDS = 2000;
const MAX_COLUMNS = 12;
const MAX_LABELS = 30;
const MAX_CARD_LABELS = 8;

const clip = (v, n) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, n) : '');
const oneLine = (v, n) => clip(v, n).replace(/\s+/g, ' ');

function validDate(v) {
  if (v === '' || v == null) return '';
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ValidationError('Prazo inválido. Use o formato AAAA-MM-DD.');
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new ValidationError('Prazo inválido.');
  return v;
}

/** Valida os campos editaveis de um card. `partial` permite atualizar so alguns campos. */
export function cleanFields(input, { partial = false } = {}) {
  const out = {};
  if (!partial || 'title' in input) {
    const title = oneLine(input?.title, 120);
    if (!title) throw new ValidationError('O card precisa de um título.');
    out.title = title;
  }
  if (!partial || 'description' in input) out.description = clip(input?.description, 2000);
  if (!partial || 'client' in input) out.client = oneLine(input?.client, 60);
  if (!partial || 'dueDate' in input) out.dueDate = validDate(input?.dueDate);
  if (!partial || 'labels' in input) out.labels = Array.isArray(input?.labels) ? input.labels.filter((x) => typeof x === 'string').slice(0, 40) : [];
  return out;
}

const cleanTitle = (v, what) => {
  const t = oneLine(v, 40);
  if (!t) throw new ValidationError(`${what} precisa de um nome.`);
  return t;
};
const cleanName = (v) => {
  const t = oneLine(v, 30);
  if (!t) throw new ValidationError('A etiqueta precisa de um nome.');
  return t;
};
const cleanColor = (v) => {
  if (!COLOR_KEYS.has(v)) throw new ValidationError('Cor de etiqueta inválida.');
  return v;
};

const emptyBoard = () => ({ columns: DEFAULT_COLUMNS.map((c) => ({ ...c })), labels: [], cards: [] });

/** Mantem so ids de etiquetas que existem, sem repetir, no maximo MAX_CARD_LABELS. */
function resolveLabels(board, ids) {
  const known = new Set(board.labels.map((l) => l.id));
  return [...new Set(ids)].filter((id) => known.has(id)).slice(0, MAX_CARD_LABELS);
}

const isoOrNull = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

/** Le o arquivo (inclusive o formato antigo, so com cards) e devolve um quadro consistente. */
function normalize(raw) {
  if (!Array.isArray(raw?.cards)) return null;

  let columns = [];
  if (Array.isArray(raw.columns)) {
    const seen = new Set();
    for (const c of raw.columns) {
      if (!c || typeof c.id !== 'string' || c.id === ARCHIVE.id || seen.has(c.id)) continue;
      const title = oneLine(c.title, 40);
      if (!title) continue;
      seen.add(c.id);
      columns.push({ id: c.id, title });
    }
  }
  if (columns.length === 0) columns = DEFAULT_COLUMNS.map((c) => ({ ...c }));
  const columnIds = new Set([...columns.map((c) => c.id), ARCHIVE.id]);

  const labels = [];
  if (Array.isArray(raw.labels)) {
    const seen = new Set();
    for (const l of raw.labels) {
      if (!l || typeof l.id !== 'string' || seen.has(l.id) || !COLOR_KEYS.has(l.color)) continue;
      const name = oneLine(l.name, 30);
      if (!name) continue;
      seen.add(l.id);
      labels.push({ id: l.id, name, color: l.color });
    }
  }
  const board = { columns, labels, cards: [] };

  for (const c of raw.cards) {
    if (!c || typeof c.id !== 'string' || typeof c.title !== 'string') continue;
    let dueDate = '';
    try {
      dueDate = validDate(c.dueDate);
    } catch {
      /* prazo invalido no arquivo: ignora o prazo */
    }
    const createdAt = isoOrNull(c.createdAt) ?? new Date(0).toISOString();
    const updatedAt = isoOrNull(c.updatedAt) ?? createdAt;
    board.cards.push({
      id: c.id,
      title: oneLine(c.title, 120),
      description: clip(c.description, 2000),
      client: oneLine(c.client, 60),
      dueDate,
      labels: resolveLabels(board, Array.isArray(c.labels) ? c.labels.filter((x) => typeof x === 'string') : []),
      // Card numa coluna que nao existe mais vai para a primeira, em vez de sumir.
      column: columnIds.has(c.column) ? c.column : columns[0].id,
      createdAt,
      updatedAt,
      // Quando entrou na coluna atual (base dos 5 dias em "Finalizado"). Cards antigos usam a ultima edicao.
      columnSince: isoOrNull(c.columnSince) ?? updatedAt,
    });
  }
  return board;
}

/**
 * Arquiva os cards de "Finalizado" que estao la ha `days` dias ou mais. Devolve quantos foram.
 * Idempotente: depois de arquivado o card ja nao esta mais em "Finalizado".
 */
export function sweepArchive(board, nowMs, days = DEFAULT_ARCHIVE_AFTER_DAYS) {
  if (!board.columns.some((c) => c.id === DONE_ID) || !(days > 0)) return 0;
  const stamp = new Date(nowMs).toISOString();
  let moved = 0;
  for (const card of board.cards) {
    if (card.column !== DONE_ID) continue;
    if (nowMs - Date.parse(card.columnSince) < days * DAY_MS) continue;
    card.column = ARCHIVE.id;
    card.columnSince = stamp;
    moved += 1;
  }
  return moved;
}

/**
 * Quadro Kanban (board.json): colunas, etiquetas e cards. A ordem dos cards dentro de cada coluna
 * e a ordem do array `cards`. Escrita atomica e em fila, como as tarefas e as candidaturas.
 * A coluna "Concluidos" (arquivo) existe sempre, alem das colunas do usuario.
 */
export function createBoardStore({ file, now = () => new Date(), logger, archiveAfterDays = DEFAULT_ARCHIVE_AFTER_DAYS }) {
  let queue = Promise.resolve();
  const enqueue = (fn) => {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  };

  async function load() {
    const { status, data } = await readJson(file);
    if (status === 'ok') {
      const board = normalize(data);
      if (board) return board;
    }
    if (status !== 'missing') {
      await backupCorrupt(file);
      logger?.warn(`board.json inválido; cópia salva em ${file}.bak`);
    }
    return emptyBoard();
  }

  const view = (b) => ({ columns: b.columns, archive: ARCHIVE, archiveAfterDays, labels: b.labels, palette: PALETTE, cards: b.cards });
  const findCard = (b, id) => {
    const card = b.cards.find((c) => c.id === id);
    if (!card) throw new NotFoundError('Card não encontrado.');
    return card;
  };
  const findColumn = (b, id) => {
    const col = b.columns.find((c) => c.id === id);
    if (!col) throw new NotFoundError('Coluna não encontrada.');
    return col;
  };
  const findLabel = (b, id) => {
    const l = b.labels.find((x) => x.id === id);
    if (!l) throw new NotFoundError('Etiqueta não encontrada.');
    return l;
  };
  // Destino valido de um card: coluna do usuario ou o arquivo.
  const needColumn = (b, id) => {
    if (id !== ARCHIVE.id && !b.columns.some((c) => c.id === id)) throw new ValidationError('Coluna inválida.');
  };

  /** Executa `mutate` sobre o quadro e salva se houve mudanca (ou se o arquivamento automatico agiu). */
  function transact(mutate) {
    return enqueue(async () => {
      const board = await load();
      const archived = sweepArchive(board, now().getTime(), archiveAfterDays);
      if (archived) logger?.info(`${archived} card(s) de "Finalizado" arquivado(s) em Concluídos.`);
      const changed = (mutate ? mutate(board) !== false : false) || archived > 0;
      if (changed) await atomicWriteJson(file, board);
      return view(board);
    });
  }

  return {
    get: () => transact(null),

    /** Aplica o arquivamento automatico e diz quantos cards foram arquivados (usado na virada do dia). */
    sweep: () =>
      enqueue(async () => {
        const board = await load();
        const archived = sweepArchive(board, now().getTime(), archiveAfterDays);
        if (archived) await atomicWriteJson(file, board);
        return archived;
      }),

    // ---------- cards ----------
    add: (input, columnId = 'todo') =>
      transact((board) => {
        // Sem coluna informada, vai para a primeira do quadro.
        const target = columnId === 'todo' && !board.columns.some((c) => c.id === 'todo') ? board.columns[0].id : columnId;
        needColumn(board, target);
        if (board.cards.length >= MAX_CARDS) throw new ValidationError('Limite de cards atingido.');
        const ts = now().toISOString();
        const fields = cleanFields(input);
        board.cards.push({ id: randomUUID(), ...fields, labels: resolveLabels(board, fields.labels), column: target, createdAt: ts, updatedAt: ts, columnSince: ts });
      }),

    update: (id, input) =>
      transact((board) => {
        const card = findCard(board, id);
        const fields = cleanFields(input ?? {}, { partial: true });
        if ('labels' in fields) fields.labels = resolveLabels(board, fields.labels);
        Object.assign(card, fields, { updatedAt: now().toISOString() });
      }),

    remove: (id) =>
      transact((board) => {
        findCard(board, id);
        board.cards = board.cards.filter((c) => c.id !== id);
      }),

    /** Move para `columnId` (ou para Concluidos) na posicao `index` dentro daquela coluna (0 = topo). */
    move: (id, columnId, index) =>
      transact((board) => {
        needColumn(board, columnId);
        const card = findCard(board, id);
        const target = board.cards.filter((c) => c.column === columnId && c.id !== id);
        const pos = Math.max(0, Math.min(Number.isInteger(index) ? index : target.length, target.length));
        const before = board.cards.indexOf(card);
        board.cards.splice(before, 1);
        // Posicao global: logo antes do card que hoje esta em `pos` na coluna de destino; senao, apos o ultimo dela.
        let at;
        if (pos < target.length) at = board.cards.indexOf(target[pos]);
        else if (target.length) at = board.cards.indexOf(target[target.length - 1]) + 1;
        else at = board.cards.length;
        const moved = card.column !== columnId;
        card.column = columnId;
        if (moved) {
          const ts = now().toISOString();
          card.updatedAt = ts;
          card.columnSince = ts; // recomeca a contagem dos dias na nova coluna
        }
        board.cards.splice(at, 0, card);
      }),

    // ---------- colunas ----------
    addColumn: (title) =>
      transact((board) => {
        if (board.columns.length >= MAX_COLUMNS) throw new ValidationError(`Limite de ${MAX_COLUMNS} colunas atingido.`);
        board.columns.push({ id: randomUUID(), title: cleanTitle(title, 'A coluna') });
      }),

    renameColumn: (id, title) =>
      transact((board) => {
        findColumn(board, id).title = cleanTitle(title, 'A coluna');
      }),

    /** Reordena colunas: `index` e a nova posicao (0 = primeira). */
    moveColumn: (id, index) =>
      transact((board) => {
        const col = findColumn(board, id);
        const from = board.columns.indexOf(col);
        const to = Math.max(0, Math.min(Number.isInteger(index) ? index : board.columns.length - 1, board.columns.length - 1));
        if (from === to) return false;
        board.columns.splice(from, 1);
        board.columns.splice(to, 0, col);
      }),

    /** Exclui a coluna. Os cards dela vao para o fim da primeira coluna que sobrar. */
    removeColumn: (id) =>
      transact((board) => {
        findColumn(board, id);
        if (board.columns.length <= 1) throw new ValidationError('O quadro precisa de pelo menos uma coluna.');
        board.columns = board.columns.filter((c) => c.id !== id);
        const fallback = board.columns[0].id;
        const ts = now().toISOString();
        const orphans = board.cards.filter((c) => c.column === id);
        board.cards = [...board.cards.filter((c) => c.column !== id), ...orphans.map((c) => ({ ...c, column: fallback, updatedAt: ts, columnSince: ts }))];
      }),

    // ---------- etiquetas ----------
    /** Cor omitida = primeira da paleta que nenhuma etiqueta usa (cada uma ganha uma cor diferente). */
    addLabel: ({ name, color } = {}) =>
      transact((board) => {
        if (board.labels.length >= MAX_LABELS) throw new ValidationError(`Limite de ${MAX_LABELS} etiquetas atingido.`);
        const used = new Set(board.labels.map((l) => l.color));
        const free = PALETTE.find((p) => !used.has(p.key))?.key ?? PALETTE[0].key;
        board.labels.push({ id: randomUUID(), name: cleanName(name), color: color == null ? free : cleanColor(color) });
      }),

    updateLabel: (id, { name, color } = {}) =>
      transact((board) => {
        const label = findLabel(board, id);
        if (name !== undefined) label.name = cleanName(name);
        if (color !== undefined) label.color = cleanColor(color);
      }),

    /** Exclui a etiqueta e tira ela de todos os cards. */
    removeLabel: (id) =>
      transact((board) => {
        findLabel(board, id);
        board.labels = board.labels.filter((l) => l.id !== id);
        for (const c of board.cards) c.labels = c.labels.filter((x) => x !== id);
      }),
  };
}
