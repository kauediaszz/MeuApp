import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

/** Barra inferior estilo Windows: janelas fechadas, status e "Fechar o app por hoje". */
export default function Taskbar({ hidden, titles, onRestore, online, onQuit }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  return (
    <footer className="taskbar">
      <span className="taskbar-start">Meuapp</span>
      <div className="taskbar-chips">
        {[...hidden].map((id) => (
          <motion.button
            key={id}
            type="button"
            className="chip"
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            onClick={() => onRestore(id)}
            title="Reabrir janela"
          >
            {titles[id]}
          </motion.button>
        ))}
      </div>
      <span className={`status ${online ? 'is-online' : 'is-offline'}`} title={online ? 'Servidor local online' : 'Servidor local offline'}>
        <i /> {online ? 'online' : 'offline'}
      </span>
      <button type="button" className="btn btn--danger btn--sm" onClick={onQuit}>
        Fechar o app por hoje
      </button>
      <span className="taskbar-clock">{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
    </footer>
  );
}
