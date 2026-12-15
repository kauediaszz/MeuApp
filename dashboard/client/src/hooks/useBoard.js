import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

/** Mesma regra do servidor: tira o card, e reinsere na coluna de destino na posicao `index`. */
export function applyMove(cards, id, column, index) {
  const card = cards.find((c) => c.id === id);
  if (!card) return cards;
  const rest = cards.filter((c) => c.id !== id);
  const target = rest.filter((c) => c.column === column);
  const pos = Math.max(0, Math.min(Number.isInteger(index) ? index : target.length, target.length));
  let at;
  if (pos < target.length) at = rest.indexOf(target[pos]);
  else if (target.length) at = rest.indexOf(target[target.length - 1]) + 1;
  else at = rest.length;
  rest.splice(at, 0, card.column === column ? card : { ...card, column, columnSince: new Date().toISOString() });
  return rest;
}

/** Quadro Kanban. Mover e otimista (a tela responde na hora); o servidor confirma ou corrige. */
export function useBoard() {
  const [board, setBoard] = useState({ columns: [], archive: null, archiveAfterDays: 5, labels: [], palette: [], cards: [] });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setBoard(await api.board());
      setError(null);
      setLoaded(true);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Executa a chamada; em erro mostra a mensagem e recarrega o estado real do servidor.
  const act = useCallback(
    async (call, optimistic) => {
      if (optimistic) setBoard(optimistic);
      try {
        setBoard(await call());
        setError(null);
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
    ...board,
    loaded,
    error,
    reload: load,
    add: (card) => act(() => api.addCard(card)),
    update: (id, fields) => act(() => api.updateCard(id, fields)),
    remove: (id) => act(() => api.deleteCard(id), { ...board, cards: board.cards.filter((c) => c.id !== id) }),
    move: (id, column, index) => act(() => api.moveCard(id, column, index), { ...board, cards: applyMove(board.cards, id, column, index) }),

    addColumn: (title) => act(() => api.addColumn(title)),
    renameColumn: (id, title) => act(() => api.renameColumn(id, title)),
    moveColumn: (id, index) => act(() => api.moveColumn(id, index)),
    removeColumn: (id) => act(() => api.removeColumn(id)),

    /** Cria a etiqueta e devolve ela (ou null em erro), para o formulario ja marcar no card. */
    addLabel: async (name, color) => {
      const before = new Set(board.labels.map((l) => l.id));
      try {
        const res = await api.addLabel({ name, color });
        setBoard(res);
        setError(null);
        return res.labels.find((l) => !before.has(l.id)) ?? null;
      } catch (err) {
        setError(err.message);
        return null;
      }
    },
    updateLabel: (id, fields) => act(() => api.updateLabel(id, fields)),
    removeLabel: (id) => act(() => api.removeLabel(id)),
  };
}
