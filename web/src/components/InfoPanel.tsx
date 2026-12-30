import { atlas, meta, typeLabel } from '../data';
import { useT } from '../i18n';
import { fmtNumber, fmtLatLon, isState, srcLabel } from '../../../shared/game';
import { areaRankOf, coastText, fmtArea, fmtPop } from '../format';

/**
 * Info o zemi po každém kole: status, závislá území, zeměpis a politika (rozloha, obyvatelé, moře, sousedé), 3–5 hospodářských odrážek se zdrojem a rokem.
 * S vtipem (jen česky, při zapnutých vtipných komentářích): vtip nahoře, hlavní město a obyvatelé menším písmem, zbytek pod „Více“.
 * Bez vtipu (anglicky, vypnuté vtipy, země bez vtipu) zůstává karta jako dřív.
 */
export function InfoPanel({ code, quip = null }: { code: string; quip?: string | null }) {
  const { lang, t } = useT();
  const c = atlas.get(code);
  const terr = !isState(c);
  const owner = c.owner ? atlas.get(c.owner) : null;
  const deps = c.dependents.map((d) => atlas.get(d));

  const bullets: { text: string; src?: string; missing?: boolean }[] = [];
  bullets.push(c.gdp
    ? { text: `${t.gdp}: ${fmtNumber(c.gdp.value, lang)} ${lang === 'cs' ? 'mezinár. $' : 'int. $'}`, src: `${srcLabel(c.gdp.src, lang)}, ${c.gdp.year}` }
    : { text: `${t.gdp}: ${t.toFill}`, missing: true });
  for (const f of c.facts) bullets.push({ text: f[lang], src: `${srcLabel(f.src, lang)}, ${f.year}` });
  if (!c.facts.some((f) => f.kind === 'export')) bullets.push({ text: `${t.exportsToFill}: ${t.toFill}`, missing: true });
  if (c.groups.length) {
    const g = c.groups.map((k) => meta.groups[k][lang]).join(', ');
    bullets.push({ text: `${t.memberships}: ${g}`, src: lang === 'cs' ? 'oficiální weby organizací, 2025' : 'official websites, 2025' });
  }

  const rest = (
    <>
      {owner && (
        <div className="info-row">
          <span className="dot info" />
          <div><b>{t.belongsTo}: {owner.name[lang]}</b>{c.status && <div className="muted">{meta.statuses[c.status][lang]}</div>}</div>
        </div>
      )}
      {c.type === 'P' && c.status && <div className="info-row"><span className="dot info" /><div className="muted">{meta.statuses[c.status][lang]}</div></div>}
      {deps.length > 0 && (
        <div className="info-row">
          <span className="dot info" />
          <div>
            <b>{t.territories} ({deps.length})</b>
            <div className="chips">{deps.map((d) => <span key={d.code} className="chip">{d.name[lang]}</span>)}</div>
          </div>
        </div>
      )}
      {c.geo && (
        <>
          <h3>{t.geoTitle}</h3>
          <ul className="facts geo">
            <li><span>{t.area}: <b>{fmtArea(c.geo.area, lang)}</b>{!terr && areaRankOf(code) ? ` · ${areaRankOf(code)}. ${lang === 'cs' ? 'místo na světě' : 'in the world'}` : ''}</span><small>{t.source}: Natural Earth 1:50m ({t.approxMap})</small></li>
            {c.pop && <li><span>{t.population}: <b>{fmtPop(c.pop.value, lang)}</b></span><small>{t.source}: {srcLabel(c.pop.src, lang)}, {c.pop.year}</small></li>}
            {coastText(c) && <li><span>{coastText(c)![lang]}</span></li>}
            <li>
              <span>{t.neighborsLabel}: {c.neighbors.length ? c.neighbors.map((n) => atlas.get(n).name[lang]).join(', ') : t.noNeighbors}</span>
            </li>
            {terr && c.geo.near && c.geo.near.code !== c.owner && <li><span>{t.nearestBig}: {atlas.get(c.geo.near.code).name[lang]} (≈ {fmtNumber(Math.round(c.geo.near.km / 10) * 10, lang)} km)</span></li>}
            <li><span>{t.position}: {fmtLatLon(c.geo.center[0], c.geo.center[1], lang)}</span></li>
            {c.formal && c.formal !== c.name.en && <li><span>{t.formalName}: <i>{c.formal}</i></span><small>{t.source}: Natural Earth Admin 0</small></li>}
          </ul>
        </>
      )}
      <h3>{t.economy}</h3>
      <ul className="facts">
        {bullets.slice(0, 5).map((b, i) => (
          <li key={i} className={b.missing ? 'missing' : ''}>
            <span>{b.text}</span>
            {b.src && <small>{t.source}: {b.src}</small>}
          </li>
        ))}
      </ul>
    </>
  );

  if (quip) return (
    <div className="info">
      <div className="info-head">
        <span className="badge">{typeLabel(c, t)}</span>
        <h2>{c.name[lang]}</h2>
        <p className="info-quip">{quip}</p>
        <div className="muted small">{terr ? t.adminCenter : t.capital}: <b>{c.capital[lang]}</b>{c.pop ? <> · {t.population}: <b>{fmtPop(c.pop.value, lang)}</b></> : null}</div>
      </div>
      <details className="info-more">
        <summary>{t.more}</summary>
        {rest}
      </details>
    </div>
  );

  return (
    <div className="info">
      <div className="info-head">
        <span className="badge">{typeLabel(c, t)}</span>
        <h2>{c.name[lang]}</h2>
        <div className="muted">{terr ? t.adminCenter : t.capital}: <b>{c.capital[lang]}</b> · {meta.continents[c.continent][lang]} · {meta.regions[c.region][lang]}</div>
      </div>
      {rest}
    </div>
  );
}

/** Kódy, které se na glóbu zvýrazní vedle správné odpovědi (mateřský stát / závislá území). */
export function infoHighlights(code: string): string[] {
  const c = atlas.get(code);
  if (c.owner) return [c.owner];
  return c.dependents.filter((d) => !atlas.get(d).integral);
}
