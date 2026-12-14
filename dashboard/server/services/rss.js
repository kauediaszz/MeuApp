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
  return String(v).trim();
};

/** Interpreta RSS 2.0 ou Atom. Retorna itens { title, source, publishedAt, url }. */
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

export async function fetchFeed(url, { timeoutMs = 15000, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'Mozilla/5.0 (Meuapp Dashboard)', Accept: 'application/rss+xml, application/xml, text/xml, */*' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseFeed(await res.text());
}

/**
 * Busca todos os topicos. Falha em uma fonte nao afeta as outras (R7.4).
 * Retorna { news: {key: items[]}, errors: {key: mensagem} }.
 */
export async function collectNews(topics, { limit = 12, timeoutMs, fetchImpl, previous = {} } = {}) {
  const news = {};
  const errors = {};
  await Promise.all(
    topics.map(async (topic) => {
      const results = await Promise.allSettled(topic.feeds.map((u) => fetchFeed(u, { timeoutMs, fetchImpl })));
      const ok = results.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value);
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
