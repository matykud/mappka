import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { DICTS, LangCtx, initialLang } from './i18n';
import { Globe, type GlobeHandle } from './globe/Globe';
import { Home } from './screens/Home';
import { Game, type GameSummary } from './screens/Game';
import { NicknameModal } from './components/NicknameModal';
import { Icon, Toaster, toast } from './components/ui';
import { api, ApiError, loadPlayer, type Player } from './api';
import { atlas } from './data';
import { CompetitiveEngine, TrainingEngine, type Engine, type Mode } from './engine';
import type { Lang, SetKey } from '../../shared/game';

// Vedlejší obrazovky se stahují zvlášť: první načtení hry je menší, zbytek se dotáhne v klidu na pozadí (prefetchScreens).
const screenChunks = {
  results: () => import('./screens/Results'),
  board: () => import('./screens/Leaderboard'),
  teacher: () => import('./screens/Teacher'),
  classroom: () => import('./screens/ClassRoom'),
  community: () => import('./screens/Community'),
  privacy: () => import('./screens/Privacy'),
  czech: () => import('./screens/CzechEdition'),
  howto: () => import('./components/HowToPlay'),
};
const Results = lazy(() => screenChunks.results().then((m) => ({ default: m.Results })));
const Leaderboard = lazy(() => screenChunks.board().then((m) => ({ default: m.Leaderboard })));
const Teacher = lazy(() => screenChunks.teacher().then((m) => ({ default: m.Teacher })));
const ClassRoom = lazy(() => screenChunks.classroom().then((m) => ({ default: m.ClassRoom })));
const Community = lazy(() => screenChunks.community().then((m) => ({ default: m.Community })));
const Privacy = lazy(() => screenChunks.privacy().then((m) => ({ default: m.Privacy })));
const CzechEdition = lazy(() => screenChunks.czech().then((m) => ({ default: m.CzechEdition })));
function prefetchScreens() {
  const go = () => Object.values(screenChunks).forEach((load) => load().catch(() => {}));
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(go, { timeout: 4000 }); else setTimeout(go, 2500);
}

type Screen =
  | { name: 'home' }
  | { name: 'game'; engine: Engine }
  | { name: 'results'; summary: GameSummary }
  | { name: 'board' }
  | { name: 'community' }
  | { name: 'teacher' }
  | { name: 'class'; code: string }
  | { name: 'privacy' }
  | { name: 'czech'; classCode?: string };

export function App() {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const t = DICTS[lang];
  const setLang = (l: Lang) => { setLangState(l); localStorage.setItem('atlas.lang', l); };
  useEffect(() => { document.documentElement.lang = lang; document.title = lang === 'en' ? 'Mappka – geography made fun' : 'Mappka – zeměpis hravě'; }, [lang]);
  useEffect(prefetchScreens, []);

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
  // jen ve vývoji: ovládání glóbu ze skriptu, který natáčí promo videa (marketing/video)
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __globe: unknown }).__globe = globe.current; });
  const pickRef = useRef<(code: string) => void>(() => {});
  const pointRef = useRef<(ll: [number, number]) => void>(() => {});
  const [shift, setShift] = useState(0); // svislý posun glóbu (spodní panel ve hře na mobilu)
  const [shiftX, setShiftX] = useState(0); // vodorovný posun (Česká edice: mapa vedle panelu výsledku na širokém displeji)
  const [win, setWin] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => { const r = () => setWin({ w: innerWidth, h: innerHeight }); addEventListener('resize', r); return () => removeEventListener('resize', r); }, []);
  // úvod: na mobilu glóbus nahoře nad nabídkou, na širokém displeji vpravo vedle ní
  // komunita: glóbus zůstane vidět (vpravo / nahoře), aby šlo ukázat vybranou zemi
  const offset: [number, number] = screen.name === 'home'
    ? (win.w >= 900 ? [win.w * 0.2, 0] : [0, -win.h * 0.25])
    : screen.name === 'community'
      ? (win.w >= 900 ? [win.w * 0.22, 0] : [0, -win.h * 0.3])
      : [shiftX, shift];

  // globus v pozadí: na úvodu a v menu se pomalu otáčí
  useEffect(() => {
    const g = globe.current;
    if (!g) return;
    const inGame = screen.name === 'game' || screen.name === 'czech';
    g.setInteractive(inGame);
    g.setExplore(screen.name === 'home');
    if (!inGame) g.showcase(null);
    if (!inGame) { g.setPaint({}); g.setAutoRotate(true); g.home({ zoom: screen.name === 'home' ? (innerWidth >= 900 ? 1.15 : 0.82) : 0.9 }); setShift(0); }
  }, [screen.name]);

  const requirePlayer = (then: () => void) => {
    if (loadPlayer()) then();
    else setAskNick({ then, optional: false });
  };

  // připojení žáka do třídy (kód nebo QR); vrací chybovou hlášku, nebo null. Starý kód ligy = „Ligy skončily“.
  const [notice, setNotice] = useState<string | null>(null);
  const joinClass = async (code: string): Promise<string | null> => {
    const t = DICTS[langRef.current];
    try {
      const c = await api.joinClass(code);
      toast(t.clJoined(c.name));
      setScreen({ name: 'class', code: c.code });
      return null;
    } catch (e) {
      const k = e instanceof ApiError ? e.code : '';
      if (k === 'league_ended') { setNotice(t.leaguesEnded); return t.leaguesEnded; }
      return k === 'offline' ? t.offline : k === 'removed' ? t.classRemoved : k === 'class_full' ? t.clFull : k === 'class_not_found' || k === 'bad_code' ? t.clNotFound : t.error;
    }
  };
  const langRef = useRef(lang); langRef.current = lang;
  // ?join=KÓD (z QR kódu)
  useEffect(() => {
    const code = new URLSearchParams(location.search).get('join');
    if (!code) return;
    history.replaceState(null, '', location.pathname);
    requirePlayer(async () => { const err = await joinClass(code); if (err && err !== DICTS[langRef.current].leaguesEnded) toast(err); });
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

  // denní výzva: 1 pokus denně v každé sadě (hlídá server); dohraná výzva se otevře rovnou ve výsledcích
  const startDaily = (s: SetKey = set) => requirePlayer(() => setScreen({ name: 'game', engine: new CompetitiveEngine('daily', s) }));
  // hra třídy: aktuální hra, kterou spustil učitel
  const startClass = (code: string, mode: 'world' | 'czech' = 'world') => requirePlayer(() => setScreen(mode === 'czech' ? { name: 'czech', classCode: code } : { name: 'game', engine: new CompetitiveEngine('class', 'world', code) }));
  const startTraining = (mode: Mode, s: SetKey = set) => setScreen({ name: 'game', engine: new TrainingEngine(s, mode) });
  const openTeacher = () => requirePlayer(() => setScreen({ name: 'teacher' }));

  const ctx = useMemo(() => ({ lang, t, setLang }), [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <LangCtx.Provider value={ctx}>
      <div className={`app scr-${screen.name}`}>
        <Globe ref={globe} onPick={(c) => pickRef.current(c)} onPoint={(ll) => pointRef.current(ll)} offset={offset} pixel={pixel} label={(c) => atlas.name(c, lang)} />
        <div className="vignette" />

        {screen.name === 'home' && (
          <Home player={player} set={set} setSet={setSet}
            onDaily={() => startDaily(set)} onTraining={startTraining}
            onCzech={() => requirePlayer(() => setScreen({ name: 'czech' }))}
            onTeacher={openTeacher}
            onPrivacy={() => setScreen({ name: 'privacy' })}
            onBoard={() => setScreen({ name: 'board' })}
            onCommunity={() => setScreen({ name: 'community' })}
            onNick={() => setAskNick({ optional: true })}
            projector={projector} setProjector={setProjector} pixel={pixel} setPixel={setPixel} />
        )}
        {screen.name === 'game' && (
          <Game engine={screen.engine} globe={globe} pickRef={pickRef} setShift={setShift}
            onExit={() => { const e = screen.engine; setScreen(e instanceof CompetitiveEngine && e.kind === 'class' && e.classCode ? { name: 'class', code: e.classCode } : { name: 'home' }); }}
            onDone={(summary) => (summary.engine.competitive ? setScreen({ name: 'results', summary }) : setScreen({ name: 'home' }))} />
        )}
        <Suspense fallback={null}>
        {screen.name === 'results' && (
          <Results summary={screen.summary} onHome={() => setScreen({ name: 'home' })}
            onTraining={() => startTraining('find', screen.summary.engine.set)}
            onClass={(code) => setScreen({ name: 'class', code })}
            onBoard={() => { setSet(screen.summary.engine.set); setScreen({ name: 'board' }); }} />
        )}
        {screen.name === 'community' && <Community initialSet={set} globe={globe} onBack={() => setScreen({ name: 'home' })} onTeacher={openTeacher} />}
        {screen.name === 'czech' && <CzechEdition key={screen.classCode || 'friday'} classCode={screen.classCode} globe={globe} pickRef={pickRef} pointRef={pointRef} setShift={setShift} setShiftX={setShiftX} onExit={() => setScreen(screen.classCode ? { name: 'class', code: screen.classCode } : { name: 'home' })} />}
        {screen.name === 'privacy' && <Privacy player={player} onBack={() => setScreen({ name: 'home' })} />}
        {screen.name === 'board' && <Leaderboard initialSet={set} onBack={() => setScreen({ name: 'home' })} />}
        {screen.name === 'teacher' && (
          <Teacher onBack={() => setScreen({ name: 'home' })} onOpen={(code) => setScreen({ name: 'class', code })} onJoin={joinClass} />
        )}
        {screen.name === 'class' && <ClassRoom code={screen.code} onBack={() => setScreen({ name: 'teacher' })} onPlay={startClass} />}
        </Suspense>

        {askNick && (
          <NicknameModal
            onDone={(p) => { setPlayer(p); const then = askNick.then; setAskNick(null); then?.(); }}
            onSkip={askNick.optional || !askNick.then ? () => setAskNick(null) : () => setAskNick(null)} />
        )}
        {notice && (
          <div className="modal-bg" onClick={() => setNotice(null)}>
            <div className="modal glass notice" role="dialog" onClick={(e) => e.stopPropagation()}>
              <p>{notice}</p>
              <div className="row gap">
                <button className="btn ghost" onClick={() => setNotice(null)}>{t.close}</button>
                <button className="btn primary" onClick={() => { setNotice(null); startDaily(set); }}>{t.daily}<Icon name="arrow" size={18} /></button>
              </div>
            </div>
          </div>
        )}
        <Toaster />
      </div>
    </LangCtx.Provider>
  );
}
