import path from 'node:path';
import { atomicWriteJson, readJson } from '../lib/fsutil.js';

export function emptyCache() {
  return {
    updatedAt: null,
    jobs: [],
    jobsMeta: { error: null, configured: true, sources: [], checkedAt: null },
    news: {},
    newsErrors: {},
    lastPlaylist: '',
  };
}

/** cache.json: ultimo resultado valido de vagas/noticias + ultima playlist (RNF2). */
export function createCacheStore({ dataDir }) {
  const file = path.join(dataDir, 'cache.json');
  let current = null;
  let queue = Promise.resolve();

  async function get() {
    if (current) return current;
    const { status, data } = await readJson(file);
    current = { ...emptyCache(), ...(status === 'ok' && data && typeof data === 'object' ? data : {}) };
    return current;
  }

  function update(patch) {
    const p = queue.then(async () => {
      const base = await get();
      current = { ...base, ...(typeof patch === 'function' ? patch(base) : patch) };
      await atomicWriteJson(file, current);
      return current;
    });
    queue = p.catch(() => {});
    return p;
  }

  return { get, update };
}
