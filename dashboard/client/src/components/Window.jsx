import { createContext, useContext, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

/** Janelas fechadas (X) ficam na barra de tarefas para reabrir. */
export const WindowsContext = createContext({ hidden: new Set(), hide() {}, show() {} });

export const windowItem = {
  hidden: { opacity: 0, y: 28, scale: 0.96 },
  show: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 260, damping: 22 } },
  exit: { opacity: 0, scale: 0.9, transition: { duration: 0.12 } },
};

function Controls({ style, onMin, onMax, onClose, maximized }) {
  const btns = [
    { k: 'min', label: 'Minimizar', onClick: onMin, glyph: '—' },
    { k: 'max', label: maximized ? 'Restaurar' : 'Maximizar', onClick: onMax, glyph: maximized ? '❐' : '□' },
    { k: 'close', label: 'Fechar', onClick: onClose, glyph: '✕' },
  ];
  // "left" = X □ — (como no template); "right" = — □ X; "dots" = ○○○
  const ordered = style === 'left' ? [btns[2], btns[1], btns[0]] : style === 'dots' ? [btns[2], btns[0], btns[1]] : btns;
  return (
    <div className={`win-controls win-controls--${style}`}>
      {ordered.map((b) => (
        <button key={b.k} type="button" className="win-ctl" aria-label={b.label} title={b.label} onClick={b.onClick}>
          <span aria-hidden="true">{style === 'dots' ? '' : b.glyph}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Janela classica: barra de titulo com controles, corpo e rodape estilizado (R9.2).
 * - minimizar: recolhe o corpo; maximizar: ocupa a tela; fechar: vai para a barra de tarefas.
 */
export default function Window({ id, title, area, controls = 'right', className = '', bodyClassName = '', headerExtra, children }) {
  const { hidden, hide } = useContext(WindowsContext);
  const [collapsed, setCollapsed] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const isHidden = hidden.has(id);

  return (
    <>
      {maximized && !isHidden && <div className="win-backdrop" onClick={() => setMaximized(false)} />}
      <AnimatePresence>
        {!isHidden && (
          <motion.section
            key={id}
            layout
            variants={windowItem}
            exit="exit"
            style={maximized ? undefined : { gridArea: area }}
            className={`window ${maximized ? 'is-max' : ''} ${collapsed ? 'is-collapsed' : ''} ${className}`}
            aria-label={title}
            transition={{ layout: { type: 'spring', stiffness: 500, damping: 36 } }}
          >
            <header className={`win-title win-title--${controls}`}>
              {controls !== 'right' && (
                <Controls style={controls} maximized={maximized} onMin={() => setCollapsed((c) => !c)} onMax={() => setMaximized((m) => !m)} onClose={() => hide(id)} />
              )}
              <h2 className="win-name">{title}</h2>
              {headerExtra}
              {controls === 'right' && (
                <Controls style="right" maximized={maximized} onMin={() => setCollapsed((c) => !c)} onMax={() => setMaximized((m) => !m)} onClose={() => hide(id)} />
              )}
            </header>
            {!collapsed && (
              <>
                <div className={`win-body ${bodyClassName}`}>
                  {typeof children === 'function' ? children({ maximized }) : children}
                </div>
                <footer className="win-foot" aria-hidden="true">
                  <span>&lt;</span>
                  <i />
                  <span>&gt;</span>
                </footer>
              </>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </>
  );
}
