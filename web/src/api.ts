// Klient API + anonymní identita v localStorage
import type { Hint, SetKey, Bi } from '../../shared/game';

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || '';
const KEY = 'atlas.player';

export interface Player { id: string; token: string; nickname: string }
export function loadPlayer(): Player | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
export function savePlayer(p: Player | null) {
  if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, public data: any = {}) { super(code); }
}
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const p = loadPlayer();
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(p ? { Authorization: `Bearer ${p.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'offline');
  }
  let data: any = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new ApiError(res.status, data.error || 'http_' + res.status, data);
  return data as T;
}

export type GameKind = 'daily' | 'class';
export interface RoundOutcome { attempts: string[]; hints: number; outcome: 'hit' | 'miss' | 'gaveup' | 'timeout'; ms: number; base: number; bonus: number; cost: number; points: number; answer: string; stars?: number; combo?: number; near?: number; starBonus?: number }
export interface DailyState {
  alreadyPlayed?: boolean;
  resultId: string; date: string; kind: GameKind; set: SetKey; status: 'playing' | 'done'; round: number; score: number; classCode: string | null;
  total: number; limitMs: number | null;
  rounds: (RoundOutcome | { attempts: string[]; hints: number })[];
  prompt: Bi | null; stars: number; hints: Hint[]; elapsedMs: number | null; attemptElapsedMs?: number | null; lecture?: boolean;
  /** „Vtipné komentáře“: v denní výzvě vždy, ve hře třídy podle učitele */
  humor?: boolean;
}
export interface TodaySet { daily: { status: string; score: number } | null }
export interface Me { id: string; nickname: string; streak: number; bestStreak: number; today: Record<string, TodaySet>; date: string; msToReset: number }
/** Řádek žebříčku. Ve třídě může učitel přezdívku skrýt: nickname je pak null a anon = pořadové číslo žáka („Žák N“). */
export interface BoardRow { rank: number; nickname: string | null; anon?: number | null; score: number; games?: number; progress?: number; total?: number; done?: boolean; me?: boolean }
export interface ClassSession { id: string; set: SetKey; total: number; requested: number; available: number; limitMs: number | null; continents: string[]; date: string; mode: 'world' | 'czech'; theme: { id: string; title: string; kind: CzechKind } | null }
export interface ClassMember { id: number; no: number; nickname: string; hidden: boolean; removed: boolean; online: boolean }
export interface ClassState {
  code: string; name: string; status: 'idle' | 'live' | 'ended'; isOwner: boolean; humor: boolean;
  member: { removed: boolean; hidden: boolean } | null;
  session: ClassSession | null; hints: Record<string, number>;
  board: 'session' | 'total'; rows: BoardRow[];
  /** jen pro učitele */
  members?: ClassMember[];
  /** jen pro učitele a jen po skončení hry */
  hardest?: { code: string; plays: number; hitRate: number; firstRate: number }[];
  /** totéž pro českou hru třídy: otázky s nejnižším průměrem bodů */
  hardestCz?: { name: string; plays: number; avgPoints: number }[];
}
export interface MyClass { code: string; name: string; status: string; createdAt: number; members: number; games: number }
/** Výsledek tipu / nápovědy / vzdání: kolo může skončit i vypršením času (timeout). */
export interface MoveResult { correct?: boolean; timeout?: boolean; attemptsLeft?: number; distanceKm?: number; remainingMs?: number | null; round?: RoundOutcome; score?: number; done?: boolean; hint?: Hint }

/** Česká edice (bonus v pátek, jen česky) */
export type CzechKind = 'region' | 'city' | 'country';
export interface CzechThemeInfo { id: string; title: string; intro: string; kind: CzechKind; view: 'cz' | 'europe'; source: { name: string; url: string; year: number | null }; total: number; max: number }
export interface CzechAnswerView {
  prompt: string; points: number; correct?: boolean; km?: number; pick?: string; lat?: number; lon?: number;
  answer: { id: string | null; name: string; note: string | null; lat?: number; lon?: number };
}
export interface CzechState { date: string; theme: CzechThemeInfo; score: number; done: boolean; classCode?: string | null; round: number | null; prompt: { name: string } | null; answers: CzechAnswerView[] }
export interface CzechToday { date: string; theme: CzechThemeInfo | null; result?: { score: number; done: boolean; answered: number } | null }

export const api = {
  czechToday: () => call<CzechToday>('GET', '/api/czech/today'),
  czechStart: () => call<CzechState>('POST', '/api/czech/start', {}),
  czechAnswer: (round: number, a: { code: string } | { lat: number; lon: number }) => call<CzechState>('POST', '/api/czech/answer', { round, ...a }),
  czechThemes: () => call<{ themes: { id: string; title: string; kind: CzechKind; items: number }[] }>('GET', '/api/czech/themes'),
  classCzechStart: (code: string) => call<CzechState>('POST', `/api/classes/${code}/czech/start`, {}),
  classCzechAnswer: (code: string, round: number, a: { code: string } | { lat: number; lon: number }) => call<CzechState>('POST', `/api/classes/${code}/czech/answer`, { round, ...a }),
  createPlayer: (nickname: string) => call<Player>('POST', '/api/players', { nickname }),
  me: () => call<Me>('GET', '/api/me'),
  rename: (nickname: string) => call<{ nickname: string }>('PATCH', '/api/me', { nickname }),
  start: (kind: GameKind, set: SetKey, classCode?: string | null) => call<DailyState>('POST', '/api/daily/start', { kind, set, classCode: classCode || undefined }),
  guess: (resultId: string, round: number, code: string) => call<MoveResult>('POST', '/api/daily/guess', { resultId, round, code }),
  hint: (resultId: string, round: number, level: number) => call<MoveResult>('POST', '/api/daily/hint', { resultId, round, level }),
  giveUp: (resultId: string, round: number) => call<MoveResult>('POST', '/api/daily/giveup', { resultId, round }),
  timeout: (resultId: string, round: number) => call<MoveResult>('POST', '/api/daily/timeout', { resultId, round }),
  next: (resultId: string) => call<DailyState>('POST', '/api/daily/next', { resultId }),
  leaderboard: (set: SetKey, period: string) => call<{ top: BoardRow[]; me: { rank: number; score: number } | null }>('GET', `/api/leaderboard?set=${set}&period=${period}`),
  community: (set: SetKey) => call<Community>('GET', `/api/community?set=${set}`),
  // režim Pro učitele
  createClass: (name: string) => call<{ code: string; name: string }>('POST', '/api/classes', { name }),
  myClasses: () => call<{ classes: MyClass[] }>('GET', '/api/classes'),
  joinClass: (code: string) => call<{ code: string; name: string }>('POST', '/api/classes/join', { code }),
  classState: (code: string, opts: { board?: 'session' | 'total'; lite?: boolean } = {}) =>
    call<ClassState>('GET', `/api/classes/${code}?board=${opts.board || 'session'}${opts.lite ? '&lite=1' : ''}`),
  startClass: (code: string, body: { mode?: 'world' | 'czech'; theme?: string; continents?: string[]; count: number; limitMs?: number }) => call<{ ok: true; session: string }>('POST', `/api/classes/${code}/start`, body),
  classHint: (code: string, round: number, level: number) => call<{ hints: Record<string, number> }>('POST', `/api/classes/${code}/hint`, { round, level }),
  endClass: (code: string) => call<{ ok: true }>('POST', `/api/classes/${code}/end`, {}),
  classSettings: (code: string, humor: boolean) => call<{ humor: boolean }>('POST', `/api/classes/${code}/settings`, { humor }),
  classMember: (code: string, id: number, action: 'remove' | 'restore' | 'hide' | 'show') => call<{ ok: true }>('POST', `/api/classes/${code}/member`, { id, action }),
  deleteClass: (code: string) => call<{ ok: true }>('POST', `/api/classes/${code}/delete`, {}),
};

/** Naposledy otevřená třída žáka (po připojení přes QR se na ni vrátíme). Stará uložená liga se při načtení smaže. */
export const activeClass = {
  get: (): string | null => localStorage.getItem('atlas.class'),
  set: (code: string | null) => (code ? localStorage.setItem('atlas.class', code) : localStorage.removeItem('atlas.class')),
};
localStorage.removeItem('atlas.league');

export interface CommunityCountry { code: string; plays: number; hitRate: number; firstRate: number; avgMs: number | null }
export interface Community {
  set: SetKey; from: string; to: string; players: number; games: number; rounds: number; minPlays: number;
  countries: CommunityCountry[];
  confusions: { target: string; guess: string; n: number; share: number }[];
}
