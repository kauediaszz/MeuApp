const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiError extends Error {
  constructor(message, { status, retryable = false } = {}) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

export function buildPrompt(profile, today = new Date().toISOString().slice(0, 10)) {
  return [
    'Você é um assistente de busca de vagas de emprego na área de tecnologia no Brasil.',
    `Data de hoje: ${today}.`,
    `Encontre até ${profile.maxResults} vagas ABERTAS e recentes para os níveis: ${profile.levels.join(', ')}.`,
    `Áreas de interesse: ${profile.areas.join(', ')}.`,
    `Localidades aceitas: ${profile.locations.join(' ou ')}.`,
    'Regras:',
    '- Inclua apenas vagas que você encontrou de fato. Nunca invente empresa, vaga ou link.',
    '- "url" deve ser o link direto da vaga (http/https).',
    '- "mode" deve ser "Remoto", "Híbrido" ou "Presencial".',
    '- "summary" tem no máximo 200 caracteres, em português.',
    'Responda SOMENTE com um array JSON, sem texto antes ou depois e sem markdown, no formato:',
    '[{"title":"","company":"","location":"","mode":"","url":"","summary":""}]',
  ].join('\n');
}

const JOB_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      title: { type: 'STRING' },
      company: { type: 'STRING' },
      location: { type: 'STRING' },
      mode: { type: 'STRING' },
      url: { type: 'STRING' },
      summary: { type: 'STRING' },
    },
    required: ['title', 'company', 'location', 'mode', 'url', 'summary'],
  },
};

/** Extrai JSON de uma resposta que pode vir com cercas ```json ou texto em volta. */
export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('Resposta vazia.');
  let s = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(s);
  } catch {
    /* tenta recortar o primeiro bloco JSON */
  }
  const start = s.search(/[[{]/);
  if (start === -1) throw new Error('Nenhum JSON encontrado na resposta.');
  const open = s[start];
  const end = s.lastIndexOf(open === '[' ? ']' : '}');
  if (end <= start) throw new Error('JSON incompleto na resposta.');
  return JSON.parse(s.slice(start, end + 1));
}

const str = (v) => (typeof v === 'string' ? v.trim() : '');

function safeUrl(v) {
  try {
    const u = new URL(str(v));
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Valida o JSON de vagas (R6.2). Descarta itens invalidos e duplicados por URL. */
export function validateJobs(data, max = 20) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.jobs) ? data.jobs : null;
  if (!list) return { ok: false, error: 'A resposta não é uma lista de vagas.' };
  const seen = new Set();
  const jobs = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const url = safeUrl(item.url);
    const title = str(item.title);
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    jobs.push({
      title,
      company: str(item.company),
      location: str(item.location),
      mode: str(item.mode),
      url,
      summary: str(item.summary).slice(0, 300),
    });
  }
  if (list.length > 0 && jobs.length === 0) return { ok: false, error: 'Nenhuma vaga válida na resposta.' };
  return { ok: true, jobs: jobs.slice(0, max) };
}

function responseText(body) {
  if (body?.promptFeedback?.blockReason) {
    throw new GeminiError(`Pedido bloqueado pelo Gemini (${body.promptFeedback.blockReason}).`);
  }
  const parts = body?.candidates?.[0]?.content?.parts;
  const out = Array.isArray(parts) ? parts.map((p) => p.text || '').join('') : '';
  if (!out.trim()) throw new GeminiError('O Gemini devolveu uma resposta vazia.', { retryable: true });
  return out;
}

async function callGemini({ config, prompt, grounded, fetchImpl }) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2 },
  };
  if (grounded) {
    // Grounding nao combina com responseMimeType JSON; o JSON e exigido pelo prompt.
    body.tools = [{ google_search: {} }];
  } else {
    body.generationConfig.responseMimeType = 'application/json';
    body.generationConfig.responseSchema = JOB_SCHEMA;
  }
  const res = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(config.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json())?.error?.message || '';
    } catch {
      /* sem corpo */
    }
    throw new GeminiError(`Gemini respondeu HTTP ${res.status}${detail ? `: ${detail}` : ''}`, {
      status: res.status,
      retryable: res.status >= 500,
    });
  }
  return responseText(await res.json());
}

/**
 * Busca vagas. Uma nova tentativa se o JSON vier invalido (R6.2).
 * Se o grounding for recusado (HTTP 400) ou sem cota (HTTP 429), repete sem busca.
 * Retorna { jobs, grounded }.
 */
export async function fetchJobs({ config, profile, fetchImpl = fetch, today }) {
  if (!config.apiKey) throw new GeminiError('GEMINI_API_KEY não configurada no .env.');
  const prompt = buildPrompt(profile, today);
  let grounded = config.grounding;
  let lastError;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const text = await callGemini({ config, prompt, grounded, fetchImpl });
      const parsed = validateJobs(extractJson(text), profile.maxResults);
      if (parsed.ok) return { jobs: parsed.jobs, grounded };
      lastError = new GeminiError(parsed.error, { retryable: true });
    } catch (err) {
      if (err instanceof GeminiError && grounded && (err.status === 400 || err.status === 429)) {
        // Plano sem grounding (400) ou sem cota de busca (429): tenta sem busca.
        grounded = false;
        lastError = err;
        continue;
      }
      if (err instanceof GeminiError && !err.retryable) throw err;
      lastError = err instanceof GeminiError ? err : new GeminiError(`Resposta inválida: ${err.message}`, { retryable: true });
    }
  }
  throw lastError;
}
