/**
 * Previsao do tempo via Open-Meteo (gratuito, sem chave, dados reais).
 * Cada chamada faz uma nova requisicao: nao ha cache aqui, de proposito (botao "Atualizar").
 */
const ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

// Codigos WMO -> [descricao, icone]
const WMO = {
  0: ['Céu limpo', '☀️'],
  1: ['Quase limpo', '🌤️'],
  2: ['Parcialmente nublado', '⛅'],
  3: ['Nublado', '☁️'],
  45: ['Neblina', '🌫️'],
  48: ['Neblina com geada', '🌫️'],
  51: ['Garoa fraca', '🌦️'],
  53: ['Garoa', '🌦️'],
  55: ['Garoa forte', '🌧️'],
  56: ['Garoa congelante', '🌧️'],
  57: ['Garoa congelante forte', '🌧️'],
  61: ['Chuva fraca', '🌧️'],
  63: ['Chuva', '🌧️'],
  65: ['Chuva forte', '🌧️'],
  66: ['Chuva congelante', '🌧️'],
  67: ['Chuva congelante forte', '🌧️'],
  71: ['Neve fraca', '🌨️'],
  73: ['Neve', '🌨️'],
  75: ['Neve forte', '❄️'],
  77: ['Grãos de neve', '🌨️'],
  80: ['Pancadas de chuva fracas', '🌦️'],
  81: ['Pancadas de chuva', '🌧️'],
  82: ['Pancadas de chuva fortes', '⛈️'],
  85: ['Pancadas de neve', '🌨️'],
  86: ['Pancadas de neve fortes', '❄️'],
  95: ['Tempestade', '⛈️'],
  96: ['Tempestade com granizo', '⛈️'],
  99: ['Tempestade com granizo forte', '⛈️'],
};

export function describeWeather(code, isDay = 1) {
  const [label, icon] = WMO[code] ?? ['Condição desconhecida', '❔'];
  // Ceu limpo de noite vira lua.
  return { label, icon: !isDay && (code === 0 || code === 1) ? '🌙' : icon };
}

const round = (n) => (Number.isFinite(n) ? Math.round(n) : null);

export function buildUrl(location, timezone) {
  const q = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day',
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
    timezone,
    forecast_days: '2',
  });
  return `${ENDPOINT}?${q}`;
}

/** Converte a resposta do Open-Meteo no formato usado pela tela. */
export function parseWeather(j, { hoursAhead = 8, stepHours = 2 } = {}) {
  if (!j?.current || !j?.daily?.time?.length || !j?.hourly?.time?.length) throw new Error('Resposta do Open-Meteo em formato inesperado.');
  const { current, daily, hourly } = j;
  const hourIdx = hourly.time.findIndex((t) => t.slice(0, 13) === current.time.slice(0, 13));
  const today = current.time.slice(0, 10);

  // Restante do dia: de hora em hora a cada `stepHours`, ate meia-noite.
  const rest = [];
  for (let i = hourIdx + stepHours; i >= 0 && i < hourly.time.length && rest.length < hoursAhead; i += stepHours) {
    if (hourly.time[i].slice(0, 10) !== today) break;
    const d = describeWeather(hourly.weather_code[i], Number(hourly.time[i].slice(11, 13)) >= 6 && Number(hourly.time[i].slice(11, 13)) < 18 ? 1 : 0);
    rest.push({ time: hourly.time[i].slice(11, 16), temp: round(hourly.temperature_2m[i]), rainProbability: hourly.precipitation_probability?.[i] ?? null, ...d });
  }

  const day = (i) => ({
    date: daily.time[i],
    min: round(daily.temperature_2m_min[i]),
    max: round(daily.temperature_2m_max[i]),
    rainProbability: daily.precipitation_probability_max?.[i] ?? null,
    ...describeWeather(daily.weather_code[i], 1),
  });

  return {
    current: {
      temp: round(current.temperature_2m),
      feelsLike: round(current.apparent_temperature),
      rainProbability: hourIdx >= 0 ? hourly.precipitation_probability?.[hourIdx] ?? null : null,
      time: current.time,
      ...describeWeather(current.weather_code, current.is_day),
    },
    today: day(0),
    tomorrow: daily.time.length > 1 ? day(1) : null,
    rest,
  };
}

export async function fetchWeather({ location, timezone, fetchImpl = fetch, timeoutMs = 15000, now = () => new Date() }) {
  const res = await fetchImpl(buildUrl(location, timezone), { headers: { 'User-Agent': 'Mozilla/5.0 (Meuapp Dashboard)', Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Open-Meteo respondeu HTTP ${res.status}`);
  return { location: location.name, source: 'Open-Meteo', fetchedAt: now().toISOString(), ...parseWeather(await res.json()) };
}

/** Guarda so o ultimo resultado bom, usado quando a consulta nova falha. */
export function createWeatherService({ config, fetchImpl = fetch, logger }) {
  let last = null;
  return {
    async get() {
      try {
        last = await fetchWeather({ location: config.weather.location, timezone: config.timezone, fetchImpl });
        return last;
      } catch (err) {
        logger?.error('Falha ao consultar o clima', err);
        if (last) return { ...last, stale: true, staleReason: err.message };
        throw err;
      }
    },
  };
}
