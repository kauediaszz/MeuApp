import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

dotenv.config({ path: path.join(ROOT, '.env') });

const toInt = (v, d) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};
const toBool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v)));

const googleNews = (q) =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;

/**
 * Toda configuracao do app. Perfil de vagas, feeds e caminhos locais
 * ficam aqui (R6.4, R7.2, R8.4).
 */
export function loadConfig(overrides = {}, env = process.env) {
  const distro = /^[\w.-]+$/.test(env.WSL_DISTRO || '') ? env.WSL_DISTRO : 'Ubuntu';
  const kiroDir = /^[\w~/.\- ]+$/.test(env.KIRO_WSL_DIR || '') ? env.KIRO_WSL_DIR : '~';
  const venvPython = path.join(ROOT, '.venv', 'Scripts', 'python.exe');

  const config = {
    root: ROOT,
    host: '127.0.0.1', // RNF4: somente loopback
    port: toInt(env.PORT, 3000),
    timezone: env.TZ_NAME || 'America/Sao_Paulo',
    dataDir: env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.join(ROOT, 'server', 'data'),
    logDir: path.join(ROOT, 'server', 'logs'),
    clientDist: path.join(ROOT, 'client', 'dist'),

    // So abre navegador/apps no Windows (em dev no WSL/Linux apenas registra no log).
    launchEnabled: process.platform === 'win32' && toBool(env.LAUNCH_ENABLED, true),
    // Navegador para os links externos do painel. Vazio = o padrao do Windows (hoje: Opera GX).
    // Para fixar o Opera GX: EXTERNAL_BROWSER=C:\Users\<voce>\AppData\Local\Programs\Opera GX\opera.exe
    externalBrowser: (env.EXTERNAL_BROWSER || '').trim(),

    // Dias em Finalizado ate o card ir sozinho para Concluidos.
    board: { archiveAfterDays: Math.max(1, toInt(env.ARCHIVE_AFTER_DAYS, 5)) },

    boot: {
      // 0 = espera tudo terminar (versao final). >0 = libera a tela apos N ms (testes).
      maxWaitMs: toInt(env.BOOT_MAX_WAIT_MS, 20000),
    },

    gemini: {
      apiKey: (env.GEMINI_API_KEY || '').trim(),
      model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      grounding: toBool(env.GEMINI_GROUNDING, true),
      timeoutMs: toInt(env.GEMINI_TIMEOUT_MS, 60000),
      // Esperas entre as 3 tentativas em 429/503 (ms): 1a->2a, 2a->3a.
      retryDelaysMs: (env.GEMINI_RETRY_DELAYS_MS || '5000,15000')
        .split(',')
        .map((n) => Number.parseInt(n, 10))
        .filter((n) => Number.isFinite(n) && n >= 0)
        .slice(0, 5),
    },

    // Times acompanhados na janela "Times" (dados da API publica da ESPN).
    // Para outro time/liga: copie uma entrada e ajuste sport/league/slug/espnId.
    teams: [
      {
        id: 'celtics',
        label: 'Boston Celtics',
        sport: 'basketball',
        league: 'nba',
        slug: 'bos',
        espnId: '2',
        accent: '#007A33',
      },
      {
        // Futebol: o calendario e a tabela sao do Brasileirao. Noticias em portugues do ge.globo.
        id: 'flamengo',
        label: 'Flamengo',
        sport: 'soccer',
        league: 'bra.1',
        espnId: '819',
        competition: 'Brasileirão Série A',
        accent: '#C8102E',
        newsFeed: 'https://ge.globo.com/rss/ge/futebol/times/flamengo/',
        newsSource: 'ge',
      },
      {
        // Noticias da ESPN (em ingles): nao ha feed gratuito em portugues com descricao para o United.
        id: 'manutd',
        label: 'Manchester United',
        sport: 'soccer',
        league: 'eng.1',
        espnId: '360',
        competition: 'Premier League',
        accent: '#DA291C',
      },
    ],

    // Previsao do tempo (Open-Meteo, sem chave).
    weather: {
      location: { name: 'Rio de Janeiro, RJ', latitude: -22.9068, longitude: -43.1729 },
    },

    // Empresas acompanhadas (editavel sem mexer no codigo).
    companiesFile: path.join(ROOT, 'server', 'companies.json'),

    // Sites que nao permitem leitura automatica: viram botoes de busca ja preenchidos.
    // Glassdoor, InHire e Jobii abrem uma busca do Google restrita ao site.
    searchLinks: [
      { label: 'Vagas.com', url: 'https://www.vagas.com.br/vagas-de-desenvolvedor-em-rio-de-janeiro' },
      {
        label: 'Glassdoor',
        url: `https://www.google.com/search?q=${encodeURIComponent('site:glassdoor.com.br/Vaga desenvolvedor júnior OR pleno "Rio de Janeiro" OR remoto')}`,
      },
      {
        label: 'InHire',
        url: `https://www.google.com/search?q=${encodeURIComponent('site:inhire.app desenvolvedor júnior OR pleno remoto OR "Rio de Janeiro"')}`,
      },
      {
        label: 'Jobii',
        url: `https://www.google.com/search?q=${encodeURIComponent('site:jobii.com.br desenvolvedor júnior OR pleno remoto OR "Rio de Janeiro"')}`,
      },
    ],

    jobProfile: {
      areas: ['Front-end', 'Back-end', 'DevOps', 'Automação', 'QA (Quality Assurance)'],
      levels: ['Júnior', 'Pleno'],
      locations: ['Remoto (Brasil)', 'Rio de Janeiro - RJ'],
      maxResults: 10,
    },

    news: {
      timeoutMs: 15000,
      perTopicLimit: 12,
      topics: [
        { key: 'CNN', label: 'CNN Brasil', feeds: ['https://www.cnnbrasil.com.br/feed/'] },
        // Nerd: cinema/Marvel/estreias (Google News), Counter-Strike (HLTV, em ingles) e jogos/cinema (IGN Brasil).
        // perFeed: os 4 mais novos de cada fonte entram na mistura; depois fica so o mais recente.
        {
          key: 'Nerd',
          label: 'Nerd',
          perFeed: 4,
          feeds: [
            googleNews('Marvel filme OR série when:14d'),
            googleNews('estreias cinema filmes lançamento when:14d'),
            googleNews('CS2 Counter-Strike campeonato when:14d'),
            googleNews('lançamento jogo games when:7d'),
            'https://www.hltv.org/rss/news',
            'https://br.ign.com/feed.xml',
          ],
        },
        { key: 'UFC', label: 'UFC', feeds: [googleNews('UFC when:7d')] },
        { key: 'F1', label: 'Fórmula 1', feeds: [googleNews('Fórmula 1 when:7d')] },
        { key: 'ManUtd', label: 'Manchester United', feeds: [googleNews('Manchester United when:7d')] },
        { key: 'Flamengo', label: 'Flamengo', feeds: [googleNews('Flamengo when:7d')] },
        { key: 'Rio', label: 'Rio de Janeiro', feeds: [googleNews('Rio de Janeiro when:3d')] },
        {
          key: 'Concursos',
          label: 'Concursos TI',
          feeds: [googleNews('concurso público tecnologia da informação TI when:14d')],
        },
      ],
    },

    schedule: {
      collect: ['0 12 * * *', '0 16 * * *'], // R5.1
      midnight: '0 0 * * *', // R12.1
    },

    spotify: {
      python: env.PYTHON_CMD || venvPython,
      script: path.join(ROOT, 'server', 'scripts', 'spotify.py'),
      // Botoes de tocar rapido. "name" precisa ser IGUAL ao nome na sua Biblioteca do Spotify.
      // "cover" escolhe a arte (liked, dj, 80s); sem ela o botao ganha uma cor pelo nome.
      quick: [
        { id: 'liked', name: 'Músicas curtidas', cover: 'liked' },
        { id: 'dj', name: 'DJ', cover: 'dj' },
        { id: '80s', name: '80s', cover: '80s' },
      ],
      // Restaurar a janela e esperar a interface leva alguns segundos (R4.4: erro claro se passar disso).
      timeoutMs: toInt(env.SPOTIFY_TIMEOUT_MS, 25000),
    },

    // Player de midia (musica atual, pausar, proxima, anterior) via Controles de midia do Windows.
    media: {
      python: env.PYTHON_CMD || venvPython,
      script: path.join(ROOT, 'server', 'scripts', 'media_bridge.py'),
    },

    // Comandos locais (R8.4). Sem shell: command + args fixos.
    shortcuts: {
      kiro: {
        label: 'Kiro',
        command: 'wsl.exe',
        args: ['-d', distro, '--cd', kiroDir, '--', 'kiro', '.'],
        windowsHide: true,
      },
      ubuntu: {
        label: 'Terminal Ubuntu',
        command: 'cmd.exe',
        args: ['/c', 'start', '', 'wsl.exe', '-d', distro, '--cd', '~'],
        windowsHide: true,
      },
    },
    ...overrides,
  };
  return config;
}

export default loadConfig();
