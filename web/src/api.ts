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

export interface RoundOutcome { attempts: string[]; hints: number; outcome: 'hit' | 'miss' | 'gaveup'; ms: number; base: number; bonus: number; cost: number; points: number; answer: string; stars?: number; combo?: number; near?: number }
export interface DailyState {
  alreadyPlayed?: boolean;
  resultId: string; date: string; set: SetKey; status: 'playing' | 'done'; round: number; score: number; league: string | null;
  game: number; maxGames: number; gamesLeft: number;
  rounds: (RoundOutcome | { attempts: string[]; hints: number })[];
  prompt: Bi | null; hints: Hint[]; elapsedMs: number | null; lecture?: boolean;
}
export interface Me { id: string; nickname: string; streak: number; bestStreak: number; today: Record<string, { status: string; score: number; best: number | null; games: number; maxGames: number }>; date: string; msToReset: number }
export interface BoardRow { rank: number; nickname: string; score: number; games?: number; progress?: number; done?: boolean; me?: boolean }
export interface LeagueInfo {
  code: string; name: string; set: SetKey; members: number; isOwner: boolean; isMember: boolean;
  lecture: { active: boolean; hints: Record<string, number> }; board: 'today' | 'total'; rows: BoardRow[];
}

export const api = {
  createPlayer: (nickname: string) => call<Player>('POST', '/api/players', { nickname }),
  me: () => call<Me>('GET', '/api/me'),
  rename: (nickname: string) => call<{ nickname: string }>('PATCH', '/api/me', { nickname }),
  start: (set: SetKey, league?: string | null, again = false) => call<DailyState>('POST', '/api/daily/start', { set, league: league || undefined, again }),
  guess: (resultId: string, round: number, code: string) =>
    call<{ correct: boolean; attemptsLeft?: number; distanceKm?: number; round?: RoundOutcome; score?: number; done?: boolean }>('POST', '/api/daily/guess', { resultId, round, code }),
  hint: (resultId: string, round: number, level: number) => call<{ hint: Hint }>('POST', '/api/daily/hint', { resultId, round, level }),
  giveUp: (resultId: string, round: number) => call<{ round: RoundOutcome; score: number; done: boolean }>('POST', '/api/daily/giveup', { resultId, round }),
  next: (resultId: string) => call<DailyState>('POST', '/api/daily/next', { resultId }),
  leaderboard: (set: SetKey, period: string) => call<{ top: BoardRow[]; me: { rank: number; score: number } | null }>('GET', `/api/leaderboard?set=${set}&period=${period}`),
  createLeague: (name: string, set: SetKey) => call<{ code: string; name: string; set: SetKey }>('POST', '/api/leagues', { name, set }),
  joinLeague: (code: string) => call<{ code: string; name: string; set: SetKey }>('POST', '/api/leagues/join', { code }),
  leaveLeague: (code: string) => call<{ ok: true }>('POST', `/api/leagues/${code}/leave`, {}),
  myLeagues: () => call<{ leagues: { code: string; name: string; set: SetKey; owner: number; lecture: number; members: number }[] }>('GET', '/api/leagues'),
  league: (code: string, board: 'today' | 'total' = 'today') => call<LeagueInfo>('GET', `/api/leagues/${code}?board=${board}`),
  lectureState: (code: string) => call<{ active: boolean; hints: Record<string, number> }>('GET', `/api/leagues/${code}/lecture`),
  lecture: (code: string, body: { active?: boolean; round?: number; level?: number }) =>
    call<{ active: boolean; hints: Record<string, number> }>('POST', `/api/leagues/${code}/lecture`, body),
};

/** Aktivní liga (naposledy připojená / otevřená) – denní výzva se v ní hraje, pokud sedí sada. */
export const activeLeague = {
  get: (): { code: string; set: SetKey } | null => { try { return JSON.parse(localStorage.getItem('atlas.league') || 'null'); } catch { return null; } },
  set: (v: { code: string; set: SetKey } | null) => (v ? localStorage.setItem('atlas.league', JSON.stringify(v)) : localStorage.removeItem('atlas.league')),
};
