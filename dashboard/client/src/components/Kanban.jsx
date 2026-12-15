import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Popup from './Popup.jsx';

const NO_CLIENT = '__none__';

// Cor estavel por cliente/projeto: o mesmo nome sempre da a mesma cor.
function hueOf(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
const tagColor = (name) => (name ? `hsl(${hueOf(name.toLowerCase())} 75% 78%)` : '#e4e4ea');
const stripeColor = (name) => (name ? `hsl(${hueOf(name.toLowerCase())} 70% 45%)` : '#9a9aa6');

// Cor do titulo de cada coluna: as 4 originais tem cor fixa, as criadas ganham uma estavel pelo id.
const DEFAULT_COL = { todo: '#444444', doing: '#0a47a9', review: '#a86a00', done: '#1f8a3b', archive: '#6b6b78' };
const colColor = (col) => DEFAULT_COL[col.id] ?? `hsl(${hueOf(col.id)} 60% 32%)`;

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDue = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const DAY_MS = 24 * 60 * 60 * 1000;
const fmtDay = (iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
/** Dias que faltam para o card de Finalizado ir para Concluidos (minimo 1). */
const daysToArchive = (card, days) => Math.max(1, Math.ceil((Date.parse(card.columnSince) + days * DAY_MS - Date.now()) / DAY_MS));
const ARCHIVE_KEY = 'meuapp.archiveOpen';
const readArchiveOpen = () => { try { return localStorage.getItem(ARCHIVE_KEY) === '1'; } catch { return false; } };

function dueState(card) {
  if (!card.dueDate) return '';
  if (card.column === 'done' || card.column === 'archive') return 'done';
  const t = todayStr();
  if (card.dueDate < t) return 'late';
  if (card.dueDate === t) return 'today';
  return '';
}

// ---------- etiquetas ----------

function LabelPill({ label, palette, ...rest }) {
  const p = palette.find((x) => x.key === label.color);
  return (
    <span className="lpill" style={{ background: p?.hex ?? '#ccc', color: p?.ink ?? '#000' }} {...rest}>
      {label.name}
    </span>
  );
}

/** Escolha de cor: cada etiqueta tem a sua. Cores ja usadas por outra etiqueta aparecem marcadas. */
function Swatches({ palette, value, onPick, labels, ownerId }) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Cor da etiqueta">
      {palette.map((p) => {
        const other = labels.find((l) => l.color === p.key && l.id !== ownerId);
        return (
          <button
            key={p.key}
            type="button"
            role="radio"
            aria-checked={value === p.key}
            className={`swatch ${value === p.key ? 'is-on' : ''} ${other ? 'is-used' : ''}`}
            style={{ background: p.hex }}
            title={other ? `Já usada por "${other.name}"` : p.key}
            aria-label={other ? `${p.key} (já usada por ${other.name})` : p.key}
            onClick={() => onPick(p.key)}
          />
        );
      })}
    </div>
  );
}

/** Gerenciar etiquetas: renomear, trocar a cor, excluir e criar. Salva na hora. */
function LabelsManager({ labels, palette, onAdd, onUpdate, onRemove, onClose }) {
  const [confirmId, setConfirmId] = useState(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(null);
  const free = palette.find((p) => !labels.some((l) => l.color === p.key))?.key ?? palette[0]?.key;

  async function create() {
    const n = name.trim();
    if (!n) return;
    const made = await onAdd(n, color ?? free);
    if (made) {
      setName('');
      setColor(null);
    }
  }

  return (
    <Popup title="Etiquetas" onClose={onClose} width={560}>
      <div className="labels-manager">
        {labels.length === 0 && <p className="empty">Nenhuma etiqueta ainda. Crie a primeira abaixo.</p>}
        <ul className="lm-list">
          {labels.map((l) => (
            <li key={l.id}>
              <LabelPill label={l} palette={palette} />
              <input
                key={`${l.id}:${l.name}`}
                type="text"
                defaultValue={l.name}
                maxLength={30}
                aria-label={`Nome da etiqueta ${l.name}`}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== l.name) onUpdate(l.id, { name: v });
                  else e.target.value = l.name;
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              <Swatches palette={palette} value={l.color} labels={labels} ownerId={l.id} onPick={(c) => onUpdate(l.id, { color: c })} />
              <button
                type="button"
                className={`btn btn--sm ${confirmId === l.id ? 'btn--danger' : ''}`}
                onClick={() => (confirmId === l.id ? onRemove(l.id).then(() => setConfirmId(null)) : setConfirmId(l.id))}
              >
                {confirmId === l.id ? 'Confirmar' : 'Excluir'}
              </button>
            </li>
          ))}
        </ul>
        <div className="lm-new">
          <span className="group-label">Nova etiqueta</span>
          <div className="lm-new-row">
            <input
              type="text"
              value={name}
              maxLength={30}
              placeholder="Ex.: Urgente, Bug, Cliente VIP…"
              aria-label="Nome da nova etiqueta"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && create()}
            />
            <button type="button" className="btn btn--primary btn--sm" onClick={create} disabled={!name.trim()}>Criar</button>
          </div>
          <Swatches palette={palette} value={color ?? free} labels={labels} onPick={setColor} />
        </div>
        <div className="row end"><button type="button" className="btn" onClick={onClose}>Fechar</button></div>
      </div>
    </Popup>
  );
}

// ---------- coluna ----------

function ColumnForm({ column, index, total, cardCount, fallbackTitle, onSave, onMove, onDelete, onClose }) {
  const editing = Boolean(column);
  const [title, setTitle] = useState(column?.title ?? '');
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    const ok = await onSave(title);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <Popup title={editing ? 'Editar coluna' : 'Nova coluna'} onClose={onClose} width={440}>
      <form className="card-form" onSubmit={submit}>
        <label className="field">
          <span>Nome da coluna *</span>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} autoFocus required placeholder="Ex.: Aguardando cliente" />
        </label>
        {editing && (
          <div className="col-order">
            <span className="group-label">Posição</span>
            <div className="row">
              <button type="button" className="btn btn--sm" disabled={index <= 0} onClick={() => onMove(index - 1)}>◀ Para a esquerda</button>
              <button type="button" className="btn btn--sm" disabled={index >= total - 1} onClick={() => onMove(index + 1)}>Para a direita ▶</button>
            </div>
          </div>
        )}
        <div className="row end card-form-actions">
          {editing && total > 1 && (
            <button type="button" className="btn btn--danger" style={{ marginRight: 'auto' }} onClick={() => (confirm ? onDelete().then((ok) => ok && onClose()) : setConfirm(true))}>
              {confirm ? (cardCount > 0 ? `Confirmar (${cardCount} card${cardCount > 1 ? 's' : ''} vão para "${fallbackTitle}")` : 'Confirmar exclusão') : 'Excluir coluna'}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn--primary" disabled={!title.trim() || saving}>{saving ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </form>
    </Popup>
  );
}

// ---------- card ----------

/** Formulario de criar/editar card (reaproveita o Popup retro). */
function CardForm({ card, columns, defaultColumn, clients, labels, palette, onCreateLabel, onSave, onDelete, onClose }) {
  const editing = Boolean(card);
  const [form, setForm] = useState({
    title: card?.title ?? '',
    client: card?.client ?? '',
    dueDate: card?.dueDate ?? '',
    description: card?.description ?? '',
    column: card?.column ?? defaultColumn,
    labels: card?.labels ?? [],
  });
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const valid = form.title.trim().length > 0;
  const freeColor = palette.find((p) => !labels.some((l) => l.color === p.key))?.key ?? palette[0]?.key;

  const toggleLabel = (id) =>
    setForm((f) => ({ ...f, labels: f.labels.includes(id) ? f.labels.filter((x) => x !== id) : [...f.labels, id] }));

  async function createLabel() {
    const n = newName.trim();
    if (!n) return;
    const made = await onCreateLabel(n, newColor ?? freeColor);
    if (made) {
      setForm((f) => ({ ...f, labels: [...f.labels, made.id] }));
      setNewName('');
      setNewColor(null);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const ok = await onSave(form);
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <Popup title={editing ? 'Editar card' : 'Novo card'} onClose={onClose} width={560}>
      <form className="card-form" onSubmit={submit}>
        <label className="field">
          <span>Título *</span>
          <input type="text" value={form.title} onChange={set('title')} maxLength={120} autoFocus required placeholder="O que precisa ser feito?" />
        </label>

        <div className="field">
          <span>Etiquetas</span>
          <div className="label-picker">
            {labels.map((l) => (
              <button key={l.id} type="button" aria-pressed={form.labels.includes(l.id)} className={`lpill lpill--btn ${form.labels.includes(l.id) ? 'is-on' : ''}`} style={{ background: palette.find((p) => p.key === l.color)?.hex, color: palette.find((p) => p.key === l.color)?.ink }} onClick={() => toggleLabel(l.id)}>
                {form.labels.includes(l.id) && <span aria-hidden="true">✓ </span>}{l.name}
              </button>
            ))}
            {labels.length === 0 && <small className="label-hint">Nenhuma etiqueta ainda. Crie a primeira:</small>}
          </div>
          <div className="label-new">
            <input
              type="text"
              value={newName}
              maxLength={30}
              placeholder="Nova etiqueta…"
              aria-label="Nome da nova etiqueta"
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  createLabel();
                }
              }}
            />
            <Swatches palette={palette} value={newColor ?? freeColor} labels={labels} onPick={setNewColor} />
            <button type="button" className="btn btn--sm" onClick={createLabel} disabled={!newName.trim()}>+ Criar</button>
          </div>
        </div>

        <div className="card-form-row">
          <label className="field">
            <span>Cliente ou projeto</span>
            <input type="text" list="kanban-clients" value={form.client} onChange={set('client')} maxLength={60} placeholder="Ex.: Acme, Site novo…" />
            <datalist id="kanban-clients">
              {clients.map((c) => <option key={c} value={c} />)}
            </datalist>
          </label>
          <label className="field">
            <span>Prazo</span>
            <input type="date" value={form.dueDate} onChange={set('dueDate')} />
          </label>
        </div>
        <label className="field">
          <span>Coluna</span>
          <select value={form.column} onChange={set('column')}>
            {columns.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Descrição</span>
          <textarea value={form.description} onChange={set('description')} maxLength={2000} rows={4} placeholder="Detalhes, links, observações…" />
        </label>
        <div className="row end card-form-actions">
          {editing && (
            <button
              type="button"
              className="btn btn--danger"
              style={{ marginRight: 'auto' }}
              onClick={() => (confirmDelete ? onDelete().then((ok) => ok && onClose()) : setConfirmDelete(true))}
            >
              {confirmDelete ? 'Confirmar exclusão' : 'Excluir'}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn--primary" disabled={!valid || saving}>{saving ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </form>
    </Popup>
  );
}

/**
 * O <li> e comum (nao motion) porque, em componentes motion, onDragStart/onDragEnd sao do gesto
 * de arrastar do framer-motion, nao os eventos nativos do HTML5. A animacao fica no <div> de dentro.
 */
function Card({ card, columns, archiveDays, cardLabels, palette, dragging, onDragStart, onDragEnd, onEdit, onMove }) {
  const idx = columns.findIndex((c) => c.id === card.column);
  const due = dueState(card);
  return (
    <li data-card draggable onDragStart={(e) => onDragStart(e, card)} onDragEnd={onDragEnd} className={`kcard-wrap ${dragging ? 'is-dragging' : ''}`}>
      <motion.div
        layout="position"
        className="kcard"
        style={{ borderLeftColor: stripeColor(card.client) }}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.9 }}
        transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      >
        {cardLabels.length > 0 && (
          <div className="kcard-labels">
            {cardLabels.map((l) => <LabelPill key={l.id} label={l} palette={palette} title={l.name} />)}
          </div>
        )}
        <button type="button" className="kcard-title" onClick={() => onEdit(card)} title="Editar">{card.title}</button>
        {(card.client || card.dueDate) && (
          <div className="kcard-tags">
            {card.client && <span className="ktag" style={{ background: tagColor(card.client) }} title="Cliente ou projeto">{card.client}</span>}
            {card.dueDate && <span className={`kdue is-${due}`} title="Prazo">📅 {fmtDue(card.dueDate)}{due === 'late' ? ' · atrasado' : due === 'today' ? ' · hoje' : ''}</span>}
          </div>
        )}
        {card.description && <p className="kcard-desc">{card.description}</p>}
        {card.column === 'archive' && card.columnSince && <p className="kcard-note">Arquivado em {fmtDay(card.columnSince)}</p>}
        {card.column === 'done' && card.columnSince && archiveDays > 0 && (() => { const n = daysToArchive(card, archiveDays); return <p className="kcard-note">Arquiva em {n} {n === 1 ? 'dia' : 'dias'}</p>; })()}
        <div className="kcard-actions">
          <button type="button" className="kbtn" aria-label="Mover para a coluna anterior" title="Mover para a esquerda" disabled={idx <= 0} onClick={() => onMove(card, columns[idx - 1].id)}>◀</button>
          <button type="button" className="kbtn" aria-label="Mover para a próxima coluna" title="Mover para a direita" disabled={idx >= columns.length - 1} onClick={() => onMove(card, columns[idx + 1].id)}>▶</button>
          <button type="button" className="kbtn kbtn--edit" aria-label={`Editar ${card.title}`} title="Editar" onClick={() => onEdit(card)}>✎</button>
        </div>
      </motion.div>
    </li>
  );
}

/**
 * Quadro Kanban de projetos e clientes: colunas criadas por voce, etiquetas coloridas, cliente/projeto,
 * prazo e arrastar e soltar (HTML5) com linha de destino. Botoes ◀ ▶ fazem o mesmo para teclado e toque.
 */
export default function Kanban({ board }) {
  const { columns, archive, archiveAfterDays, cards, labels, palette, loaded, error } = board;
  const allCols = useMemo(() => (archive ? [...columns, archive] : columns), [columns, archive]);
  const [archiveOpen, setArchiveOpen] = useState(readArchiveOpen);
  const toggleArchive = () => setArchiveOpen((v) => { const n = !v; try { localStorage.setItem(ARCHIVE_KEY, n ? '1' : '0'); } catch { /* sem storage */ } return n; });
  const [filter, setFilter] = useState(null); // cliente: null = todos
  const [labelFilter, setLabelFilter] = useState(null); // id da etiqueta
  const [editor, setEditor] = useState(null); // { card } | { column }
  const [colEditor, setColEditor] = useState(null); // { id } | {} (nova)
  const [showLabels, setShowLabels] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [over, setOver] = useState(null); // { column, index }
  const bodies = useRef({});

  const labelsById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const clients = useMemo(() => [...new Set(cards.map((c) => c.client).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [cards]);
  const hasNoClient = cards.some((c) => !c.client);
  // Se a etiqueta do filtro foi excluida, o filtro deixa de valer.
  const activeLabelFilter = labelFilter && labelsById.has(labelFilter) ? labelFilter : null;
  const filtering = filter !== null || activeLabelFilter !== null;
  const visible = (c) =>
    (filter === null || (filter === NO_CLIENT ? !c.client : c.client === filter)) && (activeLabelFilter === null || c.labels?.includes(activeLabelFilter));

  // --- arrastar e soltar ---
  function onDragStart(e, card) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.id);
    setDragId(card.id);
  }
  const endDrag = () => {
    setDragId(null);
    setOver(null);
  };

  function indexFromPointer(columnId, clientY) {
    const els = [...(bodies.current[columnId]?.querySelectorAll('[data-card]:not(.is-dragging)') ?? [])];
    let index = els.length;
    for (let i = 0; i < els.length; i += 1) {
      const r = els[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) {
        index = i;
        break;
      }
    }
    return index;
  }

  function onDragOver(e, columnId) {
    if (!dragId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const index = indexFromPointer(columnId, e.clientY);
    setOver((o) => (o?.column === columnId && o.index === index ? o : { column: columnId, index }));
  }

  function onDrop(e, columnId) {
    e.preventDefault();
    const id = dragId || e.dataTransfer.getData('text/plain');
    const index = indexFromPointer(columnId, e.clientY);
    endDrag();
    if (!id) return;
    // Concluidos e mostrado do mais recente para o mais antigo: a posicao do soltar nao vale ali.
    if (columnId === 'archive') board.move(id, columnId, undefined);
    else board.move(id, columnId, filtering ? indexAmongAll(columnId, index, id) : index);
  }

  // Com filtro ativo, "index" conta so os cards visiveis; converte para a posicao real na coluna.
  function indexAmongAll(columnId, visibleIndex, id) {
    const col = cards.filter((c) => c.column === columnId && c.id !== id);
    const shown = col.filter(visible);
    if (visibleIndex >= shown.length) return col.length;
    return col.indexOf(shown[visibleIndex]);
  }

  async function save(form) {
    if (editor?.card) {
      const { column, ...fields } = form;
      const ok = await board.update(editor.card.id, fields);
      if (ok && column !== editor.card.column) await board.move(editor.card.id, column, undefined);
      return ok;
    }
    return board.add(form);
  }

  const editedColumn = colEditor?.id ? columns.find((c) => c.id === colEditor.id) : null;
  const editedIndex = editedColumn ? columns.indexOf(editedColumn) : -1;
  const fallbackTitle = editedColumn ? (columns.find((c) => c.id !== editedColumn.id)?.title ?? '') : '';

  return (
    <div className="kanban">
      <div className="kanban-bar">
        <div className="kfilters" role="group" aria-label="Filtrar por cliente ou projeto">
          <button type="button" className={`kchip ${filter === null ? 'is-active' : ''}`} onClick={() => setFilter(null)}>Todos <b>{cards.length}</b></button>
          {clients.map((c) => (
            <button key={c} type="button" className={`kchip ${filter === c ? 'is-active' : ''}`} style={{ '--chip': tagColor(c) }} onClick={() => setFilter(filter === c ? null : c)}>
              <i aria-hidden="true" /> {c} <b>{cards.filter((x) => x.client === c).length}</b>
            </button>
          ))}
          {hasNoClient && clients.length > 0 && (
            <button type="button" className={`kchip ${filter === NO_CLIENT ? 'is-active' : ''}`} onClick={() => setFilter(filter === NO_CLIENT ? null : NO_CLIENT)}>Sem cliente</button>
          )}
        </div>
        <div className="kactions">
          <button type="button" className="btn btn--sm" onClick={() => setShowLabels(true)}>🏷 Etiquetas</button>
          <button type="button" className="btn btn--sm" onClick={() => setColEditor({})}>+ Coluna</button>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => setEditor({ column: columns[0]?.id })} disabled={columns.length === 0}>+ Novo card</button>
        </div>
      </div>

      {labels.length > 0 && (
        <div className="klabel-filters" role="group" aria-label="Filtrar por etiqueta">
          <span className="group-label">Etiquetas</span>
          {labels.map((l) => (
            <button key={l.id} type="button" aria-pressed={activeLabelFilter === l.id} className={`lpill lpill--btn ${activeLabelFilter === l.id ? 'is-on' : ''}`} style={{ background: palette.find((p) => p.key === l.color)?.hex, color: palette.find((p) => p.key === l.color)?.ink }} onClick={() => setLabelFilter(activeLabelFilter === l.id ? null : l.id)}>
              {l.name} <b>{cards.filter((c) => c.labels?.includes(l.id)).length}</b>
            </button>
          ))}
        </div>
      )}

      {error && (
        <p className="banner-error" role="alert">
          {error} <button type="button" className="link-btn" onClick={board.reload}>Tentar de novo</button>
        </p>
      )}
      {!loaded && !error && <div className="state"><p className="state-title">Carregando o quadro…</p></div>}

      {loaded && (
        <div className="kcols">
          {allCols.map((col) => {
            const isArchive = col.id === 'archive';
            const collapsed = isArchive && !archiveOpen;
            let colCards = cards.filter((c) => c.column === col.id);
            if (isArchive) colCards = [...colCards].sort((a, b) => Date.parse(b.columnSince) - Date.parse(a.columnSince));
            const shown = colCards.filter(visible);
            return (
              <section key={col.id} className={`kcol ${isArchive ? 'kcol--archive' : ''} ${collapsed ? 'is-collapsed' : ''} ${over?.column === col.id ? 'is-over' : ''}`} style={{ '--col': colColor(col) }} aria-label={col.title} onDragOver={(e) => onDragOver(e, col.id)} onDrop={(e) => onDrop(e, col.id)} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(null)}>
                <header className="kcol-head">
                  {isArchive ? (
                    <button type="button" className="kcol-toggle" aria-expanded={archiveOpen} title={archiveOpen ? 'Recolher Conclu\u00eddos' : 'Abrir Conclu\u00eddos'} onClick={toggleArchive}>
                      <span aria-hidden="true">{archiveOpen ? '\u25BE' : '\u25B8'}</span> {col.title}
                    </button>
                  ) : (
                    <h3 title={col.title}>{col.title}</h3>
                  )}
                  <span className="kcount">{filtering ? `${shown.length}/${colCards.length}` : colCards.length}</span>
                  {!isArchive && <button type="button" className="kbtn" aria-label={`Editar a coluna ${col.title}`} title="Editar coluna" onClick={() => setColEditor({ id: col.id })}>✎</button>}
                  {!isArchive && <button type="button" className="kbtn" aria-label={`Novo card em ${col.title}`} title="Adicionar card" onClick={() => setEditor({ column: col.id })}>+</button>}
                </header>
                {collapsed && <p className="kcol-hint">{colCards.length === 0 ? 'Nenhum card arquivado' : 'Clique para ver os cards'}</p>}
                {!collapsed && <ul className="kcol-body" ref={(el) => { bodies.current[col.id] = el; }}>
                  <AnimatePresence initial={false}>
                    {(() => {
                      // A linha de destino entra antes do k-esimo card que NAO esta sendo arrastado.
                      const target = over?.column === col.id ? over.index : -1;
                      let k = 0;
                      const nodes = [];
                      for (const card of shown) {
                        if (card.id !== dragId) {
                          if (k === target) nodes.push(<li key="drop-line" className="kdrop" aria-hidden="true" />);
                          k += 1;
                        }
                        nodes.push(
                          <Card
                            key={card.id}
                            card={card}
                            columns={allCols}
                            archiveDays={archiveAfterDays}
                            palette={palette}
                            cardLabels={(card.labels ?? []).map((id) => labelsById.get(id)).filter(Boolean)}
                            dragging={dragId === card.id}
                            onDragStart={onDragStart}
                            onDragEnd={endDrag}
                            onEdit={(c) => setEditor({ card: c })}
                            onMove={(c, to) => board.move(c.id, to, undefined)}
                          />,
                        );
                      }
                      if (target >= 0 && target >= k) nodes.push(<li key="drop-line" className="kdrop" aria-hidden="true" />);
                      return nodes;
                    })()}
                  </AnimatePresence>
                  {shown.length === 0 && over?.column !== col.id && (
                    <li className="kempty">{filtering ? 'Nenhum card neste filtro' : isArchive ? `Cards ficam aqui ${archiveAfterDays} dias depois de Finalizado` : 'Arraste um card para cá ou use +'}</li>
                  )}
                </ul>}
              </section>
            );
          })}
          <button type="button" className="kcol-add" onClick={() => setColEditor({})} aria-label="Adicionar coluna">+ Nova coluna</button>
        </div>
      )}

      <AnimatePresence>
        {editor && (
          <CardForm
            key={editor.card?.id ?? 'novo'}
            card={editor.card}
            columns={allCols}
            defaultColumn={editor.column ?? columns[0]?.id}
            clients={clients}
            labels={labels}
            palette={palette}
            onCreateLabel={board.addLabel}
            onSave={save}
            onDelete={() => board.remove(editor.card.id)}
            onClose={() => setEditor(null)}
          />
        )}
        {colEditor && (colEditor.id ? editedColumn : true) && (
          <ColumnForm
            key={colEditor.id ?? 'nova-coluna'}
            column={editedColumn}
            index={editedIndex}
            total={columns.length}
            cardCount={editedColumn ? cards.filter((c) => c.column === editedColumn.id).length : 0}
            fallbackTitle={fallbackTitle}
            onSave={(title) => (editedColumn ? board.renameColumn(editedColumn.id, title) : board.addColumn(title))}
            onMove={(to) => board.moveColumn(editedColumn.id, to)}
            onDelete={() => board.removeColumn(editedColumn.id)}
            onClose={() => setColEditor(null)}
          />
        )}
        {showLabels && (
          <LabelsManager key="labels" labels={labels} palette={palette} onAdd={board.addLabel} onUpdate={board.updateLabel} onRemove={board.removeLabel} onClose={() => setShowLabels(false)} />
        )}
      </AnimatePresence>
    </div>
  );
}
