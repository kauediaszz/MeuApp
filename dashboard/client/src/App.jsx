import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { api } from './api.js';
import { pickGreeting } from './data/greetings.js';
import { useDashboard } from './hooks/useDashboard.js';
import { useTasks } from './hooks/useTasks.js';
import { useApplied } from './hooks/useApplied.js';
import { useBoard } from './hooks/useBoard.js';
import { useReminders } from './hooks/useReminders.js';
import { useExternalLinks } from './hooks/useExternalLinks.js';
import { useAppFullscreen } from './hooks/useFullscreen.js';
import { useServerEvents } from './hooks/useServerEvents.js';
import Window, { WindowsContext, windowItem } from './components/Window.jsx';
import Popup from './components/Popup.jsx';
import Decor from './components/Decor.jsx';
import LoadingScreen from './components/LoadingScreen.jsx';
import ClockCalendar from './components/ClockCalendar.jsx';
import { GreetingBlock, GreetingPopup } from './components/Greeting.jsx';
import Jobs from './components/Jobs.jsx';
import News from './components/News.jsx';
import { SpotifyPanel, SpotifyPopup } from './components/Spotify.jsx';
import Shortcuts from './components/Shortcuts.jsx';
import DailyCheck from './components/DailyCheck.jsx';
import Weather from './components/Weather.jsx';
import Teams from './components/Teams.jsx';
import Kanban from './components/Kanban.jsx';
import Taskbar from './components/Taskbar.jsx';

const TITLES = {
  greeting: 'bom_dia.exe',
  clock: 'Relógio',
  jobs: 'Vagas de TI',
  news: 'Notícias',
  links: 'Atalhos rápidos',
  spotify: 'Spotify',
  daily: 'Check Diário',
  weather: 'Tempo no Rio',
  teams: 'Times',
  kanban: 'Projetos & Clientes',
};

const MIN_LOADING_MS = 1800;

const desk = { hidden: {}, show: { transition: { staggerChildren: 0.09, delayChildren: 0.1 } } };

function Bye() {
  return (
    <div className="loading">
      <div className="window xp">
        <header className="win-title win-title--xp">
          <span className="xp-icon" aria-hidden="true" />
          <h2 className="win-name">Meuapp</h2>
        </header>
        <div className="win-body xp-body">
          <div className="xp-brand">
            <h1>Até amanhã!</h1>
            <p>O app foi encerrado por hoje. Pode fechar esta janela (Alt+F4).</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const dash = useDashboard();
  const tasks = useTasks();
  const applied = useApplied();
  const board = useBoard();
  const reminders = useReminders();
  useExternalLinks();
  const appFullscreen = useAppFullscreen();
  const [media, setMedia] = useState(null);
  const { boot, connected } = useServerEvents({
    onRefresh: dash.onRefreshEvent,
    onTasks: tasks.load,
    onMedia: setMedia,
    onBoard: board.reload,
  });

  // ---- tela de carregamento ----
  const [released, setReleased] = useState(false);
  const startedAt = useRef(Date.now());
  useEffect(() => {
    if (released) return undefined;
    const id = setInterval(() => {
      const elapsed = Date.now() - startedAt.current;
      if (!boot || elapsed < MIN_LOADING_MS) return;
      const timedOut = boot.maxWaitMs > 0 && elapsed >= boot.maxWaitMs;
      if (boot.done || timedOut) {
        setReleased(true);
        dash.load();
        tasks.load();
      }
    }, 150);
    return () => clearInterval(id);
  }, [boot, released, dash.load, tasks.load]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- saudacao e pop-ups ----
  const day = new Date().getDay();
  const [phrase, setPhrase] = useState(() => pickGreeting(day));
  const [popup, setPopup] = useState(null); // 'greeting' | 'spotify' | 'quit' | null
  useEffect(() => {
    if (released) setPopup('greeting');
  }, [released]);
  const reroll = () => {
    setPhrase((p) => pickGreeting(day, p));
    setPopup('greeting');
  };

  // ---- janelas fechadas ----
  const [hidden, setHidden] = useState(() => new Set());
  const hide = useCallback((id) => setHidden((s) => new Set(s).add(id)), []);
  const show = useCallback((id) => setHidden((s) => {
    const n = new Set(s);
    n.delete(id);
    return n;
  }), []);
  const ctx = useMemo(() => ({ hidden, hide, show }), [hidden, hide, show]);

  // ---- encerrar por hoje ----
  const [bye, setBye] = useState(false);
  async function quit() {
    setPopup(null);
    try {
      await api.shutdown();
    } catch {
      /* o servidor pode cair antes de responder */
    }
    setBye(true);
    setTimeout(() => window.close(), 1200);
  }

  if (bye) return <Bye />;

  const updated = dash.data?.updatedAt
    ? `Atualizado às ${new Date(dash.data.updatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
    : 'Ainda não atualizado';

  return (
    <MotionConfig reducedMotion="user">
      <WindowsContext.Provider value={ctx}>
        <Decor />

        <AnimatePresence>{!released && <LoadingScreen key="loading" boot={boot} connected={connected} />}</AnimatePresence>

        {released && (
          <>
            <motion.main className="desk" variants={desk} initial="hidden" animate="show">
              <motion.header className="topbar" variants={windowItem}>
                <div className="searchbar">
                  <strong>Meuapp</strong>
                  <span>painel do dia</span>
                </div>
                <button type="button" className="btn btn--search" onClick={dash.refresh} disabled={dash.refreshing} aria-busy={dash.refreshing}>
                  <span className={dash.refreshing ? 'spin' : ''} aria-hidden="true">↻</span>
                  {dash.refreshing ? 'Atualizando…' : 'Atualizar agora'}
                </button>
                <span className="updated" role="status">{updated}</span>
              </motion.header>

              <Window id="greeting" title={TITLES.greeting} area="greet" controls="left">
                <GreetingBlock phrase={phrase} day={day} onReroll={reroll} />
              </Window>

              <Window id="clock" title={TITLES.clock} area="clock" controls="right">
                <ClockCalendar reminders={reminders} />
              </Window>

              <Window id="jobs" title={TITLES.jobs} area="jobs" controls="dots" bodyClassName="scroll">
                {({ maximized }) => (
                  <Jobs data={dash.data} refreshing={dash.refreshing} onRetry={dash.refresh} applied={applied} maximized={maximized} />
                )}
              </Window>

              <Window id="news" title={TITLES.news} area="news" controls="right" bodyClassName="scroll">
                <News data={dash.data} refreshing={dash.refreshing} onRetry={dash.refresh} />
              </Window>

              <Window id="weather" title={TITLES.weather} area="weather" controls="left">
                <Weather />
              </Window>

              <Window id="teams" title={TITLES.teams} area="teams" controls="dots">
                <Teams />
              </Window>

              <Window id="links" title={TITLES.links} area="links" controls="left">
                <Shortcuts local={dash.data?.shortcuts} />
              </Window>

              <Window id="spotify" title={TITLES.spotify} area="spot" controls="dots">
                <SpotifyPanel lastPlaylist={dash.data?.lastPlaylist} quick={dash.data?.quickPlaylists} media={media} />
              </Window>

              <Window id="daily" title={TITLES.daily} area="daily" controls="right">
                <DailyCheck tasks={tasks} />
              </Window>

              <Window id="kanban" title={TITLES.kanban} area="kanban" controls="right">
                <Kanban board={board} />
              </Window>
            </motion.main>

            <Taskbar hidden={hidden} titles={TITLES} onRestore={show} online={connected} onQuit={() => setPopup('quit')} fullscreen={appFullscreen} />
          </>
        )}

        <AnimatePresence>
          {popup === 'greeting' && <GreetingPopup key="greeting" phrase={phrase} day={day} onClose={() => setPopup('spotify')} />}
          {popup === 'spotify' && <SpotifyPopup key="spotify" lastPlaylist={dash.data?.lastPlaylist} quick={dash.data?.quickPlaylists} onClose={() => setPopup(null)} />}
          {popup === 'quit' && (
            <Popup key="quit" title="Fechar o app por hoje?" onClose={() => setPopup(null)} width={440}>
              <p className="popup-phrase small">
                O servidor local será encerrado. Para abrir de novo, use o atalho na Área de Trabalho. Seus dados do dia ficam salvos.
              </p>
              <div className="row end">
                <button type="button" className="btn" onClick={() => setPopup(null)} autoFocus>Cancelar</button>
                <button type="button" className="btn btn--danger" onClick={quit}>Fechar por hoje</button>
              </div>
            </Popup>
          )}
        </AnimatePresence>
      </WindowsContext.Provider>
    </MotionConfig>
  );
}
