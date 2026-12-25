import { useState } from 'react';
import { useT } from '../i18n';
import { api, ApiError, savePlayer, loadPlayer, type Player } from '../api';
import { nicknameProblem } from '../../../shared/game';

export function NicknameModal({ onDone, onSkip }: { onDone: (p: Player) => void; onSkip?: () => void }) {
  const { t } = useT();
  const existing = loadPlayer();
  const [nick, setNick] = useState(existing?.nickname || '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const problem = nicknameProblem(nick);
    if (problem) return setErr(t.nickErr[problem]);
    setBusy(true); setErr(null);
    try {
      let p: Player;
      if (existing) { const r = await api.rename(nick.trim()); p = { ...existing, nickname: r.nickname }; }
      else p = await api.createPlayer(nick.trim());
      savePlayer(p);
      onDone(p);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'x';
      setErr(code === 'offline' ? t.offline : code.startsWith('nickname_') ? t.nickErr[code.slice(9)] : t.error);
    } finally { setBusy(false); }
  };

  return (
    <div className="modal-bg">
      <form className="modal glass" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h2>{t.chooseNick}</h2>
        <p className="muted">{t.nickInfo}</p>
        <input autoFocus maxLength={20} value={nick} onChange={(e) => { setNick(e.target.value); setErr(null); }} placeholder={t.nickname} className="input big" />
        {err && <div className="err">{err}</div>}
        <div className="row gap">
          {onSkip && <button type="button" className="btn ghost" onClick={onSkip}>{t.later}</button>}
          <button className="btn primary grow" disabled={busy}>{t.save}</button>
        </div>
      </form>
    </div>
  );
}
