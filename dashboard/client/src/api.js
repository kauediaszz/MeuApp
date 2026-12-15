async function request(path, { method = 'GET', body, timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* resposta sem corpo */
    }
    if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
    return data;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Tempo esgotado. Tente de novo.');
    if (err instanceof TypeError) throw new Error('Sem conexão com o servidor local.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  dashboard: () => request('/api/dashboard'),
  refresh: () => request('/api/refresh', { method: 'POST' }),
  tasks: () => request('/api/tasks'),
  addRecurring: (title) => request('/api/tasks/recurring', { method: 'POST', body: { title } }),
  removeRecurring: (id) => request(`/api/tasks/recurring/${id}`, { method: 'DELETE' }),
  addDaily: (title) => request('/api/tasks/daily', { method: 'POST', body: { title } }),
  removeDaily: (id) => request(`/api/tasks/daily/${id}`, { method: 'DELETE' }),
  toggle: (type, id, completed) => request(`/api/tasks/${type}/${id}`, { method: 'PATCH', body: { completed } }),
  teams: () => request('/api/teams'),
  // refresh=true: o servidor ignora o cache e consulta a ESPN de novo (botao Atualizar)
  team: (id, { refresh = false } = {}) => request(`/api/teams/${encodeURIComponent(id)}${refresh ? '?refresh=1' : ''}`, { timeout: 30000 }),
  weather: () => request('/api/weather', { timeout: 25000 }),
  board: () => request('/api/board'),
  addCard: (card) => request('/api/board/cards', { method: 'POST', body: card }),
  updateCard: (id, fields) => request(`/api/board/cards/${id}`, { method: 'PATCH', body: fields }),
  deleteCard: (id) => request(`/api/board/cards/${id}`, { method: 'DELETE' }),
  moveCard: (id, column, index) => request(`/api/board/cards/${id}/move`, { method: 'POST', body: { column, index } }),
  addColumn: (title) => request('/api/board/columns', { method: 'POST', body: { title } }),
  renameColumn: (id, title) => request(`/api/board/columns/${id}`, { method: 'PATCH', body: { title } }),
  moveColumn: (id, index) => request(`/api/board/columns/${id}/move`, { method: 'POST', body: { index } }),
  removeColumn: (id) => request(`/api/board/columns/${id}`, { method: 'DELETE' }),
  addLabel: (label) => request('/api/board/labels', { method: 'POST', body: label }),
  updateLabel: (id, fields) => request(`/api/board/labels/${id}`, { method: 'PATCH', body: fields }),
  removeLabel: (id) => request(`/api/board/labels/${id}`, { method: 'DELETE' }),
  reminders: () => request('/api/reminders'),
  addReminder: (r) => request('/api/reminders', { method: 'POST', body: r }),
  updateReminder: (id, r) => request(`/api/reminders/${id}`, { method: 'PATCH', body: r }),
  deleteReminder: (id) => request(`/api/reminders/${id}`, { method: 'DELETE' }),
  applied: () => request('/api/applied'),
  markApplied: (job) => request('/api/applied', { method: 'PUT', body: job }),
  unmarkApplied: (url) => request('/api/applied', { method: 'DELETE', body: { url } }),
  // O Spotify pode levar ate 20 s no backend; damos folga ao cliente.
  playPlaylist: (playlist) => request('/api/spotify/play', { method: 'POST', body: { playlist }, timeout: 32000 }),
  rememberPlaylist: (playlist) => request('/api/spotify/last', { method: 'PUT', body: { playlist } }).catch(() => {}),
  media: () => request('/api/media'),
  mediaCommand: (cmd) => request(`/api/media/${cmd}`, { method: 'POST' }), // toggle | next | prev
  shortcut: (key) => request(`/api/shortcuts/${key}`, { method: 'POST' }),
  openExternal: (url) => request('/api/open', { method: 'POST', body: { url } }),
  shutdown: () => request('/api/shutdown', { method: 'POST' }),
};
