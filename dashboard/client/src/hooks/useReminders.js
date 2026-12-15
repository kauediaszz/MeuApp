import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

/** Data local no formato AAAA-MM-DD (e a chave usada pelos lembretes). */
export const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Lembretes do calendario: lista por data, criar e excluir. Em erro, mostra a mensagem e recarrega. */
export function useReminders() {
  const [items, setItems] = useState([]);
  const [palette, setPalette] = useState([]);
  const [error, setError] = useState(null);

  const apply = (res) => {
    setItems(res.items);
    setPalette(res.palette);
    setError(null);
  };

  const load = useCallback(async () => {
    try {
      apply(await api.reminders());
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byDate = useMemo(() => {
    const map = new Map();
    for (const it of items) map.set(it.date, [...(map.get(it.date) ?? []), it]);
    return map;
  }, [items]);

  const act = useCallback(
    async (call) => {
      try {
        apply(await call());
        return true;
      } catch (err) {
        setError(err.message);
        await load();
        return false;
      }
    },
    [load],
  );

  return {
    items,
    palette,
    byDate,
    error,
    reload: load,
    add: (r) => act(() => api.addReminder(r)),
    remove: (id) => act(() => api.deleteReminder(id)),
  };
}
