import { useEffect, useMemo, useRef, useState } from 'react';
import { DICTS, LangCtx, initialLang } from './i18n';
import { Globe, type GlobeHandle } from './globe/Globe';
import { Home } from './screens/Home';
import { Game, type GameSummary } from './screens/Game';
import { Results } from './screens/Results';
import { Leaderboard } from './screens/Leaderboard';
import { Leagues } from './screens/Leagues';
import { Lecture } from './screens/Lecture';
import { NicknameModal } from './components/NicknameModal';
import { Toaster, toast } from './components/ui';
import { api, activeLeague, loadPlayer, type Player } from './api';
import { atlas } from './data';
import { DailyEngine, TrainingEngine, type Engine, type Mode } from './engine';
import type { Lang, SetKey } from '../../shared/game';

type Screen =
  | { name: 'home' }
  | { name: 'game'; engine: Engine }
  | { name: 'results'; summary: GameSummary }
  | { name: 'board' }
  | { name: 'league'; code?: string | null }
  | { name: 'lecture'; code: string };

export function App() {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const t = DICTS[lang];
  const setLang = (l: Lang) => { setLangState(l); localStorage.setItem('atlas.lang', l); };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const [player, setPlayer] = useState<Player | null>(loadPlayer);
  const [askNick, setAskNick] = useState<null | { then?: () => void; optional: boolean }>(() => (loadPlayer() ? null : { optional: true }));
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [set, setSetState] = useState<SetKey>(() => (localStorage.getItem('atlas.set') as SetKey) || 'world');
  const setSet = (s: SetKey) => { setSetState(s); localStorage.setItem('atlas.set', s); };
  const [projector, setProjectorState] = useState(() => localStorage.getItem('atlas.projector') === '1');
  const setProjector = (b: boolean) => { setProjectorState(b); localStorage.setItem('atlas.projector', b ? '1' : '0'); };
  useEffect(() => { document.documentElement.classList.toggle('projector', projector); }, [projector]);
  const [pixel, setPixelState] = useState(() => localStorage.getItem('atlas.style') === 'pixel'); // výchozí je hladký glóbus
  const setPixel = (b: boolean) => { setPixelState(b); localStorage.setItem('atlas.style', b ? 'pixel' : 'smooth'); };

  const globe = useRef<GlobeHandle>(null);
  const pickRef = useRef<(code: string) => void>(() => {});
  const [shift, setShift] = useState(0); // svislý posun glóbu (spodní panel ve hře na mobilu)
  const [win, setWin] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => { const r = () => setWin({ w: innerWidth, h: innerHeight }); addEventListener('resize', r); return () => removeEventListener('resize', r); }, []);
  // úvod: na mobilu glóbus nahoře nad nabídkou, na širokém displeji vpravo vedle ní
  const offset: [number, number] = screen.name === 'home'
    ? (win.w >= 900 ? [win.w * 0.2, 0] : [0, -win.h * 0.25])
    : [0, shift];

  // globus v pozadí: na úvodu a v menu se pomalu otáčí
  useEffect(() => {
    const g = globe.current;
    if (!g) return;
    const inGame = screen.name === 'game';
    g.setInteractive(inGame);
    g.setExplore(screen.name === 'home');
    if (!inGame) g.showcase(null);
    if (!inGame) { g.setPaint({}); g.setAutoRotate(true); g.home({ zoom: screen.name === 'home' ? (innerWidth >= 900 ? 1.15 : 0.82) : 0.9 }); setShift(0); }
  }, [screen.name]);

  const requirePlayer = (then: () => void) => {
    if (loadPlayer()) then();
    else setAskNick({ then, optional: false });
  };

  // ?join=KÓD (z QR kódu)
  useEffect(() => {
    const code = new URLSearchParams(location.search).get('join');
    if (!code) return;
    history.replaceState(null, '', location.pathname);
    requirePlayer(async () => {
      try {
        const l = await api.joinLeague(code);
        activeLeague.set({ code: l.code, set: l.set });
        setSet(l.set);
        toast(DICTS[lang].joined(l.name));
        setScreen({ name: 'league', code: l.code });
      } catch { toast(DICTS[lang].notFound); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // F = celá obrazovka
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'f' || e.key === 'F') {
        (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const startDaily = (s: SetKey = set, league?: string | null, again = false) => requirePlayer(() => {
    const al = activeLeague.get();
    const lg = league ?? (al && al.set === s ? al.code : null);
    setScreen({ name: 'game', engine: new DailyEngine(s, lg, again) });
  });
  const startTraining = (mode: Mode) => setScreen({ name: 'game', engine: new TrainingEngine(set, mode) });

  const ctx = useMemo(() => ({ lang, t, setLang }), [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <LangCtx.Provider value={ctx}>
      <div className={`app scr-${screen.name}`}>
        <Globe ref={globe} onPick={(c) => pickRef.current(c)} offset={offset} pixel={pixel} label={(c) => atlas.name(c, lang)} />
        <div className="vignette" />

        {screen.name === 'home' && (
          <Home player={player} set={set} setSet={setSet}
            onDaily={(again) => startDaily(set, undefined, again)} onTraining={startTraining}
            onLeague={() => requirePlayer(() => setScreen({ name: 'league' }))}
            onBoard={() => setScreen({ name: 'board' })}
            onNick={() => setAskNick({ optional: true })}
            projector={projector} setProjector={setProjector} pixel={pixel} setPixel={setPixel} />
        )}
        {screen.name === 'game' && (
          <Game engine={screen.engine} globe={globe} pickRef={pickRef} setShift={setShift}
            onExit={() => setScreen({ name: 'home' })}
            onDone={(summary) => (summary.engine.kind === 'daily' ? setScreen({ name: 'results', summary }) : setScreen({ name: 'home' }))} />
        )}
        {screen.name === 'results' && (
          <Results summary={screen.summary} onHome={() => setScreen({ name: 'home' })}
            onAgain={() => startDaily(screen.summary.engine.set, undefined, true)} onBoard={() => { setSet(screen.summary.engine.set); setScreen({ name: 'board' }); }} />
        )}
        {screen.name === 'board' && <Leaderboard initialSet={set} onBack={() => setScreen({ name: 'home' })} />}
        {screen.name === 'league' && (
          <Leagues initialCode={screen.code} onBack={() => setScreen({ name: 'home' })}
            onPlay={(code, s) => { setSet(s); startDaily(s, code); }}
            onLecture={(code) => setScreen({ name: 'lecture', code })} />
        )}
        {screen.name === 'lecture' && <Lecture code={screen.code} onBack={() => setScreen({ name: 'league', code: screen.code })} />}

        {askNick && (
          <NicknameModal
            onDone={(p) => { setPlayer(p); const then = askNick.then; setAskNick(null); then?.(); }}
            onSkip={askNick.optional || !askNick.then ? () => setAskNick(null) : () => setAskNick(null)} />
        )}
        <Toaster />
      </div>
    </LangCtx.Provider>
  );
}
