import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

/** Vagas marcadas como "ja me candidatei". Marcar e otimista; erro volta ao estado do servidor. */
export function useApplied() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setItems((await api.applied()).items);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const urls = useMemo(() => new Set(items.map((i) => i.url)), [items]);
  const isApplied = useCallback((url) => urls.has(url), [urls]);

  const toggle = useCallback(
    async (job) => {
      const wasApplied = urls.has(job.url);
      // Atualiza a tela na hora; a resposta do servidor corrige se algo divergir.
      setItems((prev) =>
        wasApplied
          ? prev.filter((i) => i.url !== job.url)
          : [{ url: job.url, title: job.title, company: job.company, location: job.location, mode: job.mode, appliedAt: new Date().toISOString() }, ...prev],
      );
      try {
        const res = wasApplied
          ? await api.unmarkApplied(job.url)
          : await api.markApplied({ url: job.url, title: job.title, company: job.company, location: job.location, mode: job.mode });
        setItems(res.items);
        setError(null);
      } catch (err) {
        setError(err.message);
        await load();
      }
    },
    [urls, load],
  );

  return { items, error, isApplied, toggle, load };
}
