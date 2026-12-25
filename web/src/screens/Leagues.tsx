import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useT } from '../i18n';
import { SET_KEYS, setLabel } from '../data';
import { api, ApiError, activeLeague, type LeagueInfo } from '../api';
import type { SetKey } from '../../../shared/game';
import { Icon, Segmented, toast } from '../components/ui';
import { BoardList } from './Leaderboard';

export const joinUrl = (code: string) => `${location.origin}/?join=${code}`;
export function useQr(text: string, size = 512) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: size, errorCorrectionLevel: 'M', color: { dark: '#04060b', light: '#ffffff' } }).then(setSrc).catch(() => {});
  }, [text, size]);
  return src;
}

type MyLeague = { code: string; name: string; set: SetKey; owner: number; lecture: number; members: number };

export function Leagues({ initialCode, onBack, onPlay, onLecture }: {
  initialCode?: string | null; onBack: () => void; onPlay: (code: string, set: SetKey) => void; onLecture: (code: string) => void;
}) {
  const { t } = useT();
  const [list, setList] = useState<MyLeague[] | null>(null);
  const [open, setOpen] = useState<string | null>(initialCode || null);
  const [name, setName] = useState('');
  const [set, setSet] = useState<SetKey>('world');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const reload = () => api.myLeagues().then((r) => setList(r.leagues)).catch(() => setList([]));
  useEffect(() => { reload(); }, []);

  const create = async () => {
    setErr(null);
    try { const l = await api.createLeague(name, set); setName(''); await reload(); setOpen(l.code); }
    catch (e) { setErr(e instanceof ApiError && e.code === 'offline' ? t.offline : t.error); }
  };
  const join = async () => {
    setErr(null);
    try { const l = await api.joinLeague(code); setCode(''); activeLeague.set({ code: l.code, set: l.set }); toast(t.joined(l.name)); await reload(); setOpen(l.code); }
    catch (e) { setErr(e instanceof ApiError && e.status === 404 ? t.notFound : e instanceof ApiError && e.code === 'bad_code' ? t.notFound : t.error); }
  };

  if (open) return <LeagueDetail code={open} onBack={() => { setOpen(null); reload(); }} onPlay={onPlay} onLecture={onLecture} />;

  return (
    <div className="screen panel-screen">
      <div className="glass card panel">
        <header className="panel-head">
          <button className="icon-btn" onClick={onBack}><Icon name="back" /></button>
          <h2>{t.league}</h2>
        </header>
        <div className="scroll">
          {list && list.length > 0 && (
            <>
              <h3>{t.myLeagues}</h3>
              <ul className="league-list">
                {list.map((l) => (
                  <li key={l.code}><button onClick={() => setOpen(l.code)}>
                    <b>{l.name}</b>
                    <span className="muted small">{setLabel(l.set, t)} · {l.members} {t.members} {l.lecture ? `· ${t.live}` : ''}</span>
                    <code>{l.code}</code>
                  </button></li>
                ))}
              </ul>
            </>
          )}
          <form className="stack" onSubmit={(e) => { e.preventDefault(); join(); }}>
            <h3>{t.joinLeague}</h3>
            <div className="row gap">
              <input className="input code-input grow" value={code} maxLength={6} placeholder="ABC123" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
              <button className="btn primary" disabled={code.length !== 6}>{t.joinLeague}</button>
            </div>
          </form>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <h3>{t.createLeague}</h3>
            <input className="input" value={name} maxLength={40} placeholder={t.leagueName} onChange={(e) => setName(e.target.value)} />
            <Segmented value={set} onChange={setSet} options={SET_KEYS.map((k) => ({ value: k, label: setLabel(k, t) }))} />
            <button className="btn primary wide" disabled={name.trim().length < 2}>{t.createLeague}</button>
          </form>
          {err && <div className="err">{err}</div>}
        </div>
      </div>
    </div>
  );
}

function LeagueDetail({ code, onBack, onPlay, onLecture }: { code: string; onBack: () => void; onPlay: (code: string, set: SetKey) => void; onLecture: (code: string) => void }) {
  const { t } = useT();
  const [board, setBoard] = useState<'today' | 'total'>('today');
  const [info, setInfo] = useState<LeagueInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const qr = useQr(joinUrl(code), 320);

  useEffect(() => {
    let alive = true;
    const load = () => api.league(code, board).then((i) => { if (alive) { setInfo(i); if (i.isMember) activeLeague.set({ code: i.code, set: i.set }); } })
      .catch((e) => alive && setErr(e instanceof ApiError && e.status === 404 ? t.notFound : t.error));
    load();
    const id = setInterval(load, 15000);
    return () => { alive = false; clearInterval(id); };
  }, [code, board]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = async () => { await api.leaveLeague(code).catch(() => {}); if (activeLeague.get()?.code === code) activeLeague.set(null); onBack(); };
  const copy = async () => { try { await navigator.clipboard.writeText(joinUrl(code)); toast(t.copied); } catch { /* ignore */ } };

  return (
    <div className="screen panel-screen">
      <div className="glass card panel">
        <header className="panel-head">
          <button className="icon-btn" onClick={onBack}><Icon name="back" /></button>
          <h2>{info?.name || '…'}</h2>
        </header>
        {err && <div className="err">{err}</div>}
        {info && (
          <div className="scroll">
            <div className="league-top">
              {qr && <img className="qr" src={qr} alt="QR" />}
              <div className="stack">
                <div className="muted small">{t.invite}</div>
                <div className="league-code">{info.code}</div>
                <div className="muted small">{setLabel(info.set, t)} · {info.members} {t.members}</div>
                <button className="btn ghost sm" onClick={copy}><Icon name="share" size={16} />{t.copyLink}</button>
              </div>
            </div>
            <div className="row gap wrap">
              <button className="btn primary grow" onClick={() => onPlay(info.code, info.set)}><Icon name="globe" size={18} />{t.playInLeague}</button>
              {info.isOwner && <button className="btn ghost grow" onClick={() => onLecture(info.code)}><Icon name="present" size={18} />{t.lectureMode}</button>}
            </div>
            <Segmented size="sm" value={board} onChange={setBoard} options={[{ value: 'today', label: t.today }, { value: 'total', label: t.total2 }]} />
            <BoardList rows={info.rows} live={board === 'today'} />
            {info.isMember && !info.isOwner && <button className="btn ghost danger wide" onClick={leave}>{t.leave}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
