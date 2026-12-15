import { XMLParser } from 'fast-xml-parser';
import { GeminiError, callWithRetry, defaultSleep, extractJson, validateJobs } from '../gemini.js';
import { inferMode } from './profile.js';

const UA = 'Mozilla/5.0 (Meuapp Dashboard; uso pessoal)';

// ---------- utilitarios ----------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeHtml(s = '') {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
const stripTags = (s = '') => decodeHtml(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

async function fetchRaw(url, { fetchImpl = fetch, timeoutMs = 15000, headers = {} } = {}) {
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}
const fetchJson = async (url, ctx, headers) => (await fetchRaw(url, { ...ctx, headers })).json();
const fetchText = async (url, ctx) => (await fetchRaw(url, ctx)).text();

// ---------- Lever ----------
const LEVER_MODE = { remote: 'Remoto', hybrid: 'Híbrido', onsite: 'Presencial' };
export function parseLever(list) {
  if (!Array.isArray(list)) throw new Error('Resposta do Lever inesperada.');
  return list
    .filter((p) => p?.text && p?.hostedUrl)
    .map((p) => ({
      title: p.text,
      location: p.categories?.location || (p.categories?.allLocations || []).join(', '),
      department: [p.categories?.team, p.categories?.department].filter(Boolean).join(' / '),
      mode: LEVER_MODE[p.workplaceType] || inferMode(p.text, p.categories?.location),
      url: p.hostedUrl,
      summary: (p.descriptionPlain || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    }));
}
async function lever(company, ctx) {
  return parseLever(await fetchJson(`https://api.lever.co/v0/postings/${encodeURIComponent(company.board)}?mode=json`, ctx));
}

// ---------- Greenhouse ----------
export function parseGreenhouse(data) {
  if (!Array.isArray(data?.jobs)) throw new Error('Resposta do Greenhouse inesperada.');
  return data.jobs
    .filter((j) => j?.title && j?.absolute_url)
    .map((j) => ({
      title: j.title,
      location: j.location?.name || '',
      mode: inferMode(j.title, j.location?.name),
      url: j.absolute_url,
      summary: '',
    }));
}
async function greenhouse(company, ctx) {
  return parseGreenhouse(await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(company.board)}/jobs`, ctx));
}

// ---------- InHire ----------
const INHIRE_MODE = { remote: 'Remoto', hybrid: 'Híbrido', onsite: 'Presencial', 'on-site': 'Presencial' };
export function parseInhire(data, tenant) {
  if (!Array.isArray(data?.jobsPage)) throw new Error('Resposta do InHire inesperada.');
  return data.jobsPage
    .filter((j) => j?.displayName && j?.jobId && (!j.status || j.status === 'published'))
    .map((j) => ({
      title: j.displayName,
      location: j.location === 'BR' ? 'Brasil' : j.location || '',
      mode: INHIRE_MODE[String(j.workplaceType || '').toLowerCase()] || '',
      url: `https://${tenant}.inhire.app/vagas/${j.jobId}`,
      summary: '',
    }));
}
async function inhire(company, ctx) {
  const data = await fetchJson('https://api.inhire.app/job-posts/public/pages', ctx, { 'X-Tenant': company.tenant });
  return parseInhire(data, company.tenant);
}

// ---------- JazzHR (applytojob.com) ----------
export function parseJazzHr(html) {
  const jobs = [];
  const seen = new Set();
  const re = /<a\b[^>]*href="([^"]*applytojob\.com\/apply\/[^"#?]+[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const url = decodeHtml(m[1]);
    const title = stripTags(m[2]);
    if (!title || seen.has(url) || /^(apply|candidate-se|saiba mais)/i.test(title)) continue;
    seen.add(url);
    const tail = html.slice(m.index, m.index + 1200);
    // Tabela padrao (resumator-*) ou lista antiga com icones.
    const loc = tail.match(/resumator-job-location-column"[^>]*>([^<]*)</i) || tail.match(/fa-map-marker[^>]*>\s*<\/i>\s*([^<]+)/i);
    const dept = tail.match(/resumator-department-column"[^>]*>([^<]*)</i) || tail.match(/fa-sitemap[^>]*>\s*<\/i>\s*([^<]+)/i);
    jobs.push({
      title,
      location: loc ? decodeHtml(loc[1]).trim() : '',
      department: dept ? decodeHtml(dept[1]).trim() : '',
      mode: inferMode(title, loc?.[1]),
      url,
      summary: '',
    });
  }
  return jobs;
}
async function jazzhr(company, ctx) {
  const jobs = parseJazzHr(await fetchText(company.url, ctx));
  return jobs;
}

// ---------- RSS (ProgramaThor etc.) ----------
const xml = new XMLParser({ ignoreAttributes: true, processEntities: true });
const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
export function parseJobsRss(text) {
  const items = asArray(xml.parse(text)?.rss?.channel?.item);
  return items
    .map((it) => {
      const rawTitle = String(it.title ?? '').trim();
      const url = String(it.link ?? '').trim();
      const description = String(it.description ?? '').replace(/\s+/g, ' ').trim();
      const tags = (rawTitle.match(/#[^#]+/g) || []).map((t) => t.trim().slice(1));
      const title = rawTitle.replace(/^Vaga:\s*/i, '').replace(/\s+#.*$/, '').trim();
      return { title, tags, url, description };
    })
    .filter((j) => j.title && /^https?:\/\//i.test(j.url))
    .map((j) => ({
      title: j.title,
      tags: j.tags, // hashtags do titulo (#Junior, #Pleno, #Back-End): so decidem o nivel se o titulo nao disser
      location: '',
      mode: inferMode(j.description.slice(0, 600)),
      url: j.url,
      summary: j.description.slice(0, 200),
    }));
}
async function rss(company, ctx) {
  return parseJobsRss(await fetchText(company.url, ctx));
}

// ---------- Pagina qualquer + Gemini como extrator ----------
const PAGE_CHARS = 14000;

/** Texto visivel e links da pagina. */
export function readPage(html, pageUrl) {
  const clean = html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ');
  const links = [];
  const seen = new Set();
  const re = /<a\b[^>]*href="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(clean))) {
    let abs;
    try {
      abs = new URL(decodeHtml(m[1]), pageUrl).href;
    } catch {
      continue;
    }
    if (!/^https?:/i.test(abs) || seen.has(abs)) continue;
    seen.add(abs);
    links.push({ url: abs, text: stripTags(m[2]).slice(0, 140) });
  }
  const text = stripTags(clean).slice(0, PAGE_CHARS);
  return { text, links };
}

const norm = (s) =>
  String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function buildPagePrompt(company, pageUrl, { text, links }) {
  return [
    `Esta é a página de vagas da empresa "${company.name}" (${pageUrl}).`,
    'Extraia SOMENTE as vagas que estão escritas no texto ou nos links abaixo. Nunca invente vaga, cargo ou link.',
    'Se não houver nenhuma vaga aberta, responda com um array vazio [].',
    '"url" deve ser exatamente um dos links listados (ou a própria página, se a vaga não tiver link próprio).',
    '"mode" deve ser "Remoto", "Híbrido", "Presencial" ou "" se não estiver dito.',
    'Responda SOMENTE com um array JSON: [{"title":"","company":"","location":"","mode":"","url":"","summary":""}]',
    '',
    'LINKS:',
    ...links.slice(0, 120).map((l) => `- ${l.text || '(sem texto)'} -> ${l.url}`),
    '',
    'TEXTO DA PÁGINA:',
    text,
  ].join('\n');
}

/**
 * Confere a resposta do Gemini contra a pagina: o titulo precisa aparecer no texto e
 * o link precisa ser um dos links da pagina. O que nao bater e descartado (anti-invencao).
 */
export function verifyAgainstPage(jobs, company, pageUrl, page) {
  const pageText = norm(page.text);
  const allowed = new Set([...page.links.map((l) => l.url), pageUrl]);
  return jobs
    .filter((j) => allowed.has(j.url) && pageText.includes(norm(j.title)))
    .map((j) => ({ ...j, company: company.name }));
}

async function page(company, ctx) {
  const { config, fetchImpl, sleep = defaultSleep, logger } = ctx;
  if (!config?.gemini?.apiKey) throw new SkipSource('Precisa da chave do Gemini (GEMINI_API_KEY).');
  if (!company.url) throw new SkipSource('Sem URL configurada.');
  const content = readPage(await fetchText(company.url, ctx), company.url);
  const prompt = buildPagePrompt(company, company.url, content);
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const reply = await callWithRetry({ config: config.gemini, prompt, grounded: false, fetchImpl, sleep, logger });
      const parsed = validateJobs(extractJson(reply), 40);
      if (!parsed.ok) throw new GeminiError(parsed.error);
      return verifyAgainstPage(parsed.jobs, company, company.url, content);
    } catch (err) {
      lastError = err;
      if (err instanceof GeminiError && err.status && !err.retryable) throw err;
    }
  }
  throw lastError;
}

export class SkipSource extends Error {}

export const ADAPTERS = { lever, greenhouse, inhire, jazzhr, rss, page };
