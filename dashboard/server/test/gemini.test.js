import { describe, expect, it, vi } from 'vitest';
import { buildPrompt, extractJson, fetchJobs, validateJobs } from '../services/gemini.js';

const profile = { areas: ['Front-end', 'QA'], levels: ['Júnior', 'Pleno'], locations: ['Remoto'], maxResults: 5 };
const job = (n) => ({
  title: `Dev ${n}`,
  company: 'Acme',
  location: 'Remoto',
  mode: 'Remoto',
  url: `https://acme.com/vaga/${n}`,
  summary: 'Resumo',
});
const geminiReply = (text) => ({
  ok: true,
  status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
});

describe('extractJson', () => {
  it('le JSON puro, com cerca de markdown e com texto em volta', () => {
    expect(extractJson('[{"a":1}]')).toEqual([{ a: 1 }]);
    expect(extractJson('```json\n[{"a":1}]\n```')).toEqual([{ a: 1 }]);
    expect(extractJson('Aqui está:\n[{"a":1}]\nBoa sorte!')).toEqual([{ a: 1 }]);
  });
  it('falha quando nao ha JSON', () => {
    expect(() => extractJson('sem json aqui')).toThrow();
  });
});

describe('validateJobs', () => {
  it('aceita lista valida e objeto { jobs }', () => {
    expect(validateJobs([job(1)]).jobs).toHaveLength(1);
    expect(validateJobs({ jobs: [job(1)] }).jobs).toHaveLength(1);
  });
  it('descarta itens sem titulo, URL invalida/nao-http e duplicados', () => {
    const r = validateJobs([job(1), job(1), { ...job(2), url: 'javascript:alert(1)' }, { ...job(3), title: '' }, 'x']);
    expect(r.ok).toBe(true);
    expect(r.jobs.map((j) => j.title)).toEqual(['Dev 1']);
  });
  it('reprova quando nada presta ou nao e lista', () => {
    expect(validateJobs([{ title: 'x', url: 'ftp://x' }]).ok).toBe(false);
    expect(validateJobs({ foo: 1 }).ok).toBe(false);
    expect(validateJobs('texto').ok).toBe(false);
  });
  it('lista vazia e valida', () => {
    expect(validateJobs([])).toEqual({ ok: true, jobs: [] });
  });
});

describe('buildPrompt', () => {
  it('inclui niveis, areas e exige JSON', () => {
    const p = buildPrompt(profile, '2026-12-14');
    expect(p).toContain('Júnior, Pleno');
    expect(p).toContain('Front-end, QA');
    expect(p).toContain('array JSON');
  });
});

describe('fetchJobs', () => {
  const config = { apiKey: 'k', model: 'm', grounding: false, timeoutMs: 1000 };

  it('sem chave: erro claro', async () => {
    await expect(fetchJobs({ config: { ...config, apiKey: '' }, profile })).rejects.toThrow(/GEMINI_API_KEY/);
  });

  it('sucesso: envia a chave por header e nao na URL', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(geminiReply(JSON.stringify([job(1)])));
    const r = await fetchJobs({ config, profile, fetchImpl });
    expect(r.jobs).toHaveLength(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).not.toContain('k');
    expect(init.headers['x-goog-api-key']).toBe('k');
    expect(JSON.parse(init.body).generationConfig.responseMimeType).toBe('application/json');
  });

  it('JSON invalido: tenta uma segunda vez e aceita', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(geminiReply('nao sou json'))
      .mockResolvedValueOnce(geminiReply(JSON.stringify([job(2)])));
    const r = await fetchJobs({ config, profile, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(r.jobs[0].title).toBe('Dev 2');
  });

  it('JSON invalido duas vezes: lanca erro (o cache anterior e mantido por quem chama)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(geminiReply('lixo'));
    await expect(fetchJobs({ config, profile, fetchImpl })).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('erro de autenticacao nao e repetido', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: { message: 'API key inválida' } }) });
    await expect(fetchJobs({ config, profile, fetchImpl })).rejects.toThrow(/403.*API key inválida/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('grounding sem cota (429): repete sem busca; 429 sem grounding nao e repetido', async () => {
    const quota = { ok: false, status: 429, json: async () => ({ error: { message: 'quota' } }) };
    const fetchImpl = vi.fn().mockResolvedValueOnce(quota).mockResolvedValueOnce(geminiReply(JSON.stringify([job(4)])));
    const r = await fetchJobs({ config: { ...config, grounding: true }, profile, fetchImpl });
    expect(r.grounded).toBe(false);
    expect(r.jobs).toHaveLength(1);

    // sem grounding, 429 e tratado como limite de taxa: 3 tentativas e depois erro
    const only429 = vi.fn().mockResolvedValue(quota);
    await expect(fetchJobs({ config, profile, fetchImpl: only429, sleep: async () => {} })).rejects.toThrow(/429/);
    expect(only429).toHaveBeenCalledTimes(3);
  });

  it('503 passageiro: ate 3 tentativas com esperas de 5s e 15s e depois sucesso', async () => {
    const down = { ok: false, status: 503, json: async () => ({ error: { message: 'overloaded' } }) };
    const fetchImpl = vi.fn().mockResolvedValueOnce(down).mockResolvedValueOnce(down).mockResolvedValueOnce(geminiReply(JSON.stringify([job(5)])));
    const sleep = vi.fn(async () => {});
    const r = await fetchJobs({ config, profile, fetchImpl, sleep });
    expect(r.jobs[0].title).toBe('Dev 5');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([5000, 15000]);
  });

  it('503 persistente: desiste depois de 3 tentativas, sem repetir tudo de novo', async () => {
    const down = { ok: false, status: 503, json: async () => ({ error: { message: 'overloaded' } }) };
    const fetchImpl = vi.fn().mockResolvedValue(down);
    await expect(fetchJobs({ config, profile, fetchImpl, sleep: async () => {} })).rejects.toThrow(/503/);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('429 com grounding nao espera: vai direto para o fallback sem busca', async () => {
    const quota = { ok: false, status: 429, json: async () => ({ error: { message: 'quota' } }) };
    const fetchImpl = vi.fn().mockResolvedValueOnce(quota).mockResolvedValueOnce(geminiReply(JSON.stringify([job(6)])));
    const sleep = vi.fn(async () => {});
    const r = await fetchJobs({ config: { ...config, grounding: true }, profile, fetchImpl, sleep });
    expect(r.grounded).toBe(false);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('grounding recusado (400): repete sem busca', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { message: 'tool not supported' } }) })
      .mockResolvedValueOnce(geminiReply(JSON.stringify([job(3)])));
    const r = await fetchJobs({ config: { ...config, grounding: true }, profile, fetchImpl });
    expect(r.grounded).toBe(false);
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).tools).toBeDefined();
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body).tools).toBeUndefined();
  });
});
