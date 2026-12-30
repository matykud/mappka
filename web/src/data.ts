// Data zemí (data/countries.json) – plugin countriesJson ve vite.config.ts je vloží jako JSON.parse('…'),
// což prohlížeč zpracuje rychleji než stejně velký JS objekt.
import raw from 'virtual:countries';
import { Atlas, type Data, type SetKey, type Lang, type Country } from '../../shared/game';
import type { Dict } from './i18n';
import { BorderIndex, type TopoLike } from '../../shared/geo';

export const atlas = new Atlas(raw as Data);
export const meta = atlas.data.meta;

export const SET_KEYS: SetKey[] = ['world', 'territories', 'mix'];
export const setLabel = (s: SetKey, t: Dict) => (s === 'world' ? t.setWorld : s === 'territories' ? t.setTerritories : t.setMix);
export const setLong = (s: SetKey, t: Dict) => (s === 'world' ? t.setWorldLong : s === 'territories' ? t.setTerritoriesLong : t.setMixLong);

/** Body na glóbu pro malá území (pulzující tečky). */
export const MARKERS = atlas.data.countries.filter((c) => c.small).map((c) => ({ code: c.code, lon: c.capital.lon, lat: c.capital.lat }));
/** Ostrovy bez pozemní hranice – dostanou bod, když jsou při aktuálním přiblížení na displeji moc malé. */
export const ISLANDS = atlas.data.countries.filter((c) => !c.small && c.neighbors.length === 0).map((c) => ({ code: c.code, lon: c.capital.lon, lat: c.capital.lat }));

export function typeLabel(c: Country, t: Dict) {
  return c.type === 'S' ? t.typeS : c.type === 'P' ? t.typeP : c.type === 'T' ? t.typeT : t.typeD;
}
export const nm = (code: string, lang: Lang) => atlas.get(code).name[lang];

declare const __TOPO_V__: string; // otisk obsahu map z vite.config.ts
/** Adresy map s otiskem obsahu: prohlížeč je může držet dlouho v cache a po změně dat stáhne novou verzi. */
export const TOPO_LO = `/world.lo.topo.json?v=${__TOPO_V__}`;
export const TOPO_HI = `/world.topo.json?v=${__TOPO_V__}`;
/** TopoJSON se stahuje jednou a sdílí ho glóbus i výpočet vzdáleností v tréninku. */
const topoCache = new Map<string, Promise<any>>(); // eslint-disable-line @typescript-eslint/no-explicit-any
export function fetchTopo(url: string) {
  if (!topoCache.has(url)) topoCache.set(url, fetch(url).then((r) => r.json()));
  return topoCache.get(url)!;
}
let borders: Promise<BorderIndex> | null = null;
/** Nejkratší vzdálenost hranic (km, 0 = sousedí) – v tréninku počítaná lokálně, v denní výzvě ji vrací server. */
export async function borderDistanceKm(a: string, b: string): Promise<number> {
  borders ||= fetchTopo(TOPO_LO).then((t) => new BorderIndex(t as TopoLike));
  const idx = await borders;
  return Math.round(idx.distanceKm(a, b, (c) => { const x = atlas.get(c).capital; return [x.lon, x.lat]; }));
}

/** Barva země na mapě (index do palety) – sousedé mají vždy jinou barvu (hladové barvení grafu sousedství). */
export const COLOR_IX: Map<string, number> = (() => {
  const N = 6;
  const m = new Map<string, number>();
  const list = atlas.data.countries.slice().sort((a, b) => b.neighbors.length - a.neighbors.length || a.code.localeCompare(b.code));
  for (const c of list) {
    const used = new Set(c.neighbors.map((n) => m.get(n)).filter((x) => x !== undefined));
    let k = (c.code.charCodeAt(0) + c.code.charCodeAt(1)) % N; // pestrost i u ostrovů bez sousedů
    for (let i = 0; i < N && used.has(k); i++) k = (k + 1) % N;
    m.set(c.code, k);
  }
  return m;
})();
