import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { api, ApiError, activeClass, type MyClass } from '../api';
import { Icon, toast } from '../components/ui';

/**
 * Režim Pro učitele – rozcestník: učitel tu má své třídy a zakládá nové, žák tu může zadat kód třídy.
 * Samotná třída (projektor učitele / čekárna žáka) je obrazovka ClassRoom.
 */
export function Teacher({ onBack, onOpen, onJoin }: { onBack: () => void; onOpen: (code: string) => void; onJoin: (code: string) => Promise<string | null> }) {
  const { t } = useT();
  const [list, setList] = useState<MyClass[] | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null); // kód třídy čekající na druhé klepnutí
  const last = activeClass.get();

  useEffect(() => { api.myClasses().then((r) => setList(r.classes)).catch(() => setList([])); }, []);

  const create = async () => {
    setErr(null); setBusy(true);
    try { const c = await api.createClass(name); onOpen(c.code); }
    catch (e) { setErr(e instanceof ApiError && e.code === 'offline' ? t.offline : e instanceof ApiError && e.code === 'bad_name' ? t.clBadName : t.error); }
    finally { setBusy(false); }
  };
  // smazání třídy: dvě klepnutí (první jen ptá), server ověří, že je to učitelova třída
  const del = async (c: MyClass) => {
    if (confirmDel !== c.code) { setConfirmDel(c.code); setTimeout(() => setConfirmDel((x) => (x === c.code ? null : x)), 4000); return; }
    setConfirmDel(null);
    try {
      await api.deleteClass(c.code);
      setList((l) => l?.filter((x) => x.code !== c.code) ?? l);
      if (activeClass.get() === c.code) activeClass.set(null);
      toast(t.clDeleted);
    } catch { toast(t.error); }
  };
  const join = async () => { setErr(null); setBusy(true); setErr(await onJoin(code)); setBusy(false); };

  return (
    <div className="screen panel-screen">
      <div className="glass card panel">
        <header className="panel-head">
          <button className="icon-btn" onClick={onBack} aria-label={t.back}><Icon name="back" /></button>
          <h2>{t.teacher}</h2>
        </header>
        <div className="scroll">
          <p className="muted small">{t.clIntro}</p>
          {list && list.length > 0 && (
            <>
              <h3>{t.clMine}</h3>
              <ul className="league-list">
                {list.map((c) => (
                  <li key={c.code}>
                    <button className="cl-open" onClick={() => onOpen(c.code)}>
                      <b>{c.name}</b>
                      <span className="muted small">{t.clStudentsN(c.members)} · {t.clGamesN(c.games)}{c.status === 'live' ? ` · ${t.live}` : ''}</span>
                      <code>{c.code}</code>
                    </button>
                    <button className={`cl-del ${confirmDel === c.code ? 'armed' : ''}`} onClick={() => del(c)} aria-label={confirmDel === c.code ? `${t.deleteConfirm} (${c.name})` : `${t.clDelete}: ${c.name}`} title={confirmDel === c.code ? t.deleteConfirm : t.clDelete}>
                      <Icon name="trash" size={18} />{confirmDel === c.code && <span>{t.clDeleteSure}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <form className="stack" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <h3>{t.clCreate}</h3>
            <input className="input" value={name} maxLength={40} placeholder={t.clName} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary wide" disabled={busy || name.trim().length < 2}><Icon name="present" size={18} />{t.clCreate}</button>
          </form>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); join(); }}>
            <h3>{t.clStudentJoin}</h3>
            {last && !list?.some((c) => c.code === last) && <button type="button" className="btn ghost wide" onClick={() => onOpen(last)}><Icon name="arrow" size={18} />{t.clLast(last)}</button>}
            <div className="row gap">
              <input className="input code-input grow" value={code} maxLength={6} placeholder="ABC123" aria-label={t.clCode}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
              <button className="btn primary" disabled={busy || code.length !== 6}>{t.clJoin}</button>
            </div>
          </form>
          {err && <div className="err">{err}</div>}
        </div>
      </div>
    </div>
  );
}
