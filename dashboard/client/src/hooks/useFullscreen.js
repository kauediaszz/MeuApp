import { useCallback, useEffect, useState } from 'react';

/**
 * Tela cheia de verdade (Fullscreen API) para o elemento de `ref`.
 * ESC sai nativamente; ALT+TAB e do sistema operacional. `active` acompanha o estado real.
 */
export function useFullscreen(ref) {
  const [active, setActive] = useState(false);
  const supported = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);

  useEffect(() => {
    const sync = () => setActive(document.fullscreenElement != null && document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, [ref]);

  const enter = useCallback(async () => {
    try {
      await ref.current?.requestFullscreen?.({ navigationUI: 'hide' });
    } catch {
      /* o navegador recusou (sem gesto do usuario, politica...). O botao continua disponivel. */
    }
  }, [ref]);

  const exit = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      /* ja saiu */
    }
  }, []);

  // So sai se ESTE elemento e o que esta em tela cheia (o app inteiro pode estar em tela cheia tambem).
  const toggle = useCallback(() => (document.fullscreenElement === ref.current ? exit() : enter()), [enter, exit, ref]);
  return { active, supported, enter, exit, toggle };
}

const FS_QUERY = '(display-mode: fullscreen)';
const readApp = () => ({
  // true tanto na tela cheia do navegador (F11 / aberto pelo atalho) quanto na da API
  active: window.matchMedia(FS_QUERY).matches,
  // true so quando foi o proprio app que pediu (ESC sai). Na tela cheia do atalho, so o F11 sai.
  byApi: document.fullscreenElement === document.documentElement,
});

/** Tela cheia do app inteiro. O atalho ja abre em tela cheia; este controle serve para entrar de novo. */
export function useAppFullscreen() {
  const [state, setState] = useState(readApp);
  const supported = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);

  useEffect(() => {
    const mq = window.matchMedia(FS_QUERY);
    const sync = () => setState(readApp());
    mq.addEventListener('change', sync);
    document.addEventListener('fullscreenchange', sync);
    window.addEventListener('resize', sync);
    return () => {
      mq.removeEventListener('change', sync);
      document.removeEventListener('fullscreenchange', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);

  const enter = useCallback(async () => {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      /* recusado pelo navegador: o F11 continua valendo */
    }
  }, []);
  const exit = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch {
      /* ja saiu */
    }
  }, []);

  return { ...state, supported, enter, exit };
}

/** true depois de `ms` sem mexer o mouse/teclado. Usado para esconder a interface em tela cheia. */
export function useIdle(enabled, ms = 2500) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setIdle(false);
      return undefined;
    }
    let timer;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), ms);
    };
    wake();
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel'];
    events.forEach((e) => window.addEventListener(e, wake, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, [enabled, ms]);
  return idle;
}
