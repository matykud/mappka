// Vtipné komentáře: pásma vzdálenosti (jediné místo s hranicemi), výběr reakce bez opakování a vtipy o zemích.
// Texty jsou v shared/texts/humor.<jazyk>.ts. Reakce nikdy nedostane hledanou zemi, takže z ní nic neprozradí.
import { REACTIONS_CS, GUESSED_CS, COUNTRY_QUIPS_CS } from './texts/humor.cs.ts';
import { REACTIONS_EN, GUESSED_EN } from './texts/humor.en.ts';

export type Band = 'neighbor' | 'b500' | 'b1500' | 'b4000' | 'b8000' | 'far';

/**
 * Pásma podle vzdálenosti tipu od hledané země (km, nejkratší vzdálenost hranic).
 * Pod NEIGHBOR_KM = soused (stejná mez jako hláška „sousedí s hledanou zemí“). Horní mez pásma patří do něj (500 km = „do 500“).
 */
export const NEIGHBOR_KM = 10;
export const DIST_BANDS: readonly { band: Band; maxKm: number }[] = [
  { band: 'neighbor', maxKm: NEIGHBOR_KM - 1e-9 },
  { band: 'b500', maxKm: 500 },
  { band: 'b1500', maxKm: 1500 },
  { band: 'b4000', maxKm: 4000 },
  { band: 'b8000', maxKm: 8000 },
  { band: 'far', maxKm: Infinity },
];
/** Od jaké vzdálenosti smí reakce mířit na tipnutou zemi (blízko by vtip o tipu mohl napovídat směr). */
export const GUESSED_MIN_KM = 1500;

export function bandOf(km: number): Band {
  for (const b of DIST_BANDS) if (km <= b.maxKm) return b.band;
  return 'far';
}

const REACTIONS = { cs: REACTIONS_CS, en: REACTIONS_EN } as const;
const GUESSED = { cs: GUESSED_CS, en: GUESSED_EN } as const;
export type HumorLang = keyof typeof REACTIONS;

/** Kam se ukládá, které hlášky už padly (v prohlížeči localStorage, v testech paměť). */
export interface HumorStore { get(key: string): string | null; set(key: string, value: string): void }

function shuffle(n: number, rnd: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * Jedna hláška pod vzdáleností po chybném tipu. Stejná hláška se nezopakuje, dokud nepadnou všechny ostatní z pásma
 * (ani přes hranici kola: po vyčerpání se balíček zamíchá tak, aby nezačal tou poslední).
 * Hledaná země sem schválně nevstupuje; jen tipnutá země a vzdálenost, kterou hráč stejně vidí.
 */
export function pickReaction(lang: HumorLang, km: number, guessed: string, store: HumorStore, rnd: () => number = Math.random): string {
  const g = GUESSED[lang][guessed];
  if (g && km >= GUESSED_MIN_KM) {
    const key = `atlas.humor.${lang}.guessed`;
    const used = new Set((store.get(key) || '').split(',').filter(Boolean));
    if (!used.has(guessed)) { used.add(guessed); store.set(key, [...used].join(',')); return g; }
  }
  const band = bandOf(km);
  const list = REACTIONS[lang][band];
  const key = `atlas.humor.${lang}.${band}`;
  let st: { q: number[]; last: number } = { q: [], last: -1 };
  try { st = { ...st, ...JSON.parse(store.get(key) || '{}') }; } catch { /* poškozený záznam = začni znovu */ }
  st.q = st.q.filter((i) => Number.isInteger(i) && i >= 0 && i < list.length);
  if (!st.q.length) {
    st.q = shuffle(list.length, rnd);
    if (st.q[0] === st.last && st.q.length > 1) st.q.push(st.q.shift()!);
  }
  const i = st.q.shift()!;
  store.set(key, JSON.stringify({ q: st.q, last: i }));
  return list[i];
}

/** Vtipy o zemi (jen česky). Prázdné pole = země zůstává jen s věcnými texty. */
export function countryQuips(code: string): readonly string[] {
  return COUNTRY_QUIPS_CS[code] ?? [];
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Vtip pro 3. nápovědu: pevně podle seedu kola, aby po obnovení stránky zůstal stejný. */
export function hintQuip(code: string, seed: string): string | null {
  const q = countryQuips(code);
  return q.length ? q[hashStr(`${seed}:quip:${code}`) % q.length] : null;
}

/** Vtip na kartu po kole: jiný, než jaký hráč viděl v nápovědě; když jiný není, žádný. */
export function cardQuip(code: string, seen: readonly string[], seed: string): string | null {
  const q = countryQuips(code).filter((x) => !seen.includes(x));
  return q.length ? q[hashStr(`${seed}:card:${code}`) % q.length] : null;
}
