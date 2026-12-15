import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { WEEKDAYS } from '../data/greetings.js';
import { dateKey } from '../hooks/useReminders.js';
import Popup from './Popup.jsx';

const DOW = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** Popup de um dia: lista os lembretes dele e cria um novo (motivo + cor). */
function DayReminders({ date, reminders, onClose }) {
  const { palette, byDate } = reminders;
  const [text, setText] = useState('');
  const [color, setColor] = useState('blue');
  const [saving, setSaving] = useState(false);
  const list = byDate.get(date) ?? [];
  const [y, m, d] = date.split('-').map(Number);
  const long = new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  const colorOf = (key) => palette.find((p) => p.key === key);

  async function submit(e) {
    e.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    const ok = await reminders.add({ date, text, color });
    setSaving(false);
    if (ok) setText('');
  }

  return (
    <Popup title="Lembretes" onClose={onClose} width={440}>
      <div className="rem-pop">
        <p className="rem-date">{long}</p>
        {reminders.error && <p className="banner-error" role="alert">{reminders.error}</p>}
        {list.length === 0 ? (
          <p className="empty">Nenhum lembrete neste dia.</p>
        ) : (
          <ul className="rem-list">
            {list.map((r) => (
              <li key={r.id}>
                <span className="rem-chip" style={{ background: colorOf(r.color)?.hex, color: colorOf(r.color)?.ink }}>{r.text}</span>
                <button type="button" className="btn btn--sm btn--danger" aria-label={`Excluir o lembrete ${r.text}`} onClick={() => reminders.remove(r.id)}>Excluir</button>
              </li>
            ))}
          </ul>
        )}
        <form className="rem-form" onSubmit={submit}>
          <label className="field">
            <span>Novo lembrete</span>
            <input type="text" value={text} maxLength={80} autoFocus placeholder="Ex.: Reunião com cliente, aniversário…" onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="swatches" role="radiogroup" aria-label="Cor do lembrete">
            {palette.map((p) => (
              <button key={p.key} type="button" role="radio" aria-checked={color === p.key} aria-label={p.key} title={p.key} className={`swatch ${color === p.key ? 'is-on' : ''}`} style={{ background: p.hex }} onClick={() => setColor(p.key)} />
            ))}
          </div>
          <div className="row end">
            <button type="button" className="btn" onClick={onClose}>Fechar</button>
            <button type="submit" className="btn btn--primary" disabled={!text.trim() || saving}>{saving ? 'Salvando…' : 'Adicionar'}</button>
          </div>
        </form>
      </div>
    </Popup>
  );
}

/**
 * Relogio em tempo real, data e calendario do mes com o dia atual destacado (R8.1).
 * Clicar num dia abre os lembretes dele; os de hoje aparecem em destaque ao lado da hora.
 */
export default function ClockCalendar({ reminders }) {
  const now = useNow();
  const [offset, setOffset] = useState(0); // meses a partir do atual
  const [picked, setPicked] = useState(null); // AAAA-MM-DD aberto no popup

  const shown = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const todayKey = dateKey(now);

  const cells = useMemo(() => {
    const first = new Date(year, month, 1).getDay();
    const days = new Date(year, month + 1, 0).getDate();
    return [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  }, [year, month]);

  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = now.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  const monthName = shown.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const colorOf = (key) => reminders.palette.find((p) => p.key === key);
  const todays = reminders.byDate.get(todayKey) ?? [];

  return (
    <div className="clock-cal">
      <div className="clock-row">
        <div className="clock" aria-label={`Hora atual ${time}`}>{time}</div>
        {todays.length > 0 && (
          <div className="rem-today" aria-label="Lembretes de hoje">
            {todays.map((r) => (
              <button key={r.id} type="button" className="rem-chip rem-chip--big" style={{ background: colorOf(r.color)?.hex, color: colorOf(r.color)?.ink }} title="Abrir lembretes de hoje" onClick={() => setPicked(todayKey)}>
                {r.text}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="clock-date">{WEEKDAYS[now.getDay()]}, {date}</p>
      <div className="cal-head">
        <button type="button" className="kbtn" aria-label="Mês anterior" onClick={() => setOffset((o) => o - 1)}>◀</button>
        <p className="cal-month">{monthName}</p>
        <button type="button" className="kbtn" aria-label="Próximo mês" onClick={() => setOffset((o) => o + 1)}>▶</button>
        {offset !== 0 && <button type="button" className="btn btn--sm" onClick={() => setOffset(0)}>Hoje</button>}
      </div>
      <div className="cal-grid" role="grid" aria-label={`Calendário de ${monthName}`}>
        {DOW.map((d, i) => (
          <span key={i} className="cal-dow" role="columnheader">{d}</span>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <span key={i} role="gridcell" />;
          const key = dateKey(new Date(year, month, d));
          const list = reminders.byDate.get(key) ?? [];
          const isToday = key === todayKey;
          return (
            <button
              key={i}
              type="button"
              role="gridcell"
              className={`cal-day ${isToday ? 'is-today' : ''}`}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${d} de ${monthName}${list.length ? `, ${list.length} lembrete(s): ${list.map((r) => r.text).join(', ')}` : ''}`}
              title={list.map((r) => r.text).join(' · ') || 'Adicionar lembrete'}
              onClick={() => setPicked(key)}
            >
              {d}
              {list.length > 0 && (
                <span className="cal-dots" aria-hidden="true">
                  {list.slice(0, 3).map((r) => <i key={r.id} style={{ background: colorOf(r.color)?.hex }} />)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <AnimatePresence>{picked && <DayReminders key={picked} date={picked} reminders={reminders} onClose={() => setPicked(null)} />}</AnimatePresence>
    </div>
  );
}
