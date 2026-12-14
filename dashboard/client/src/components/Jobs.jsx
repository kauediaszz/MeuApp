import { motion } from 'framer-motion';

const list = { hidden: {}, show: { transition: { staggerChildren: 0.07 } } };
const card = {
  hidden: { opacity: 0, x: -16 },
  show: { opacity: 1, x: 0, transition: { type: 'spring', stiffness: 320, damping: 24 } },
};

function Notice({ title, children, action }) {
  return (
    <div className="state">
      <p className="state-title">{title}</p>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** Vagas de TI trazidas pelo Gemini (R6.3). */
export default function Jobs({ data, refreshing, onRetry }) {
  if (!data) return <Notice title="Carregando…" />;
  const { jobs, jobsMeta } = data;
  const retry = (
    <button type="button" className="btn" onClick={onRetry} disabled={refreshing}>
      Tentar de novo
    </button>
  );

  if (!jobsMeta.configured) {
    return (
      <Notice title="Chave do Gemini não configurada">
        Coloque <code>GEMINI_API_KEY</code> no arquivo <code>.env</code> e rode o setup-windows.ps1 de novo.
      </Notice>
    );
  }
  if (jobs.length === 0 && refreshing) return <Notice title="Buscando vagas…">Isso pode levar alguns segundos.</Notice>;
  if (jobs.length === 0 && jobsMeta.error) return <Notice title="Não deu para buscar as vagas" action={retry}>{jobsMeta.error}</Notice>;
  if (jobs.length === 0) return <Notice title="Nenhuma vaga por aqui ainda" action={retry}>Use “Atualizar agora” para buscar.</Notice>;

  return (
    <>
      <p className="notice-ai">
        {jobsMeta.grounded
          ? 'Sugestões geradas por IA com busca na web. Confira a vaga antes de se candidatar.'
          : 'Sugestões geradas por IA sem busca na web: podem estar desatualizadas ou nem existir. Confira o link antes de se candidatar.'}
      </p>
      {jobsMeta.error && (
        <p className="banner-error" role="alert">
          A última atualização falhou. Mostrando o resultado anterior. <button type="button" className="link-btn" onClick={onRetry}>Tentar de novo</button>
        </p>
      )}
      <motion.ul className="cards" variants={list} initial="hidden" animate="show" key={data.updatedAt}>
        {jobs.map((j) => (
          <motion.li key={j.url} className="card" variants={card}>
            <a href={j.url} target="_blank" rel="noopener noreferrer" className="card-title">
              {j.title} <span aria-hidden="true">↗</span>
            </a>
            <p className="card-meta">
              {[j.company, j.location, j.mode].filter(Boolean).join(' · ')}
            </p>
            {j.summary && <p className="card-text">{j.summary}</p>}
          </motion.li>
        ))}
      </motion.ul>
    </>
  );
}
