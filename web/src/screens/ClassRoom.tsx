import { useEffect, useRef, useState } from 'react';
import { useT, type Dict } from '../i18n';
import { atlas, meta } from '../data';
import { api, ApiError, activeClass, type BoardRow, type ClassMember, type ClassState } from '../api';
import { CLASS_CONTINENTS, CLASS_COUNTS, CLASS_LIMITS, fmtNumber } from '../../../shared/game';
import { Icon, Segmented, toast } from '../components/ui';
import { flagUrl } from '../icons';
import { SITE_URL } from '../config';
import { joinUrl, usePoll, useQr } from '../hooks';

/** Stálý klíč řádku žebříčku: jméno (a pořadí mezi stejnými jmény), ne pozice – při přeskládání se řádek jen posune. */
function rowKeys(rows: BoardRow[], t: Dict): [BoardRow, string, string][] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const name = r.nickname ?? t.clAnon(r.anon ?? 0);
    const n = seen.get(name) || 0;
    seen.set(name, n + 1);
    return [r, `${name}#${n}`, name];
  });
}

/**
 * Třída v režimu Pro učitele. Učitel (zakladatel) ji má na projektoru: QR + kód, nastavení a spuštění hry,
 * připojení žáci, živý žebříček, odemykání nápověd, na konci pořadí a nejtěžší země; k tomu celkové pořadí za všechny hodiny.
 * Žák tu čeká na start; když učitel hru spustí, otevře se mu sama (připojit se jde i pozdě).
 * Oprávnění učitele ověřuje server – tady jen podle něj ukazujeme ovládání.
 */
export function ClassRoom({ code, onBack, onPlay }: { code: string; onBack: () => void; onPlay: (code: string, mode: 'world' | 'czech') => void }) {
  const { t } = useT();
  const [st, setSt] = useState<ClassState | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [board, setBoard] = useState<'session' | 'total'>('session');
  const boardRef = useRef(board); boardRef.current = board;

  usePoll(() => api.classState(code, { board }).then((s) => { if (boardRef.current === board) setSt(s); setGone(null); })
    .catch((e) => {
      if (!(e instanceof ApiError)) return;
      if (e.code === 'league_ended') setGone(t.leaguesEnded);
      else if (e.status === 404) setGone(t.clNotFound);
    }), 1500, [code, board]);

  // žák, který třídu otevřel odkazem a ještě v ní není (nebo ho z ní smazaná data vyřadila), se připojí sám
  const joining = useRef(false);
  useEffect(() => {
    if (!st || st.isOwner || st.member || joining.current) return;
    joining.current = true;
    api.joinClass(code).catch(() => {}).finally(() => { joining.current = false; });
  }, [st, code]);

  if (gone) return (
    <div className="center-msg"><div className="glass card pad stack">
      <p>{gone}</p>
      <button className="btn primary" onClick={onBack}>{t.backHome}</button>
    </div></div>
  );
  if (!st) return <div className="center-msg"><div className="spinner" /></div>;
  if (st.isOwner) return <TeacherView st={st} code={code} onBack={onBack} board={board} setBoard={setBoard} reload={() => api.classState(code, { board }).then(setSt).catch(() => {})} />;
  return <StudentView st={st} code={code} onBack={onBack} onPlay={onPlay} />;
}

// ---------- žák ----------
function StudentView({ st, code, onBack, onPlay }: { st: ClassState; code: string; onBack: () => void; onPlay: (code: string, mode: 'world' | 'czech') => void }) {
  const { lang, t } = useT();
  const me = st.rows.find((r) => r.me);
  const live = st.status === 'live';
  const canPlay = live && !me?.done && !st.member?.removed;
  // hra se otevře sama, jakmile ji učitel spustí (jen jednou za hru, ať jde z ní odejít zpět do třídy)
  useEffect(() => {
    if (!canPlay || !st.session) return;
    const key = `atlas.class.autostart.${st.session.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    onPlay(code, st.session.mode || 'world');
  }, [canPlay, st.session?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { activeClass.set(code); }, [code]);

  return (
    <div className="screen panel-screen">
      <div className="glass card panel">
        <header className="panel-head">
          <button className="icon-btn" onClick={onBack} aria-label={t.back}><Icon name="back" /></button>
          <h2>{st.name}</h2>
        </header>
        <div className="scroll">
          {st.member?.removed ? <p className="err">{t.classRemoved}</p> : (
            <>
              <div className={`live ${live ? 'on' : ''}`}><i />{live ? (me?.done ? t.clYouDone : t.live) : t.clWaiting}</div>
              {canPlay && <button className="btn primary wide" onClick={() => onPlay(code, st.session?.mode || 'world')}><Icon name="arrow" size={18} />{me ? t.clContinue : t.classPlay}</button>}
              {!live && <p className="muted small">{t.clWaitingSub}</p>}
              {st.session && st.rows.length > 0 && (
                <>
                  <h3>{live ? t.clBoardLive : t.clBoardLast}</h3>
                  <ol className="board">
                    {rowKeys(st.rows.slice(0, 30), t).map(([r, key, name]) => (
                      <li key={key} className={`${r.me ? 'me' : ''} ${r.rank <= 3 ? 'top' + r.rank : ''}`}>
                        <span className="rk">{r.rank}</span>
                        <span className="nm">{name}{r.me && <em> · {t.you}</em>}</span>
                        <b className="num">{fmtNumber(r.score, lang)}</b>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              <div className="muted tiny center">{t.classSeparate}</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- učitel (projektor) ----------
type Tab = 'game' | 'students' | 'total';
function TeacherView({ st, code, onBack, board, setBoard, reload }: { st: ClassState; code: string; onBack: () => void; board: 'session' | 'total'; setBoard: (b: 'session' | 'total') => void; reload: () => void }) {
  const { lang, t } = useT();
  const [tab, setTabState] = useState<Tab>('game');
  const setTab = (x: Tab) => { setTabState(x); setBoard(x === 'total' ? 'total' : 'session'); };
  const [setup, setSetup] = useState(false);
  const [round, setRound] = useState(1);
  const [conts, setConts] = useState<string[]>([]);
  const [count, setCount] = useState<number>(7);
  const [limit, setLimit] = useState<number>(25_000);
  const [mode, setMode] = useState<'world' | 'czech'>('world');
  const [themes, setThemes] = useState<{ id: string; title: string; items: number }[]>([]);
  const [theme, setTheme] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Česká edice je jen česky: volba se učiteli ukáže jen v češtině
  useEffect(() => {
    if (lang !== 'cs') { setMode('world'); return; }
    api.czechThemes().then((r) => { setThemes(r.themes); setTheme((x) => x ?? r.themes[0]?.id ?? null); }).catch(() => {});
  }, [lang]);
  const themeItems = themes.find((x) => x.id === theme)?.items ?? 0;
  const czCounts = CLASS_COUNTS.filter((n) => n <= themeItems);
  const czech = mode === 'czech' && lang === 'cs';
  const qr = useQr(joinUrl(code), 900);
  const shownRows = useRef(new Set<string>());

  const live = st.status === 'live';
  const session = st.session;
  const showSetup = tab === 'game' && (setup || st.status === 'idle');
  const members = st.members || [];
  const online = members.filter((m) => m.online && !m.removed);
  const boardRows = rowKeys(st.rows.slice(0, 12), t);
  useEffect(() => { for (const [, k] of boardRows) shownRows.current.add(k); });

  const act = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try { await f(); reload(); } catch (e) { toast(e instanceof ApiError && e.code === 'empty_selection' ? t.classFewer(0, count) : t.error); }
    finally { setBusy(false); }
  };
  const start = () => act(async () => {
    if (czech) {
      if (!theme) return;
      // víc otázek, než má téma položek, nejde: vezme se nejbližší nižší počet
      const n = czCounts.includes(count as typeof czCounts[number]) ? count : czCounts[czCounts.length - 1] ?? CLASS_COUNTS[0];
      await api.startClass(code, { mode: 'czech', theme, count: n });
    } else await api.startClass(code, { continents: conts, count, limitMs: limit });
    setRound(1); setSetup(false); setTab('game');
  });
  const toggleCont = (c: string) => setConts((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]));
  const fs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  const host = SITE_URL.replace(/^https?:\/\//, '');
  const limitLabel = (ms: number | null) => (ms ? t.sec(ms / 1000) : t.noLimit);
  const contLabel = (cs: string[]) => (cs.length ? cs.map((c) => meta.continents[c][lang]).join(', ') : t.wholeWorld);
  const hints = st.hints || {};
  const statusText = live ? t.live : st.status === 'ended' ? t.classEnded : t.classReady;
  const czSession = session?.mode === 'czech';

  return (
    <div className="lecture">
      <section className="lec-join glass">
        <div className="lec-brand"><span className="logo-mark" /> Mappka · {st.name}</div>
        {qr && <img className="lec-qr" src={qr} alt="QR" />}
        <div className="lec-code">{code}</div>
        <div className="lec-url">{host}</div>
        <div className="muted">{t.lectureJoin} · {t.clOnlineN(online.length)}</div>
      </section>

      <section className="lec-board glass">
        <header>
          <h2>{tab === 'students' ? t.clStudents : tab === 'total' ? t.clTotal : t.classGame}</h2>
          <span className={`live ${live ? 'on' : ''}`}><i />{statusText}</span>
        </header>
        <Segmented size="sm" value={tab} onChange={setTab} options={[
          { value: 'game', label: t.clTabGame }, { value: 'students', label: `${t.clStudents} (${members.filter((m) => !m.removed).length})` }, { value: 'total', label: t.clTotal },
        ]} />
        {tab === 'game' && session && !showSetup && (
          <div className="lec-session muted">
            {czSession ? `${t.clModeCzech} · ${session.theme?.title ?? ''} · ${t.clCzechSummary(session.total)}` : `${contLabel(session.continents)} · ${t.classSummary(session.total, limitLabel(session.limitMs))}`}
            {!czSession && session.available < session.requested && <div className="warn"><Icon name="alert" size={15} /> {t.classFewer(session.available, session.requested)}</div>}
          </div>
        )}

        {tab === 'students' ? <Students code={code} members={members} reload={reload} /> : showSetup ? (
          <div className="lec-setup">
            {session && <h3>{t.newClass}</h3>}
            <div className="muted small">{t.classSub}. {t.classSeparate}</div>
            {lang === 'cs' && themes.length > 0 && (
              <div className="field">
                <span className="label">{t.clMode}</span>
                <div className="chips pick">
                  <button className={`chip ${!czech ? 'on' : ''}`} aria-pressed={!czech} onClick={() => setMode('world')}>{t.clModeWorld}</button>
                  <button className={`chip ${czech ? 'on' : ''}`} aria-pressed={czech} onClick={() => setMode('czech')}>{t.clModeCzech}</button>
                </div>
              </div>
            )}
            {czech ? (
              <>
                <div className="field">
                  <span className="label">{t.clTheme}</span>
                  <div className="chips pick">{themes.map((x) => <button key={x.id} className={`chip ${theme === x.id ? 'on' : ''}`} aria-pressed={theme === x.id} onClick={() => setTheme(x.id)}>{x.title}</button>)}</div>
                </div>
                <div className="field">
                  <span className="label">{t.clQuestionsN}</span>
                  <div className="chips pick">{czCounts.map((n) => <button key={n} className={`chip ${count === n || (!czCounts.includes(count as typeof n) && n === czCounts[czCounts.length - 1]) ? 'on' : ''}`} onClick={() => setCount(n)}>{n}</button>)}</div>
                </div>
                <div className="muted small">{t.clCzechNote}</div>
              </>
            ) : (<>
            <div className="field">
              <span className="label">{t.continents}</span>
              <div className="chips pick">
                <button className={`chip ${conts.length === 0 ? 'on' : ''}`} onClick={() => setConts([])}>{t.wholeWorld}</button>
                {CLASS_CONTINENTS.map((c) => (
                  <button key={c} className={`chip ${conts.includes(c) ? 'on' : ''}`} aria-pressed={conts.includes(c)} onClick={() => toggleCont(c)}>{meta.continents[c][lang]}</button>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="label">{t.countriesN}</span>
              <div className="chips pick">{CLASS_COUNTS.map((n) => <button key={n} className={`chip ${count === n ? 'on' : ''}`} onClick={() => setCount(n)}>{n}</button>)}</div>
            </div>
            <div className="field">
              <span className="label">{t.timePerCountry}</span>
              <div className="chips pick">{CLASS_LIMITS.map((ms) => <button key={ms} className={`chip ${limit === ms ? 'on' : ''}`} onClick={() => setLimit(ms)}>{limitLabel(ms || null)}</button>)}</div>
            </div>
            <label className="toggle"><input type="checkbox" checked={st.humor} onChange={(e) => act(() => api.classSettings(code, e.target.checked))} /><span />{t.clHumor}</label>
            </>)}
            <div className="field">
              <span className="label">{t.clJoinedNow(online.length)}</span>
              <div className="chips">{online.length ? online.map((m) => <span key={m.id} className="chip">{m.hidden ? t.clAnon(m.no) : m.nickname}</span>) : <span className="muted small">{t.clNobodyJoined}</span>}</div>
            </div>
            <div className="row gap wrap">
              <button className="btn primary" disabled={busy || (czech && !theme)} onClick={start}><Icon name="present" size={18} />{t.startClass}</button>
              {session && <button className="btn ghost" onClick={() => setSetup(false)}>{t.back}</button>}
            </div>
          </div>
        ) : (
          <>
            <ol className="lec-rows">
              {boardRows.map(([r, key, name]) => (
                <li key={key} className={[r.rank <= 3 ? `top${r.rank}` : '', shownRows.current.has(key) ? '' : 'enter'].join(' ').trim()}>
                  <span className="rk">{r.rank}</span>
                  <span className="nm">{name}</span>
                  {tab === 'game'
                    ? <span className="prog"><span className={r.done ? 'done' : ''} style={{ width: `${((r.progress || 0) / (session?.total || 7)) * 100}%` }} /></span>
                    : <span className="muted small">{t.clGamesN(r.games || 0)}</span>}
                  <b className="num">{fmtNumber(r.score, lang)}</b>
                </li>
              ))}
              {!st.rows.length && <li className="muted enter">{t.nobodyYet}</li>}
            </ol>
            {tab === 'game' && st.status === 'ended' && st.hardestCz && st.hardestCz.length > 0 && (
              <div className="lec-hard">
                <h3>{t.clHardest}</h3>
                <ul>{st.hardestCz.map((h) => <li key={h.name}><span className="grow">{h.name}</span><b>{fmtNumber(h.avgPoints, lang)}</b></li>)}</ul>
                <div className="muted tiny">{t.clHardestCzNote}</div>
              </div>
            )}
            {tab === 'game' && st.status === 'ended' && st.hardest && st.hardest.length > 0 && (
              <div className="lec-hard">
                <h3>{t.clHardest}</h3>
                <ul>
                  {st.hardest.map((h) => {
                    const f = flagUrl(h.code);
                    return <li key={h.code}>{f && <img src={f} alt="" width={28} height={20} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />}<span className="grow">{atlas.name(h.code, lang)}</span><b>{Math.round(h.hitRate * 100)} %</b></li>;
                  })}
                </ul>
                <div className="muted tiny">{t.clHardestNote}</div>
              </div>
            )}
          </>
        )}

        <footer className="lec-controls">
          {tab === 'game' && live && session && !setup && !czSession && (
            <div className="rounds">
              <span className="muted">{t.forRound}</span>
              {Array.from({ length: session.total }, (_, i) => (
                <button key={i} className={`rbtn ${round === i + 1 ? 'on' : ''}`} onClick={() => setRound(i + 1)}>
                  {i + 1}{hints[i + 1] ? <sup>{hints[i + 1]}</sup> : null}
                </button>
              ))}
            </div>
          )}
          <div className="row gap wrap">
            {tab === 'game' && live && !setup && !czSession && [1, 2, 3].map((l) => (
              <button key={l} className={`btn ${(hints[round] || 0) >= l ? 'done' : 'ghost'}`} disabled={(hints[round] || 0) >= l || (hints[round] || 0) < l - 1} onClick={() => act(() => api.classHint(code, round, l))}>
                <Icon name="bulb" size={18} />{t.unlockHint} {l}
              </button>
            ))}
            {tab === 'game' && session && !setup && st.status !== 'idle' && <button className="btn ghost" onClick={() => setSetup(true)}>{t.newClass}</button>}
            {live && <button className="btn ghost" disabled={busy} onClick={() => act(() => api.endClass(code))}>{t.classEnd}</button>}
            <button className="icon-btn" onClick={fs} title="F" aria-label={t.fullscreen}><Icon name="expand" /></button>
            <button className="icon-btn" onClick={onBack} aria-label={t.back}><Icon name="x" /></button>
          </div>
        </footer>
      </section>
    </div>
  );
}

/** Seznam žáků pro učitele: kdo je připojený, skrytí nevhodné přezdívky, odebrání žáka (a vrácení obojího). */
function Students({ code, members, reload }: { code: string; members: ClassMember[]; reload: () => void }) {
  const { t } = useT();
  const [busy, setBusy] = useState<number | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const run = async (m: ClassMember, action: 'remove' | 'restore' | 'hide' | 'show') => {
    setBusy(m.id);
    try { await api.classMember(code, m.id, action); reload(); } catch { toast(t.error); } finally { setBusy(null); }
  };
  const del = async () => {
    if (!confirmDel) { setConfirmDel(true); setTimeout(() => setConfirmDel(false), 4000); return; }
    try { await api.deleteClass(code); activeClass.set(null); toast(t.clDeleted); location.assign('/'); } catch { toast(t.error); }
  };
  return (
    <div className="lec-students">
      {!members.length && <div className="muted">{t.clNobodyJoined}</div>}
      <ul>
        {members.map((m) => (
          <li key={m.id} className={m.removed ? 'removed' : ''}>
            <i className={`dot-on ${m.online && !m.removed ? 'on' : ''}`} aria-label={m.online ? t.clOnline : ''} />
            <span className="grow nm">{m.hidden ? <span title={m.nickname}>{t.clAnon(m.no)}</span> : m.nickname}{m.removed && <small className="muted"> · {t.clRemovedTag}</small>}</span>
            {!m.removed && <button className="btn ghost sm" disabled={busy === m.id} onClick={() => run(m, m.hidden ? 'show' : 'hide')}>{m.hidden ? t.clShowNick : t.clHideNick}</button>}
            <button className={`btn ghost sm ${m.removed ? '' : 'danger'}`} disabled={busy === m.id} onClick={() => run(m, m.removed ? 'restore' : 'remove')}>{m.removed ? t.clRestore : t.clRemove}</button>
          </li>
        ))}
      </ul>
      <div className="muted tiny">{t.clStudentsNote}</div>
      <button className="btn ghost danger sm" onClick={del}><Icon name="trash" size={16} />{confirmDel ? t.deleteConfirm : t.clDelete}</button>
    </div>
  );
}
