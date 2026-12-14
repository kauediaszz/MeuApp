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
    dataDir: path.join(ROOT, 'server', 'data'),
    logDir: path.join(ROOT, 'server', 'logs'),
    clientDist: path.join(ROOT, 'client', 'dist'),

    // So abre navegador/apps no Windows (em dev no WSL/Linux apenas registra no log).
    launchEnabled: process.platform === 'win32' && toBool(env.LAUNCH_ENABLED, true),
    trelloUrl: env.TRELLO_URL || 'https://trello.com/b/NT3o0efL/projetos',

    boot: {
      // 0 = espera tudo terminar (versao final). >0 = libera a tela apos N ms (testes).
      maxWaitMs: toInt(env.BOOT_MAX_WAIT_MS, 20000),
    },

    gemini: {
      apiKey: (env.GEMINI_API_KEY || '').trim(),
      model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      grounding: toBool(env.GEMINI_GROUNDING, true),
      timeoutMs: toInt(env.GEMINI_TIMEOUT_MS, 60000),
    },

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
      timeoutMs: toInt(env.SPOTIFY_TIMEOUT_MS, 20000), // R4.4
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
