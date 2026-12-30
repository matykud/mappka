// Formátování zeměpisných údajů (rozloha, obyvatelé) pro info o zemi a mód Indicie.
import { fmtNumber, type Country, type Lang, type Bi } from '../../shared/game';
import { atlas, meta } from './data';

const sig = (x: number, n = 3) => (x === 0 ? 0 : Number(x.toPrecision(n)));
export function fmtArea(km2: number, lang: Lang): string {
  const v = km2 < 10 ? Math.round(km2 * 10) / 10 : sig(km2, 3);
  const s = v < 10 ? String(v).replace('.', lang === 'cs' ? ',' : '.') : fmtNumber(v, lang);
  return `≈ ${s}\u00a0km²`;
}
export function fmtPop(n: number, lang: Lang): string {
  if (n >= 1e9) return `≈ ${String(sig(n / 1e9, 3)).replace('.', lang === 'cs' ? ',' : '.')}\u00a0${lang === 'cs' ? 'mld.' : 'bn'}`;
  if (n >= 1e6) return `≈ ${String(sig(n / 1e6, 3)).replace('.', lang === 'cs' ? ',' : '.')}\u00a0${lang === 'cs' ? 'mil.' : 'm'}`;
  return `≈ ${fmtNumber(sig(n, 2), lang)}`;
}
/** Pořadí podle rozlohy mezi státy (1 = největší). */
const areaRank = (() => {
  const states = atlas.data.countries.filter((c) => (c.type === 'S' || c.type === 'P') && c.geo).sort((a, b) => b.geo!.area - a.geo!.area);
  return new Map(states.map((c, i) => [c.code, i + 1]));
})();
export const areaRankOf = (code: string) => areaRank.get(code) ?? null;

export function coastText(c: Country): Bi | null {
  if (!c.geo) return null;
  const nb = c.neighbors.length;
  if (c.geo.coast === 'none') return { cs: 'Vnitrozemí – bez přístupu k moři', en: 'Landlocked – no access to the sea' };
  if (c.geo.coast === 'caspian') return { cs: 'Jen u Kaspického moře – bez přístupu k oceánu', en: 'Only on the Caspian Sea – no ocean access' };
  if (!nb) return { cs: 'Ostrov / souostroví bez pozemní hranice', en: 'Island(s) with no land border' };
  return { cs: 'Má mořské pobřeží', en: 'Has a sea coast' };
}
const neighborsText = (n: number): Bi => n === 0
  ? { cs: 'bez sousedů', en: 'no neighbours' }
  : { cs: `${n} ${n === 1 ? 'soused' : n < 5 ? 'sousedé' : 'sousedů'} na souši`, en: `${n} land neighbour${n === 1 ? '' : 's'}` };

const ord = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

/** Mód Indicie: 3 zeměpisně-politické indicie (bez názvu, bez hlavního města). */
export function geoClues(code: string): Bi[] {
  const c = atlas.get(code);
  const cont = meta.continents[c.continent], reg = meta.regions[c.region];
  const kind: Bi = c.type === 'S' ? { cs: 'Stát', en: 'Country' } : c.type === 'P' ? { cs: 'Částečně uznaný stát', en: 'Partially recognised state' }
    : c.type === 'T' ? { cs: 'Závislé území', en: 'Dependent territory' } : { cs: 'Sporné území', en: 'Disputed territory' };
  const out: Bi[] = [{ cs: `${kind.cs} · ${cont.cs} · ${reg.cs}`, en: `${kind.en} · ${cont.en} · ${reg.en}` }];
  const coast = coastText(c);
  if (coast) {
    const nb = c.neighbors.length ? neighborsText(c.neighbors.length) : null;
    out.push(nb ? { cs: `${coast.cs} · ${nb.cs}`, en: `${coast.en} · ${nb.en}` } : coast);
  }
  if (c.geo) {
    const rk = areaRankOf(code);
    const area = { cs: `Rozloha ${fmtArea(c.geo.area, 'cs')}${rk ? ` (${rk}. největší stát)` : ''}`, en: `Area ${fmtArea(c.geo.area, 'en')}${rk ? ` (${rk}${ord(rk)} largest country)` : ''}` };
    out.push(c.pop ? { cs: `${area.cs} · ${fmtPop(c.pop.value, 'cs')} obyvatel`, en: `${area.en} · ${fmtPop(c.pop.value, 'en')} people` } : area);
  }
  return out;
}
