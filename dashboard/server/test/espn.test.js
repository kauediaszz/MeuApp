import { describe, expect, it, vi } from 'vitest';
import { createTeamsService, fetchTeamOverview, parseGames, parseNews, parseStandings, pickStandingsWindow } from '../services/espn.js';

// ---- fixtures no formato real da ESPN ----
const team = (id, abbr, name) => ({ id: String(id), abbreviation: abbr, displayName: name, logos: [{ href: `https://logo/${abbr}.png`, rel: ['full', 'default'] }] });
const BOS = team(2, 'BOS', 'Boston Celtics');
const game = (id, date, opp, mine, theirs, { done = true, home = true } = {}) => ({
  id,
  date,
  seasonType: { name: 'Regular Season' },
  competitions: [
    {
      status: { type: { completed: done } },
      competitors: [
        { homeAway: home ? 'home' : 'away', winner: done && mine > theirs, score: { displayValue: String(mine) }, team: BOS },
        { homeAway: home ? 'away' : 'home', winner: done && theirs > mine, score: { displayValue: String(theirs) }, team: opp },
      ],
    },
  ],
});
const schedule = {
  team: { displayName: 'Boston Celtics', recordSummary: '18-8', standingSummary: '1st in Eastern Conference', logos: BOS.logos },
  events: [
    game('1', '2026-12-01T00:00Z', team(10, 'MIA', 'Miami Heat'), 100, 90),
    game('2', '2026-12-12T01:00Z', team(11, 'SA', 'San Antonio Spurs'), 94, 84),
    game('3', '2026-12-13T20:00Z', team(12, 'BKN', 'Brooklyn Nets'), 115, 105, { home: false }),
    game('4', '2026-12-15T00:30Z', team(27, 'WSH', 'Washington Wizards'), 134, 103),
    game('5', '2026-12-10T00:00Z', team(13, 'NYK', 'New York Knicks'), 98, 101), // derrota
    game('6', '2026-12-20T00:00Z', team(14, 'CHI', 'Chicago Bulls'), 0, 0, { done: false }), // futuro
  ],
};

const entry = (t, wins, losses, seed) => ({
  team: t,
  stats: [
    { name: 'wins', value: wins },
    { name: 'losses', value: losses },
    { name: 'winPercent', value: wins / (wins + losses) },
    { name: 'playoffSeed', value: seed },
    { name: 'gamesBehind', displayValue: '1.5' },
    { name: 'streak', displayValue: 'W3' },
  ],
});
const standingsOf = (ids) => ({
  children: [
    { name: 'Western Conference', standings: { entries: [entry(team(99, 'LAL', 'Lakers'), 10, 10, 1)] } },
    {
      name: 'Eastern Conference',
      // fora de ordem de proposito: a classificacao deve ordenar pelo seed
      standings: { entries: ids.map((id, i) => entry(team(id, `T${id}`, `Time ${id}`), 20 - i, 5 + i, i + 1)).reverse() },
    },
  ],
});
const REAL_IDS = [5, 2, 7, 8, 9, 10]; // seed 1..6 -> o time 2 (Celtics) e o 2o

describe('parseGames', () => {
  it('traz os 3 jogos encerrados mais recentes, do mais novo ao mais antigo, com resultado', () => {
    const g = parseGames(schedule, 2);
    expect(g.map((x) => x.id)).toEqual(['4', '3', '2']);
    expect(g[0]).toMatchObject({ opponent: { name: 'Washington Wizards', abbr: 'WSH' }, score: { team: 134, opponent: 103 }, result: 'W', home: true });
    expect(g[1]).toMatchObject({ home: false, result: 'W' });
  });
  it('detecta derrota e ignora jogo futuro', () => {
    const g = parseGames(schedule, 2, 10);
    expect(g.find((x) => x.id === '5')).toMatchObject({ result: 'L', score: { team: 98, opponent: 101 } });
    expect(g.some((x) => x.id === '6')).toBe(false);
  });
  it('formato inesperado: erro claro', () => {
    expect(() => parseGames({}, 2)).toThrow(/inesperado/);
  });
});

describe('parseNews', () => {
  const art = (headline, published, { teamId = 2, type = 'Story', url = `https://espn.com/${headline}` } = {}) => ({
    headline,
    description: `${headline} descricao`,
    published,
    type,
    links: { web: { href: url } },
    categories: [{ type: 'league' }, { type: 'team', teamId }],
  });
  const feed = { articles: [art('Antiga', '2026-12-10T00:00Z'), art('Nova', '2026-12-15T10:00Z'), art('Media', '2026-12-15T12:00Z', { type: 'Media' }), art('Meio', '2026-12-12T00:00Z'), art('Outro time', '2026-12-15T13:00Z', { teamId: 5 }), { headline: 'Sem link', published: '2026-12-15T00:00Z', categories: [] }] };

  it('so do time, 3 mais recentes, prefere materias a videos', () => {
    const n = parseNews(feed, 2);
    expect(n.map((x) => x.title)).toEqual(['Nova', 'Meio', 'Antiga']);
    expect(n[0]).toMatchObject({ description: 'Nova descricao', url: 'https://espn.com/Nova', publishedAt: '2026-12-15T10:00Z' });
  });
  it('completa com videos quando faltam materias', () => {
    const n = parseNews({ articles: [art('Unica', '2026-12-15T10:00Z'), art('Video', '2026-12-15T12:00Z', { type: 'Media' })] }, 2);
    expect(n.map((x) => x.title)).toEqual(['Unica', 'Video']);
  });
  it('formato inesperado: erro claro', () => {
    expect(() => parseNews({}, 2)).toThrow(/inesperado/);
  });
});

describe('classificacao (janela de 3 times)', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: i }));
  const pos = (n, idx) => pickStandingsWindow(rows(n), idx).map((x) => x.i + 1);

  it('1o lugar: ele e os 2 seguintes', () => expect(pos(15, 0)).toEqual([1, 2, 3]));
  it('posicao intermediaria: ele e os 2 imediatamente acima', () => expect(pos(15, 6)).toEqual([5, 6, 7]));
  it('ultimo: os 2 acima e ele', () => expect(pos(15, 14)).toEqual([13, 14, 15]));
  it('2o lugar (so ha 1 acima): mostra do topo', () => expect(pos(15, 1)).toEqual([1, 2, 3]));
  it('tabela com ate 3 times: mostra todos', () => expect(pos(3, 1)).toEqual([1, 2, 3]));

  it('parseStandings acha a conferencia do time, ordena pelo seed e destaca o time', () => {
    const s = parseStandings(standingsOf(REAL_IDS), 2);
    expect(s.competition).toBe('Eastern Conference');
    expect(s.position).toBe(2);
    expect(s.rows.map((r) => [r.position, r.teamId, r.highlight])).toEqual([[1, '5', false], [2, '2', true], [3, '7', false]]);
    expect(s.rows[1]).toMatchObject({ wins: 19, losses: 6, behind: '1.5', streak: 'W3' });
    expect(s.columns.map((c) => c.label)).toEqual(['V', 'D', 'Aprov.']);
    expect(s.rows[1].cells).toEqual(['19', '6', '.760']);
  });

  // Futebol: a ESPN nao manda seed nem winPercent; manda "rank", pontos, jogos e empates.
  const soccerEntry = (id, rank, points, played, wins, ties, losses) => ({
    team: team(id, `T${id}`, `Clube ${id}`),
    stats: [
      { name: 'rank', value: rank },
      { name: 'points', value: points },
      { name: 'gamesPlayed', value: played },
      { name: 'wins', value: wins },
      { name: 'ties', value: ties },
      { name: 'losses', value: losses },
    ],
  });
  const league = (n) => ({ children: [{ name: '2026-27 English Premier League', standings: { entries: Array.from({ length: n }, (_, i) => soccerEntry(100 + i, i + 1, 40 - i, 15, 12 - (i >> 1), 3, i >> 1)).reverse() } }] });

  it('futebol: ordena por rank, usa colunas Pts/J/V/E/D e o nome da competicao configurado', () => {
    const s = parseStandings(league(20), 118, { sport: 'soccer', competition: 'Premier League' }); // 19o colocado
    expect(s.competition).toBe('Premier League');
    expect(s.position).toBe(19);
    expect(s.total).toBe(20);
    expect(s.columns.map((c) => c.label)).toEqual(['Pts', 'J', 'V', 'E', 'D']);
    expect(s.rows.map((r) => [r.position, r.highlight])).toEqual([[17, false], [18, false], [19, true]]); // ele + 2 acima
    expect(s.rows[2].cells).toEqual(['22', '15', '3', '3', '9']);
  });

  it('futebol: lider ve os 2 seguintes e lanterna ve os 2 de cima', () => {
    expect(parseStandings(league(20), 100, { sport: 'soccer' }).rows.map((r) => r.position)).toEqual([1, 2, 3]);
    expect(parseStandings(league(20), 119, { sport: 'soccer' }).rows.map((r) => r.position)).toEqual([18, 19, 20]);
  });
  it('time fora da tabela: erro claro', () => {
    expect(() => parseStandings(standingsOf(REAL_IDS), 777)).toThrow(/não encontrado/);
  });
});

describe('fetchTeamOverview / servico', () => {
  const teamCfg = { id: 'celtics', label: 'Boston Celtics', sport: 'basketball', league: 'nba', slug: 'bos', espnId: '2', accent: '#007A33' };
  const ok = (data) => ({ ok: true, status: 200, json: async () => data });
  const news = { articles: [{ headline: 'N', description: 'd', published: '2026-12-15T10:00Z', type: 'Story', links: { web: { href: 'https://e/n' } }, categories: [{ type: 'team', teamId: 2 }] }] };
  const byUrl = (overrides = {}) => vi.fn(async (url) => {
    if (url.includes('/schedule')) return overrides.schedule ?? ok(schedule);
    if (url.includes('/standings')) return overrides.standings ?? ok(standingsOf(REAL_IDS));
    if (url.includes('/news')) return overrides.news ?? ok(news);
    throw new Error(`url inesperada ${url}`);
  });

  it('monta jogos, noticias e classificacao a partir das 3 chamadas', async () => {
    const fetchImpl = byUrl();
    const o = await fetchTeamOverview(teamCfg, { fetchImpl });
    expect(o).toMatchObject({ id: 'celtics', name: 'Boston Celtics', record: '18-8' });
    expect(o.games).toHaveLength(3);
    expect(o.news).toHaveLength(1);
    expect(o.standings.rows).toHaveLength(3);
    expect(o.errors).toEqual({ games: null, news: null, standings: null });
    expect(fetchImpl.mock.calls.map((c) => c[0]).join(' ')).toContain('teams/bos/schedule');
    expect(fetchImpl.mock.calls.find((c) => c[0].includes('/news'))[0]).toContain('team=2');
  });

  it('empate no futebol vira "D" e o time com newsFeed usa o feed em portugues', async () => {
    const draw = (id, date, mine, theirs) => ({ ...game(id, date, team(50, 'SAO', 'São Paulo'), mine, theirs), competitions: [{ status: { type: { completed: true } }, competitors: [{ homeAway: 'home', winner: false, score: { displayValue: String(mine) }, team: BOS }, { homeAway: 'away', winner: false, score: { displayValue: String(theirs) }, team: team(50, 'SAO', 'São Paulo') }] }] });
    const rssXml = `<rss><channel><title>ge</title>
      <item><title>Notícia antiga</title><link>https://ge.globo.com/a</link><pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate><description>Antiga</description></item>
      <item><title>Flamengo anuncia reforço</title><link>https://ge.globo.com/b</link><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>Jogador chega <b>emprestado</b> até 2027.</p>]]></description></item>
    </channel></rss>`;
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes('/schedule')) return ok({ team: schedule.team, events: [draw('9', '2026-12-10T00:00Z', 1, 1)] });
      if (url.includes('/standings')) return ok(standingsOf(REAL_IDS));
      if (url.includes('ge.globo.com')) return { ok: true, status: 200, text: async () => rssXml };
      throw new Error(`url inesperada ${url}`);
    });
    const o = await fetchTeamOverview({ ...teamCfg, newsFeed: 'https://ge.globo.com/rss/x/', newsSource: 'ge' }, { fetchImpl });
    expect(o.games[0]).toMatchObject({ result: 'D', score: { team: 1, opponent: 1 } });
    expect(o.news.map((n) => n.title)).toEqual(['Flamengo anuncia reforço', 'Notícia antiga']);
    expect(o.news[0]).toMatchObject({ description: 'Jogador chega emprestado até 2027.', source: 'ge' });
    expect(fetchImpl.mock.calls.some((c) => c[0].includes('/news'))).toBe(false); // nao chamou a ESPN para noticias
  });

  it('uma parte falhando nao derruba as outras', async () => {
    const o = await fetchTeamOverview(teamCfg, { fetchImpl: byUrl({ news: { ok: false, status: 500, json: async () => ({}) } }) });
    expect(o.news).toBeNull();
    expect(o.errors.news).toMatch(/HTTP 500/);
    expect(o.games).toHaveLength(3);
  });

  it('tudo falhando: lanca erro', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('sem rede'));
    await expect(fetchTeamOverview(teamCfg, { fetchImpl })).rejects.toThrow(/sem rede/);
  });

  it('cache de 60 s, refresh ignora o cache e falha devolve o ultimo resultado bom', async () => {
    let t = 1000;
    const fetchImpl = byUrl();
    const svc = createTeamsService({ config: { teams: [teamCfg] }, fetchImpl, now: () => t });
    await svc.get('celtics');
    await svc.get('celtics');
    expect(fetchImpl).toHaveBeenCalledTimes(3); // 1 consulta = 3 chamadas
    await svc.get('celtics', { refresh: true });
    expect(fetchImpl).toHaveBeenCalledTimes(6);
    t += 61_000;
    await svc.get('celtics');
    expect(fetchImpl).toHaveBeenCalledTimes(9);

    fetchImpl.mockRejectedValue(new Error('caiu'));
    const stale = await svc.get('celtics', { refresh: true });
    expect(stale).toMatchObject({ stale: true, staleReason: expect.stringContaining('caiu') });
    expect(stale.games).toHaveLength(3);
    expect(await svc.get('desconhecido')).toBeNull();
    expect(svc.list()).toEqual([{ id: 'celtics', label: 'Boston Celtics', accent: '#007A33' }]);
  });
});
