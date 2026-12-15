import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { api } from '../api.js';
import { useRemote } from '../hooks/useRemote.js';
import { useFullscreen, useIdle } from '../hooks/useFullscreen.js';

const TEN_MIN = 10 * 60 * 1000;
const COMPETITION = { 'Eastern Conference': 'Conferência Leste', 'Western Conference': 'Conferência Oeste' };

const fmtGame = (iso) => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
const fmtNews = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const hhmm = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

const list = { hidden: {}, show: { transition: { staggerChildren: 0.07 } } };
const item = { hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 320, damping: 24 } } };

function SectionError({ message }) {
  return <p className="banner-error" role="alert">{message}</p>;
}

function Games({ games, error }) {
  if (error) return <SectionError message={`Partidas indisponíveis: ${error}`} />;
  if (!games?.length) return <p className="empty">Nenhuma partida encerrada ainda.</p>;
  return (
    <motion.ul className="games" variants={list} initial="hidden" animate="show">
      {games.map((g) => (
        <motion.li key={g.id} className={`game is-${g.result}`} variants={item}>
          <span className={`game-result game-result--${g.result}`} title={g.result === 'W' ? 'Vitória' : g.result === 'L' ? 'Derrota' : 'Empate'}>
            {g.result === 'W' ? 'V' : g.result === 'L' ? 'D' : 'E'}
          </span>
          <div className="game-main">
            <span className="game-vs">
              {g.home ? 'vs' : '@'} {g.opponent.logo && <img src={g.opponent.logo} alt="" width="22" height="22" loading="lazy" />} {g.opponent.name}
            </span>
            <small>{fmtGame(g.date)}{g.competition ? ` · ${g.competition}` : ''}</small>
          </div>
          <b className="game-score">{g.score.team}<i>×</i>{g.score.opponent}</b>
        </motion.li>
      ))}
    </motion.ul>
  );
}

function Standings({ standings, error }) {
  if (error) return <SectionError message={`Classificação indisponível: ${error}`} />;
  if (!standings) return <p className="empty">Sem classificação.</p>;
  return (
    <>
      <p className="standings-comp">{COMPETITION[standings.competition] ?? standings.competition} · {standings.position}º de {standings.total}</p>
      <table className="standings">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Time</th>
            {standings.columns.map((c) => <th key={c.key} scope="col">{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {standings.rows.map((r) => (
            <tr key={r.teamId} className={r.highlight ? 'is-me' : ''} aria-current={r.highlight ? 'true' : undefined}>
              <td>{r.position}</td>
              <td className="st-team" title={r.name}>{r.logo && <img src={r.logo} alt="" width="20" height="20" loading="lazy" />}<span className="st-name">{r.name}</span></td>
              {r.cells.map((v, i) => <td key={standings.columns[i].key}>{v}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function News({ news, error }) {
  if (error) return <SectionError message={`Notícias indisponíveis: ${error}`} />;
  if (!news?.length) return <p className="empty">Nenhuma notícia recente.</p>;
  return (
    <motion.ul className="team-news" variants={list} initial="hidden" animate="show">
      {news.map((n) => (
        <motion.li key={n.url} variants={item}>
          <a href={n.url} target="_blank" rel="noopener noreferrer">{n.title} <span aria-hidden="true">↗</span></a>
          {n.description && <p>{n.description}</p>}
          <small>{[n.publishedAt && fmtNews(n.publishedAt), n.source].filter(Boolean).join(' · ')}</small>
        </motion.li>
      ))}
    </motion.ul>
  );
}

/**
 * Janela "Times": ultimas partidas, noticias e classificacao. Pode ir para tela cheia de verdade
 * (Fullscreen API): so o conteudo aparece, ESC sai.
 */
export default function Teams() {
  const stage = useRef(null);
  const { active: full, supported, toggle } = useFullscreen(stage);
  const idle = useIdle(full);
  // Lembra o ultimo time escolhido entre aberturas do app.
  const [teamId, setTeamId] = useState(() => localStorage.getItem('meuapp.team') || 'celtics');
  const chooseTeam = (id) => {
    setTeamId(id);
    localStorage.setItem('meuapp.team', id);
  };
  const { data: teams } = useRemote(() => api.teams().then((r) => r.teams));
  const { data: t, error, loading, reload } = useRemote((isReload) => api.team(teamId, { refresh: isReload }), { everyMs: TEN_MIN, deps: [teamId] });
  const options = teams ?? [];

  return (
    <div
      ref={stage}
      className={`team-stage ${full ? 'is-full' : ''} ${full && idle ? 'is-idle' : ''}`}
      style={t?.accent ? { '--team': t.accent } : undefined}
    >
      <header className="team-bar">
        <div className="team-id">
          {t?.logo && <img src={t.logo} alt="" width="44" height="44" />}
          <div>
            {options.length > 1 ? (
              <select value={teamId} onChange={(e) => chooseTeam(e.target.value)} aria-label="Escolher time">
                {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            ) : (
              <h3>{t?.name ?? options[0]?.label ?? 'Time'}</h3>
            )}
            <small>{t?.record ? `Campanha ${t.record} (${t.recordLabel})` : ''}</small>
          </div>
        </div>
        <div className="team-actions">
          <span className="team-updated" role="status">
            {loading ? 'Atualizando…' : t ? `Atualizado às ${hhmm(t.fetchedAt)}` : ''}
          </span>
          <button type="button" className="btn btn--sm" onClick={reload} disabled={loading} aria-busy={loading}>
            <span className={loading ? 'spin' : ''} aria-hidden="true">↻</span> Atualizar
          </button>
          {supported && (
            <button type="button" className="btn btn--sm" onClick={toggle} aria-pressed={full} title={full ? 'Sair da tela cheia (Esc)' : 'Tela cheia'}>
              {full ? '✕ Sair (Esc)' : '⛶ Tela cheia'}
            </button>
          )}
        </div>
      </header>

      {full && <p className="team-hint" aria-hidden="true">Esc para sair</p>}

      {!t && loading && <div className="state"><p className="state-title">Buscando dados do time…</p></div>}
      {!t && !loading && error && (
        <div className="state">
          <p className="state-title">Não deu para carregar o time</p>
          <p>{error}</p>
          <button type="button" className="btn" onClick={reload}>Tentar de novo</button>
        </div>
      )}

      {t && (
        <>
          {(t.stale || error) && (
            <p className="banner-error" role="alert">
              {t.stale ? `Mostrando a última consulta: ${t.staleReason}.` : `Não consegui atualizar: ${error}.`}
            </p>
          )}
          <div className="team-grid">
            <section className="team-panel" aria-label="Últimas 3 partidas">
              <h4>Últimas 3 partidas</h4>
              <Games games={t.games} error={t.errors.games} />
            </section>
            <section className="team-panel" aria-label="Classificação">
              <h4>Classificação</h4>
              <Standings standings={t.standings} error={t.errors.standings} />
            </section>
            <section className="team-panel team-panel--news" aria-label="Últimas 3 notícias">
              <h4>Últimas 3 notícias</h4>
              <News news={t.news} error={t.errors.news} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}
