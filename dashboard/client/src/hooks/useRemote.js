import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Carrega dados de uma fonte remota com estados de carregamento e erro.
 * `reload()` SEMPRE faz uma nova requisicao (nao so redesenha a tela).
 * Atualiza sozinho a cada `everyMs` enquanto a janela esta aberta.
 *
 * fetcher(isReload) -> Promise<dados>. Mantem os dados antigos se a nova consulta falhar.
 */
export function useRemote(fetcher, { everyMs = 0, deps = [] } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const seq = useRef(0);

  const run = useCallback(async (isReload) => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const d = await fetcherRef.current(isReload);
      if (mine === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (err) {
      if (mine === seq.current) setError(err.message);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    run(false);
    if (!everyMs) return undefined;
    const t = setInterval(() => run(false), everyMs);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, everyMs, ...deps]);

  const reload = useCallback(() => run(true), [run]);
  return { data, error, loading, reload };
}
