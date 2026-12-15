import { useEffect } from 'react';
import { api } from '../api.js';

/**
 * Links para fora do painel (vagas, noticias, Glassdoor, InHire...) abrem no navegador do
 * usuario (Opera GX) em vez de dentro da janela --app do Chrome. Quem abre e o backend.
 * Ctrl/Shift/Alt + clique e botao do meio mantem o comportamento normal do navegador.
 * Se o backend nao conseguir abrir, cai no window.open comum.
 */
export function useExternalLinks() {
  useEffect(() => {
    const fallback = (href) => window.open(href, '_blank', 'noopener,noreferrer');

    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!a) return;
      let url;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (!/^https?:$/.test(url.protocol) || url.origin === window.location.origin) return;

      e.preventDefault();
      api
        .openExternal(url.href)
        .then((r) => {
          if (!r?.opened) fallback(url.href);
        })
        .catch(() => fallback(url.href));
    };

    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
}
