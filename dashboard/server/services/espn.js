import { fetchFeed } from './rss.js';

/**
 * Times e esportes via API publica da ESPN (sem chave): ultimos jogos, noticias e classificacao.
 * Funciona para qualquer time/liga cadastrado em config.teams (basquete, futebol...).
 */
const BASE = 'https://site.api.espn.com/apis';
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

const logoOf = (team) => team?.logos?.find((l) => l.rel?.includes('default'))?.href || team?.logos?.[0]?.href || team?.logo || '';

const urls = (t) => ({
  schedule: `${BASE}/site/v2/sports/${t.sport}/${t.league}/teams/${t.slug ?? t.espnId}/schedule`,
  standings: `${BASE}/v2/sports/${t.sport}/${t.league}/standings`,
  news: `${BASE}/site/v2/sports/${t.sport}/${t.league}/news?team=${encodeURIComponent(t.espnId)}&limit=50`,
});

/** Ultimos N jogos ja encerrados, do mais recente para o mais antigo. */
export function parseGames(schedule, teamId, limit = 3) {
  const events = Array.isArray(schedule?.events) ? schedule.events : null;
  if (!events) throw new Error('Calendário da ESPN em formato inesperado.');
  const games = [];
  for (const ev of events) {
    const comp = ev?.competitions?.[0];
    if (!comp?.status?.type?.completed) continue;
    const me = comp.competitors?.find((c) => String(c.team?.id) === String(teamId));
    const other = comp.competitors?.find((c) => c !== me);
    if (!me || !other) continue;
    const score = (c) => Number(c.score?.displayValue ?? c.score?.value ?? c.score);
    const mine = score(me);
    const theirs = score(other);
    if (Number.isNaN(mine) || Number.isNaN(theirs)) continue;
    games.push({
      id: String(ev.id),
      date: ev.date,
      home: me.homeAway === 'home',
      opponent: { name: other.team?.displayName || other.team?.name || '?', abbr: other.team?.abbreviation || '', logo: logoOf(other.team) },
      score: { team: mine, opponent: theirs },
      result: me.winner ? 'W' : other.winner ? 'L' : mine === theirs ? 'D' : mine > theirs ? 'W' : 'L',
      competition: ev.seasonType?.name || '',
      url: ev.links?.find((l) => l.rel?.includes('summary'))?.href || '',
    });
  }
  games.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  return games.slice(0, limit);
}

/** Ultimas N noticias que a ESPN marca com o time. Prefere materias a videos. */
export function parseNews(news, teamId, limit = 3) {
  const articles = Array.isArray(news?.articles) ? news.articles : null;
  if (!articles) throw new Error('Notícias da ESPN em formato inesperado.');
  const about = articles
    .filter((a) => a?.headline && a?.links?.web?.href && (a.categories || []).some((c) => c.type === 'team' && String(c.teamId ?? c.team?.id) === String(teamId)))
    .map((a) => ({
      title: clip(a.headline, 160),
      description: clip(a.description, 200),
      publishedAt: a.published,
      url: a.links.web.href,
      source: 'ESPN',
      image: a.images?.[0]?.url || '',
      media: a.type === 'Media',
    }))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const stories = about.filter((a) => !a.media);
  return [...stories, ...about.filter((a) => a.media)].slice(0, limit).map(({ media, ...rest }) => rest);
}

const stat = (entry, name) => entry.stats?.find((s) => s.name === name);

/**
 * Janela de 3 times da tabela (pedido do produto):
 * 1o lugar: ele + os 2 seguintes; ultimo: os 2 de cima + ele; no meio: os 2 de cima + ele.
 */
export function pickStandingsWindow(sorted, index) {
  const n = sorted.length;
  if (n <= 3) return sorted.map((row, i) => ({ row, i }));
  // 1o: [0,1,2]. 2o: so ha 1 acima, entao [0,1,2]. Demais (inclusive o ultimo): os 2 de cima + ele.
  const start = Math.max(0, index - 2);
  return sorted.slice(start, start + 3).map((row, k) => ({ row, i: start + k }));
}

// Colunas da tabela por esporte. Futebol: pontos e jogos; basquete: vitorias, derrotas e aproveitamento.
const COLUMNS = {
  soccer: [
    { key: 'points', label: 'Pts' },
    { key: 'played', label: 'J' },
    { key: 'wins', label: 'V' },
    { key: 'ties', label: 'E' },
    { key: 'losses', label: 'D' },
  ],
  default: [
    { key: 'wins', label: 'V' },
    { key: 'losses', label: 'D' },
    { key: 'pct', label: 'Aprov.' },
  ],
};
const fmtPct = (n) => n.toFixed(3).replace(/^0/, '');
const num = (e, name) => Number(stat(e, name)?.value ?? 0);

export function parseStandings(standings, teamId, { sport = 'basketball', competition } = {}) {
  const groups = Array.isArray(standings?.children) ? standings.children : null;
  if (!groups) throw new Error('Classificação da ESPN em formato inesperado.');
  const group = groups.find((g) => g.standings?.entries?.some((e) => String(e.team?.id) === String(teamId)));
  if (!group) throw new Error('Time não encontrado na classificação.');

  const entries = group.standings.entries.map((e) => ({
    teamId: String(e.team.id),
    name: e.team.displayName || e.team.name,
    abbr: e.team.abbreviation || '',
    logo: logoOf(e.team),
    wins: num(e, 'wins'),
    losses: num(e, 'losses'),
    ties: num(e, 'ties'),
    points: num(e, 'points'),
    played: num(e, 'gamesPlayed'),
    pct: num(e, 'winPercent'),
    behind: stat(e, 'gamesBehind')?.displayValue ?? '',
    streak: stat(e, 'streak')?.displayValue ?? '',
    rank: Number(stat(e, 'rank')?.value ?? NaN),
    seed: Number(stat(e, 'playoffSeed')?.value ?? NaN),
  }));
  // Ordem oficial: "rank" (futebol), senao seed da liga (basquete), senao aproveitamento.
  const both = (k) => (a, b) => !Number.isNaN(a[k]) && !Number.isNaN(b[k]);
  entries.sort((a, b) => (both('rank')(a, b) ? a.rank - b.rank : both('seed')(a, b) ? a.seed - b.seed : b.pct - a.pct));

  const columns = COLUMNS[sport] ?? COLUMNS.default;
  const cell = (row, key) => (key === 'pct' ? fmtPct(row.pct) : String(row[key]));
  const index = entries.findIndex((e) => e.teamId === String(teamId));
  const rows = pickStandingsWindow(entries, index).map(({ row, i }) => ({
    position: i + 1,
    teamId: row.teamId,
    name: row.name,
    abbr: row.abbr,
    logo: row.logo,
    wins: row.wins,
    losses: row.losses,
    ties: row.ties,
    points: row.points,
    pct: row.pct,
    behind: row.behind,
    streak: row.streak,
    cells: columns.map((c) => cell(row, c.key)),
    highlight: row.teamId === String(teamId),
  }));
  return { competition: competition || group.name || group.abbreviation || '', position: index + 1, total: entries.length, columns, rows };
}

/** Noticias de um feed RSS (ex.: ge.globo.com do Flamengo, em portugues): as N mais recentes. */
export async function fetchTeamNewsFeed(team, { fetchImpl, timeoutMs, limit = 3 }) {
  const items = await fetchFeed(team.newsFeed, { fetchImpl, timeoutMs });
  return items
    .filter((i) => i.title && i.url)
    .sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0))
    .slice(0, limit)
    .map((i) => ({ title: clip(i.title, 160), description: i.summary || '', publishedAt: i.publishedAt, url: i.url, source: team.newsSource || i.source || '' }));
}

async function getJson(url, { fetchImpl, timeoutMs }) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Meuapp Dashboard)', Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`ESPN respondeu HTTP ${res.status}`);
  return res.json();
}

/** Busca as 3 partes em paralelo. Uma parte com erro nao derruba as outras. */
export async function fetchTeamOverview(team, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const u = urls(team);
  const [sched, stand, news] = await Promise.allSettled([
    getJson(u.schedule, { fetchImpl, timeoutMs }),
    getJson(u.standings, { fetchImpl, timeoutMs }),
    // Time com feed proprio (ex.: Flamengo no ge.globo) usa o feed; os demais, as noticias da ESPN.
    team.newsFeed ? fetchTeamNewsFeed(team, { fetchImpl, timeoutMs }) : getJson(u.news, { fetchImpl, timeoutMs }),
  ]);
  const section = (settled, parse) => {
    if (settled.status === 'rejected') return { data: null, error: settled.reason?.message || 'Falha ao buscar.' };
    try {
      return { data: parse(settled.value), error: null };
    } catch (err) {
      return { data: null, error: err.message };
    }
  };
  const games = section(sched, (j) => parseGames(j, team.espnId));
  const standings = section(stand, (j) => parseStandings(j, team.espnId, { sport: team.sport, competition: team.competition }));
  const newsSec = section(news, (j) => (team.newsFeed ? j : parseNews(j, team.espnId)));
  if (games.error && standings.error && newsSec.error) throw new Error(games.error);

  const info = sched.status === 'fulfilled' ? sched.value.team : null;
  return {
    id: team.id,
    name: info?.displayName || team.label,
    logo: logoOf(info) || '',
    record: info?.recordSummary || '',
    recordLabel: team.sport === 'soccer' ? 'V-E-D' : 'V-D',
    competition: team.competition || '',
    accent: team.accent,
    games: games.data,
    news: newsSec.data,
    standings: standings.data,
    errors: { games: games.error, news: newsSec.error, standings: standings.error },
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Servico com cache curto (60 s) e "ultimo resultado bom" se a ESPN cair.
 * refresh=true ignora o cache e faz uma nova requisicao.
 */
export function createTeamsService({ config, fetchImpl = fetch, logger, ttlMs = 60_000, now = () => Date.now() }) {
  const cache = new Map();
  const find = (id) => config.teams.find((t) => t.id === id);

  return {
    list: () => config.teams.map(({ id, label, accent }) => ({ id, label, accent })),
    async get(id, { refresh = false } = {}) {
      const team = find(id);
      if (!team) return null;
      const hit = cache.get(id);
      if (hit && !refresh && now() - hit.at < ttlMs) return hit.data;
      try {
        const data = await fetchTeamOverview(team, { fetchImpl });
        cache.set(id, { at: now(), data });
        return data;
      } catch (err) {
        logger?.error(`Falha ao buscar dados do time "${id}"`, err);
        if (hit) return { ...hit.data, stale: true, staleReason: err.message };
        throw err;
      }
    },
  };
}
