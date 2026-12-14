import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

/** Vagas, noticias e estado da coleta. Renderiza com o cache enquanto atualiza (RNF2). */
export function useDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.dashboard();
      setData(d);
      setRefreshing(d.refreshing);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Eventos do backend: inicio/fim de coleta.
  const onRefreshEvent = useCallback(
    (e) => {
      if (e.state === 'start') setRefreshing(true);
      else {
        setRefreshing(false);
        load();
      }
    },
    [load],
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await api.refresh();
    } catch (err) {
      setError(err.message);
      setRefreshing(false);
    }
  }, []);

  return { data, error, refreshing, load, refresh, onRefreshEvent };
}
