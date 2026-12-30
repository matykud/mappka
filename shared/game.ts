// Herní logika sdílená klientem (trénink) a Workerem (denní výzva).
// Bez závislostí – běží v prohlížeči, ve Workeru i v Node (testy).
import { hintQuip } from './humor.ts';

export type Lang = 'cs' | 'en';
export type SetKey = 'world' | 'territories' | 'mix';
export type Bi = { cs: string; en: string };
export type EntityType = 'S' | 'P' | 'T' | 'D';

export interface Fact { kind: 'rank' | 'export' | 'info'; cs: string; en: string; src: string; year: number }
export interface Country {
  code: string;
  type: EntityType;
  owner?: string;
  integral?: boolean;
  name: Bi;
  aliases: { cs: string[]; en: string[] };
  capital: Bi & { lat: number; lon: number };
  gen?: string;
  region: string;
  continent: string;
  status?: string;
  neighbors: string[];
  dependents: string[];
  shape: boolean;
  small: boolean;
  groups: string[];
  gdp: { value: number; year: number; src: string } | null;
  facts: Fact[];
  /** Přibližná geografie z mapy (rozloha km², obdélník [západ, jih, východ, sever], těžiště [lon, lat], pobřeží, u území nejbližší velký stát). */
  geo?: { area: number; bbox: [number, number, number, number]; center: [number, number]; coast: 'sea' | 'none' | 'caspian'; near?: { code: string; km: number } };
  pop?: { value: number; year: number; src: string } | null;
  formal?: string | null;
}
export interface Meta {
  regions: Record<string, Bi & { continent: string }>;
  continents: Record<string, Bi>;
  statuses: Record<string, Bi>;
  groups: Record<string, Bi & { src: string; year: number }>;
  sources: Record<string, string>;
}
export interface Data { meta: Meta; countries: Country[] }

export const ROUNDS = 7;
export const MAX_ATTEMPTS = 3;
/** Časový limit na JEDEN POKUS v denní výzvě (po chybném tipu běží znovu od nuly, nejvýš 3 × 15 s na zemi). Měří ho server. */
export const ROUND_LIMIT_MS = 15_000;
/** Tolerance na zpoždění sítě: tip, který dorazí do ROUND_LIMIT_MS + LIMIT_GRACE_MS, ještě platí. */
export const LIMIT_GRACE_MS = 1_500;
/** Hra pro třídu: volitelný počet zemí a čas na jeden pokus (0 = bez limitu). */
export const CLASS_COUNTS = [5, 7, 10, 15] as const;
export const CLASS_LIMITS = [25_000, 40_000, 0] as const;
/** Kontinenty, ze kterých se dá skládat hra pro třídu (Antarktida jen v celém světě). */
export const CLASS_CONTINENTS = ['europe', 'asia', 'africa', 'namerica', 'samerica', 'oceania'] as const;
/** Verze bodování. 1 = do 26. 12. 2026 (×1,2/×1,4, 5 denních výzev), 2 = od zavedení časového limitu. Žebříčky ukazují jen aktuální verzi. */
export const SCORE_RULES = 2;
export const BASE_POINTS = [1000, 600, 300];
export const HINT_COST = [150, 250, 350];
export const SPEED_BONUS_MAX = 200;
export const SPEED_FULL_MS = 3000; // do 3 s plný bonus
export const SPEED_ZERO_MS = 25000; // od 25 s žádný bonus
/** Násobek základu podle obtížnosti země (1–3 hvězdy). Jediné místo – čte ho výpočet i pravidla. */
export const STAR_MULT = [1, 1.25, 1.5];
/** Kombo: každá další trefa na 1. pokus v řadě přidá +10 % (max ×1,5). */
export const COMBO_STEP = 0.1;
export const COMBO_MAX = 1.5;
/** Útěcha za těsný netrefený tip: až NEAR_MAX bodů, lineárně do NEAR_ZERO_KM (nejbližší hranice ze 3 tipů). */
export const NEAR_MAX = 200;
export const NEAR_ZERO_KM = 2000;

// ---------- index ----------
export class Atlas {
  byCode = new Map<string, Country>();
  data: Data;
  constructor(data: Data) {
    this.data = data;
    for (const c of data.countries) this.byCode.set(c.code, c);
  }
  get(code: string): Country {
    const c = this.byCode.get(code);
    if (!c) throw new Error(`unknown code ${code}`);
    return c;
  }
  has(code: string) { return this.byCode.has(code); }
  pool(set: SetKey): string[] {
    return this.data.countries
      .filter((c) => (set === 'world' ? isState(c) : set === 'territories' ? !isState(c) : true))
      .map((c) => c.code);
  }
  /** Země + její ústavní součásti (např. Francie + Réunion), které se vybarvují společně. */
  group(code: string): string[] {
    const c = this.get(code);
    return [code, ...c.dependents.filter((d) => this.get(d).integral)];
  }
  /** Je klik `guess` správnou odpovědí na `target`? Ústavní součást se počítá i jako mateřský stát. */
  isCorrect(target: string, guess: string): boolean {
    if (guess === target) return true;
    const g = this.byCode.get(guess);
    return !!g && !!g.integral && g.owner === target;
  }
  name(code: string, lang: Lang) { return this.get(code).name[lang]; }
}
export const isState = (c: Country) => c.type === 'S' || c.type === 'P';

// ---------- geo ----------
const R_EARTH = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}
/** Počáteční azimut z bodu 1 do bodu 2 ve stupních (0 = sever, po směru hodin). */
export function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2));
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
export const DIRECTIONS: Record<Lang, string[]> = {
  cs: ['severně', 'severovýchodně', 'východně', 'jihovýchodně', 'jižně', 'jihozápadně', 'západně', 'severozápadně'],
  en: ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'],
};
export const dir8 = (deg: number) => Math.round(deg / 45) % 8;

export function fmtNumber(n: number, lang: Lang): string {
  const s = Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'cs' ? '\u00a0' : ',');
  return s;
}
/** Násobek s desetinnou čárkou/tečkou: 1,25 / 1.25 (fmtNumber by zaokrouhlil na celé číslo). */
export function fmtMult(x: number, lang: Lang): string {
  const s = String(Math.round(x * 100) / 100);
  return lang === 'cs' ? s.replace('.', ',') : s;
}
/** Přibližná poloha: „≈ 28° s. š., 16° z. d.“ / „≈ 28° N, 16° W“. */
export function fmtLatLon(lon: number, lat: number, lang: Lang): string {
  const lon180 = ((((lon + 180) % 360) + 360) % 360) - 180; // −180…180
  lat = Math.max(-90, Math.min(90, lat)); lon = lon180;
  const la = Math.round(Math.abs(lat)), lo = Math.round(Math.abs(lon));
  if (lang === 'en') return `≈ ${la}° ${lat >= 0 ? 'N' : 'S'}, ${lo}° ${lon >= 0 ? 'E' : 'W'}`;
  return `≈ ${la}° ${lat >= 0 ? 's.' : 'j.'} š., ${lo}° ${lon >= 0 ? 'v.' : 'z.'} d.`;
}
export function fmtKm(km: number, lang: Lang): string {
  const r = km < 1000 ? Math.round(km / 10) * 10 : Math.round(km / 100) * 100;
  return `${fmtNumber(r, lang)}\u00a0km`;
}

// ---------- seeded random ----------
export function hash32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function pickN<T>(arr: T[], n: number, rnd: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, Math.min(n, a.length));
}

// ---------- scoring ----------
export function speedBonus(ms: number): number {
  const t = Math.min(1, Math.max(0, (SPEED_ZERO_MS - ms) / (SPEED_ZERO_MS - SPEED_FULL_MS)));
  return Math.round(SPEED_BONUS_MAX * t);
}
export function hintCost(hints: number): number {
  return HINT_COST.slice(0, hints).reduce((a, b) => a + b, 0);
}
export function comboMult(streak: number): number {
  return Math.min(COMBO_MAX, 1 + COMBO_STEP * Math.max(0, streak - 1));
}
export function nearPoints(km: number | null | undefined): number {
  if (km == null || !isFinite(km)) return 0;
  return Math.round(NEAR_MAX * Math.max(0, 1 - km / NEAR_ZERO_KM));
}
/** Kolik předchozích kol (od konce) skončilo trefou na první pokus. */
export function streakOf(rounds: { outcome?: string; attempts: string[] }[]): number {
  let n = 0;
  for (let i = rounds.length - 1; i >= 0; i--) {
    if (rounds[i].outcome === 'hit' && rounds[i].attempts.length === 1) n++; else break;
  }
  return n;
}
export interface RoundScoreInput {
  hitAttempt: number | null; // 1–3 = trefa na N-tý pokus, null = neúspěch (i vypršený čas)
  ms: number;
  hints: number;
  stars?: number; // obtížnost cíle 1–3
  streak?: number; // trefy na 1. pokus v řadě PŘED tímto kolem
  nearKm?: number | null; // u neúspěchu: nejmenší vzdálenost hranic ze všech tipů
}
/** starBonus = kolik bodů přidal násobek obtížnosti (už je obsažen v base). */
export interface RoundScore { base: number; bonus: number; cost: number; points: number; stars: number; combo: number; near: number; starBonus: number }
/**
 * Body za kolo (nikdy pod 0):
 *  trefa:     (základ × obtížnost + rychlost) × kombo − nápovědy
 *  neúspěch:  útěcha za blízký tip − nápovědy
 */
export function roundScore(i: RoundScoreInput): RoundScore {
  const stars = i.stars ?? 1;
  const cost = hintCost(i.hints);
  if (!i.hitAttempt) {
    const near = nearPoints(i.nearKm);
    return { base: 0, bonus: 0, cost, points: Math.max(0, near - cost), stars, combo: 1, near, starBonus: 0 };
  }
  const raw = BASE_POINTS[i.hitAttempt - 1];
  const base = Math.round(raw * STAR_MULT[stars - 1]);
  const bonus = speedBonus(i.ms);
  const combo = i.hitAttempt === 1 ? comboMult((i.streak ?? 0) + 1) : 1;
  return { base, bonus, cost, points: Math.max(0, Math.round((base + bonus) * combo) - cost), stars, combo, near: 0, starBonus: base - raw };
}

// ---------- obtížnost ----------
const starCache = new WeakMap<Atlas, Map<string, number>>();
/**
 * Obtížnost 1–3 ★ podle toho, jak „známá“ a jak dobře trefitelná země je:
 * malé území +2, závislé/sporné území +1, ostrov bez pozemní hranice +1,
 * velká ekonomika (top 40 HDP) −1, malá nebo neznámá ekonomika (pod 120. místem) +1.
 */
export function difficulty(atlas: Atlas, code: string): number {
  let m = starCache.get(atlas);
  if (!m) {
    m = new Map();
    const ranked = atlas.data.countries.filter((c) => c.gdp).sort((a, b) => b.gdp!.value - a.gdp!.value).map((c) => c.code);
    const rank = new Map(ranked.map((c, i) => [c, i + 1]));
    for (const c of atlas.data.countries) {
      let k = 0;
      if (c.small) k += 2;
      if (!isState(c)) k += 1;
      if (!c.small && c.neighbors.length === 0) k += 1;
      const r = rank.get(c.code);
      if (r && r <= 40) k -= 1;
      else if (!r || r > 120) k += 1;
      m.set(c.code, k <= 0 ? 1 : k === 1 ? 2 : 3);
    }
    starCache.set(atlas, m);
  }
  return m.get(code) ?? 2;
}

// ---------- hints ----------
export interface Hint {
  level: 1 | 2 | 3;
  text: Bi;
  highlight?: string[]; // kódy, které se zvýrazní na globusu
  unavailable?: boolean;
  /** text.cs je vtip o zemi (jen při zapnutých vtipných komentářích); anglický text zůstává věcný */
  quip?: boolean;
}
function seededPick<T>(arr: T[], seed: string): T {
  return arr[hash32(seed) % arr.length];
}
function hintDependent(atlas: Atlas, c: Country, seed: string): Country | null {
  const deps = c.dependents.map((d) => atlas.get(d)).filter((d) => d.type === 'T');
  return deps.length ? seededPick(deps, `${seed}:dep:${c.code}`) : null;
}
const capOf = (c: Country) => c.capital;
function fromPhrase(c: Country, useCapital: boolean, lang: Lang): string {
  if (lang === 'en') return useCapital ? c.capital.en : c.name.en;
  if (c.gen) return c.gen; // u vlastníků 2. pád hlavního města, u území 2. pád názvu
  return useCapital ? `hl. m. ${c.capital.cs}` : c.name.cs;
}

/** Popisek zdroje v daném jazyce: data mají několik zdrojů popsaných česky, anglická verze nesmí obsahovat češtinu. */
export function srcLabel(src: string, lang: Lang): string {
  if (lang === 'cs') return src;
  return src.replace('oficiální web organizace', 'official website').replace('odhad World Bank', 'World Bank estimate').replace('OSN (UN DESA)', 'UN DESA');
}
export function buildHint(atlas: Atlas, code: string, level: 1 | 2 | 3, seed: string, opts: { humor?: boolean } = {}): Hint {
  const h = buildHintRaw(atlas, code, level, seed);
  // 3. nápověda: při zapnutých vtipech český vtip, podle kterého jde zemi poznat (cena nápovědy se nemění).
  // Anglicky zůstává věcné vodítko; země bez vtipu má věcné vodítko i česky.
  if (level === 3 && opts.humor) {
    const q = hintQuip(code, seed);
    if (q) { h.text = { cs: q, en: h.text.en }; h.quip = true; }
  }
  // pojistka: nápověda nikdy nezvýrazní samotný cíl ani nic, co se za něj počítá
  if (h.highlight) {
    h.highlight = h.highlight.filter((x) => x !== code && !atlas.isCorrect(code, x));
    if (!h.highlight.length) delete h.highlight;
  }
  return h;
}

function buildHintRaw(atlas: Atlas, code: string, level: 1 | 2 | 3, seed: string): Hint {
  const c = atlas.get(code);
  const meta = atlas.data.meta;
  const isTerr = !isState(c);
  if (level === 1) {
    // území: nejdřív KDE leží (u jakého velkého státu, přibližná zeměpisná šířka a délka), vlastník až ve 2. nápovědě
    if (isTerr) {
      const near = c.geo?.near ? atlas.get(c.geo.near.code) : null;
      const [lon, lat] = c.geo?.center ?? [c.capital.lon, c.capital.lat];
      const pos = { cs: fmtLatLon(lon, lat, 'cs'), en: fmtLatLon(lon, lat, 'en') };
      if (near && c.geo!.near!.km <= 1500) {
        const km = c.geo!.near!.km;
        return { level, text: {
          cs: km < 50 ? `Leží u státu ${near.name.cs} · ${pos.cs}` : `Nejbližší velký stát: ${near.name.cs} (≈ ${fmtKm(km, 'cs')}) · ${pos.cs}`,
          en: km < 50 ? `Lies next to ${near.name.en} · ${pos.en}` : `Nearest large country: ${near.name.en} (≈ ${fmtKm(km, 'en')}) · ${pos.en}`,
        }, highlight: [near.code] };
      }
      return { level, text: { cs: `Poloha ${pos.cs} · ${meta.continents[c.continent].cs}`, en: `Location ${pos.en} · ${meta.continents[c.continent].en}` } };
    }
    const dep = hintDependent(atlas, c, seed);
    if (dep) return { level, text: { cs: `Jedno z jeho území: ${dep.name.cs}`, en: `One of its territories: ${dep.name.en}` }, highlight: [dep.code] };
    const reg = meta.regions[c.region], cont = meta.continents[c.continent];
    return { level, text: { cs: `${cont.cs} · ${reg.cs}`, en: `${cont.en} · ${reg.en}` } };
  }
  if (level === 2) {
    if (isTerr && c.owner) {
      const o = atlas.get(c.owner);
      const km = haversineKm(o.capital.lat, o.capital.lon, c.capital.lat, c.capital.lon);
      const d = dir8(bearingDeg(o.capital.lat, o.capital.lon, c.capital.lat, c.capital.lon));
      const who = c.type === 'D' ? { cs: `Spravuje ho ${o.name.cs} (sporné území)`, en: `Administered by ${o.name.en} (disputed)` } : { cs: `Patří státu ${o.name.cs}`, en: `Belongs to ${o.name.en}` };
      return { level, text: {
        cs: `${who.cs} · ${fmtKm(km, 'cs')} ${DIRECTIONS.cs[d]} od ${fromPhrase(o, true, 'cs')}`,
        en: `${who.en} · ${fmtKm(km, 'en')} ${DIRECTIONS.en[d]} of ${fromPhrase(o, true, 'en')}`,
      }, highlight: [o.code] };
    }
    if (isTerr) {
      const reg = meta.regions[c.region], cont = meta.continents[c.continent];
      return { level, text: { cs: `${cont.cs} · ${reg.cs}`, en: `${cont.en} · ${reg.en}` } };
    }
    const dep = hintDependent(atlas, c, seed);
    if (dep) {
      const from = capOf(dep), to = capOf(c);
      const km = haversineKm(from.lat, from.lon, to.lat, to.lon);
      const d = dir8(bearingDeg(from.lat, from.lon, to.lat, to.lon));
      return { level, text: {
        cs: `Hlavní město leží ${fmtKm(km, 'cs')} ${DIRECTIONS.cs[d]} od ${fromPhrase(dep, false, 'cs')}`,
        en: `Its capital lies ${fmtKm(km, 'en')} ${DIRECTIONS.en[d]} of ${fromPhrase(dep, false, 'en')}`,
      }, highlight: [dep.code] };
    }
    const states = c.neighbors.filter((n) => isState(atlas.get(n)));
    if (states.length) {
      const n = atlas.get(seededPick(states, `${seed}:nb:${c.code}`));
      return { level, text: { cs: `Sousedí se státem: ${n.name.cs}`, en: `Shares a border with: ${n.name.en}` }, highlight: [n.code] };
    }
    // ostrovní stát: nejbližší stát podle vzdálenosti hlavních měst
    let best: Country | null = null, bestKm = Infinity;
    for (const o of atlas.data.countries) {
      if (o.code === c.code || !isState(o)) continue;
      const km = haversineKm(c.capital.lat, c.capital.lon, o.capital.lat, o.capital.lon);
      if (km < bestKm) { bestKm = km; best = o; }
    }
    return { level, text: {
      cs: `Nemá pozemní hranici. Nejbližší stát (podle hlavních měst): ${best!.name.cs}`,
      en: `No land border. Nearest country (by capitals): ${best!.name.en}`,
    }, highlight: [best!.code] };
  }
  // level 3 – hospodářské vodítko jen z ověřených dat v countries.json
  const fact = c.facts.find((f) => f.kind === 'rank') || c.facts.find((f) => f.kind === 'export') || c.facts.find((f) => f.kind === 'info');
  if (fact) return { level, text: { cs: `${fact.cs} (${fact.src}, ${fact.year})`, en: `${fact.en} (${srcLabel(fact.src, 'en')}, ${fact.year})` } };
  const sizes = new Map<string, number>();
  for (const x of atlas.data.countries) for (const g of x.groups) sizes.set(g, (sizes.get(g) || 0) + 1);
  const rare = c.groups.slice().sort((a, b) => sizes.get(a)! - sizes.get(b)!)[0];
  if (rare) {
    const g = meta.groups[rare];
    return { level, text: { cs: `Člen: ${g.cs} (${g.src}, ${g.year})`, en: `Member of: ${g.en} (${srcLabel(g.src, 'en')}, ${g.year})` } };
  }
  return { level, unavailable: true, text: { cs: 'Hospodářské vodítko k doplnění', en: 'Economic clue not yet available' } };
}

// ---------- text matching (režim Pojmenuj) ----------
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[ʻ’'`.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
export function namesOf(c: Country): string[] {
  return [c.name.cs, c.name.en, ...c.aliases.cs, ...c.aliases.en];
}
/** Vrátí kód země, jejíž název nebo alias (CZ i EN) přesně odpovídá vstupu – bez ohledu na diakritiku a velikost písmen. */
export function matchName(atlas: Atlas, input: string): string | null {
  const q = normalize(input);
  if (!q) return null;
  for (const c of atlas.data.countries) if (namesOf(c).some((n) => normalize(n) === q)) return c.code;
  return null;
}
export function suggest(atlas: Atlas, input: string, lang: Lang, pool: string[], limit = 6): { code: string; label: string }[] {
  const q = normalize(input);
  if (!q) return [];
  const out: { code: string; label: string; rank: number }[] = [];
  for (const code of pool) {
    const c = atlas.get(code);
    let rank = Infinity, label = c.name[lang];
    for (const n of [c.name[lang], ...c.aliases[lang], c.name[lang === 'cs' ? 'en' : 'cs']]) {
      const nn = normalize(n);
      const r = nn.startsWith(q) ? 0 : nn.split(' ').some((w) => w.startsWith(q)) ? 1 : nn.includes(q) ? 2 : Infinity;
      if (r < rank) { rank = r; label = n === c.name[lang] ? n : `${c.name[lang]} (${n})`; }
    }
    if (rank < Infinity) out.push({ code, label, rank });
  }
  return out.sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label, lang)).slice(0, limit);
}

// ---------- dates (Europe/Prague) ----------
function pragueParts(now: Date) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}
export function pragueDate(now = new Date()): string {
  const p = pragueParts(now);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}
export function msToPragueMidnight(now = new Date()): number {
  const p = pragueParts(now);
  return (24 * 3600 - (p.h * 3600 + p.min * 60 + p.s)) * 1000 - now.getMilliseconds();
}
export function addDays(date: string, n: number): string {
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
/** Pondělí týdne, do kterého datum patří. */
export function weekStart(date: string): string {
  const dow = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}

// ---------- daily challenge ----------
/** Kolik předchozích dnů denní výzvy Worker načte, aby se země neopakovaly. */
export const DAILY_HISTORY_DAYS = 30;
/** Složení denní výzvy podle obtížnosti: ★, ★★, ★★★ (součet = ROUNDS). */
export const DAILY_STARS = [2, 3, 2] as const;
/** Nejvýš tolik zemí z jednoho kontinentu v jedné výzvě (když to sada dovolí). */
export const DAILY_MAX_PER_CONTINENT = 2;

/**
 * Země denní výzvy: stejné pro všechny (seed = tajemství + datum + sada), každý den jiné a promíchané.
 * - `recent` = kódy výzev předchozích dnů od nejnovějšího (recent[0] = včera). Země z posledních dnů se vynechají;
 *   okno je u každé skupiny zhruba polovina jejího cyklu, aby se nedalo dopočítat, co „přijde na řadu“.
 * - Obtížnost 2× ★, 3× ★★, 2× ★★★, pokud má sada v každé skupině dost zemí (závislá území ne – skoro všechna jsou ★★★).
 * - Nejvýš DAILY_MAX_PER_CONTINENT zemí z jednoho kontinentu; pořadí je náhodné.
 * Když omezení nejde splnit, postupně se uvolní (kontinent → nedávné dny), takže výsledek je vždy ROUNDS různých zemí.
 */
export function pickDaily(atlas: Atlas, set: SetKey, date: string, secret: string, recent: string[][] = []): string[] {
  const rnd = mulberry32(hash32(`${secret}|${date}|${set}|daily`));
  const pool = pickN(atlas.pool(set), Infinity, rnd); // náhodné pořadí = rozhodnutí při shodě
  const age = new Map<string, number>(); // před kolika dny byla země ve výzvě naposledy (1 = včera)
  recent.forEach((day, i) => day.forEach((c) => { if (!age.has(c)) age.set(c, i + 1); }));
  const ageOf = (c: string) => age.get(c) ?? Infinity;

  const byStars = [1, 2, 3].map((st) => pool.filter((c) => difficulty(atlas, c) === st));
  const balanced = byStars.every((g, i) => g.length >= DAILY_STARS[i] * 10);
  const groups = balanced ? byStars.map((codes, i) => ({ codes, quota: DAILY_STARS[i] as number })) : [{ codes: pool, quota: ROUNDS }];
  groups.sort((x, y) => x.codes.length / x.quota - y.codes.length / y.quota); // nejvzácnější skupina vybírá první

  const picked: string[] = [];
  const perCont = new Map<string, number>();
  const contOk = (c: string) => (perCont.get(atlas.get(c).continent) ?? 0) < DAILY_MAX_PER_CONTINENT;
  for (const g of groups) {
    const gap = Math.min(recent.length, Math.floor(g.codes.length / g.quota / 2)); // „čerstvá“ = ne v posledních `gap` dnech
    const fresh = (c: string) => ageOf(c) > gap;
    const oldestFirst = g.codes.slice().sort((x, y) => ageOf(y) - ageOf(x)); // stabilní řazení: při shodě rozhoduje náhoda
    const passes: [string[], (c: string) => boolean][] = [
      [g.codes, (c) => fresh(c) && contOk(c)],
      [g.codes, fresh],
      [oldestFirst, () => true],
    ];
    let need = g.quota;
    for (const [list, ok] of passes) {
      for (const c of list) {
        if (!need) break;
        if (picked.includes(c) || !ok(c)) continue;
        picked.push(c);
        perCont.set(atlas.get(c).continent, (perCont.get(atlas.get(c).continent) ?? 0) + 1);
        need--;
      }
    }
  }
  return pickN(picked, ROUNDS, rnd);
}

/** Hra pro třídu: země ze zvolených kontinentů (prázdný výběr = celý svět). Vrací i to, kolik jich bylo k dispozici. */
export function pickClass(atlas: Atlas, set: SetKey, continents: string[], count: number, rnd: () => number): { codes: string[]; available: number } {
  const pool = atlas.pool(set).filter((c) => !continents.length || continents.includes(atlas.get(c).continent));
  return { codes: pickN(pool, Math.min(count, pool.length), rnd), available: pool.length };
}

// ---------- share ----------
export interface RoundSummary { outcome: 'hit' | 'miss' | 'gaveup' | 'timeout'; attempt: number; hints: number; points: number }
export function shareText(rounds: RoundSummary[], total: number, date: string, setLabel: string, url: string, lang: Lang): string {
  const grid = rounds.map((r) => (r.outcome === 'hit' ? (r.attempt === 1 ? '🟩' : '🟨') : r.outcome === 'timeout' ? '⏱️' : '🟥') + '💡'.repeat(r.hints)).join('');
  const d = lang === 'cs' ? date.split('-').reverse().map((x) => String(+x)).join('. ') : date;
  return `Mappka ${d} · ${setLabel}\n${grid}\n${fmtNumber(total, lang)} ${lang === 'cs' ? 'b.' : 'pts'}\n${url}`;
}

// ---------- nicknames ----------
// Filtr nevhodných přezdívek (CZ + EN). Hra se promítá na přednášce, proto spíše přísnější.
// substring: jednoznačné výrazy; word: krátká slova, která se kontrolují jen jako celé slovo (Picasso, Kyselý… projdou)
const BAD_SUB = [
  'kurv', 'kurev', 'kokot', 'curak', 'zmrd', 'mrdat', 'mrdk', 'jebat', 'jeban', 'jebn', 'vyjeb', 'sukat', 'buzerant', 'cikan', 'negr',
  'kunda', 'pizda', 'picus', 'sracka', 'zasran', 'posran', 'hovno', 'prdel', 'debil', 'kreten', 'onanov', 'chcip',
  'fuck', 'shit', 'cunt', 'bitch', 'nigg', 'faggot', 'whore', 'slut', 'rapist', 'nazi', 'hitler', 'retard', 'porn', 'asshole',
  'wank', 'twat', 'dildo', 'jizz', 'pussy', 'penis', 'vagina',
];
const BAD_WORD = ['pica', 'pico', 'pice', 'srac', 'hajzl', 'devka', 'buzna', 'teplous', 'idiot', 'cum', 'fag', 'dick', 'cock', 'tits', 'boob',
  'kys', 'heil', 'sieg', 'kkk', 'anal', 'anus', 'sex', 'rape', 'suka', '88', '1488'];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
const deaccent = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function nicknameProblem(nick: string): null | 'length' | 'chars' | 'bad' {
  const n = nick.trim();
  if (n.length < 2 || n.length > 20) return 'length';
  if (!/^[\p{L}\p{N} ._\-]+$/u.test(n)) return 'chars';
  const plain = deaccent(n);
  if (plain.split(/[^a-z0-9]+/).some((w) => BAD_WORD.includes(w))) return 'bad';
  const leet = plain.replace(/[0134578@$!]/g, (ch) => LEET[ch] ?? ch);
  const words = leet.split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => BAD_WORD.includes(w))) return 'bad';
  const flat = words.join('');
  const squeezed = flat.replace(/(.)\1+/g, '$1');
  if (BAD_SUB.some((w) => flat.includes(w) || squeezed.includes(w))) return 'bad';
  if (BAD_WORD.some((w) => w.length >= 4 && (flat === w || squeezed === w))) return 'bad';
  return null;
}
