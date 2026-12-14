import { describe, expect, it, vi } from 'vitest';
import { collectNews, dedupeAndSort, parseFeed } from '../services/rss.js';

const rss = (items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed X</title>${items}</channel></rss>`;
const item = (title, link, date, source = '') =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate>${source ? `<source url="https://s.com">${source}</source>` : ''}</item>`;

describe('parseFeed', () => {
  it('le RSS com fonte do item', () => {
    const xml = rss(item('UFC 300 &amp; mais - Globo', 'https://g.com/1', 'Mon, 14 Dec 2026 12:00:00 GMT', 'Globo'));
    const [a] = parseFeed(xml);
    expect(a).toEqual({
      title: 'UFC 300 & mais - Globo',
      source: 'Globo',
      publishedAt: '2026-12-14T12:00:00.000Z',
      url: 'https://g.com/1',
    });
  });

  it('usa o titulo do feed quando nao ha source e ignora links nao-http', () => {
    const xml = rss(item('A', 'https://a.com', 'Mon, 14 Dec 2026 12:00:00 GMT') + item('B', 'javascript:x', 'Mon, 14 Dec 2026 12:00:00 GMT'));
    const list = parseFeed(xml);
    expect(list).toHaveLength(1);
    expect(list[0].source).toBe('Feed X');
  });

  it('le Atom', () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom F</title><entry><title>T</title><link rel="alternate" href="https://a.com/t"/><updated>2026-12-14T10:00:00Z</updated></entry></feed>`;
    expect(parseFeed(xml)[0]).toMatchObject({ title: 'T', source: 'Atom F', url: 'https://a.com/t' });
  });

  it('rejeita formato desconhecido', () => {
    expect(() => parseFeed('<html></html>')).toThrow();
  });
});

describe('dedupeAndSort', () => {
  it('remove duplicados (mesmo titulo sem sufixo da fonte, acentos ou URL) e ordena por data', () => {
    const list = [
      { title: 'Flamengo vence - UOL', source: 'UOL', publishedAt: '2026-12-14T10:00:00Z', url: 'https://a/1' },
      { title: 'Flamengo vence', source: 'Globo', publishedAt: '2026-12-14T11:00:00Z', url: 'https://b/2' },
      { title: 'Outra notícia', source: 'X', publishedAt: '2026-12-14T12:00:00Z', url: 'https://c/3' },
      { title: 'Titulo diferente', source: 'X', publishedAt: '2026-12-13T12:00:00Z', url: 'https://c/3' },
    ];
    const out = dedupeAndSort(list);
    expect(out.map((i) => i.url)).toEqual(['https://c/3', 'https://a/1']);
  });

  it('respeita o limite', () => {
    const list = Array.from({ length: 5 }, (_, i) => ({ title: `n${i}`, source: '', publishedAt: null, url: `https://x/${i}` }));
    expect(dedupeAndSort(list, 3)).toHaveLength(3);
  });
});

describe('collectNews', () => {
  const topics = [
    { key: 'A', feeds: ['https://ok/a'] },
    { key: 'B', feeds: ['https://fail/b'] },
  ];
  const fetchImpl = vi.fn(async (url) => {
    if (url.includes('fail')) throw new Error('rede caiu');
    return { ok: true, status: 200, text: async () => rss(item('Noticia', 'https://n.com/1', 'Mon, 14 Dec 2026 12:00:00 GMT')) };
  });

  it('uma fonte com falha nao derruba as outras e mantem o cache anterior', async () => {
    const previous = { B: [{ title: 'antiga', url: 'https://old' }] };
    const { news, errors } = await collectNews(topics, { fetchImpl, previous });
    expect(news.A).toHaveLength(1);
    expect(news.B).toEqual(previous.B);
    expect(errors.A).toBeUndefined();
    expect(errors.B).toMatch(/rede caiu/);
  });
});
