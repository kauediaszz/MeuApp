import { useEffect, useMemo, useState } from 'react';
import { WEEKDAYS } from '../data/greetings.js';

const DOW = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** Relogio em tempo real, data e calendario do mes com o dia atual destacado (R8.1). */
export default function ClockCalendar() {
  const now = useNow();
  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();

  const cells = useMemo(() => {
    const first = new Date(year, month, 1).getDay();
    const days = new Date(year, month + 1, 0).getDate();
    return [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  }, [year, month]);

  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = now.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  const monthName = now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  return (
    <div className="clock-cal">
      <div className="clock" aria-label={`Hora atual ${time}`}>{time}</div>
      <p className="clock-date">{WEEKDAYS[now.getDay()]}, {date}</p>
      <p className="cal-month">{monthName}</p>
      <div className="cal-grid" role="grid" aria-label={`Calendário de ${monthName}`}>
        {DOW.map((d, i) => (
          <span key={i} className="cal-dow" role="columnheader">{d}</span>
        ))}
        {cells.map((d, i) => (
          <span key={i} role="gridcell" className={`cal-day ${d === today ? 'is-today' : ''}`} aria-current={d === today ? 'date' : undefined}>
            {d ?? ''}
          </span>
        ))}
      </div>
    </div>
  );
}
