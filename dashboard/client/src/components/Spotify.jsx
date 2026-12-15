import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import Popup from './Popup.jsx';
import MiniPlayer from './MiniPlayer.jsx';
import { api } from '../api.js';

/**
 * Estado da chamada ao backend. `target` e a playlist em andamento (para girar so aquela capa).
 * status: idle | loading | ok | error
 */
export function usePlaylistPlayer(onPlayed) {
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function play(name) {
    const playlist = name.trim();
    if (!playlist) {
      setStatus('error');
      setMessage('Digite o nome da playlist.');
      return false;
    }
    clearTimeout(timer.current);
    setStatus('loading');
    setTarget(playlist);
    setMessage('');
    api.rememberPlaylist(playlist); // pre-preenche na proxima vez, mesmo se falhar
    try {
      const r = await api.playPlaylist(playlist);
      setStatus('ok');
      setMessage(r?.playing === false ? `Comando enviado ao Spotify: “${playlist}”.` : `Tocando “${playlist}”.`);
      onPlayed?.(playlist);
      timer.current = setTimeout(() => setTarget(null), 2200); // some o ✓ da capa
      return true;
    } catch (err) {
      setStatus('error');
      setMessage(err.message);
      setTarget(null);
      return false;
    }
  }
  return { status, message, target, play };
}

// ---------- capas (arte propria, desenhada em SVG) ----------

const hueOf = (s) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

function Cover({ kind, name }) {
  if (kind === 'liked') {
    return (
      <svg viewBox="0 0 100 100" aria-hidden="true" className="qart">
        <defs>
          <linearGradient id="cv-liked" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4a1fd8" />
            <stop offset="1" stopColor="#a9c3ff" />
          </linearGradient>
        </defs>
        <rect width="100" height="100" fill="url(#cv-liked)" />
        <path d="M50 72 C20 52 24 30 38 30 C45 30 50 35 50 38 C50 35 55 30 62 30 C76 30 80 52 50 72Z" fill="#fff" />
      </svg>
    );
  }
  if (kind === 'dj') {
    return (
      <svg viewBox="0 0 100 100" aria-hidden="true" className="qart">
        <rect width="100" height="100" fill="#121212" />
        <circle cx="50" cy="50" r="27" fill="none" stroke="#1ed760" strokeWidth="7" />
        <circle cx="50" cy="50" r="27" fill="none" stroke="#0b3d1f" strokeWidth="7" strokeDasharray="30 140" strokeDashoffset="-60" />
        <text x="50" y="58" textAnchor="middle" fontFamily="'Space Mono', monospace" fontWeight="700" fontSize="22" fill="#fff">DJ</text>
      </svg>
    );
  }
  if (kind === '80s') {
    return (
      <svg viewBox="0 0 100 100" aria-hidden="true" className="qart">
        <defs>
          <linearGradient id="cv-80s" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2a0f6b" />
            <stop offset="0.55" stopColor="#ff2f92" />
            <stop offset="1" stopColor="#ffb347" />
          </linearGradient>
        </defs>
        <rect width="100" height="100" fill="url(#cv-80s)" />
        <circle cx="50" cy="52" r="20" fill="#ffd54a" />
        <rect y="58" width="100" height="42" fill="#1b0b4a" />
        {[66, 74, 83, 93].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="#ff5fb8" strokeWidth="1.4" />)}
        {[-20, 0, 20, 40, 60, 80, 100, 120].map((x) => <line key={x} x1={50 + (x - 50) * 0.25} x2={x} y1="58" y2="100" stroke="#ff5fb8" strokeWidth="1.2" />)}
        <text x="50" y="30" textAnchor="middle" fontFamily="'Space Mono', monospace" fontWeight="700" fontSize="19" fill="#fff" stroke="#2a0f6b" strokeWidth="1.2" paintOrder="stroke">80s</text>
      </svg>
    );
  }
  // sem arte: cor estavel pelo nome, com as iniciais
  const h = hueOf(name);
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="qart">
      <rect width="100" height="100" fill={`hsl(${h} 65% 40%)`} />
      <rect y="55" width="100" height="45" fill={`hsl(${(h + 40) % 360} 70% 32%)`} />
      <text x="50" y="62" textAnchor="middle" fontFamily="'Space Mono', monospace" fontWeight="700" fontSize="30" fill="#fff">{name.slice(0, 2).toUpperCase()}</text>
    </svg>
  );
}

/** Capa clicavel: tocar na imagem comeca a tocar a playlist (o triangulo aparece ao passar o mouse). */
function QuickTile({ item, player }) {
  const busy = player.status === 'loading';
  const mine = player.target === item.name;
  const state = mine ? (busy ? 'loading' : player.status === 'ok' ? 'ok' : '') : '';
  return (
    <li className="qtile-wrap">
      <button
        type="button"
        className={`qtile ${state ? `is-${state}` : ''}`}
        aria-label={`Tocar ${item.name}`}
        title={`Tocar ${item.name}`}
        disabled={busy}
        onClick={() => player.play(item.name)}
      >
        <span className="qcover">
          <Cover kind={item.cover} name={item.name} />
          <span className="qover" aria-hidden="true">
            {state === 'loading' ? <i className="qspin" /> : state === 'ok' ? <b className="qok">✓</b> : <span className="qplay"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg></span>}
          </span>
        </span>
        <span className="qname">{item.name}</span>
      </button>
    </li>
  );
}

function QuickPlaylists({ quick = [], player }) {
  if (!quick.length) return null;
  return (
    <ul className="spotify-quick" aria-label="Playlists rápidas">
      {quick.map((q) => <QuickTile key={q.id} item={q} player={player} />)}
    </ul>
  );
}

function Status({ player }) {
  return (
    <p className={`spotify-msg is-${player.status}`} role="status" aria-live="polite">
      {player.status === 'loading' && 'Abrindo no Spotify… (leva alguns segundos)'}
      {(player.status === 'error' || player.status === 'ok') && player.message}
    </p>
  );
}

function SearchForm({ value, onChange, player, autoFocus }) {
  const loading = player.status === 'loading';
  return (
    <form
      className="spotify-search"
      onSubmit={(e) => {
        e.preventDefault();
        player.play(value);
      }}
    >
      <label className="field">
        <span>Pesquisar outra playlist</span>
        <div className="spotify-search-row">
          <input type="text" value={value} maxLength={100} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} placeholder="Nome da playlist, álbum ou artista…" disabled={loading} />
          <button type="submit" className="btn btn--primary btn--sm" disabled={loading || !value.trim()}>Tocar</button>
        </div>
      </label>
    </form>
  );
}

/** Painel do Spotify: capas de tocar rapido + pesquisa (R4.5). */
export function SpotifyPanel({ lastPlaylist, quick, media }) {
  const [name, setName] = useState('');
  const player = usePlaylistPlayer();
  const value = name || (quick?.some((q) => q.name === lastPlaylist) ? '' : lastPlaylist) || '';
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <MiniPlayer media={media} />
      <QuickPlaylists quick={quick} player={player} />
      <SearchForm value={value} onChange={setName} player={player} />
      <Status player={player} />
    </motion.div>
  );
}

/** Pop-up inicial: toque numa capa ou pesquise (R4.1). Fecha sozinho depois de tocar. */
export function SpotifyPopup({ lastPlaylist, quick, onClose }) {
  const [name, setName] = useState('');
  const player = usePlaylistPlayer(() => setTimeout(onClose, 1500));
  const value = name || (quick?.some((q) => q.name === lastPlaylist) ? '' : lastPlaylist) || '';
  return (
    <Popup title="spotify.exe" onClose={onClose} width={500} label="Playlist do dia">
      <p className="popup-kicker">O que vai tocar hoje?</p>
      <QuickPlaylists quick={quick} player={player} />
      <SearchForm value={value} onChange={setName} player={player} />
      <Status player={player} />
      <div className="row end">
        <button type="button" className="btn" onClick={onClose}>Agora não</button>
      </div>
    </Popup>
  );
}
