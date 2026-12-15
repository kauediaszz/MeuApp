import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { levelOk, locationOk, matchesProfile } from '../services/sources/profile.js';
import { buildPagePrompt, parseGreenhouse, parseInhire, parseJazzHr, parseJobsRss, parseLever, readPage, verifyAgainstPage } from '../services/sources/adapters.js';
import { collectJobs, loadCompanies } from '../services/sources/index.js';

describe('filtro de perfil', () => {
  it('niveis: aceita junior/pleno e sem nivel; recusa senior, lideranca e estagio', () => {
    expect(levelOk('Desenvolvedor Front-end Júnior')).toBe(true);
    expect(levelOk('Analista de QA Pleno')).toBe(true);
    expect(levelOk('Desenvolvedor Java')).toBe(true);
    expect(levelOk('Engenheiro DevOps Sênior')).toBe(false);
    expect(levelOk('Tech Lead Backend')).toBe(false);
    expect(levelOk('Estágio em Desenvolvimento')).toBe(false);
    // O titulo manda; as tags so decidem quando o titulo e neutro.
    expect(levelOk('Desenvolvedor Back-End Sênior', ['Pleno'])).toBe(false);
    expect(levelOk('Lead Full-stack Engineer', ['Júnior'])).toBe(false);
    expect(levelOk('Desenvolvedor Full Stack', ['Pleno'])).toBe(true);
    expect(levelOk('Desenvolvedor Full Stack', ['Sênior'])).toBe(false);
    expect(levelOk('Desenvolvedor Full Stack', [])).toBe(true);
  });

  it('local: remoto ou Rio; local desconhecido passa; SP presencial nao', () => {
    expect(locationOk({ location: 'Rio de Janeiro, RJ', mode: '' })).toBe(true);
    expect(locationOk({ location: 'Brasil', mode: 'Remoto' })).toBe(true);
    expect(locationOk({ location: '', mode: '' })).toBe(true);
    expect(locationOk({ location: 'São Paulo, SP', mode: 'Presencial' })).toBe(false);
    expect(locationOk({ title: 'Dev React (Remoto)', location: 'São Paulo, SP', mode: '' })).toBe(true);
  });

  it('area: so tecnologia', () => {
    expect(matchesProfile({ title: 'Desenvolvedor Full Stack Pleno', location: 'Rio de Janeiro, RJ' })).toBe(true);
    expect(matchesProfile({ title: 'Analista de Automação de Testes', location: 'Remoto' })).toBe(true);
    expect(matchesProfile({ title: 'Account Executive Hunter', location: 'Rio de Janeiro, RJ' })).toBe(false);
    expect(matchesProfile({ title: 'Advogado Cível', location: 'Rio de Janeiro, RJ' })).toBe(false);
  });
});

describe('leitores de plataforma', () => {
  it('Lever', () => {
    const [j] = parseLever([
      { text: 'Dev Backend Pleno', hostedUrl: 'https://jobs.lever.co/x/1', workplaceType: 'remote', categories: { location: 'Brasil', team: 'TI' }, descriptionPlain: 'texto' },
      { text: 'sem url' },
    ]);
    expect(j).toMatchObject({ title: 'Dev Backend Pleno', mode: 'Remoto', location: 'Brasil', department: 'TI', url: 'https://jobs.lever.co/x/1' });
    expect(() => parseLever({})).toThrow();
  });

  it('Greenhouse', () => {
    const list = parseGreenhouse({ jobs: [{ title: 'Software Engineer (Remoto)', absolute_url: 'https://g.io/1', location: { name: 'Sao Paulo, Brasil' } }] });
    expect(list[0]).toMatchObject({ title: 'Software Engineer (Remoto)', mode: 'Remoto', url: 'https://g.io/1' });
    expect(() => parseGreenhouse(null)).toThrow();
  });

  it('InHire: so publicadas, URL do tenant e modo', () => {
    const list = parseInhire(
      { jobsPage: [
        { displayName: 'Dev Java', jobId: 'abc', status: 'published', workplaceType: 'Remote', location: 'BR' },
        { displayName: 'Rascunho', jobId: 'def', status: 'draft' },
      ] },
      'brq',
    );
    expect(list).toEqual([{ title: 'Dev Java', location: 'Brasil', mode: 'Remoto', url: 'https://brq.inhire.app/vagas/abc', summary: '' }]);
  });

  it('JazzHR (applytojob)', () => {
    const html = `<ul><li><h4><a href="https://primeup.applytojob.com/apply/AbC123/Dev-Full-Stack-NET">Desenvolvedor Full Stack .NET Pleno</a></h4>
      <ul><li><i class="fa fa-map-marker"></i> Rio de Janeiro, RJ</li><li><i class="fa fa-sitemap"></i> Desenvolvimento</li></ul></li></ul>`;
    const [j] = parseJazzHr(html);
    expect(j).toMatchObject({ title: 'Desenvolvedor Full Stack .NET Pleno', location: 'Rio de Janeiro, RJ', department: 'Desenvolvimento' });
    expect(parseJazzHr('<html>sem vagas</html>')).toEqual([]);
  });

  it('JazzHR: formato de tabela resumator-* (o usado pela PrimeUp)', () => {
    const html = `<table><tr class="resumator-table-row-even"><td class="resumator-job-title-column"><a href="https://primeup.applytojob.com/apply/dqIYu4zgPs/Dev-Full-Stack" class="resumator-job-title-link">Desenvolvedor Full Stack .NET Pleno - Iniciativas em IA</a></td><td class="resumator-department-column">Desenvolvimento</td><td class="resumator-job-location-column">Rio de Janeiro, RJ, Brazil</td></tr></table>`;
    expect(parseJazzHr(html)).toEqual([
      { title: 'Desenvolvedor Full Stack .NET Pleno - Iniciativas em IA', location: 'Rio de Janeiro, RJ, Brazil', department: 'Desenvolvimento', mode: '', url: 'https://primeup.applytojob.com/apply/dqIYu4zgPs/Dev-Full-Stack', summary: '' },
    ]);
  });

  it('RSS (ProgramaThor): tira o prefixo, separa as hashtags e respeita o titulo no nivel', () => {
    const xml = `<rss><channel>
      <item><title>Vaga: Desenvolvedor(a) Front-End #Pleno #Front-End</title><link>https://programathor.com.br/jobs/1</link><description>100% remoto, time distribuído</description></item>
      <item><title>Vaga: Lead Full-stack Engineer .NET #Júnior #Full Stack</title><link>https://programathor.com.br/jobs/2</link><description>x</description></item>
      <item><title>Vaga: Desenvolvedor(a) Back-End Sênior #Pleno</title><link>https://programathor.com.br/jobs/3</link><description>x</description></item>
    </channel></rss>`;
    const [a, b, c] = parseJobsRss(xml);
    expect(a).toMatchObject({ title: 'Desenvolvedor(a) Front-End', tags: ['Pleno', 'Front-End'], mode: 'Remoto' });
    expect(matchesProfile(a)).toBe(true);
    expect(matchesProfile(b)).toBe(false); // "Lead" no titulo
    expect(matchesProfile(c)).toBe(false); // "Sênior" no titulo
  });
});

describe('extrator de pagina (anti-invencao)', () => {
  const html = `<html><body><script>var x=1</script><h1>Trabalhe conosco</h1>
    <a href="/vagas/dev-front">Desenvolvedor Front-end Júnior</a><a href="https://externo.com/qa">Analista de QA Pleno</a></body></html>`;
  const page = readPage(html, 'https://empresa.com/carreiras');

  it('le texto e links absolutos, sem script', () => {
    expect(page.text).toContain('Trabalhe conosco');
    expect(page.text).not.toContain('var x');
    expect(page.links.map((l) => l.url)).toEqual(['https://empresa.com/vagas/dev-front', 'https://externo.com/qa']);
    expect(buildPagePrompt({ name: 'Empresa' }, 'https://empresa.com/carreiras', page)).toContain('Nunca invente');
  });

  it('descarta vaga cujo link ou titulo nao estao na pagina', () => {
    const company = { name: 'Empresa' };
    const out = verifyAgainstPage(
      [
        { title: 'Desenvolvedor Front-end Júnior', url: 'https://empresa.com/vagas/dev-front' },
        { title: 'Desenvolvedor Fantasma', url: 'https://empresa.com/vagas/dev-front' }, // titulo inventado
        { title: 'Analista de QA Pleno', url: 'https://inventado.com/qa' }, // link inventado
      ],
      company,
      'https://empresa.com/carreiras',
      page,
    );
    expect(out.map((j) => j.title)).toEqual(['Desenvolvedor Front-end Júnior']);
    expect(out[0].company).toBe('Empresa');
  });
});

describe('collectJobs', () => {
  const geminiReply = (jobs) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(jobs) }] } }] }) });
  const companies = [
    { id: 'a', name: 'Alfa', type: 'lever', board: 'alfa' },
    { id: 'b', name: 'Beta', type: 'greenhouse', board: 'beta' },
    { id: 'c', name: 'Gama', type: 'page', url: 'https://gama.com/carreiras' },
    { id: 'd', name: 'Delta', type: 'lever', board: 'delta', enabled: false, note: 'pausada' },
  ];
  const json = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });

  function fetchImpl(url) {
    if (url.includes('lever.co')) return json([
      { text: 'Dev Front-end Júnior', hostedUrl: 'https://jobs.lever.co/alfa/1', workplaceType: 'remote', categories: { location: 'Brasil' } },
      { text: 'Vendedor', hostedUrl: 'https://jobs.lever.co/alfa/2', categories: { location: 'Rio de Janeiro' } },
    ]);
    if (url.includes('greenhouse')) return Promise.reject(new Error('rede caiu'));
    if (url.includes('gama.com')) return { ok: true, status: 200, text: async () => '<a href="/v/1">Engenheiro DevOps Pleno</a>' };
    if (url.includes('generativelanguage')) return geminiReply([{ title: 'Engenheiro DevOps Pleno', company: '', location: 'Remoto', mode: 'Remoto', url: 'https://gama.com/v/1', summary: '' }]);
    throw new Error(`url inesperada ${url}`);
  }
  const config = { gemini: { apiKey: 'k', model: 'm', timeoutMs: 1000, retryDelaysMs: [] } };

  it('filtra por perfil, isola falhas, usa cache da fonte que falhou e lista desativadas', async () => {
    const previousJobs = [{ title: 'Dev antigo Pleno', company: 'Beta', companyId: 'b', url: 'https://beta/old', firstSeenAt: '2026-01-01T00:00:00.000Z' }];
    const { jobs, sources } = await collectJobs({ companies, config, previousJobs, fetchImpl, sleep: async () => {} });
    expect(jobs.map((j) => j.title).sort()).toEqual(['Dev Front-end Júnior', 'Dev antigo Pleno', 'Engenheiro DevOps Pleno']);
    const by = Object.fromEntries(sources.map((s) => [s.id, s]));
    expect(by.a).toMatchObject({ status: 'ok', found: 2, kept: 1 });
    expect(by.b).toMatchObject({ status: 'error', usedCache: true });
    expect(by.b.error).toMatch(/rede caiu/);
    expect(by.c).toMatchObject({ status: 'ok', kept: 1 });
    expect(by.d).toMatchObject({ status: 'disabled', error: 'pausada' });
  });

  it('mantem firstSeenAt de vagas ja vistas e marca as novas com a data atual', async () => {
    const previousJobs = [{ title: 'Dev Front-end Júnior', company: 'Alfa', companyId: 'a', url: 'https://jobs.lever.co/alfa/1', firstSeenAt: '2026-01-01T00:00:00.000Z' }];
    const { jobs } = await collectJobs({ companies: [companies[0]], config, previousJobs, fetchImpl, now: new Date('2026-12-14T12:00:00Z') });
    expect(jobs[0].firstSeenAt).toBe('2026-01-01T00:00:00.000Z');
    const fresh = await collectJobs({ companies: [companies[0]], config, previousJobs: [], fetchImpl, now: new Date('2026-12-14T12:00:00Z') });
    expect(fresh.jobs[0].firstSeenAt).toBe('2026-12-14T12:00:00.000Z');
  });

  it('fonte de pagina sem chave do Gemini e pulada, sem derrubar as outras', async () => {
    const { jobs, sources } = await collectJobs({ companies: [companies[0], companies[2]], config: { gemini: { apiKey: '' } }, fetchImpl });
    expect(jobs).toHaveLength(1);
    expect(sources.find((s) => s.id === 'c')).toMatchObject({ status: 'skipped' });
  });

  it('tipo desconhecido vira erro claro', async () => {
    const { sources } = await collectJobs({ companies: [{ id: 'x', name: 'X', type: 'nada' }], config, fetchImpl });
    expect(sources[0]).toMatchObject({ status: 'error' });
  });
});

describe('loadCompanies', () => {
  it('le o companies.json real do projeto, com fontes ativas e desativadas', async () => {
    const list = await loadCompanies(path.join(import.meta.dirname, '..', 'companies.json'));
    expect(list.filter((c) => c.enabled !== false).map((c) => c.id)).toEqual(['base', 'stone', 'brq', 'primeup', 'lemobs', 'programathor']);
    expect(list.some((c) => c.enabled === false)).toBe(true);
  });

  it('arquivo invalido ou ausente: erro claro', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meuapp-co-'));
    await fs.writeFile(path.join(dir, 'x.json'), '{ nao e json');
    await expect(loadCompanies(path.join(dir, 'x.json'))).rejects.toThrow(/inválido/);
    await expect(loadCompanies(path.join(dir, 'nao-existe.json'))).rejects.toThrow(/Não consegui ler/);
    await fs.rm(dir, { recursive: true, force: true });
  });
});
