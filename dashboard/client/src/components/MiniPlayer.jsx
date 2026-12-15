import { useEffect, useState } from 'react';
import { api } from '../api.js';

const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Equalizador: as barras sobem e descem enquanto toca e ficam baixas quando pausado. */
export function Equalizer({ playing }) {
  return (
    <span className={`eq ${playing ? 'is-playing' : ''}`} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ '--i': i }} />)}
    </span>
  );
}

const Icon = {
  prev: <svg viewBox="0 0 24 24"><path d="M6 5h2.5v14H6zM20 5v14L9.5 12z" /></svg>,
  next: <svg viewBox="0 0 24 24"><path d="M15.5 5H18v14h-2.5zM4 5l10.5 7L4 19z" /></svg>,
  play: <svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z" /></svg>,
  pause: <svg viewBox="0 0 24 24"><path d="M6 4.5h4.5v15H6zM13.5 4.5H18v15h-4.5z" /></svg>,
};

/** Atualiza a posicao da musica a cada 500 ms so enquanto toca. */
function useTick(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/**
 * Player do Spotify: o que esta tocando, progresso, capa e controles (anterior, tocar/pausar, proxima).
 * Os dados vem do Windows (Controles de midia), entao funcionam com o Spotify minimizado.
 */
export default function MiniPlayer({ media }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [guess, setGuess] = useState(null); // status "esperado" logo depois do clique, ate o Windows confirmar
  const [artFailed, setArtFailed] = useState(null);

  // Cada atualizacao real do Windows substitui o palpite.
  useEffect(() => setGuess(null), [media?.receivedAt]);

  const available = Boolean(media?.available);
  const status = guess ?? media?.status;
  const playing = available && status === 'playing';
  const now = useTick(playing);

  if (media && media.supported === false) return null; // fora do Windows nao ha player

  const duration = media?.durationMs ?? 0;
  const position = available
    ? Math.min(duration || Infinity, (media.positionMs ?? 0) + (playing && !guess ? now - media.receivedAt : 0))
    : 0;
  const pct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;

  async function send(cmd) {
    if (busy) return;
    setBusy(cmd);
    setError('');
    if (cmd === 'toggle') setGuess(playing ? 'paused' : 'playing');
    try {
      await api.mediaCommand(cmd);
    } catch (err) {
      setGuess(null);
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  const canToggle = available && media.canToggle !== false;
  const artUrl = available && media.art && artFailed !== media.art ? media.art : null;

  return (
    <section className={`mp ${available ? '' : 'is-idle'}`} aria-label="Player do Spotify">
      <div className="mp-top">
        <div className="mp-art">
          {artUrl ? <img src={artUrl} alt="" onError={() => setArtFailed(media.art)} /> : <span aria-hidden="true">♪</span>}
        </div>
        <div className="mp-info">
          {!media && <p className="mp-title">Conectando ao player…</p>}
          {media && available && (
            <>
              <p className="mp-title" title={media.title}>{media.title || 'Sem título'}</p>
              <p className="mp-artist" title={media.artist}>{media.artist || media.album || '—'}</p>
            </>
          )}
          {media && !available && (
            <>
              <p className="mp-title">Nada tocando</p>
              <p className="mp-artist">Toque uma playlist abaixo para começar.</p>
            </>
          )}
        </div>
        <Equalizer playing={playing} />
      </div>

      <div className="mp-progress">
        <span className="mp-time">{fmt(position)}</span>
        <div className="mp-bar" role="progressbar" aria-label="Progresso da música" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
          <i style={{ width: `${pct}%` }} />
        </div>
        <span className="mp-time">{duration ? fmt(duration) : '--:--'}</span>
      </div>

      <div className="mp-controls">
        <button type="button" className="mp-btn" aria-label="Música anterior" title="Anterior" disabled={!available || media.canPrev === false || Boolean(busy)} onClick={() => send('prev')}>
          {Icon.prev}
        </button>
        <button type="button" className="mp-btn mp-btn--main" aria-label={playing ? 'Pausar' : 'Tocar'} title={playing ? 'Pausar' : 'Tocar'} disabled={!canToggle || Boolean(busy)} onClick={() => send('toggle')}>
          {playing ? Icon.pause : Icon.play}
        </button>
        <button type="button" className="mp-btn" aria-label="Próxima música" title="Próxima" disabled={!available || media.canNext === false || Boolean(busy)} onClick={() => send('next')}>
          {Icon.next}
        </button>
      </div>
      {error && <p className="spotify-msg is-error" role="alert">{error}</p>}
    </section>
  );
}
