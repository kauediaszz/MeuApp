import { describe, expect, it, vi } from 'vitest';
import { buildUrl, createWeatherService, describeWeather, fetchWeather, parseWeather } from '../services/weather.js';

const loc = { name: 'Rio de Janeiro, RJ', latitude: -22.9068, longitude: -43.1729 };

// 2 dias de dados horarios, agora = 2026-12-15 09:15
const hours = (day) => Array.from({ length: 24 }, (_, h) => `${day}T${String(h).padStart(2, '0')}:00`);
const api = () => ({
  current: { time: '2026-12-15T09:15', temperature_2m: 30.4, apparent_temperature: 38.7, weather_code: 2, is_day: 1 },
  hourly: {
    time: [...hours('2026-12-15'), ...hours('2026-12-16')],
    temperature_2m: Array.from({ length: 48 }, (_, i) => 20 + (i % 24) / 2),
    precipitation_probability: Array.from({ length: 48 }, (_, i) => i),
    weather_code: Array.from({ length: 48 }, () => 3),
  },
  daily: { time: ['2026-12-15', '2026-12-16'], temperature_2m_max: [31.6, 32.2], temperature_2m_min: [25.2, 24], precipitation_probability_max: [23, 100], weather_code: [51, 96] },
});

describe('describeWeather', () => {
  it('traduz codigos WMO e troca sol por lua a noite', () => {
    expect(describeWeather(0, 1)).toEqual({ label: 'Céu limpo', icon: '☀️' });
    expect(describeWeather(0, 0).icon).toBe('🌙');
    expect(describeWeather(63).label).toBe('Chuva');
    expect(describeWeather(999).label).toBe('Condição desconhecida');
  });
});

describe('parseWeather', () => {
  it('atual, min/max do dia, chance de chuva e restante do dia a cada 2 h', () => {
    const w = parseWeather(api());
    expect(w.current).toMatchObject({ temp: 30, feelsLike: 39, label: 'Parcialmente nublado', rainProbability: 9 });
    expect(w.today).toMatchObject({ min: 25, max: 32, rainProbability: 23, label: 'Garoa fraca' });
    expect(w.tomorrow).toMatchObject({ min: 24, max: 32, rainProbability: 100, label: 'Tempestade com granizo' });
    expect(w.rest.map((r) => r.time)).toEqual(['11:00', '13:00', '15:00', '17:00', '19:00', '21:00', '23:00']);
    expect(w.rest[0]).toMatchObject({ rainProbability: 11, label: 'Nublado' });
  });

  it('a noite nao inclui horas do dia seguinte no restante do dia', () => {
    const j = api();
    j.current.time = '2026-12-15T22:10';
    expect(parseWeather(j).rest).toEqual([]);
  });

  it('resposta inesperada: erro claro', () => {
    expect(() => parseWeather({})).toThrow(/inesperado/);
  });
});

describe('fetchWeather / servico', () => {
  const okRes = { ok: true, status: 200, json: async () => api() };

  it('monta a URL com coordenadas e fuso', () => {
    const u = buildUrl(loc, 'America/Sao_Paulo');
    expect(u).toContain('latitude=-22.9068');
    expect(u).toContain('longitude=-43.1729');
    expect(u).toContain('timezone=America%2FSao_Paulo');
  });

  it('cada get() faz uma NOVA requisicao (sem cache)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okRes);
    const svc = createWeatherService({ config: { weather: { location: loc }, timezone: 'America/Sao_Paulo' }, fetchImpl });
    await svc.get();
    await svc.get();
    await svc.get();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('falha: devolve o ultimo resultado marcado como antigo; sem resultado anterior, lanca erro', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(okRes).mockRejectedValue(new Error('offline'));
    const svc = createWeatherService({ config: { weather: { location: loc }, timezone: 'America/Sao_Paulo' }, fetchImpl });
    const first = await svc.get();
    expect(first.location).toBe('Rio de Janeiro, RJ');
    expect(first.stale).toBeUndefined();
    const second = await svc.get();
    expect(second).toMatchObject({ stale: true, staleReason: 'offline' });
    expect(second.current.temp).toBe(30);

    const cold = createWeatherService({ config: { weather: { location: loc }, timezone: 'America/Sao_Paulo' }, fetchImpl: vi.fn().mockRejectedValue(new Error('offline')) });
    await expect(cold.get()).rejects.toThrow('offline');
  });

  it('HTTP de erro vira mensagem clara', async () => {
    await expect(fetchWeather({ location: loc, timezone: 'America/Sao_Paulo', fetchImpl: async () => ({ ok: false, status: 429 }) })).rejects.toThrow(/HTTP 429/);
  });
});
