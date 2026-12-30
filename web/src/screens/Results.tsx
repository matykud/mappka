import { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { useT } from '../i18n';
import { atlas, setLabel } from '../data';
import { api } from '../api';
import { CompetitiveEngine } from '../engine';
import { shareText, pragueDate, fmtNumber } from '../../../shared/game';
import type { GameSummary } from './Game';
import { AnimatedNumber, Countdown, Icon, haptic, toast } from '../components/ui';
import { shareOrCopy, siteUrl } from '../share';

interface Props {
  summary: GameSummary;
  onHome: () => void; onBoard: () => void; onTraining: () => void;
  onClass: (code: string) => void;
}

/** Výsledek soutěžní hry: denní výzva nebo hra třídy. */
export function Results({ summary, onHome, onBoard, onTraining, onClass }: Props) {
  const { lang, t } = useT();
  const [score, setScore] = useState(0);
  const [rank, setRank] = useState<number | null>(null);
  const { history, engine } = summary;
  const g = engine instanceof CompetitiveEngine ? engine : null;
  const kind = g?.kind ?? 'daily';
  const total = engine.total ?? history.length;
  const perfect = history.length === total && history.every((h) => h.outcome === 'hit' && h.attempts.length === 1);
  const date = summary.date || pragueDate();
  const dateLabel = lang === 'cs' ? date.split('-').reverse().map(Number).join('. ') : date;
  const title = kind === 'class' ? t.classGame : t.daily;

  useEffect(() => {
    const id = setTimeout(() => setScore(summary.score), 250);
    if (perfect) {
      haptic([30, 60, 30, 60, 120]);
      const colors = ['#2de2e6', '#22c55e', '#ffffff', '#38bdf8'];
      confetti({ particleCount: 140, spread: 80, origin: { y: 0.65 }, colors, disableForReducedMotion: true });
      setTimeout(() => confetti({ particleCount: 90, angle: 60, spread: 70, origin: { x: 0, y: 0.7 }, colors, disableForReducedMotion: true }), 300);
      setTimeout(() => confetti({ particleCount: 90, angle: 120, spread: 70, origin: { x: 1, y: 0.7 }, colors, disableForReducedMotion: true }), 450);
    }
    if (kind === 'daily') api.leaderboard(engine.set, 'today').then((r) => setRank(r.me?.rank ?? null)).catch(() => {});
    if (kind === 'class' && g?.classCode) api.classState(g.classCode).then((s) => setRank(s.rows.find((r) => r.me)?.rank ?? null)).catch(() => {});
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const share = async () => {
    const label = setLabel(engine.set, t) + (kind === 'class' ? ` · ${t.classGame}` : '');
    const text = shareText(history.map((h) => ({ outcome: h.outcome, attempt: h.attempts.length, hints: h.hints, points: h.points })), summary.score, date, label, siteUrl('/'), lang);
    const r = await shareOrCopy(text);
    if (r) toast(r === 'shared' ? t.shared : t.copied);
    haptic(15);
  };

  return (
    <div className="screen results">
      <div className="glass card results-card">
        <div className="label">{title} · {setLabel(engine.set, t)} · {dateLabel}</div>
        {perfect && <div className="perfect">{t.perfect}</div>}
        <div className="big-score"><AnimatedNumber value={score} lang={lang} duration={1400} /><small>{t.points}</small></div>
        <div className="grid-emoji">
          {history.map((h, i) => (
            <span key={i} className={`sq ${h.outcome === 'hit' ? (h.attempts.length === 1 ? 'g' : 'y') : h.outcome === 'timeout' ? 't' : 'r'}`} title={atlas.name(h.answer, lang)}>
              {h.hints > 0 && <i>{'•'.repeat(h.hints)}</i>}
            </span>
          ))}
        </div>
        {rank && <div className="rank">{t.yourRank}: <b>#{rank}</b></div>}
        <ol className="round-list">
          {history.map((h, i) => (
            <li key={i}>
              <span className={`dot ${h.outcome === 'hit' ? 'hit' : 'reveal'}`} />
              <span className="grow">{atlas.name(h.answer, lang)}{h.outcome === 'timeout' && <small className="muted"> · {t.timeUp}</small>}</span>
              {h.hints > 0 && <span className="muted"><Icon name="bulb" size={12} />{h.hints}</span>}
              <b className="num">{fmtNumber(h.points, lang)}</b>
            </li>
          ))}
        </ol>

        {kind === 'class' && g?.classCode && (
          <button className="btn primary wide" onClick={() => onClass(g.classCode!)}><Icon name="present" size={18} /><span>{t.clBackToClass}</span></button>
        )}
        <button className={`btn ${kind === 'class' ? 'ghost' : 'primary'} wide`} onClick={share}><Icon name="share" size={18} /><span>{t.share}</span></button>
        <div className="row gap wrap">
          <button className="btn ghost grow" onClick={onTraining}><Icon name="target" size={18} />{t.training}</button>
          {kind === 'daily' && <button className="btn ghost grow" onClick={onBoard}><Icon name="trophy" size={18} />{t.leaderboard}</button>}
        </div>
        <button className="btn ghost wide" onClick={onHome}>{t.backHome}</button>
        {kind !== 'class' && <div className="muted small center"><Icon name="clock" size={13} /> {t.tomorrowIn} <Countdown /></div>}
        {kind === 'class' && <div className="muted small center">{t.classSeparate}</div>}
      </div>
    </div>
  );
}
