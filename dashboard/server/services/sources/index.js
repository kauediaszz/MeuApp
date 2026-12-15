import fs from 'node:fs/promises';
import { ADAPTERS, SkipSource } from './adapters.js';
import { matchesProfile } from './profile.js';

/** Le companies.json. Arquivo ausente ou invalido: lista vazia + erro claro. */
export async function loadCompanies(file) {
  let raw;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    throw new Error(`Não consegui ler ${file}: ${err.code || err.message}`);
  }
  let list;
  try {
    list = JSON.parse(raw);
  } catch (err) {
    throw new Error(`companies.json inválido: ${err.message}`);
  }
  if (!Array.isArray(list)) throw new Error('companies.json precisa ser uma lista.');
  return list.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.type === 'string');
}

function normalize(raw, company, previousByUrl, nowIso) {
  return {
    title: String(raw.title || '').trim(),
    company: company.name,
    companyId: company.id,
    location: String(raw.location || '').trim(),
    mode: String(raw.mode || '').trim(),
    url: raw.url,
    summary: String(raw.summary || '').trim().slice(0, 300),
    tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 6) : [],
    source: company.type,
    firstSeenAt: previousByUrl.get(raw.url)?.firstSeenAt || nowIso,
  };
}

/**
 * Coleta vagas de todas as empresas. Cada fonte e isolada: uma falha nao derruba as outras,
 * e quando ela falha mantemos as vagas dela que ja estavam no cache.
 * Fontes "page" (Gemini como extrator) rodam uma de cada vez para respeitar o limite de taxa.
 * Retorna { jobs, sources } com o status de cada fonte.
 */
export async function collectJobs({ companies, config, previousJobs = [], fetchImpl = fetch, sleep, logger, now = new Date() }) {
  const nowIso = now.toISOString();
  const previousByUrl = new Map(previousJobs.map((j) => [j.url, j]));
  const ctx = { config, fetchImpl, sleep, logger, timeoutMs: 15000 };
  const sources = [];
  const jobs = [];

  async function run(company) {
    const base = { id: company.id, name: company.name, type: company.type, found: 0, kept: 0, error: '' };
    const adapter = ADAPTERS[company.type];
    if (!adapter) {
      sources.push({ ...base, status: 'error', error: `Tipo de fonte desconhecido: ${company.type}` });
      return;
    }
    try {
      const rawList = await adapter(company, ctx);
      const mapped = rawList
        .filter((r) => r?.title && r?.url)
        .map((r) => ({ raw: r, job: normalize(r, company, previousByUrl, nowIso) }));
      const kept = mapped.filter(({ raw, job }) => matchesProfile({ ...job, department: raw.department, tags: raw.tags }));
      jobs.push(...kept.map((k) => k.job));
      sources.push({ ...base, status: 'ok', found: mapped.length, kept: kept.length });
    } catch (err) {
      if (err instanceof SkipSource) {
        sources.push({ ...base, status: 'skipped', error: err.message });
        return;
      }
      logger?.error(`Fonte de vagas "${company.name}" falhou`, err);
      const cached = previousJobs.filter((j) => j.companyId === company.id);
      jobs.push(...cached);
      sources.push({ ...base, status: 'error', kept: cached.length, error: err.message, usedCache: cached.length > 0 });
    }
  }

  const enabled = companies.filter((c) => c.enabled !== false);
  for (const c of companies.filter((x) => x.enabled === false)) {
    sources.push({ id: c.id, name: c.name, type: c.type, status: 'disabled', found: 0, kept: 0, error: c.note || 'Desativada.' });
  }
  await Promise.all(enabled.filter((c) => c.type !== 'page').map(run));
  for (const c of enabled.filter((x) => x.type === 'page')) await run(c);

  // Remove duplicados por URL e deixa as mais novas primeiro.
  const unique = [...new Map(jobs.map((j) => [j.url, j])).values()];
  unique.sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt) || a.company.localeCompare(b.company) || a.title.localeCompare(b.title));
  sources.sort((a, b) => companies.findIndex((c) => c.id === a.id) - companies.findIndex((c) => c.id === b.id));
  return { jobs: unique, sources };
}
