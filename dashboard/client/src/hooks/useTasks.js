import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const EMPTY = { lastActiveDate: '', recurringTasks: [], dailyTasks: [] };

/** Estado do Check Diario. Marcar/desmarcar e otimista; erro volta ao estado do servidor. */
export function useTasks() {
  const [state, setState] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const busy = useRef(0);

  const load = useCallback(async () => {
    if (busy.current > 0) return; // nao sobrescreve uma acao em andamento
    try {
      setState(await api.tasks());
      setError(null);
      setLoaded(true);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
    // Pega a virada de dia mesmo com a janela aberta a noite toda.
    const timer = setInterval(load, 60_000);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', load);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', load);
    };
  }, [load]);

  const act = useCallback(
    async (call, optimistic) => {
      busy.current += 1;
      if (optimistic) setState(optimistic);
      try {
        setState(await call());
        setError(null);
      } catch (err) {
        setError(err.message);
        busy.current -= 1;
        await load();
        return false;
      }
      busy.current -= 1;
      return true;
    },
    [load],
  );

  const toggle = (type, id) => {
    const key = type === 'recurring' ? 'recurringTasks' : 'dailyTasks';
    const item = state[key].find((t) => t.id === id);
    if (!item) return;
    const completed = !item.completed;
    return act(
      () => api.toggle(type, id, completed),
      { ...state, [key]: state[key].map((t) => (t.id === id ? { ...t, completed } : t)) },
    );
  };

  return {
    state,
    loaded,
    error,
    load,
    toggle,
    addRecurring: (title) => act(() => api.addRecurring(title)),
    removeRecurring: (id) => act(() => api.removeRecurring(id)),
    addDaily: (title) => act(() => api.addDaily(title)),
    removeDaily: (id) => act(() => api.removeDaily(id)),
  };
}
