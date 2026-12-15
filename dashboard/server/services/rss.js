import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  processEntities: true,
});

const asArray = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const text = (v) => {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return text(v['#text']);
  return decodeEntities(String(v).trim());
};

const HTML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const normText = (s) => s.toLowerCase().replace(/[^a-z0-9\u00c0-\u017f]+/g, ' ').trim();

/** Decodifica entidades numericas (&#8220;), hexadecimais (&#x201C;) e as nomeadas comuns. */
export function decodeEntities(s) {
  const safe = (n) => {
    try {
      return String.fromCodePoint(n);
    } catch {
      return '';
    }
  };
  return String(s)
    .replace(/&#(\d+);/g, (_, n) => safe(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => safe(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => HTML_ENTITIES[n.toLowerCase()] ?? m);
}

/**
 * Resumo curto do item (sem HTML). Vazio quando o feed so repete o titulo,
 * como faz o Google News.
 */
export function summaryOf(raw, title) {
  const plain = decodeEntities(text(raw).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  const head = normText(title).slice(0, 30);
  if (head && normText(plain).startsWith(head)) return '';
  return plain.length > 200 ? `${plain.slice(0, 199).trimEnd()}…` : plain;
}

/** Interpreta RSS 2.0 ou Atom. Retorna itens { title, source, summary, publishedAt, url }. */
export function parseFeed(xml, fallbackSource = '') {
  const doc = parser.parse(xml);
  const channel = doc?.rss?.channel;
  const items = [];

  if (channel) {
    const feedTitle = text(channel.title) || fallbackSource;
    for (const it of asArray(channel.item)) {
      const url = text(it.link) || text(it.guid);
      const title = text(it.title);
      if (!title || !/^https?:\/\//i.test(url)) continue;
      const date = new Date(text(it.pubDate) || text(it['dc:date']));
      items.push({
        title,
        source: text(it.source) || feedTitle,
        summary: summaryOf(it.description || it['content:encoded'], title),
        publishedAt: Number.isNaN(date.getTime()) ? null : date.toISOString(),
        url,
      });
    }
    return items;
  }

  const feed = doc?.feed;
  if (feed) {
    const feedTitle = text(feed.title) || fallbackSource;
    for (const e of asArray(feed.entry)) {
      const links = asArray(e.link);
      const alt = links.find((l) => l?.['@_rel'] === 'alternate') || links[0];
      const url = alt?.['@_href'] || '';
      const title = text(e.title);
      if (!title || !/^https?:\/\//i.test(url)) continue;
      const date = new Date(text(e.published) || text(e.updated));
      items.push({
        title,
        source: feedTitle,
        summary: summaryOf(e.summary || e.content, title),
        publishedAt: Number.isNaN(date.getTime()) ? null : date.toISOString(),
        url,
      });
    }
    return items;
  }

  throw new Error('Formato de feed não reconhecido.');
}

/** Chave de deduplicacao: titulo sem acentos/pontuacao e sem o sufixo " - Fonte". */
export function dedupeKey(item) {
  let t = item.title;
  if (item.source) {
    const suffix = ` - ${item.source}`;
    if (t.toLowerCase().endsWith(suffix.toLowerCase())) t = t.slice(0, -suffix.length);
  }
  return t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Remove duplicados e ordena do mais novo para o mais antigo (R7.2). */
export function dedupeAndSort(items, limit = Infinity) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const keys = [dedupeKey(item), item.url];
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(item);
  }
  out.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
  return out.slice(0, limit);
}

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Baixa um feed. Em 429/5xx tenta de novo (3 tentativas no total) esperando 2 s e depois 6 s,
 * porque o Google News limita quando muitas consultas chegam juntas.
 */
export async function fetchFeed(url, { timeoutMs = 15000, fetchImpl = fetch, retryDelaysMs = [2000, 6000], sleep = defaultSleep } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetchImpl(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': 'Mozilla/5.0 (Meuapp Dashboard)', Accept: 'application/rss+xml, application/xml, text/xml, */*' },
    });
    if (res.ok) return parseFeed(await res.text());
    if (!RETRY_STATUS.has(res.status) || attempt >= retryDelaysMs.length) throw new Error(`HTTP ${res.status}`);
    await sleep(retryDelaysMs[attempt]);
  }
}

/** Limita quantas tarefas assincronas rodam ao mesmo tempo. */
export function createLimiter(max) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || queue.length === 0) return;
    active += 1;
    const { fn, resolve, reject } = queue.shift();
    fn().then(resolve, reject).finally(() => {
      active -= 1;
      next();
    });
  };
  return (fn) => new Promise((resolve, reject) => {
    queue.push({ fn, resolve, reject });
    next();
  });
}

/**
 * Busca todos os topicos. Falha em uma fonte nao afeta as outras (R7.4).
 * No maximo `concurrency` downloads ao mesmo tempo, para nao tomar 429 do Google News.
 * Retorna { news: {key: items[]}, errors: {key: mensagem} }.
 */
export async function collectNews(topics, { limit = 12, timeoutMs, fetchImpl, previous = {}, concurrency = 4, retryDelaysMs, sleep } = {}) {
  const news = {};
  const errors = {};
  const limited = createLimiter(concurrency);
  await Promise.all(
    topics.map(async (topic) => {
      const results = await Promise.allSettled(topic.feeds.map((u) => limited(() => fetchFeed(u, { timeoutMs, fetchImpl, retryDelaysMs, sleep }))));
      // perFeed: pega so os N mais recentes de CADA fonte antes de juntar, para uma fonte
      // que publica muito nao dominar o topico.
      const ok = results
        .filter((r) => r.status === 'fulfilled')
        .flatMap((r) => (topic.perFeed ? dedupeAndSort(r.value, topic.perFeed) : r.value));
      const failed = results.filter((r) => r.status === 'rejected');
      if (ok.length) news[topic.key] = dedupeAndSort(ok, limit);
      else news[topic.key] = previous[topic.key] || []; // mantem o ultimo resultado bom
      if (failed.length) {
        errors[topic.key] = failed.length === results.length
          ? `Não foi possível carregar: ${failed[0].reason?.message || 'erro desconhecido'}`
          : 'Algumas fontes falharam.';
      }
    }),
  );
  return { news, errors };
}
