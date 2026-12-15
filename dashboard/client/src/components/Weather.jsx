import { motion } from 'framer-motion';
import { api } from '../api.js';
import { useRemote } from '../hooks/useRemote.js';

const FIFTEEN_MIN = 15 * 60 * 1000;
const deg = (n) => (n == null ? '—' : `${n}°`);
const pct = (n) => (n == null ? 'sem dado' : `${n}%`);
const hhmm = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Previsao do tempo no Rio (Open-Meteo). O botao Atualizar faz uma NOVA requisicao. */
export default function Weather() {
  const { data: w, error, loading, reload } = useRemote(() => api.weather(), { everyMs: FIFTEEN_MIN });

  if (!w && loading) return <div className="state"><p className="state-title">Consultando o tempo…</p></div>;
  if (!w) {
    return (
      <div className="state">
        <p className="state-title">Não deu para consultar o tempo</p>
        <p>{error}</p>
        <button type="button" className="btn" onClick={reload}>Tentar de novo</button>
      </div>
    );
  }

  return (
    <div className="weather">
      <div className="weather-head">
        <span className="weather-place">{w.location}</span>
        <button type="button" className="btn btn--sm" onClick={reload} disabled={loading} aria-busy={loading}>
          <span className={loading ? 'spin' : ''} aria-hidden="true">↻</span> Atualizar
        </button>
      </div>

      {(error || w.stale) && (
        <p className="banner-error" role="alert">
          {w.stale ? `Mostrando a última consulta: ${w.staleReason}.` : `Não consegui atualizar: ${error}.`}
        </p>
      )}

      <motion.div className="weather-now" key={w.fetchedAt} initial={{ opacity: 0.4, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 24 }}>
        <span className="weather-icon" role="img" aria-label={w.current.label}>{w.current.icon}</span>
        <div>
          <p className="weather-temp">{deg(w.current.temp)}<small>C</small></p>
          <p className="weather-label">{w.current.label}</p>
        </div>
      </motion.div>
      <p className="weather-sub">Sensação {deg(w.current.feelsLike)} · chuva agora {pct(w.current.rainProbability)}</p>

      <dl className="weather-today">
        <div><dt>Mín</dt><dd>{deg(w.today.min)}</dd></div>
        <div><dt>Máx</dt><dd>{deg(w.today.max)}</dd></div>
        <div><dt>Chuva (dia)</dt><dd>{pct(w.today.rainProbability)}</dd></div>
      </dl>

      <p className="group-label">Resto do dia</p>
      {w.rest.length > 0 ? (
        <ul className="weather-rest" aria-label="Previsão para o restante do dia">
          {w.rest.map((h) => (
            <li key={h.time} title={h.label}>
              <span>{h.time}</span>
              <span className="weather-mini" role="img" aria-label={h.label}>{h.icon}</span>
              <b>{deg(h.temp)}</b>
              <small>{h.rainProbability == null ? '' : `${h.rainProbability}%`}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">Já é fim de dia. Amanhã: {w.tomorrow?.icon} {w.tomorrow?.label}, {deg(w.tomorrow?.min)} a {deg(w.tomorrow?.max)}, chuva {pct(w.tomorrow?.rainProbability)}.</p>
      )}

      <p className="weather-foot">
        {loading ? 'Atualizando…' : `Consultado às ${hhmm(w.fetchedAt)}`} · fonte {w.source}
      </p>
    </div>
  );
}
