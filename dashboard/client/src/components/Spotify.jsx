import { useState } from 'react';
import { motion } from 'framer-motion';
import Popup from './Popup.jsx';
import { api } from '../api.js';

/** Estado da chamada ao backend: idle | loading | ok | error. */
export function usePlaylistPlayer(onPlayed) {
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');

  async function play(name) {
    const playlist = name.trim();
    if (!playlist) {
      setStatus('error');
      setMessage('Digite o nome da playlist.');
      return false;
    }
    setStatus('loading');
    setMessage('');
    api.rememberPlaylist(playlist); // pre-preenche na proxima vez, mesmo se falhar
    try {
      await api.playPlaylist(playlist);
      setStatus('ok');
      setMessage(`Tocando “${playlist}”.`);
      onPlayed?.(playlist);
      return true;
    } catch (err) {
      setStatus('error');
      setMessage(err.message);
      return false;
    }
  }
  return { status, message, play };
}

function Form({ value, onChange, player, onSubmit, autoFocus }) {
  const loading = player.status === 'loading';
  return (
    <form
      className="spotify-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <label className="field">
        <span>Nome exato da playlist</span>
        <input
          type="text"
          value={value}
          maxLength={100}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Ex.: Foco total"
          disabled={loading}
        />
      </label>
      <button type="submit" className="btn btn--primary" disabled={loading}>
        {loading ? 'Abrindo o Spotify…' : 'Tocar'}
      </button>
      <p className={`spotify-msg is-${player.status}`} role="status" aria-live="polite">
        {loading && 'Procurando a playlist no Spotify Desktop (até 20 s)…'}
        {player.status === 'error' && player.message}
        {player.status === 'ok' && player.message}
      </p>
    </form>
  );
}

/** Controle rapido para trocar a playlist do dia (R4.5). */
export function SpotifyPanel({ lastPlaylist }) {
  const [name, setName] = useState('');
  const player = usePlaylistPlayer();
  const value = name || lastPlaylist || '';
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <Form value={value} onChange={setName} player={player} onSubmit={() => player.play(value)} />
    </motion.div>
  );
}

/** Pop-up inicial: pede o nome da playlist, pre-preenchido com a ultima usada (R4.1). */
export function SpotifyPopup({ lastPlaylist, onClose }) {
  const [name, setName] = useState(lastPlaylist || '');
  const player = usePlaylistPlayer(() => setTimeout(onClose, 1400));
  return (
    <Popup title="spotify.exe" onClose={onClose} width={480} label="Playlist do dia">
      <p className="popup-kicker">Qual playlist vai tocar hoje?</p>
      <Form value={name} onChange={setName} player={player} onSubmit={() => player.play(name)} autoFocus />
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Agora não</button>
      </div>
    </Popup>
  );
}
