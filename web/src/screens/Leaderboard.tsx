import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { SET_KEYS, setLabel } from '../data';
import { api, type BoardRow } from '../api';
import { fmtNumber, type SetKey } from '../../../shared/game';
import { Icon, Segmented } from '../components/ui';

export function BoardList({ rows, me, live }: { rows: BoardRow[]; me?: { rank: number; score: number } | null; live?: boolean }) {
  const { lang, t } = useT();
  if (!rows.length) return <div className="muted center pad">{t.nobodyYet}</div>;
  const meInTop = rows.some((r) => r.me);
  return (
    <ol className="board">
      {rows.map((r) => (
        <li key={r.rank + (r.nickname ?? '')} className={`${r.me ? 'me' : ''} ${r.rank <= 3 ? 'top' + r.rank : ''}`}>
          <span className="rk">{r.rank}</span>
          <span className="nm">{r.nickname}{r.me && <em> · {t.you}</em>}</span>
          {live && r.progress != null && (
            <span className="prog"><span style={{ width: `${(r.progress / (r.total || 7)) * 100}%` }} className={r.done ? 'done' : ''} /></span>
          )}
          {!live && r.games != null && r.games > 1 && <span className="muted small">{r.games} {t.games}</span>}
          <b className="num">{fmtNumber(r.score, lang)}</b>
        </li>
      ))}
      {me && !meInTop && (
        <li className="me sep"><span className="rk">{me.rank}</span><span className="nm">{t.you}</span><b className="num">{fmtNumber(me.score, lang)}</b></li>
      )}
    </ol>
  );
}

export function Leaderboard({ initialSet, onBack }: { initialSet: SetKey; onBack: () => void }) {
  const { t } = useT();
  const [set, setSet] = useState<SetKey>(initialSet);
  const [period, setPeriod] = useState<'today' | 'week' | 'all'>('today');
  const [data, setData] = useState<{ top: BoardRow[]; me: { rank: number; score: number } | null } | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    setData(null); setErr(false);
    api.leaderboard(set, period).then(setData).catch(() => setErr(true));
  }, [set, period]);

  return (
    <div className="screen panel-screen">
      <div className="glass card panel">
        <header className="panel-head">
          <button className="icon-btn" onClick={onBack}><Icon name="back" /></button>
          <h2>{t.leaderboard}</h2>
        </header>
        <Segmented value={set} onChange={setSet} options={SET_KEYS.map((k) => ({ value: k, label: setLabel(k, t) }))} />
        <Segmented size="sm" value={period} onChange={setPeriod} options={[{ value: 'today', label: t.today }, { value: 'week', label: t.week }, { value: 'all', label: t.allTime }]} />
        <div className="scroll">
          {err ? <div className="muted center pad">{t.offline}</div> : data ? <BoardList rows={data.top} me={data.me} /> : <div className="spinner" />}
        </div>
      </div>
    </div>
  );
}
