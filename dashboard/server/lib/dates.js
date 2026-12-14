/** Data (YYYY-MM-DD) no fuso informado. Usa en-CA porque ele formata assim. */
export function todayInTz(tz = 'America/Sao_Paulo', now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
