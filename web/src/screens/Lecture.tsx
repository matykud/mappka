import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { setLabel } from '../data';
import { api, type LeagueInfo } from '../api';
import { ROUNDS, fmtNumber } from '../../../shared/game';
import { Icon, toast } from '../components/ui';
import { joinUrl, useQr } from './Leagues';

/** Režim přednášky pro projektor: velký QR, živý žebříček ligy (obnova 5 s), odemykání nápověd všem najednou. */
export function Lecture({ code, onBack }: { code: string; onBack: () => void }) {
  const { lang, t } = useT();
  const [info, setInfo] = useState<LeagueInfo | null>(null);
  const [round, setRound] = useState(1);
  const qr = useQr(joinUrl(code), 900);

  useEffect(() => {
    let alive = true;
    const load = () => api.league(code, 'today').then((i) => alive && setInfo(i)).catch(() => {});
    load();
    const id = setInterval(load, 5000);
    return () => { alive = false; clearInterval(id); };
  }, [code]);

  const hints = info?.lecture.hints || {};
  const unlock = async (level: number) => {
    try {
      const r = await api.lecture(code, { round, level });
      setInfo((i) => (i ? { ...i, lecture: { active: r.active, hints: r.hints } } : i));
    } catch { toast(t.error); }
  };
  const toggle = async () => {
    try {
      const r = await api.lecture(code, { active: !info?.lecture.active });
      setInfo((i) => (i ? { ...i, lecture: { active: r.active, hints: r.hints } } : i));
    } catch { toast(t.error); }
  };
  const fs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  const host = location.host;

  return (
    <div className="lecture">
      <section className="lec-join glass">
        <div className="lec-brand"><span className="logo-mark" /> Atlas · {info?.name}</div>
        {qr && <img className="lec-qr" src={qr} alt="QR" />}
        <div className="lec-code">{code}</div>
        <div className="lec-url">{host}</div>
        <div className="muted">{t.lectureJoin} · {info ? setLabel(info.set, t) : ''}</div>
      </section>

      <section className="lec-board glass">
        <header>
          <h2>{t.leaderboard} · {t.today}</h2>
          <span className={`live ${info?.lecture.active ? 'on' : ''}`}><i />{t.live} · {info?.members ?? 0} {t.members}</span>
        </header>
        <ol className="lec-rows">
          {(info?.rows || []).slice(0, 12).map((r) => (
            <li key={r.rank + r.nickname} className={r.rank <= 3 ? `top${r.rank}` : ''}>
              <span className="rk">{r.rank}</span>
              <span className="nm">{r.nickname}</span>
              <span className="prog"><span className={r.done ? 'done' : ''} style={{ width: `${((r.progress || 0) / ROUNDS) * 100}%` }} /></span>
              <b className="num">{fmtNumber(r.score, lang)}</b>
            </li>
          ))}
        </ol>
        {info?.isOwner && (
          <footer className="lec-controls">
            <div className="rounds">
              <span className="muted">{t.forRound}</span>
              {Array.from({ length: ROUNDS }, (_, i) => (
                <button key={i} className={`rbtn ${round === i + 1 ? 'on' : ''}`} onClick={() => setRound(i + 1)}>
                  {i + 1}{hints[i + 1] ? <sup>{hints[i + 1]}</sup> : null}
                </button>
              ))}
            </div>
            <div className="row gap wrap">
              {[1, 2, 3].map((l) => (
                <button key={l} className={`btn ${(hints[round] || 0) >= l ? 'done' : 'ghost'}`} disabled={(hints[round] || 0) >= l || (hints[round] || 0) < l - 1} onClick={() => unlock(l)}>
                  <Icon name="bulb" size={18} />{t.unlockHint} {l}
                </button>
              ))}
              <button className={`btn ${info.lecture.active ? 'ghost' : 'primary'}`} onClick={toggle}>{info.lecture.active ? t.lectureStop : t.lectureOff}</button>
              <button className="icon-btn" onClick={fs} title="F"><Icon name="expand" /></button>
              <button className="icon-btn" onClick={onBack}><Icon name="x" /></button>
            </div>
          </footer>
        )}
      </section>
    </div>
  );
}
