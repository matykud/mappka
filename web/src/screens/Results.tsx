import { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { useT } from '../i18n';
import { atlas, setLabel } from '../data';
import { api } from '../api';
import { DailyEngine } from '../engine';
import { shareText, pragueDate, fmtNumber } from '../../../shared/game';
import type { GameSummary } from './Game';
import { AnimatedNumber, Countdown, Icon, haptic, toast } from '../components/ui';

export function Results({ summary, onHome, onBoard, onAgain }: { summary: GameSummary; onHome: () => void; onBoard: () => void; onAgain: () => void }) {
  const { lang, t } = useT();
  const [score, setScore] = useState(0);
  const [rank, setRank] = useState<number | null>(null);
  const { history, engine } = summary;
  const perfect = history.length === 7 && history.every((h) => h.outcome === 'hit' && h.attempts.length === 1);
  const date = summary.date || pragueDate();
  const daily = engine instanceof DailyEngine ? engine : null;
  const gameLabel = daily && daily.game > 1 ? ` · ${t.gameN(daily.game, daily.game + daily.gamesLeft)}` : '';

  useEffect(() => {
    const id = setTimeout(() => setScore(summary.score), 250);
    if (perfect) {
      haptic([30, 60, 30, 60, 120]);
      const colors = ['#2de2e6', '#22c55e', '#ffffff', '#38bdf8'];
      confetti({ particleCount: 140, spread: 80, origin: { y: 0.65 }, colors, disableForReducedMotion: true });
      setTimeout(() => confetti({ particleCount: 90, angle: 60, spread: 70, origin: { x: 0, y: 0.7 }, colors }), 300);
      setTimeout(() => confetti({ particleCount: 90, angle: 120, spread: 70, origin: { x: 1, y: 0.7 }, colors }), 450);
    }
    if (engine.kind === 'daily') api.leaderboard(engine.set, 'today').then((r) => setRank(r.me?.rank ?? null)).catch(() => {});
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const share = async () => {
    const url = location.origin;
    const text = shareText(history.map((h) => ({ outcome: h.outcome, attempt: h.attempts.length, hints: h.hints, points: h.points })), summary.score, date, setLabel(engine.set, t) + gameLabel, url, lang);
    try { await navigator.clipboard.writeText(text); toast(t.copied); }
    catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove(); toast(t.copied);
    }
    haptic(15);
  };

  return (
    <div className="screen results">
      <div className="glass card results-card">
        <div className="label">{t.daily} · {setLabel(engine.set, t)}{gameLabel} · {lang === 'cs' ? date.split('-').reverse().map(Number).join('. ') : date}</div>
        {perfect && <div className="perfect">{t.perfect}</div>}
        <div className="big-score"><AnimatedNumber value={score} lang={lang} duration={1400} /><small>{t.points}</small></div>
        <div className="grid-emoji">
          {history.map((h, i) => (
            <span key={i} className={`sq ${h.outcome === 'hit' ? (h.attempts.length === 1 ? 'g' : 'y') : 'r'}`} title={atlas.name(h.answer, lang)}>
              {h.hints > 0 && <i>{'•'.repeat(h.hints)}</i>}
            </span>
          ))}
        </div>
        {rank && <div className="rank">{t.yourRank}: <b>#{rank}</b></div>}
        <ol className="round-list">
          {history.map((h, i) => (
            <li key={i}>
              <span className={`dot ${h.outcome === 'hit' ? 'hit' : 'reveal'}`} />
              <span className="grow">{atlas.name(h.answer, lang)}</span>
              {h.hints > 0 && <span className="muted"><Icon name="bulb" size={12} />{h.hints}</span>}
              <b className="num">{fmtNumber(h.points, lang)}</b>
            </li>
          ))}
        </ol>
        {daily && daily.gamesLeft > 0 && (
          <button className="btn primary wide" onClick={onAgain}><Icon name="globe" size={18} /><span>{t.nextGame(daily.gamesLeft)}</span></button>
        )}
        <button className={`btn ${daily && daily.gamesLeft > 0 ? 'ghost' : 'primary'} wide`} onClick={share}><Icon name="share" size={18} /><span>{t.share}</span></button>
        <div className="row gap">
          <button className="btn ghost grow" onClick={onHome}>{t.backHome}</button>
          <button className="btn ghost grow" onClick={onBoard}><Icon name="trophy" size={18} />{t.leaderboard}</button>
        </div>
        <div className="muted small center">{t.nextIn} <Countdown /></div>
      </div>
    </div>
  );
}
