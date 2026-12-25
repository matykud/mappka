import { atlas, meta, typeLabel } from '../data';
import { useT } from '../i18n';
import { fmtNumber, isState } from '../../../shared/game';

/** Info o zemi po každém kole: status, závislá území, 3–5 hospodářských odrážek se zdrojem a rokem. */
export function InfoPanel({ code }: { code: string }) {
  const { lang, t } = useT();
  const c = atlas.get(code);
  const terr = !isState(c);
  const owner = c.owner ? atlas.get(c.owner) : null;
  const deps = c.dependents.map((d) => atlas.get(d));

  const bullets: { text: string; src?: string; missing?: boolean }[] = [];
  bullets.push(c.gdp
    ? { text: `${t.gdp}: ${fmtNumber(c.gdp.value, lang)} ${lang === 'cs' ? 'mezinár. $' : 'int. $'}`, src: `${c.gdp.src}, ${c.gdp.year}` }
    : { text: `${t.gdp}: ${t.toFill}`, missing: true });
  for (const f of c.facts) bullets.push({ text: f[lang], src: `${f.src}, ${f.year}` });
  if (!c.facts.some((f) => f.kind === 'export')) bullets.push({ text: `${t.exportsToFill}: ${t.toFill}`, missing: true });
  if (c.groups.length) {
    const g = c.groups.map((k) => meta.groups[k][lang]).join(', ');
    bullets.push({ text: `${t.memberships}: ${g}`, src: lang === 'cs' ? 'oficiální weby organizací, 2025' : 'official websites, 2025' });
  }

  return (
    <div className="info">
      <div className="info-head">
        <span className="badge">{typeLabel(c, t)}</span>
        <h2>{c.name[lang]}</h2>
        <div className="muted">{terr ? t.adminCenter : t.capital}: <b>{c.capital[lang]}</b> · {meta.continents[c.continent][lang]} · {meta.regions[c.region][lang]}</div>
      </div>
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
      <h3>{t.economy}</h3>
      <ul className="facts">
        {bullets.slice(0, 5).map((b, i) => (
          <li key={i} className={b.missing ? 'missing' : ''}>
            <span>{b.text}</span>
            {b.src && <small>{t.source}: {b.src}</small>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Kódy, které se na glóbu zvýrazní vedle správné odpovědi (mateřský stát / závislá území). */
export function infoHighlights(code: string): string[] {
  const c = atlas.get(code);
  if (c.owner) return [c.owner];
  return c.dependents.filter((d) => !atlas.get(d).integral);
}
