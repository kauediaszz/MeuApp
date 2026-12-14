import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

const MARK = { pending: '·', running: '…', done: '✓', error: '!', skipped: '–' };
const BLOCKS = 22;
const FINISHED = new Set(['done', 'error', 'skipped']);

/**
 * Tela de carregamento estilo janela do Windows XP, titulo "Meuapp".
 * Mostra as etapas do boot do backend e so some quando tudo termina
 * (ou apos o tempo maximo configurado em BOOT_MAX_WAIT_MS no periodo de testes).
 */
export default function LoadingScreen({ boot, connected }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, []);

  const steps = boot?.steps ?? [];
  const finished = steps.filter((s) => FINISHED.has(s.status)).length;
  const pct = steps.length ? finished / steps.length : 0;
  const filled = Math.round(pct * BLOCKS);
  const current = steps.find((s) => s.status === 'running') || steps.find((s) => s.status === 'pending');

  return (
    <motion.div className="loading" exit={{ opacity: 0, scale: 1.04, transition: { duration: 0.35 } }}>
      <motion.div
        className="window xp"
        role="status"
        aria-live="polite"
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 700, damping: 30 }}
      >
        <header className="win-title win-title--xp">
          <span className="xp-icon" aria-hidden="true" />
          <h2 className="win-name">Meuapp</h2>
          <div className="win-controls win-controls--right" aria-hidden="true">
            <span className="win-ctl">—</span>
            <span className="win-ctl">□</span>
            <span className="win-ctl win-ctl--x">✕</span>
          </div>
        </header>

        <div className="win-body xp-body">
          <div className="xp-brand">
            <h1>Meuapp</h1>
            <p>Dashboard &amp; Automação Pessoal</p>
          </div>

          <p className="xp-status">
            {!connected && !boot
              ? 'Conectando ao servidor local…'
              : boot?.done
                ? 'Tudo pronto!'
                : `${current?.label ?? 'Iniciando'}…`}
          </p>

          <div
            className="xp-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pct * 100)}
          >
            {Array.from({ length: BLOCKS }, (_, i) => (
              <motion.i
                key={i}
                className="xp-block"
                initial={false}
                animate={{ opacity: i < filled ? 1 : 0.12, scaleY: i < filled ? 1 : 0.8 }}
                transition={{ duration: 0.2, delay: i < filled ? i * 0.015 : 0 }}
              />
            ))}
            {!boot?.done && <span className="xp-runner" />}
          </div>

          <ul className="xp-steps">
            {steps.map((s) => (
              <li key={s.id} className={`xp-step is-${s.status}`}>
                <span className="xp-mark" aria-hidden="true">{MARK[s.status]}</span>
                <span>{s.label}</span>
                {s.detail && <small>{s.detail}</small>}
              </li>
            ))}
          </ul>

          {slow && !connected && (
            <p className="xp-warn">Ainda sem resposta do servidor. Se persistir, abra o atalho de novo.</p>
          )}
          {boot?.maxWaitMs > 0 && !boot.done && (
            <p className="xp-note">Modo de teste: o painel abre em até {Math.round(boot.maxWaitMs / 1000)} s, mesmo se algo demorar.</p>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
