import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';

const list = { hidden: {}, show: { transition: { staggerChildren: 0.05 } } };
const card = {
  hidden: { opacity: 0, x: -16 },
  show: { opacity: 1, x: 0, transition: { type: 'spring', stiffness: 320, damping: 24 } },
};

const STATUS = { ok: 'ok', error: 'erro', skipped: 'pulada', disabled: 'desativada' };
const DAY = 24 * 60 * 60 * 1000;

function Notice({ title, children, action }) {
  return (
    <div className="state">
      <p className="state-title">{title}</p>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

function SearchLinks({ links = [] }) {
  if (!links.length) return null;
  return (
    <div className="job-search">
      <span className="group-label">Buscar nos sites</span>
      <div className="btn-grid btn-grid--tight">
        {links.map((l) => (
          <a key={l.label} className="btn btn--sm" href={l.url} target="_blank" rel="noopener noreferrer">
            {l.label} ↗
          </a>
        ))}
      </div>
    </div>
  );
}

function Sources({ sources = [] }) {
  if (!sources.length) return null;
  const active = sources.filter((s) => s.status !== 'disabled');
  const bad = active.filter((s) => s.status === 'error' || s.status === 'skipped').length;
  return (
    <details className="sources">
      <summary>
        Fontes: {active.length - bad} ok{bad ? `, ${bad} com problema` : ''}
        {sources.length > active.length ? `, ${sources.length - active.length} desativada(s)` : ''}
      </summary>
      <ul>
        {sources.map((s) => (
          <li key={s.id} className={`src is-${s.status}`}>
            <b>{s.name}</b> <span className="src-tag">{STATUS[s.status] ?? s.status}</span>
            {s.status === 'ok' && <small> {s.kept} de {s.found} servem para o seu perfil</small>}
            {s.error && <small> {s.error}</small>}
            {s.usedCache && <small> (mostrando as vagas guardadas)</small>}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Caixa de marcar "ja me candidatei", com tique animado. */
function ApplyCheck({ checked, onToggle, label }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={`Já me candidatei: ${label}`} title="Já me candidatei" className="todo-box job-check" onClick={onToggle}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <motion.path
          d="M4 10.5 L8.5 15 L16 5"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={{ duration: 0.22 }}
        />
      </svg>
    </button>
  );
}

const fmtDate = (iso) => {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', ...(sameYear ? {} : { year: '2-digit' }) });
};

/** Historico de todas as vagas marcadas. Aparece com a janela maximizada. */
function AppliedHistory({ applied }) {
  const { items } = applied;
  return (
    <aside className="history" aria-label="Histórico de candidaturas">
      <h3 className="job-company">Histórico <small>{items.length}</small></h3>
      {items.length === 0 ? (
        <p className="empty">Marque o check nas vagas em que você já se candidatou. Elas aparecem aqui, com a data.</p>
      ) : (
        <ul className="history-list">
          {items.map((i) => (
            <li key={i.url}>
              <time dateTime={i.appliedAt}>{fmtDate(i.appliedAt)}</time>
              <div className="history-text">
                <a href={i.url} target="_blank" rel="noopener noreferrer">{i.title}</a>
                <small>{[i.company, i.location].filter(Boolean).join(' · ')}</small>
              </div>
              <button type="button" className="todo-remove" aria-label={`Desmarcar ${i.title}`} title="Desmarcar" onClick={() => applied.toggle(i)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

/** Vagas de TI lidas direto das fontes das empresas (R6.3), com check de candidatura. */
export default function Jobs({ data, refreshing, onRetry, applied, maximized = false }) {
  const [hideApplied, setHideApplied] = useState(false);
  const allJobs = data?.jobs ?? [];
  const jobs = hideApplied ? allJobs.filter((j) => !applied.isApplied(j.url)) : allJobs;
  const groups = useMemo(() => {
    const map = new Map();
    for (const j of jobs) map.set(j.company, [...(map.get(j.company) ?? []), j]);
    return [...map.entries()];
  }, [jobs]);

  if (!data) return <Notice title="Carregando…" />;
  const meta = data.jobsMeta;
  const retry = (
    <button type="button" className="btn" onClick={onRetry} disabled={refreshing}>
      Tentar de novo
    </button>
  );
  const header = (
    <>
      <SearchLinks links={meta.searchLinks} />
      <Sources sources={meta.sources} />
    </>
  );

  let content;
  if (allJobs.length === 0) {
    content = (
      <>
        {header}
        {refreshing ? (
          <Notice title="Buscando vagas…">Lendo as páginas das empresas. Pode levar alguns segundos.</Notice>
        ) : meta.error ? (
          <Notice title="Não deu para buscar as vagas" action={retry}>{meta.error}</Notice>
        ) : (
          <Notice title="Nenhuma vaga para o seu perfil agora" action={retry}>
            Júnior ou pleno em tecnologia, remoto ou Rio de Janeiro. Veja “Fontes” para saber o que cada empresa devolveu.
          </Notice>
        )}
      </>
    );
  } else {
    // O selo "nova" so faz sentido depois da primeira coleta (senao tudo seria nova).
    const showNew = allJobs.some((j) => Date.now() - Date.parse(j.firstSeenAt) > DAY);
    const appliedCount = allJobs.filter((j) => applied.isApplied(j.url)).length;
    content = (
      <>
        {header}
        {meta.error && (
          <p className="banner-error" role="alert">
            {meta.error} <button type="button" className="link-btn" onClick={onRetry}>Tentar de novo</button>
          </p>
        )}
        <label className="job-filter">
          <input type="checkbox" checked={hideApplied} onChange={(e) => setHideApplied(e.target.checked)} />
          Ocultar as que já me candidatei ({appliedCount})
        </label>
        {jobs.length === 0 && <Notice title="Você já se candidatou a todas">Desmarque o filtro para vê-las de novo.</Notice>}
        {groups.map(([company, items]) => (
          <section key={company} className="job-group" aria-label={company}>
            <h3 className="job-company">{company} <small>{items.length}</small></h3>
            <motion.ul className="cards" variants={list} initial="hidden" animate="show">
              {items.map((j) => {
                const done = applied.isApplied(j.url);
                return (
                  <motion.li key={j.url} className={`card job-card ${done ? 'is-applied' : ''}`} variants={card}>
                    <ApplyCheck checked={done} onToggle={() => applied.toggle(j)} label={j.title} />
                    <div className="job-body">
                      <a href={j.url} target="_blank" rel="noopener noreferrer" className="card-title">
                        {j.title} <span aria-hidden="true">↗</span>
                      </a>
                      {done && <span className="badge badge--done">candidatado</span>}
                      {!done && showNew && Date.now() - Date.parse(j.firstSeenAt) < DAY && <span className="badge badge--new">nova</span>}
                      <p className="card-meta">
                        {[
                          j.location || 'Local não informado',
                          j.mode && j.mode.toLowerCase() !== (j.location || '').toLowerCase() ? j.mode : '',
                          ...(j.tags ?? []),
                        ].filter(Boolean).join(' · ')}
                      </p>
                      {j.summary && <p className="card-text">{j.summary}</p>}
                    </div>
                  </motion.li>
                );
              })}
            </motion.ul>
          </section>
        ))}
      </>
    );
  }

  return (
    <div className={maximized ? 'jobs-split' : undefined}>
      <div className="jobs-main">
        {applied.error && <p className="banner-error" role="alert">{applied.error}</p>}
        {content}
        {!maximized && (
          <p className="history-hint">
            {applied.items.length} candidatura(s) marcada(s). Maximize a janela (□) para ver o histórico.
          </p>
        )}
      </div>
      {maximized && <AppliedHistory applied={applied} />}
    </div>
  );
}
