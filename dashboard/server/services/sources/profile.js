/**
 * Filtro por perfil (areas, niveis e local). Feito em codigo, sem IA:
 * barato, previsivel e testavel. O que nao der para decidir passa.
 */
const TECH =
  /(desenvolv|developer|\bdev\b|engenheir|engineer|software|front|back|full ?stack|devops|devsecops|\bsre\b|\bqa\b|quality|qualidade|\btest|automa|\bdados\b|\bdata\b|cloud|infra|programador|mobile|java\b|\.net|python|node|react|angular|analista de (sistemas|ti|testes|suporte))/i;
const SENIOR = /(s[eê]nior|\bsr\.?\b|especialista|specialist|staff|principal|\blead\b|l[ií]der|gerente|manager|coordenador|\bhead\b|diretor|arquitet)/i;
const JUNIOR_OR_PLENO = /(j[uú]nior|\bjr\.?\b|pleno|\bpl\b)/i;
const INTERN = /(est[aá]gi|\bintern\b|internship|aprendiz)/i;
const REMOTE = /(remot|home ?office|anywhere|100% ?online)/i;
const RIO = /(rio de janeiro|\brj\b)/i;

export function isTech(text) {
  return TECH.test(text);
}

/**
 * Aceita junior/pleno ou sem nivel informado; recusa senior/lideranca e estagio.
 * O titulo manda. As tags (hashtags do ProgramaThor) so decidem quando o titulo e neutro.
 */
export function levelOk(title, tags = []) {
  if (INTERN.test(title)) return false;
  if (JUNIOR_OR_PLENO.test(title)) return true;
  if (SENIOR.test(title)) return false;
  const t = tags.join(' ');
  if (JUNIOR_OR_PLENO.test(t)) return true;
  return !SENIOR.test(t);
}

/** Remoto ou Rio de Janeiro. Local desconhecido passa (nao da para afirmar que nao serve). */
export function locationOk(job) {
  const where = `${job.location || ''} ${job.mode || ''}`.trim();
  if (!where) return true;
  if (/remot/i.test(job.mode || '') || REMOTE.test(where) || RIO.test(where)) return true;
  return REMOTE.test(job.title || '');
}

export function matchesProfile(job) {
  const title = `${job.title || ''} ${job.department || ''}`;
  return isTech(title) && levelOk(job.title || '', job.tags || []) && locationOk(job);
}

/** Texto -> 'Remoto' | 'Híbrido' | 'Presencial' | ''. */
export function inferMode(...parts) {
  const t = parts.filter(Boolean).join(' ');
  if (/h[ií]brid|hybrid/i.test(t)) return 'Híbrido';
  if (REMOTE.test(t)) return 'Remoto';
  if (/presencial|on-?site/i.test(t)) return 'Presencial';
  return '';
}
