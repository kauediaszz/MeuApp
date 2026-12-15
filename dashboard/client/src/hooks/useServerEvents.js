import { useEffect, useRef, useState } from 'react';

/** Conexao SSE com o backend: boot, coleta (refresh) e virada de dia (tasks). */
export function useServerEvents({ onRefresh, onTasks, onMedia, onBoard }) {
  const [boot, setBoot] = useState(null);
  const [connected, setConnected] = useState(false);
  const handlers = useRef({ onRefresh, onTasks, onMedia, onBoard });
  handlers.current = { onRefresh, onTasks, onMedia, onBoard };

  useEffect(() => {
    const es = new EventSource('/api/events');
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    const parse = (e) => {
      try {
        return JSON.parse(e.data);
      } catch {
        return null;
      }
    };
    es.addEventListener('boot', (e) => {
      const d = parse(e);
      if (d) setBoot(d);
    });
    es.addEventListener('refresh', (e) => {
      const d = parse(e);
      if (d) handlers.current.onRefresh?.(d);
    });
    es.addEventListener('tasks', (e) => {
      const d = parse(e);
      if (d) handlers.current.onTasks?.(d);
    });
    es.addEventListener('media', (e) => {
      const d = parse(e);
      if (d) handlers.current.onMedia?.(d);
    });
    es.addEventListener('board', (e) => {
      const d = parse(e);
      if (d) handlers.current.onBoard?.(d);
    });
    return () => es.close();
  }, []);

  return { boot, connected };
}
