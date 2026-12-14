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
  // O Spotify pode levar ate 20 s no backend; damos folga ao cliente.
  playPlaylist: (playlist) => request('/api/spotify/play', { method: 'POST', body: { playlist }, timeout: 25000 }),
  rememberPlaylist: (playlist) => request('/api/spotify/last', { method: 'PUT', body: { playlist } }).catch(() => {}),
  shortcut: (key) => request(`/api/shortcuts/${key}`, { method: 'POST' }),
  shutdown: () => request('/api/shutdown', { method: 'POST' }),
};
