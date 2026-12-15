import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';

const snap = { type: 'spring', stiffness: 900, damping: 32, mass: 0.6 };

/** Pop-up retro com abertura "snap" rapida e botao X (R2.3, R9.3). */
export default function Popup({ title, onClose, children, width = 460, label }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Portal no body: o popup fica acima de todas as janelas, nao so da janela onde foi aberto.
  return createPortal(
    <motion.div
      className="popup-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.1 } }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <motion.div
        className="window popup"
        role="dialog"
        aria-modal="true"
        aria-label={label || title}
        style={{ width: `min(${width}px, 92vw)` }}
        initial={{ scale: 0.7, y: 10, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={{ scale: 0.85, opacity: 0, transition: { duration: 0.1 } }}
        transition={snap}
      >
        <header className="win-title win-title--left">
          <div className="win-controls win-controls--left">
            <button type="button" className="win-ctl" aria-label="Fechar" onClick={onClose}>
              <span aria-hidden="true">✕</span>
            </button>
          </div>
          <h2 className="win-name">{title}</h2>
        </header>
        <div className="win-body">{children}</div>
        <footer className="win-foot" aria-hidden="true">
          <span>&lt;</span>
          <i />
          <span>&gt;</span>
        </footer>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
