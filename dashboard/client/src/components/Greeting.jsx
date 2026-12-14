import { motion } from 'framer-motion';
import Popup from './Popup.jsx';
import { WEEKDAYS } from '../data/greetings.js';

/** Bloco de saudacao: clicar sorteia outra frase (R2.2). */
export function GreetingBlock({ phrase, day, onReroll }) {
  return (
    <motion.button
      type="button"
      className="greeting-block"
      onClick={onReroll}
      whileTap={{ scale: 0.98 }}
      aria-label="Sortear outra frase de bom dia"
    >
      <span className="greeting-day">{WEEKDAYS[day]}</span>
      <span className="greeting-text" key={phrase}>
        <motion.span initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 400, damping: 24 }}>
          {phrase}
        </motion.span>
      </span>
      <span className="greeting-hint">clique para outra frase</span>
    </motion.button>
  );
}

/** Pop-up de bom dia ao abrir o dashboard (R2.1). */
export function GreetingPopup({ phrase, day, onClose }) {
  return (
    <Popup title="bom_dia.exe" onClose={onClose} width={520} label="Bom dia">
      <p className="popup-kicker">{WEEKDAYS[day]}</p>
      <p className="popup-phrase">{phrase}</p>
      <div className="row end">
        <button type="button" className="btn btn--primary" onClick={onClose} autoFocus>
          Bora!
        </button>
      </div>
    </Popup>
  );
}
