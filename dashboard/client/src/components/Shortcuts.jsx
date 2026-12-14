import { useState } from 'react';
import { api } from '../api.js';

const WEB = [
  { label: 'Gmail', url: 'https://mail.google.com/' },
  { label: 'LinkedIn', url: 'https://www.linkedin.com/' },
  { label: 'Trello', url: 'https://trello.com/b/NT3o0efL/projetos' },
  { label: 'Notion', url: 'https://www.notion.so/' },
  { label: 'GitHub', url: 'https://github.com/' },
];

/** Atalhos web (nova aba) e locais (Kiro, Ubuntu via backend) - R8.3, R8.4. */
export default function Shortcuts({ local = [] }) {
  const [msg, setMsg] = useState({ type: '', text: '' });

  async function open(key, label) {
    setMsg({ type: 'info', text: `Abrindo ${label}…` });
    try {
      await api.shortcut(key);
      setMsg({ type: 'ok', text: `${label} aberto.` });
    } catch (err) {
      setMsg({ type: 'error', text: `Não consegui abrir ${label}: ${err.message}` });
    }
  }

  return (
    <div className="shortcuts">
      <p className="group-label">Web</p>
      <div className="btn-grid">
        {WEB.map((s) => (
          <a key={s.label} className="btn" href={s.url} target="_blank" rel="noopener noreferrer">
            {s.label}
          </a>
        ))}
      </div>
      <p className="group-label">Sistema</p>
      <div className="btn-grid">
        {local.map((s) => (
          <button key={s.key} type="button" className="btn" onClick={() => open(s.key, s.label)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className={`shortcut-msg is-${msg.type}`} role="status" aria-live="polite">{msg.text}</p>
    </div>
  );
}
