import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

const list = { hidden: {}, show: { transition: { staggerChildren: 0.05 } } };
const card = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 320, damping: 24 } },
};

const fmt = (iso) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

/** Noticias em abas por topico, com indicador animado por layoutId (R7.3). */
export default function News({ data, refreshing, onRetry }) {
  const topics = data?.topics ?? [];
  const [active, setActive] = useState(null);
  if (!data) return <div className="state"><p className="state-title">Carregando…</p></div>;

  const current = topics.find((t) => t.key === active) ? active : topics[0]?.key;
  const items = data.news[current] ?? [];
  const error = data.newsErrors?.[current];

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Tópicos de notícias">
        {topics.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={current === t.key}
            className={`tab ${current === t.key ? 'is-active' : ''}`}
            onClick={() => setActive(t.key)}
          >
            {current === t.key && <motion.span layoutId="news-tab-indicator" className="tab-indicator" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
            <span className="tab-label">
              {t.label}
              {data.newsErrors?.[t.key] && <b className="tab-warn" title={data.newsErrors[t.key]} aria-label="com problema">!</b>}
            </span>
          </button>
        ))}
      </div>

      {error && (
        <p className="banner-error" role="alert">
          {error} <button type="button" className="link-btn" onClick={onRetry} disabled={refreshing}>Tentar de novo</button>
        </p>
      )}

      <AnimatePresence mode="wait">
        <motion.div key={current} exit={{ opacity: 0, transition: { duration: 0.08 } }}>
          {items.length === 0 ? (
            <div className="state">
              <p className="state-title">{refreshing ? 'Buscando notícias…' : 'Sem notícias para este tópico.'}</p>
            </div>
          ) : (
            <motion.ul className="cards" variants={list} initial="hidden" animate="show">
              {items.map((n) => (
                <motion.li key={n.url} className="card" variants={card}>
                  <a href={n.url} target="_blank" rel="noopener noreferrer" className="card-title">{n.title}</a>
                  {n.summary && <p className="card-text">{n.summary}</p>}
                  <p className="card-meta">{[n.source, fmt(n.publishedAt)].filter(Boolean).join(' · ')}</p>
                </motion.li>
              ))}
            </motion.ul>
          )}
        </motion.div>
      </AnimatePresence>
    </>
  );
}
