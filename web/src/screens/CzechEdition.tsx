// Česká edice: bonusová páteční hra (jen česky). 5 otázek, na každou jeden tip, jeden pokus za den.
// Zadání dostává klient od serveru vždy jen pro aktuální otázku; odpověď se ukáže až po tipu.
import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { api, ApiError, type CzechState, type CzechAnswerView } from '../api';
import { atlas } from '../data';
import { czechShareText } from '../../../shared/czech';
import { fmtNumber } from '../../../shared/game';
import type { GlobeHandle, Paint } from '../globe/Globe';
import { AnimatedNumber, Icon, haptic, toast } from '../components/ui';

// Česko přes skoro celou šířku: na úzkém displeji víc přiblížit (poloměr glóbu se řídí kratší stranou okna)
const czZoom = () => { const z = window.innerWidth < 700 ? 25 : window.innerWidth < 1200 ? 21 : 24; return { minZoom: z, maxZoom: z }; };
// Česká edice je jen česky (v angličtině se karta vůbec neukáže), proto texty přímo tady.
const T = {
  title: 'Česká edice',
  question: (n: number, of: number) => `Otázka ${n}/${of}`,
  findRegion: 'Najdi kraj', findCity: 'Najdi město', findCountry: 'Najdi zemi',
  tapRegion: 'Ťukni na kraj', tapCity: 'Ťukni na mapu', tapCountry: 'Ťukni na zemi', confirm: 'Potvrdit',
  hit: 'Správně!', miss: 'Vedle', km: (km: number) => `${fmtNumber(Math.round(km), 'cs')} km od cíle`,
  correctWas: 'Správně:', next: 'Další otázka', finish: 'Výsledek',
  doneTitle: 'Hotovo!', bonus: 'Bonus: nepočítá se do žebříčku ani do série. Další Česká edice zase v pátek.',
  share: 'Sdílet výsledek', shared: 'Výsledek zkopírován', home: 'Domů', source: 'Zdroj',
  noEdition: 'Dnes Česká edice není. Zkus to v pátek.', noClass: 'Učitel teď Českou edici nespustil.',
  classNote: 'Body se počítají jen do pořadí třídy.', toClass: 'Zpět do třídy', classEnded: 'Učitel hru ukončil.', error: 'Nepodařilo se načíst Českou edici.', retry: 'Zkusit znovu', back: 'Zpět',
  points: 'b.',
};

interface Props {
  globe: RefObject<GlobeHandle | null>;
  pickRef: MutableRefObject<(code: string) => void>;
  pointRef: MutableRefObject<(ll: [number, number]) => void>;
  setShift: (px: number) => void;
  setShiftX: (px: number) => void;
  onExit: () => void;
  /** hra třídy: Českou edici spustil učitel v režimu Pro učitele */
  classCode?: string;
}

export function CzechEdition({ globe, pickRef, pointRef, setShift, setShiftX, onExit, classCode }: Props) {
  const [st, setSt] = useState<CzechState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [pt, setPt] = useState<[number, number] | null>(null);
  const [last, setLast] = useState<CzechAnswerView | null>(null); // výsledek právě zodpovězené otázky
  const [summary, setSummary] = useState(false);
  const kind = st?.theme.kind;

  const load = () => {
    setErr(null);
    (classCode ? api.classCzechStart(classCode) : api.czechStart()).then((s) => { setSt(s); setSummary(s.done); })
      .catch((e) => setErr(e instanceof ApiError && (e.code === 'no_edition' || e.code === 'no_class') ? (classCode ? T.noClass : T.noEdition) : T.error));
  };
  useEffect(load, []);

  // glóbus: Česko po krajích (města i kraje), země pro dovolenou; po odchodu vše vrátit
  useEffect(() => {
    const g = globe.current;
    if (!g || !st) return;
    g.setRegions(st.theme.view === 'cz');
    g.setPointPick(st.theme.kind === 'city');
    g.setAutoRotate(false);
    if (st.theme.view === 'cz') g.flyTo(['CZ'], czZoom());
    else g.flyTo(['GR'], { maxZoom: 2.3 });
  }, [st?.theme.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { const g = globe.current; g?.setRegions(false); g?.setPointPick(false); g?.setPins([]); g?.setPaint({}); }, [globe]);

  // zvýraznění na mapě: výběr → po tipu trefa / vedle + správná odpověď
  useEffect(() => {
    const g = globe.current;
    if (!g) return;
    const p: Record<string, Paint> = {};
    if (last && kind !== 'city') {
      if (last.pick) p[last.pick] = last.correct ? 'hit' : 'miss';
      if (!last.correct && last.answer.id) p[last.answer.id] = 'reveal';
    } else if (!last && sel) p[sel] = 'selected';
    g.setPaint(p);
    if (kind === 'city') {
      g.setPins(last && last.lat != null && last.answer.lat != null
        ? [{ lon: last.lon!, lat: last.lat, kind: 'guess' }, { lon: last.answer.lon!, lat: last.answer.lat, kind: 'answer' }]
        : pt ? [{ lon: pt[0], lat: pt[1], kind: 'guess' }] : []);
    }
  }, [sel, pt, last, kind, globe]);

  // s panelem výsledku: na mobilu glóbus nahoru, na širokém displeji doleva vedle panelu (436 px vpravo)
  useEffect(() => {
    const upd = () => {
      const open = !!(last || summary), wide = window.innerWidth >= 900;
      setShift(open && !wide ? -window.innerHeight * 0.2 : 0);
      setShiftX(open && wide ? -218 : 0);
    };
    upd(); window.addEventListener('resize', upd);
    return () => { window.removeEventListener('resize', upd); setShift(0); setShiftX(0); };
  }, [last, summary, setShift, setShiftX]);

  const playing = !!st && !st.done && !last && !summary;
  pickRef.current = (code: string) => {
    if (!playing || busy || kind === 'city') return;
    if (kind === 'region' ? !code.startsWith('CZ-') : code.startsWith('CZ-') || !atlas.has(code)) return;
    if (sel === code) { submit(code); return; } // druhé ťuknutí = potvrzení
    setSel(code); haptic(8);
  };
  pointRef.current = (ll) => { if (playing && !busy && kind === 'city') { setPt(ll); haptic(8); } };

  async function submit(code = sel) {
    if (!st?.round || busy) return;
    const a = kind === 'city' ? (pt ? { lat: pt[1], lon: pt[0] } : null) : code ? { code } : null;
    if (!a) return;
    setBusy(true);
    try {
      const s = classCode ? await api.classCzechAnswer(classCode, st.round, a) : await api.czechAnswer(st.round, a);
      const mine = s.answers[s.answers.length - 1];
      setSt(s); setLast(mine); setSel(null); setPt(null);
      haptic(mine.points >= 800 ? [10, 40, 10] : 30);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'wrong_round') load();
      else if (e instanceof ApiError && e.code === 'no_class') { toast(T.classEnded); onExit(); }
      else toast(T.error);
    } finally { setBusy(false); }
  }
  function next() {
    if (!st) return;
    setLast(null);
    if (st.done) setSummary(true);
    else if (st.theme.view === 'cz') globe.current?.flyTo(['CZ'], czZoom());
  }
  async function share() {
    if (!st) return;
    const text = czechShareText(st.answers, st.score, st.date, st.theme.title, location.origin);
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast(T.shared); }
    } catch { /* sdílení zrušeno */ }
  }

  if (err) return (
    <div className="screen czech">
      <div className="center-box glass card">
        <p>{err}</p>
        <div className="row gap"><button className="btn ghost" onClick={onExit}>{T.back}</button>{err === T.error && <button className="btn primary" onClick={load}>{T.retry}</button>}</div>
      </div>
    </div>
  );
  if (!st) return <div className="screen czech" />;

  const n = last ? st.answers.length : st.round ?? st.answers.length; // po tipu číslo právě zodpovězené otázky
  const ready = kind === 'city' ? !!pt : !!sel;
  return (
    <div className={`game czech ${last || summary ? 'end' : 'play'}`}>
      <header className="hud glass">
        <button className="icon-btn" onClick={onExit} aria-label={T.back}><Icon name="back" size={20} /></button>
        <div className="hud-mid"><span className="muted small">{T.title} · {st.theme.title}</span></div>
        <div className="hud-score"><AnimatedNumber value={st.score} lang="cs" /><small>{T.points}</small></div>
      </header>

      {!summary && (
        <section className={`prompt glass ${last ? 'faded' : ''}`}>
          <div className="prompt-top"><span className="label">{kind === 'region' ? T.findRegion : kind === 'city' ? T.findCity : T.findCountry} · {T.question(Math.max(1, n), st.theme.total)}</span></div>
          <h1 className="prompt-name"><span className="pn">{last ? last.prompt : st.prompt?.name}</span></h1>
          <div className="muted small">{st.theme.intro}</div>
        </section>
      )}

      {playing && (
        <footer className="actions glass">
          <button className="btn primary" onClick={() => submit()} disabled={busy || !ready} title="Enter">
            <Icon name="check" size={18} /><span>{ready ? T.confirm : kind === 'region' ? T.tapRegion : kind === 'city' ? T.tapCity : T.tapCountry}</span>
          </button>
        </footer>
      )}

      {last && (
        <aside className="sheet glass">
          <div className={`verdict ${last.points >= 800 ? 'hit' : last.points >= 400 ? 'gaveup' : 'miss'}`}>
            <span className="verdict-title">{kind === 'city' ? T.km(last.km ?? 0) : last.correct ? T.hit : T.miss}</span>
            <span className="verdict-pts">+<AnimatedNumber value={last.points} lang="cs" /> {T.points}</span>
          </div>
          <div className="czech-answer">
            {(kind === 'city' || !last.correct) && <span className="muted">{T.correctWas} </span>}<b>{last.answer.name}</b>
            {last.answer.note && <div className="muted small">{last.answer.note}</div>}
          </div>
          <button className="btn primary wide" onClick={next}><span>{st.done ? T.finish : T.next}</span><Icon name="arrow" size={18} /></button>
        </aside>
      )}

      {summary && (
        <aside className="sheet glass czech-summary">
          <div className="verdict hit"><span className="verdict-title">{T.doneTitle}</span><span className="verdict-pts"><AnimatedNumber value={st.score} lang="cs" /> / {fmtNumber(st.theme.max, 'cs')} {T.points}</span></div>
          <ol className="czech-list">
            {st.answers.map((a, i) => (
              <li key={i}>
                <span className={`dot ${a.points >= 800 ? 'ok' : a.points >= 400 ? 'mid' : 'bad'}`} />
                <span className="grow">{a.prompt}{a.km != null && <small className="muted"> · {fmtNumber(Math.round(a.km), 'cs')} km</small>}</span>
                <b>{fmtNumber(a.points, 'cs')}</b>
              </li>
            ))}
          </ol>
          <div className="muted tiny">{classCode ? T.classNote : T.bonus}</div>
          <div className="muted tiny">{T.source}: <a href={st.theme.source.url} target="_blank" rel="noopener noreferrer">{st.theme.source.name}</a>{st.theme.source.year ? `, ${st.theme.source.year}` : ''}</div>
          <div className="row gap">
            {classCode
              ? <button className="btn primary grow" onClick={onExit}><Icon name="back" size={18} /><span>{T.toClass}</span></button>
              : <>
                <button className="btn ghost" onClick={onExit}>{T.home}</button>
                <button className="btn primary grow" onClick={share}><Icon name="share" size={18} /><span>{T.share}</span></button>
              </>}
          </div>
        </aside>
      )}
    </div>
  );
}
