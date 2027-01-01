// Česká edice: bonusová páteční hra (jen česky). Logika sdílená serverem a testy.
// Data témat (s odpověďmi) jsou v data/czech-edition.json a čte je jen server.
import { hash32, mulberry32, pragueDate, fmtNumber } from './game.ts';

export type CzechKind = 'region' | 'city' | 'country';
export interface CzechItem { id: string; name: string; note?: string; lat?: number; lon?: number }
export interface CzechSource { name: string; url: string; year: number | null }
export interface CzechTheme { title: string; intro: string; kind: CzechKind; view: 'cz' | 'europe'; source: CzechSource; items: CzechItem[] }
export interface CzechData { themes: Record<string, CzechTheme>; schedule: Record<string, string> }

/** Počet otázek, body za otázku a bodování měst podle vzdálenosti (plný počet do FULL_KM, nula od ZERO_KM). */
export const CZECH_QUESTIONS = 5;
export const CZECH_MAX = 1000;
export const CITY_FULL_KM = 5;
export const CITY_ZERO_KM = 150;

/** Pátek podle kalendářního data (YYYY-MM-DD, tedy už pražského). */
export function isFriday(date: string): boolean {
  return new Date(`${date}T12:00:00Z`).getUTCDay() === 5;
}
/** Dnešní datum pro Českou edici: pražský den (pátek 0:00–24:00 v Praze). */
export function czechDate(now = new Date()): string {
  return pragueDate(now);
}
/** Téma dne, nebo null: jen v pátek, jen když je v rozpisu a téma existuje a má dost položek. */
export function czechThemeFor(data: CzechData, date: string): { id: string; theme: CzechTheme } | null {
  if (!isFriday(date)) return null;
  const id = data.schedule[date];
  const theme = id ? data.themes[id] : undefined;
  if (!theme || theme.items.length < CZECH_QUESTIONS) return null;
  return { id, theme };
}
/** Zamíchané položky tématu (deterministicky podle seedu). */
function shuffled(theme: CzechTheme, seed: string): CzechItem[] {
  const rnd = mulberry32(hash32(seed));
  const a = theme.items.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** 5 otázek dne – stejné pro všechny (seed = datum + téma). */
export function czechQuestions(theme: CzechTheme, themeId: string, date: string): CzechItem[] {
  return shuffled(theme, `czech|${date}|${themeId}`).slice(0, CZECH_QUESTIONS);
}
/** Hra třídy: učitel volí téma a počet otázek; víc otázek, než má téma položek, nejde. Seed = id hry třídy. */
export function czechClassQuestions(theme: CzechTheme, seed: string, count: number): CzechItem[] {
  return shuffled(theme, `class-czech|${seed}`).slice(0, Math.max(1, Math.min(count, theme.items.length)));
}

/** Vzdálenost dvou bodů na Zemi (km, haversine). */
export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function cityPoints(km: number): number {
  if (km <= CITY_FULL_KM) return CZECH_MAX;
  if (km >= CITY_ZERO_KM) return 0;
  return Math.round(CZECH_MAX * (1 - (km - CITY_FULL_KM) / (CITY_ZERO_KM - CITY_FULL_KM)));
}

export interface CzechAnswer { points: number; correct?: boolean; km?: number }
/** Sdílený výsledek: 🟩 aspoň 800 b. (trefa), 🟨 aspoň 400 b., 🟥 méně. */
export function czechShareText(answers: CzechAnswer[], total: number, date: string, title: string, url: string): string {
  const grid = answers.map((a) => (a.points >= 800 ? '🟩' : a.points >= 400 ? '🟨' : '🟥')).join('');
  const d = date.split('-').reverse().map((x) => String(+x)).join('. ');
  return `Mappka · Česká edice ${d} · ${title}\n${grid}\n${fmtNumber(total, 'cs')} / ${fmtNumber(CZECH_QUESTIONS * CZECH_MAX, 'cs')} b.\n${url}`;
}
