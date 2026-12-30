import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { useT } from '../i18n';
import { atlas, setLabel, nm } from '../data';
import { api, ApiError } from '../api';
import { HINT_COST, MAX_ATTEMPTS, STAR_MULT, matchName, suggest, fmtNumber, fmtMult, comboMult, streakOf, type Hint } from '../../../shared/game';
import type { Engine, GuessResult, Outcome, RoundView } from '../engine';
import type { GlobeHandle, Paint } from '../globe/Globe';
import { InfoPanel, infoHighlights } from '../components/InfoPanel';
import { cardQuip, pickReaction, type HumorStore } from '../../../shared/humor';
import { AnimatedNumber, Icon, haptic, toast } from '../components/ui';

/** Která vtipná hláška už padla, si pamatuje prohlížeč (aby se neopakovala ani mezi hrami). */
const humorStore: HumorStore = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* soukromý režim: jen bez paměti */ } },
};
/** Chybný tip: vzdálenost a případná hláška v obou jazycích (přepnutí jazyka změní jen text). */
interface Miss { code: string; km: number; left: number; quip: { cs: string; en: string } | null }

export interface GameSummary { history: Outcome[]; score: number; date?: string; engine: Engine }
interface Props { engine: Engine; globe: RefObject<GlobeHandle | null>; pickRef: MutableRefObject<(code: string) => void>; setShift: (px: number) => void; onExit: () => void; onDone: (s: GameSummary) => void }

export function Game({ engine, globe, pickRef, setShift, onExit, onDone }: Props) {
  const { lang, t } = useT();
  const [phase, setPhase] = useState<'loading' | 'play' | 'end' | 'error'>('loading');
  const [round, setRound] = useState<RoundView | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [history, setHistory] = useState<Outcome[]>([]);
  const [score, setScore] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [tried, setTried] = useState<string[]>([]);
  const [hints, setHints] = useState<Hint[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsgRaw] = useState<string | null>(null);
  const [miss, setMiss] = useState<Miss | null>(null);
  const [humor, setHumor] = useState(true);
  const setMsg = (m: string | null) => { setMsgRaw(m); setMiss(null); };
  const [done, setDone] = useState(false);
  const [lecture, setLecture] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [input, setInput] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const dateRef = useRef<string | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);
  const isName = engine.mode === 'name';
  const isEcon = engine.mode === 'econ' || engine.mode === 'clues';
  const competitive = engine.competitive;
  const timeoutSent = useRef(0); // kolo, za které už klient ohlásil doběhlý čas

  // ---------- start ----------
  const begin = useCallback(async () => {
    setPhase('loading'); setErr(null);
    try {
      const s = await engine.start();
      dateRef.current = s.date;
      setHistory(s.history); setScore(s.score); setLecture(s.lecture); setHumor(s.humor);
      if (s.done) { onDone({ history: s.history, score: s.score, date: s.date, engine }); return; }
      if (s.pending) {
        const pend = s.pending;
        setOutcome(pend); setTried(pend.attempts.filter((a) => !atlas.isCorrect(pend.answer, a))); setPhase('end');
        setTimeout(() => { globe.current?.flyTo([pend.answer], { maxZoom: 4.5 }); globe.current?.showcase(pend.answer); }, 150); // po obnovení stránky ukaž odpověď
        return;
      }
      startRound(s.round!);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setErr(code === 'offline' ? t.offline : code === 'no_class' ? t.classNone : code === 'removed' ? t.classRemoved
        : code === 'league_ended' ? t.leaguesEnded : t.error);
      setPhase('error');
    }
  }, [engine]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { begin(); }, [begin]);

  const startRound = (r: RoundView) => {
    setRound(r); setOutcome(null); setSelected(null); setTried(r.attempts); setHints(r.hints); setMsg(null); setInput('');
    setPhase('play');
    globe.current?.showcase(null);
    globe.current?.setAutoRotate(false);
    if (isName && r.target) globe.current?.flyTo([r.target], { maxZoom: 6 });
    else globe.current?.home({ zoom: 1.05 });
    if (isName) setTimeout(() => inputRef.current?.focus(), 50);
  };

  // ---------- timer ----------
  // Čas měří server; klient jen ukazuje odpočet podle času, který mu server poslal (obnovení stránky ho nevynuluje).
  useEffect(() => {
    if (phase !== 'play' || !round) return;
    const tick = () => setElapsed(performance.now() - round.startedAt);
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [phase, round]);
  const remaining = round?.deadline != null ? Math.max(0, round.deadline - performance.now()) : null;
  const expired = phase === 'play' && remaining != null && remaining <= 0;
  useEffect(() => {
    if (!expired || !round || timeoutSent.current === round.round) return;
    timeoutSent.current = round.round;
    engine.timeout().then((r) => { if (r?.outcome) endRound(r.outcome, r.score!, !!r.done); }).catch(() => toast(t.error));
  }, [expired, round]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ve hře Svět jsou ústavní součásti (Kanárské o., Réunion…) součástí státu → barví se s ním.
  // V sadách Území a Mix jsou to samostatné cíle, takže se barví jen přesně kliknutá země.
  const grp = (c: string) => (engine.set === 'world' ? atlas.group(c) : [c]);

  // ---------- globe paint ----------
  useEffect(() => {
    const p: Record<string, Paint> = {};
    const put = (codes: string[], v: Paint) => codes.forEach((c) => grp(c).forEach((x) => (p[x] = v)));
    // nápovědy: jen přesně uvedené kódy – ne celá skupina (vlastník + jeho součásti by prozradil hledaný ostrov)
    for (const h of hints) h.highlight?.forEach((c) => (p[c] = 'hint'));
    if (phase === 'play') {
      put(tried, 'tried');
      if (isName && round?.target) put([round.target], 'target');
      if (selected) put([selected], 'selected');
    } else if (phase === 'end' && outcome) {
      put(infoHighlights(outcome.answer), 'info');
      put(tried, 'tried');
      put([outcome.answer], outcome.outcome === 'hit' ? 'hit' : 'reveal');
    }
    globe.current?.setPaint(p);
  }, [phase, tried, selected, hints, outcome, round, isName, globe]);

  useEffect(() => () => { globe.current?.setPaint({}); globe.current?.showcase(null); }, [globe]);

  // na mobilu zakrývá spodní panel půlku displeje → posuň glóbus nahoru, ať je odpověď vidět
  useEffect(() => {
    const upd = () => setShift(phase === 'end' && window.innerWidth < 900 ? -window.innerHeight * 0.2 : 0);
    upd();
    window.addEventListener('resize', upd);
    return () => { window.removeEventListener('resize', upd); setShift(0); };
  }, [phase, setShift]);

  // ---------- actions ----------
  const endRound = (o: Outcome, newScore: number, isDone: boolean) => {
    setOutcome(o); setScore(newScore); setDone(isDone);
    setHistory((h) => [...h, o]);
    setTried(o.attempts.filter((a) => !atlas.isCorrect(o.answer, a)));
    setPhase('end');
    haptic(o.outcome === 'hit' ? [25, 40, 25] : 90);
    globe.current?.flyTo([o.answer], { maxZoom: 4.5 });
    globe.current?.showcase(o.answer, { burst: o.outcome === 'hit' });
  };

  const ended = (r: GuessResult) => { if (r.outcome) endRound(r.outcome, r.score!, !!r.done); };
  const guess = async (code: string) => {
    if (busy || phase !== 'play' || expired) return;
    setBusy(true); setMsg(null);
    try {
      const r = await engine.guess(code);
      if (r.timeout) ended(r);
      else if (r.outcome) {
        if (!r.correct) globe.current?.flash(grp(code));
        endRound(r.outcome, r.score!, !!r.done);
      } else {
        globe.current?.flash(grp(code));
        haptic([40, 50, 40]);
        // limit platí pro každý pokus zvlášť: po chybném tipu odpočet běží znovu od plného času (podle serveru)
        const left = r.remainingMs;
        if (left != null) setRound((x) => (x && x.deadline != null ? { ...x, deadline: performance.now() + left } : x));
        setTried((x) => [...x, code]);
        setSelected(null);
        if (r.distanceKm == null) setMsg(`${t.wrongTry} · ${t.attemptsLeft(r.attemptsLeft ?? 0)}`);
        else {
          // vtipná hláška vybraná jen podle vzdálenosti a tipnuté země – hledanou zemi nezná
          const km = r.distanceKm;
          const quip = humor ? { cs: pickReaction('cs', km, code, humorStore), en: pickReaction('en', km, code, humorStore) } : null;
          setMsgRaw(null); setMiss({ code, km, left: r.attemptsLeft ?? 0, quip });
        }
        setInput('');
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'duplicate_guess') setMsg(t.wrongTry);
      else toast(t.error);
    } finally { setBusy(false); }
  };

  const confirm = () => {
    if (isName) {
      const code = matchName(atlas, input) ?? suggestions[0]?.code ?? null;
      if (!code) { setMsg(t.unknownName); haptic(30); return; }
      guess(code);
    } else if (selected) guess(selected);
  };

  const takeHint = async (auto = false) => {
    if (busy || phase !== 'play' || hints.length >= 3) return;
    if (lecture && !auto) { toast(t.hintLocked); return; }
    setBusy(true);
    try {
      const r = await engine.hint(hints.length + 1);
      if (r.ended) { ended(r.ended); return; }
      setHints((x) => [...x, r.hint!]);
      haptic(15);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'locked_by_lecturer') toast(t.hintLocked);
      else toast(t.error);
    } finally { setBusy(false); }
  };

  const giveUp = async () => {
    if (busy || phase !== 'play') return;
    setBusy(true);
    try { const r = await engine.giveUp(); endRound(r.outcome, r.score, r.done); }
    catch { toast(t.error); } finally { setBusy(false); }
  };

  const next = async () => {
    if (busy || phase !== 'end') return;
    if (done) { onDone({ history, score, date: dateRef.current, engine }); return; }
    setBusy(true);
    try { startRound(await engine.next()); } catch { toast(t.error); } finally { setBusy(false); }
  };

  // ---------- lecture: nápovědy odemyká vyučující ----------
  const hintsRef = useRef(hints); hintsRef.current = hints;
  useEffect(() => {
    if (!lecture || phase !== 'play' || !round) return;
    let stop = false;
    const poll = async () => {
      try {
        const s = await api.classState(lecture, { lite: true });
        const active = s.status === 'live';
        const unlocked = active ? s.hints[String(round.round)] || 0 : 3;
        if (!active) setLecture(null);
        if (!stop && unlocked > hintsRef.current.length && active) await takeHint(true);
      } catch { /* ignore */ }
    };
    poll();
    const id = setInterval(poll, 4000);
    return () => { stop = true; clearInterval(id); };
  }, [lecture, phase, round, hints.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- keyboard ----------
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
    if (e.key === 'Enter' && !typing) { e.preventDefault(); if (phase === 'end') next(); else confirm(); }
    else if (e.key === ' ' && !typing && phase === 'end') { e.preventDefault(); next(); }
    else if ((e.key === 'h' || e.key === 'H') && !typing) takeHint();
    else if (e.key === 'Escape') setSelected(null);
  };
  useEffect(() => { const h = (e: KeyboardEvent) => keyRef.current(e); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);

  // ---------- picking from globe ----------
  pickRef.current = (code: string) => {
    if (phase !== 'play' || isName || busy) return;
    if (tried.includes(code)) { haptic(20); return; }
    if (selected === code) { guess(code); return; } // druhé ťuknutí = potvrzení
    setSelected(code); haptic(8); setMsg(null);
  };
  useEffect(() => () => { pickRef.current = () => {}; }, [pickRef]);

  const pool = useMemo(() => atlas.pool(engine.set === 'world' ? 'world' : 'mix'), [engine.set]);
  const suggestions = useMemo(() => (isName && input.trim() ? suggest(atlas, input, lang, pool, 5) : []), [isName, input, lang, pool]);

  // ---------- render ----------
  if (phase === 'loading') return <div className="center-msg"><div className="spinner" /></div>;
  if (phase === 'error') return (
    <div className="center-msg"><div className="glass card pad">
      <p>{err}</p>
      <div className="row gap"><button className="btn ghost" onClick={onExit}>{t.backHome}</button>
        <button className="btn primary" onClick={begin}>{t.retry}</button></div>
    </div></div>
  );

  const roundNo = round?.round ?? history.length;
  const nextCost = HINT_COST[hints.length];
  const attemptsUsed = phase === 'play' ? tried.length : outcome?.attempts.length ?? 0;
  // kombo pro aktuální kolo (kolik trefí na 1. pokus v řadě by se započítalo, kdyby i teď padla trefa na 1. pokus)
  const streak = streakOf(phase === 'end' ? history.slice(0, -1) : history);
  const nextCombo = comboMult(streak + 1);
  const stars = outcome?.stars ?? round?.stars ?? 0;
  const starTag = stars > 0 && (
    <span className="star-tag" title={t.stars} aria-label={`${t.stars}: ${stars}/3`}>
      <span className="stars">{'★'.repeat(stars)}<i>{'★'.repeat(3 - stars)}</i></span>
      {competitive && <b className="mult">×{fmtMult(STAR_MULT[stars - 1], lang)}</b>}
    </span>
  );
  const secs = remaining != null ? Math.ceil(remaining / 1000) : null;
  const urgent = secs != null && secs <= 5;
  const hits = history.filter((h) => h.outcome === 'hit').length;

  return (
    <div className={`game ${phase}`}>
      <header className="hud glass">
        <button className="icon-btn" onClick={onExit} aria-label={t.exit}><Icon name="back" /></button>
        {engine.total ? (
          <div className="dots">
            {Array.from({ length: engine.total }, (_, i) => {
              const o = history[i];
              const cls = o ? (o.outcome === 'hit' ? (o.attempts.length === 1 ? 'g' : 'y') : 'r') : i + 1 === roundNo ? 'cur' : '';
              return <span key={i} className={`d ${cls}`} />;
            })}
          </div>
        ) : (
          <div className="hud-mid">{t.training} · {setLabel(engine.set, t)}</div>
        )}
        {competitive && phase === 'play' && nextCombo > 1 && <span className="combo-badge" key={streak}>{t.comboBadge(fmtNumber(nextCombo, lang))}</span>}
        {competitive
          ? <div className="hud-score"><AnimatedNumber value={score} lang={lang} /><small>{t.points}</small></div>
          : <div className="hud-score train"><b className="num">{t.trainingHits(hits, history.length)}</b></div>}
      </header>

      <section className={`prompt glass ${phase === 'end' ? 'faded' : ''}`}>
        <div className="prompt-top">
          <span className="label">{isName ? t.whatIsThis : engine.mode === 'clues' ? t.cluesLabel : isEcon ? t.econLabel : t.find}{engine.total ? ` · ${t.round} ${roundNo}/${engine.total}` : ''}</span>
          <span className="row gap-s">
            {(isName || isEcon) && starTag}
            {phase === 'play' && secs != null && (
              <span className={`timer countdown ${urgent ? 'urgent' : ''}`} role="timer" aria-live={urgent ? 'assertive' : 'off'} aria-label={`${t.timeLeft}: ${secs} s`}>
                <Icon name={urgent ? 'alert' : 'clock'} size={14} /> {secs} s
              </span>
            )}
            {phase === 'play' && secs == null && competitive && <span className="timer"><Icon name="clock" size={14} /> {(elapsed / 1000).toFixed(1)} s</span>}
          </span>
        </div>
        {phase === 'play' && round?.deadline != null && engine.limitMs && (
          <div className={`time-bar ${urgent ? 'urgent' : ''}`} aria-hidden><span style={{ width: `${Math.min(100, ((remaining ?? 0) / engine.limitMs) * 100)}%` }} /></div>
        )}
        {!isName && !isEcon && round && <h1 className="prompt-name"><span className="pn">{round.prompt[lang]}</span>{starTag}</h1>}
        {isEcon && round?.clues && (
          <ul className="econ-clues">
            {round.clues.map((c, i) => <li key={i}><Icon name="bulb" size={15} />{c[lang]}</li>)}
          </ul>
        )}
        {isName && phase === 'play' && (
          <form className="name-form" onSubmit={(e) => { e.preventDefault(); confirm(); }}>
            <input ref={inputRef} className="input big" value={input} placeholder={t.typeName} autoComplete="off" autoCorrect="off" spellCheck={false}
              onChange={(e) => { setInput(e.target.value); setMsg(null); }} />
            {suggestions.length > 0 && (
              <ul className="suggest">
                {suggestions.map((s) => <li key={s.code + s.label}><button type="button" onClick={() => guess(s.code)}>{s.label}</button></li>)}
              </ul>
            )}
          </form>
        )}
        <div className="pips">
          {Array.from({ length: MAX_ATTEMPTS }, (_, i) => <span key={i} className={`pip ${i < attemptsUsed ? 'used' : ''}`} />)}
          {msg && <span className="msg">{msg}</span>}
          {miss && <span className="msg">{t.distanceFrom(nm(miss.code, lang), miss.km)} · {t.attemptsLeft(miss.left)}</span>}
        </div>
        {miss?.quip && <div className="quip" key={miss.quip.cs}>{miss.quip[lang]}</div>}
      </section>

      {hints.length > 0 && (
        <div className="hints">
          {hints.map((h) => (
            <div key={h.level} className="hint glass" style={{ animationDelay: '0ms' }}>
              <span className="hint-n"><Icon name="bulb" size={14} /> {h.level}</span>
              <span>{h.text[lang]}</span>
            </div>
          ))}
        </div>
      )}

      {phase === 'play' && (
        <footer className="actions glass">
          <button className="btn ghost" onClick={() => takeHint()} disabled={busy || hints.length >= 3 || !!lecture} title="H">
            <Icon name="bulb" size={18} />
            <span>{lecture ? t.hintLocked : hints.length >= 3 ? t.noHintMore : `${t.hint} ${hints.length + 1}`}</span>
            {!lecture && hints.length < 3 && <small className="cost">{competitive ? `−${nextCost}` : t.hintFree}</small>}
          </button>
          <button className="btn ghost" onClick={giveUp} disabled={busy}><Icon name="flag" size={18} /><span>{t.giveUp}</span></button>
          {!isName && (
            <button className="btn primary" onClick={confirm} disabled={busy || !selected} title="Enter">
              <Icon name="check" size={18} /><span>{selected ? t.confirm : t.confirmHint}</span>
            </button>
          )}
          {isName && <button className="btn primary" onClick={confirm} disabled={busy || !input.trim()}><Icon name="check" size={18} /><span>{t.confirm}</span></button>}
        </footer>
      )}

      {phase === 'end' && outcome && (
        <aside className="sheet glass">
          <div className={`verdict ${outcome.outcome}`}>
            <span className="verdict-title">{outcome.outcome === 'hit' ? t.hit : outcome.outcome === 'miss' ? t.miss : outcome.outcome === 'timeout' ? <><Icon name="clock" size={18} /> {t.timeUp}</> : t.gaveUp}</span>
            {competitive
              ? <span className="verdict-pts">+<AnimatedNumber value={outcome.points} lang={lang} /> {t.points}</span>
              : outcome.outcome !== 'hit' && <span className="verdict-ans">{t.correctWas} <b>{atlas.name(outcome.answer, lang)}</b></span>}
          </div>
          {competitive && outcome.outcome === 'hit' && (
            <div className="breakdown">
              <span>{t.base(outcome.attempts.length)} <b>{fmtNumber(outcome.base - (outcome.starBonus ?? 0), lang)}</b></span>
              {(outcome.starBonus ?? 0) > 0 && <span className="accent">{t.multAdded('★'.repeat(outcome.stars ?? 1), fmtMult(STAR_MULT[(outcome.stars ?? 1) - 1], lang))} <b>+{fmtNumber(outcome.starBonus!, lang)}</b></span>}
              <span>{t.speed} <b>+{outcome.bonus}</b></span>
              {(outcome.combo ?? 1) > 1 && <span className="accent">{t.combo} <b>×{fmtMult(outcome.combo!, lang)}</b></span>}
              {outcome.cost > 0 && <span>{t.hintsCost} <b>−{outcome.cost}</b></span>}
            </div>
          )}
          {competitive && outcome.outcome === 'timeout' && <div className="muted small">{t.timeoutNote}</div>}
          {competitive && (outcome.outcome === 'miss' || outcome.outcome === 'timeout') && (outcome.near ?? 0) > 0 && (
            <div className="breakdown">
              <span>{t.nearLabel} <b>+{outcome.near}</b></span>
              {outcome.cost > 0 && <span>{t.hintsCost} <b>−{outcome.cost}</b></span>}
            </div>
          )}
          <InfoPanel code={outcome.answer} quip={lang === 'cs' && humor ? cardQuip(outcome.answer, hints.filter((h) => h.quip).map((h) => h.text.cs), `${dateRef.current ?? ''}:${history.length}`) : null} />
          <button className="btn primary wide" onClick={next} disabled={busy}>
            <span>{done ? t.finish : t.nextRound}</span><kbd>␣</kbd><Icon name="arrow" size={18} />
          </button>
        </aside>
      )}
    </div>
  );
}
