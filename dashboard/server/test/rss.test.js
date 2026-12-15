import { describe, expect, it, vi } from 'vitest';
import { collectNews, createLimiter, dedupeAndSort, fetchFeed, parseFeed } from '../services/rss.js';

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
      summary: '',
      publishedAt: '2026-12-14T12:00:00.000Z',
      url: 'https://g.com/1',
    });
  });

  it('decodifica entidades numericas no titulo (ex.: aspas &#8220; &#8221;)', () => {
    const xml = rss(item('Governo cria &#8220;escritório&#8221; &#x2013; veja', 'https://a.com/x', 'Mon, 14 Dec 2026 12:00:00 GMT', 'Fonte &amp; Cia'));
    const [a] = parseFeed(xml);
    expect(a.title).toBe('Governo cria “escritório” – veja');
    expect(a.source).toBe('Fonte & Cia');
  });

  it('resumo: tira HTML e entidades, corta em 200 e omite quando so repete o titulo (Google News)', () => {
    const long = 'palavra '.repeat(60);
    const xml = rss(
      `<item><title>Titulo A</title><link>https://a.com/1</link><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate><description><![CDATA[<p>Resumo &amp; <b>destaque</b>&nbsp;aqui</p>]]></description></item>` +
        `<item><title>Titulo B longo da noticia</title><link>https://a.com/2</link><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate><description><![CDATA[<a href="https://x">Titulo B longo da noticia</a>&nbsp;&nbsp;<font>Fonte</font>]]></description></item>` +
        `<item><title>Titulo C</title><link>https://a.com/3</link><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate><content:encoded><![CDATA[<p>${long}</p>]]></content:encoded></item>`,
    );
    const [a, b, c] = parseFeed(xml);
    expect(a.summary).toBe('Resumo & destaque aqui');
    expect(b.summary).toBe('');
    expect(c.summary.length).toBeLessThanOrEqual(200);
    expect(c.summary.endsWith('…')).toBe(true);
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

describe('429 do Google News: tentativas espacadas e limite de consultas simultaneas', () => {
  const okXml = rss(item('Noticia', 'https://n.com/1', 'Mon, 14 Dec 2026 12:00:00 GMT'));
  const resp = (status) => ({ ok: status === 200, status, text: async () => okXml });

  it('429 duas vezes e depois 200: tenta 3 vezes esperando 2 s e 6 s', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(resp(429)).mockResolvedValueOnce(resp(503)).mockResolvedValueOnce(resp(200));
    const sleep = vi.fn(async () => {});
    const items = await fetchFeed('https://f/rss', { fetchImpl, sleep });
    expect(items).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([2000, 6000]);
  });

  it('429 persistente: desiste na 3a tentativa com erro claro; 404 nao repete', async () => {
    const f429 = vi.fn().mockResolvedValue(resp(429));
    await expect(fetchFeed('https://f/rss', { fetchImpl: f429, sleep: async () => {} })).rejects.toThrow('HTTP 429');
    expect(f429).toHaveBeenCalledTimes(3);
    const f404 = vi.fn().mockResolvedValue(resp(404));
    await expect(fetchFeed('https://f/rss', { fetchImpl: f404, sleep: async () => {} })).rejects.toThrow('HTTP 404');
    expect(f404).toHaveBeenCalledTimes(1);
  });

  it('o limitador nunca passa do maximo de tarefas simultaneas', async () => {
    const limited = createLimiter(3);
    let running = 0;
    let peak = 0;
    await Promise.all(Array.from({ length: 12 }, () => limited(async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
    })));
    expect(peak).toBe(3);
  });

  it('collectNews respeita a concorrencia ao baixar muitos feeds', async () => {
    let running = 0;
    let peak = 0;
    const fetchImpl = async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
      return resp(200);
    };
    const topics = Array.from({ length: 10 }, (_, i) => ({ key: `T${i}`, feeds: [`https://f/${i}`] }));
    const { news } = await collectNews(topics, { fetchImpl, concurrency: 4 });
    expect(peak).toBeLessThanOrEqual(4);
    expect(Object.keys(news)).toHaveLength(10);
  });
});

describe('collectNews: varias fontes por topico', () => {
  const feedOf = (prefix, n, day) => rss(Array.from({ length: n }, (_, i) => item(`${prefix} ${i}`, `https://${prefix}.com/${i}`, `Mon, ${String(day - i).padStart(2, '0')} Dec 2026 12:00:00 GMT`)).join(''));
  const fetchImpl = vi.fn(async (url) => ({ ok: true, status: 200, text: async () => (url.includes('barulhenta') ? feedOf('barulhenta', 10, 28) : feedOf('calma', 3, 20)) }));

  it('perFeed limita cada fonte, mistura, ordena por data e deixa o topico equilibrado', async () => {
    const { news } = await collectNews([{ key: 'Nerd', feeds: ['https://barulhenta.com/rss', 'https://calma.com/rss'], perFeed: 2 }], { fetchImpl, limit: 12 });
    expect(news.Nerd.map((n) => n.title)).toEqual(['barulhenta 0', 'barulhenta 1', 'calma 0', 'calma 1']);
  });

  it('sem perFeed, a fonte barulhenta domina (comportamento anterior)', async () => {
    const { news } = await collectNews([{ key: 'X', feeds: ['https://barulhenta.com/rss', 'https://calma.com/rss'] }], { fetchImpl, limit: 5 });
    expect(news.X.filter((n) => n.title.startsWith('barulhenta'))).toHaveLength(5);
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
