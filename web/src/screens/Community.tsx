// Komunita: které země dělají hráčům největší problém (z denních výzev, bez dneška).
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { useT } from '../i18n';
import { SET_KEYS, setLabel, atlas } from '../data';
import { api, type Community as Data, type CommunityCountry } from '../api';
import { fmtNumber, type SetKey } from '../../../shared/game';
import { Icon, Segmented } from '../components/ui';
import { flagUrl } from '../icons';
import type { GlobeHandle } from '../globe/Globe';

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** Pod tímto počtem hráčů ukážeme místo (skoro) prázdných statistik pozvánku do režimu Pro učitele. */
const FEW_PLAYERS = 10;

export function Community({ initialSet, globe, onBack, onTeacher }: { initialSet: SetKey; globe: RefObject<GlobeHandle | null>; onBack: () => void; onTeacher: () => void }) {
  const { lang, t } = useT();
  const [set, setSet] = useState<SetKey>(initialSet);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    setData(null); setErr(false);
    api.community(set).then(setData).catch(() => setErr(true));
  }, [set]);

  // zvolená země se ukáže na glóbu; při odchodu glóbus uklidíme
  useEffect(() => {
    const g = globe.current; if (!g) return;
    if (focus) { g.setAutoRotate(false); g.setPaint({ [focus]: 'target' }); g.flyTo([focus], { maxZoom: 4 }); }
    else g.setPaint({});
  }, [focus, globe]);
  useEffect(() => () => { globe.current?.setPaint({}); }, [globe]);

  const lists = useMemo(() => {
    if (!data) return null;
    const cs = data.countries;
    // nejtěžší a nejsnazší se nepřekrývají: když je zemí málo, rozdělí se napůl
    const hardest = cs.filter((c) => c.hitRate < 1).sort((a, b) => a.hitRate - b.hitRate || a.firstRate - b.firstRate || b.plays - a.plays).slice(0, Math.min(10, Math.ceil(cs.length / 2)));
    const hard = new Set(hardest.map((c) => c.code));
    const easiest = cs.filter((c) => !hard.has(c.code) && c.firstRate > 0).sort((a, b) => b.firstRate - a.firstRate || b.plays - a.plays).slice(0, 5);
    const slowest = cs.filter((c) => c.avgMs != null).sort((a, b) => b.avgMs! - a.avgMs!).slice(0, 5);
    return { hardest, easiest, slowest };
  }, [data]);

  const name = (c: string) => atlas.name(c, lang);
  const Flag = ({ code }: { code: string }) => {
    const u = flagUrl(code);
    // když se vlajka nenačte, schová se (žádná ikona rozbitého obrázku)
    return u ? <img className="cm-flag" src={u} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span className="cm-flag" />;
  };
  const Row = ({ c, i, stat }: { c: CommunityCountry; i: number; stat: string }) => (
    <li className={focus === c.code ? 'me' : ''}>
      <button onClick={() => setFocus(focus === c.code ? null : c.code)}>
        <span className="rk">{i + 1}</span>
        <Flag code={c.code} />
        <span className="nm">{name(c.code)}<small className="muted"> · {t.commPlays(fmtNumber(c.plays, lang))}</small></span>
        <b className="num">{stat}</b>
      </button>
    </li>
  );

  const empty = data && !data.countries.length;
  return (
    <div className="screen panel-screen">
      <div className="glass card panel community">
        <header className="panel-head">
          <button className="icon-btn" onClick={onBack}><Icon name="back" /></button>
          <h2>{t.community}</h2>
        </header>
        <Segmented value={set} onChange={(s) => { setFocus(null); setSet(s); }} options={SET_KEYS.map((k) => ({ value: k, label: setLabel(k, t) }))} />
        <div className="scroll">
          {err && <div className="muted center pad">{t.offline}</div>}
          {!err && !data && <div className="spinner" />}
          {data && (
            <div className="muted small center">{t.commSummary(fmtNumber(data.players, lang), fmtNumber(data.games, lang), new Date(data.from).toLocaleDateString(lang === 'cs' ? 'cs-CZ' : 'en-GB'))}</div>
          )}
          {data && <div className="muted tiny center">{t.commWhy}</div>}
          {data && data.players < FEW_PLAYERS && (
            <div className="glass card pad comm-invite">
              <p>{t.commFew}</p>
              <button className="btn primary wide" onClick={onTeacher}><Icon name="present" size={18} />{t.commTeacher}</button>
            </div>
          )}
          {empty && <div className="muted center pad">{t.commEmpty}</div>}
          {lists && !empty && (
            <>
              <h3>{t.commHardest}</h3>
              <ol className="board cm-list">
                {lists.hardest.map((c, i) => <Row key={c.code} c={c} i={i} stat={t.commHit(pct(c.hitRate))} />)}
              </ol>

              {data!.confusions.length > 0 && (
                <>
                  <h3>{t.commConfused}</h3>
                  <ol className="board cm-list">
                    {data!.confusions.slice(0, 8).map((x, i) => (
                      <li key={x.target + x.guess} className={focus === x.target ? 'me' : ''}>
                        <button onClick={() => setFocus(focus === x.target ? null : x.target)}>
                          <span className="rk">{i + 1}</span>
                          <span className="nm cm-pair">
                            <Flag code={x.guess} />{name(x.guess)}
                            <small className="muted"> {t.commInstead} </small>
                            <Flag code={x.target} />{name(x.target)}
                          </span>
                          <b className="num">{fmtNumber(x.n, lang)}×</b>
                        </button>
                      </li>
                    ))}
                  </ol>
                </>
              )}

              {lists.slowest.length > 0 && (
                <>
                  <h3>{t.commSlowest}</h3>
                  <ol className="board cm-list">
                    {lists.slowest.map((c, i) => <Row key={c.code} c={c} i={i} stat={`${fmtNumber(Math.round(c.avgMs! / 100) / 10, lang)} s`} />)}
                  </ol>
                </>
              )}

              {lists.easiest.length > 0 && (
                <>
                  <h3>{t.commEasiest}</h3>
                  <ol className="board cm-list">
                    {lists.easiest.map((c, i) => <Row key={c.code} c={c} i={i} stat={pct(c.firstRate)} />)}
                  </ol>
                </>
              )}
              <div className="muted tiny center pad">{t.commTap}</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
