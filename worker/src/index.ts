// Atlas API – Cloudflare Worker + D1
// Server drží odpovědi denní výzvy, měří čas, počítá a ověřuje skóre a vrací obsah nápověd.
import rawData from '../../data/countries.json';
import loTopo from '../../web/public/world.lo.topo.json';
import { BorderIndex, type TopoLike } from '../../shared/geo';
import {
  Atlas, buildHint, roundScore, streakOf, difficulty, pickDaily, DAILY_GAMES, pragueDate, addDays, weekStart, msToPragueMidnight, nicknameProblem,
  ROUNDS, MAX_ATTEMPTS, type Data, type SetKey, type Hint,
} from '../../shared/game';

export interface Env {
  DB: D1Database;
  DAILY_SECRET?: string;
  ALLOWED_ORIGINS?: string; // čárkou oddělené originy; prázdné = '*'
  RATE_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

const atlas = new Atlas(rawData as unknown as Data);
const SETS: SetKey[] = ['world', 'territories', 'mix'];

// ---------- helpers ----------
class HttpError extends Error {
  constructor(public status: number, public code: string, public extra: Record<string, unknown> = {}) { super(code); }
}
const now = () => Date.now();
function cors(env: Env, req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const allow = !allowed.length ? '*' : allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function body<T = any>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { throw new HttpError(400, 'bad_json'); }
}
async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomHex(bytes: number) {
  const a = new Uint8Array(bytes); crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const asSet = (s: unknown): SetKey => {
  if (typeof s === 'string' && (SETS as string[]).includes(s)) return s as SetKey;
  throw new HttpError(400, 'bad_set');
};

// ---------- rate limiting ----------
// Primárně Cloudflare Rate Limiting binding (je-li nastaven), jinak best-effort paměťový limit v rámci isolate.
const buckets = new Map<string, { n: number; reset: number }>();
async function rateLimit(env: Env, key: string, limit: number, windowMs = 60_000) {
  if (env.RATE_LIMITER) {
    const { success } = await env.RATE_LIMITER.limit({ key });
    if (!success) throw new HttpError(429, 'rate_limited');
    return;
  }
  const t = now();
  const b = buckets.get(key);
  if (!b || b.reset < t) { buckets.set(key, { n: 1, reset: t + windowMs }); return; }
  if (++b.n > limit) throw new HttpError(429, 'rate_limited');
  if (buckets.size > 20000) for (const [k, v] of buckets) if (v.reset < t) buckets.delete(k);
}

// ---------- auth ----------
interface Player { id: string; nickname: string; streak: number; best_streak: number; last_daily: string | null }
async function auth(env: Env, req: Request, required: true): Promise<Player>;
async function auth(env: Env, req: Request, required: false): Promise<Player | null>;
async function auth(env: Env, req: Request, required: boolean): Promise<Player | null> {
  const h = req.headers.get('Authorization') || '';
  const m = /^Bearer ([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(h);
  if (!m) { if (required) throw new HttpError(401, 'unauthorized'); return null; }
  const row = await env.DB.prepare('SELECT id, nickname, streak, best_streak, last_daily, token_hash FROM players WHERE id = ?').bind(m[1]).first<Player & { token_hash: string }>();
  if (!row || row.token_hash !== (await sha256(m[2]))) { if (required) throw new HttpError(401, 'unauthorized'); return null; }
  return row;
}
function effectiveStreak(p: Player, today: string) {
  return p.last_daily === today || p.last_daily === addDays(today, -1) ? p.streak : 0;
}

// vzdálenost hranic tipnuté a hledané země (hrubá mapa stačí, body se cachují)
let borders: BorderIndex | null = null;
function distanceKm(a: string, b: string): number {
  borders ||= new BorderIndex(loTopo as unknown as TopoLike);
  return Math.round(borders.distanceKm(a, b, (c) => { const x = atlas.get(c).capital; return [x.lon, x.lat]; }));
}

// ---------- daily challenge ----------
async function getChallenge(env: Env, date: string, set: SetKey, game: number): Promise<string[]> {
  const row = await env.DB.prepare('SELECT codes FROM daily_challenges WHERE date = ? AND set_key = ? AND game = ?').bind(date, set, game).first<{ codes: string }>();
  if (row) return JSON.parse(row.codes);
  // Bez tajného seedu by šly denní země dopočítat z veřejného kódu → raději odmítnout.
  if (!env.DAILY_SECRET || env.DAILY_SECRET.length < 16) throw new HttpError(500, 'daily_secret_missing');
  const codes = pickDaily(atlas, set, date, env.DAILY_SECRET, game);
  await env.DB.prepare('INSERT OR IGNORE INTO daily_challenges (date, set_key, game, codes, created_at) VALUES (?, ?, ?, ?, ?)').bind(date, set, game, JSON.stringify(codes), now()).run();
  const again = await env.DB.prepare('SELECT codes FROM daily_challenges WHERE date = ? AND set_key = ? AND game = ?').bind(date, set, game).first<{ codes: string }>();
  return JSON.parse(again!.codes);
}

interface RoundState { attempts: string[]; hints: number; outcome?: 'hit' | 'miss' | 'gaveup'; ms?: number; base?: number; bonus?: number; cost?: number; points?: number; stars?: number; combo?: number; near?: number }
interface ResultRow {
  id: string; player_id: string; date: string; set_key: SetKey; league_code: string | null; status: 'playing' | 'done';
  round: number; round_started_at: number; rounds: string; score: number; version: number; game: number;
}
const hintSeed = (r: ResultRow, round: number) => `${r.date}|${r.set_key}|${r.game > 1 ? `g${r.game}|` : ''}${round}`;

function publicState(r: ResultRow, codes: string[]) {
  const rounds: RoundState[] = JSON.parse(r.rounds);
  const cur = rounds[r.round - 1] || { attempts: [], hints: 0 };
  const code = codes[r.round - 1];
  return {
    resultId: r.id,
    date: r.date,
    game: r.game,
    maxGames: DAILY_GAMES,
    gamesLeft: DAILY_GAMES - r.game,
    set: r.set_key,
    status: r.status,
    round: r.round,
    score: r.score,
    league: r.league_code,
    // dohraná kola včetně správné odpovědi; rozehrané kolo jen název k hledání
    rounds: rounds.map((x, i) => (x.outcome ? { ...x, answer: codes[i] } : { attempts: x.attempts, hints: x.hints })),
    prompt: { cs: atlas.get(code).name.cs, en: atlas.get(code).name.en },
    hints: [1, 2, 3].slice(0, cur.hints).map((l) => buildHint(atlas, code, l as 1 | 2 | 3, hintSeed(r, r.round))),
    elapsedMs: cur.outcome ? null : now() - r.round_started_at,
  };
}

async function loadResult(env: Env, player: Player, id: unknown): Promise<ResultRow> {
  if (typeof id !== 'string') throw new HttpError(400, 'bad_result');
  const r = await env.DB.prepare('SELECT * FROM results WHERE id = ? AND player_id = ?').bind(id, player.id).first<ResultRow>();
  if (!r) throw new HttpError(404, 'not_found');
  return r;
}
async function saveResult(env: Env, r: ResultRow, patch: Partial<ResultRow> & { finished_at?: number }) {
  const sets = Object.keys(patch).map((k) => `${k} = ?`).join(', ');
  const res = await env.DB.prepare(`UPDATE results SET ${sets}, version = version + 1 WHERE id = ? AND version = ?`)
    .bind(...Object.values(patch), r.id, r.version).run();
  if (!res.meta.changes) throw new HttpError(409, 'conflict');
}
function openRound(r: ResultRow, round: unknown): { rounds: RoundState[]; cur: RoundState } {
  if (r.status !== 'playing') throw new HttpError(409, 'finished');
  if (round !== r.round) throw new HttpError(409, 'wrong_round', { round: r.round });
  const rounds: RoundState[] = JSON.parse(r.rounds);
  rounds[r.round - 1] ||= { attempts: [], hints: 0 };
  const cur = rounds[r.round - 1];
  if (cur.outcome) throw new HttpError(409, 'round_over');
  return { rounds, cur };
}
async function finishRound(env: Env, r: ResultRow, player: Player, rounds: RoundState[], codes: string[]) {
  const score = rounds.reduce((s, x) => s + (x.points || 0), 0);
  const last = r.round === ROUNDS;
  await saveResult(env, r, {
    rounds: JSON.stringify(rounds), score,
    ...(last ? { status: 'done' as const, finished_at: now() } : {}),
  });
  if (last) {
    // série (streak): dny v řadě s dohranou denní výzvou (libovolná sada)
    const today = r.date;
    if (player.last_daily !== today) {
      const streak = player.last_daily === addDays(today, -1) ? player.streak + 1 : 1;
      await env.DB.prepare('UPDATE players SET streak = ?, best_streak = MAX(best_streak, ?), last_daily = ? WHERE id = ?')
        .bind(streak, streak, today, player.id).run();
    }
  }
  return { score, done: last, answer: codes[r.round - 1] };
}

async function lectureLock(env: Env, r: ResultRow): Promise<null | Record<string, number>> {
  if (!r.league_code) return null;
  const l = await env.DB.prepare('SELECT lecture_active, lecture_date, lecture_hints FROM leagues WHERE code = ?').bind(r.league_code).first<{ lecture_active: number; lecture_date: string; lecture_hints: string }>();
  if (!l || !l.lecture_active || l.lecture_date !== r.date) return null;
  return JSON.parse(l.lecture_hints);
}

// ---------- leagues ----------
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function leagueCode() {
  const a = new Uint8Array(6); crypto.getRandomValues(a);
  return [...a].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
const normCode = (c: unknown) => {
  const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{6}$/.test(s)) throw new HttpError(400, 'bad_code');
  return s;
};
interface League { code: string; name: string; set_key: SetKey; owner_id: string; created_date: string; lecture_active: number; lecture_date: string | null; lecture_hints: string }

async function leagueBoard(env: Env, l: League, kind: 'today' | 'total', today: string) {
  if (kind === 'today') {
    // u každého člena poslední (případně rozehraná) hra kvůli živému průběhu + nejlepší dohrané skóre dne
    const { results } = await env.DB.prepare(
      `SELECT p.nickname, p.id AS pid, r.score, r.status, r.rounds,
         (SELECT MAX(x.score) FROM results x WHERE x.player_id = r.player_id AND x.date = r.date AND x.set_key = r.set_key AND x.status = 'done') AS best
       FROM league_members m
       JOIN players p ON p.id = m.player_id
       JOIN results r ON r.player_id = m.player_id AND r.date = ? AND r.set_key = ?
         AND r.game = (SELECT MAX(y.game) FROM results y WHERE y.player_id = m.player_id AND y.date = ? AND y.set_key = ?)
       WHERE m.league_code = ? LIMIT 500`,
    ).bind(today, l.set_key, today, l.set_key, l.code).all<{ nickname: string; score: number; status: string; rounds: string; pid: string; best: number | null }>();
    return results
      .map((x) => ({ nickname: x.nickname, score: Math.max(x.best ?? 0, x.score), progress: (JSON.parse(x.rounds) as RoundState[]).filter((q) => q.outcome).length, done: x.status === 'done', pid: x.pid }))
      .sort((a, b) => b.score - a.score)
      .map((x, i) => ({ rank: i + 1, ...x }));
  }
  const { results } = await env.DB.prepare(
    `WITH best AS (SELECT player_id, date, MAX(score) AS score FROM results
       WHERE set_key = ? AND date >= ? AND status = 'done' GROUP BY player_id, date)
     SELECT p.nickname, SUM(b.score) AS score, COUNT(*) AS games, p.id AS pid FROM league_members m
     JOIN players p ON p.id = m.player_id
     JOIN best b ON b.player_id = m.player_id
     WHERE m.league_code = ? GROUP BY p.id ORDER BY score DESC LIMIT 500`,
  ).bind(l.set_key, l.created_date, l.code).all<{ nickname: string; score: number; games: number; pid: string }>();
  return results.map((x, i) => ({ rank: i + 1, nickname: x.nickname, score: x.score, games: x.games, pid: x.pid }));
}

// ---------- router ----------
type Handler = (req: Request, env: Env, params: string[], url: URL) => Promise<unknown>;
const routes: [string, RegExp, Handler][] = [];
const route = (method: string, pattern: string, h: Handler) => routes.push([method, new RegExp(`^${pattern}$`), h]);

route('GET', '/api/health', async () => ({ ok: true, date: pragueDate(), msToReset: msToPragueMidnight() }));

route('POST', '/api/players', async (req, env) => {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  await rateLimit(env, `new:${ip}`, 600, 600_000); // přednáškový sál sdílí jednu IP
  const { nickname } = await body<{ nickname: string }>(req);
  const nick = String(nickname || '').trim().replace(/\s+/g, ' ');
  const problem = nicknameProblem(nick);
  if (problem) throw new HttpError(400, `nickname_${problem}`);
  const id = crypto.randomUUID();
  const secret = randomHex(32);
  await env.DB.prepare('INSERT INTO players (id, token_hash, nickname, created_at) VALUES (?, ?, ?, ?)').bind(id, await sha256(secret), nick, now()).run();
  return { id, token: `${id}.${secret}`, nickname: nick };
});

route('GET', '/api/me', async (req, env) => {
  const p = await auth(env, req, true);
  const today = pragueDate();
  const { results } = await env.DB.prepare('SELECT set_key, status, score, game FROM results WHERE player_id = ? AND date = ? ORDER BY game').bind(p.id, today).all<{ set_key: string; status: string; score: number; game: number }>();
  // za sadu: stav poslední hry, nejlepší dohrané skóre, počet her (z max. DAILY_GAMES)
  const todayBySet: Record<string, { status: string; score: number; best: number | null; games: number; maxGames: number }> = {};
  for (const r of results) {
    const x = (todayBySet[r.set_key] ||= { status: r.status, score: 0, best: null, games: 0, maxGames: DAILY_GAMES });
    x.status = r.status; x.score = r.score; x.games = r.game;
    if (r.status === 'done') x.best = Math.max(x.best ?? 0, r.score);
  }
  return {
    id: p.id, nickname: p.nickname, streak: effectiveStreak(p, today), bestStreak: p.best_streak,
    today: todayBySet,
    date: today, msToReset: msToPragueMidnight(),
  };
});

route('PATCH', '/api/me', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const { nickname } = await body<{ nickname: string }>(req);
  const nick = String(nickname || '').trim().replace(/\s+/g, ' ');
  const problem = nicknameProblem(nick);
  if (problem) throw new HttpError(400, `nickname_${problem}`);
  await env.DB.prepare('UPDATE players SET nickname = ? WHERE id = ?').bind(nick, p.id).run();
  return { nickname: nick };
});

route('POST', '/api/daily/start', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  // again: po dohrané hře začít další (max. DAILY_GAMES her denně v každé sadě, každá má jiných 7 zemí)
  const b = await body<{ set: string; league?: string; again?: boolean }>(req);
  const set = asSet(b.set);
  const date = pragueDate();
  const latest = () => env.DB.prepare('SELECT * FROM results WHERE player_id = ? AND date = ? AND set_key = ? ORDER BY game DESC LIMIT 1').bind(p.id, date, set).first<ResultRow>();
  let r = await latest();
  if (r?.status === 'done' && (!b.again || r.game >= DAILY_GAMES)) {
    return { alreadyPlayed: true, ...publicState(r, await getChallenge(env, date, set, r.game)), prompt: null, hints: [] };
  }
  if (!r || r.status === 'done') {
    const game = (r?.game || 0) + 1;
    let league: string | null = null;
    if (b.league) {
      const code = normCode(b.league);
      const m = await env.DB.prepare('SELECT 1 FROM league_members m JOIN leagues l ON l.code = m.league_code WHERE m.league_code = ? AND m.player_id = ? AND l.set_key = ?').bind(code, p.id, set).first();
      if (m) league = code;
    }
    const id = crypto.randomUUID();
    const t = now();
    await env.DB.prepare('INSERT OR IGNORE INTO results (id, player_id, date, set_key, game, league_code, round_started_at, rounds, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, p.id, date, set, game, league, t, JSON.stringify([{ attempts: [], hints: 0 }]), t).run();
    r = await latest();
  }
  const codes = await getChallenge(env, date, set, r!.game);
  const lock = await lectureLock(env, r!);
  return { ...publicState(r!, codes), lecture: lock ? true : false };
});

route('POST', '/api/daily/guess', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const b = await body<{ resultId: string; round: number; code: string }>(req);
  const r = await loadResult(env, p, b.resultId);
  const { rounds, cur } = openRound(r, b.round);
  if (typeof b.code !== 'string' || !atlas.has(b.code)) throw new HttpError(400, 'bad_code');
  const codes = await getChallenge(env, r.date, r.set_key, r.game);
  const target = codes[r.round - 1];
  if (cur.attempts.includes(b.code)) throw new HttpError(409, 'duplicate_guess');
  cur.attempts.push(b.code);
  const correct = atlas.isCorrect(target, b.code);
  if (correct || cur.attempts.length >= MAX_ATTEMPTS) {
    const ms = now() - r.round_started_at;
    const s = roundScore({
      hitAttempt: correct ? cur.attempts.length : null, ms, hints: cur.hints,
      stars: difficulty(atlas, target),
      streak: streakOf(rounds.slice(0, r.round - 1)),
      nearKm: correct ? null : Math.min(...cur.attempts.map((a) => distanceKm(a, target))),
    });
    Object.assign(cur, { outcome: correct ? 'hit' : 'miss', ms, ...s });
    const fin = await finishRound(env, r, p, rounds, codes);
    return { correct, round: { ...cur, answer: fin.answer }, score: fin.score, done: fin.done };
  }
  await saveResult(env, r, { rounds: JSON.stringify(rounds) });
  return { correct: false, attemptsLeft: MAX_ATTEMPTS - cur.attempts.length, distanceKm: distanceKm(b.code, target) };
});

route('POST', '/api/daily/giveup', async (req, env) => {
  const p = await auth(env, req, true);
  const b = await body<{ resultId: string; round: number }>(req);
  const r = await loadResult(env, p, b.resultId);
  const { rounds, cur } = openRound(r, b.round);
  const codes = await getChallenge(env, r.date, r.set_key, r.game);
  Object.assign(cur, { outcome: 'gaveup', ms: now() - r.round_started_at, base: 0, bonus: 0, cost: 0, points: 0, stars: difficulty(atlas, codes[r.round - 1]), combo: 1, near: 0 });
  const fin = await finishRound(env, r, p, rounds, codes);
  return { round: { ...cur, answer: fin.answer }, score: fin.score, done: fin.done };
});

route('POST', '/api/daily/hint', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const b = await body<{ resultId: string; round: number; level: number }>(req);
  const r = await loadResult(env, p, b.resultId);
  const { rounds, cur } = openRound(r, b.round);
  const level = cur.hints + 1;
  if (level > 3) throw new HttpError(409, 'no_more_hints');
  if (b.level !== level) throw new HttpError(409, 'wrong_level', { level });
  const lock = await lectureLock(env, r);
  if (lock && (lock[String(r.round)] || 0) < level) throw new HttpError(403, 'locked_by_lecturer');
  const codes = await getChallenge(env, r.date, r.set_key, r.game);
  const hint: Hint = buildHint(atlas, codes[r.round - 1], level as 1 | 2 | 3, hintSeed(r, r.round));
  cur.hints = level;
  await saveResult(env, r, { rounds: JSON.stringify(rounds) });
  return { hint };
});

route('POST', '/api/daily/next', async (req, env) => {
  const p = await auth(env, req, true);
  const b = await body<{ resultId: string }>(req);
  const r = await loadResult(env, p, b.resultId);
  if (r.status !== 'playing') throw new HttpError(409, 'finished');
  const rounds: RoundState[] = JSON.parse(r.rounds);
  if (!rounds[r.round - 1]?.outcome) throw new HttpError(409, 'round_not_over');
  rounds.push({ attempts: [], hints: 0 });
  const t = now();
  await saveResult(env, r, { round: r.round + 1, round_started_at: t, rounds: JSON.stringify(rounds) });
  const codes = await getChallenge(env, r.date, r.set_key, r.game);
  return publicState({ ...r, round: r.round + 1, round_started_at: t, rounds: JSON.stringify(rounds) }, codes);
});

route('GET', '/api/leaderboard', async (req, env, _p, url) => {
  const me = await auth(env, req, false);
  const set = asSet(url.searchParams.get('set') || 'world');
  const period = url.searchParams.get('period') || 'today';
  const today = pragueDate();
  const from = period === 'today' ? today : period === 'week' ? weekStart(today) : '0000-00-00';
  // za každý den se počítá nejlepší z (až DAILY_GAMES) odehraných her
  const BEST = `WITH best AS (SELECT player_id, date, MAX(score) AS score, MIN(finished_at) AS fin FROM results
     WHERE set_key = ? AND date >= ? AND date <= ? AND status = 'done' GROUP BY player_id, date)`;
  const { results } = await env.DB.prepare(
    `${BEST} SELECT p.id AS pid, p.nickname, SUM(b.score) AS score, COUNT(*) AS games FROM best b JOIN players p ON p.id = b.player_id
     GROUP BY p.id ORDER BY score DESC, MIN(b.fin) ASC LIMIT 100`,
  ).bind(set, from, today).all<{ pid: string; nickname: string; score: number; games: number }>();
  let mine = null;
  if (me) {
    const row = await env.DB.prepare(`${BEST} SELECT SUM(score) AS score FROM best WHERE player_id = ?`)
      .bind(set, from, today, me.id).first<{ score: number | null }>();
    if (row?.score != null) {
      const better = await env.DB.prepare(
        `${BEST} SELECT COUNT(*) AS n FROM (SELECT SUM(score) AS s FROM best GROUP BY player_id) WHERE s > ?`,
      ).bind(set, from, today, row.score).first<{ n: number }>();
      mine = { rank: (better?.n || 0) + 1, score: row.score };
    }
  }
  return { set, period, top: results.map((x, i) => ({ rank: i + 1, nickname: x.nickname, score: x.score, games: x.games, me: me?.id === x.pid })), me: mine };
});

route('POST', '/api/leagues', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `league:${p.id}`, 10, 3600_000);
  const b = await body<{ name: string; set: string }>(req);
  const set = asSet(b.set);
  const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const problem = nicknameProblem(name.slice(0, 20));
  if (name.length < 2 || problem === 'bad' || problem === 'chars') throw new HttpError(400, 'bad_name');
  for (let i = 0; i < 5; i++) {
    const code = leagueCode();
    const res = await env.DB.prepare('INSERT OR IGNORE INTO leagues (code, name, set_key, owner_id, created_at, created_date) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(code, name, set, p.id, now(), pragueDate()).run();
    if (res.meta.changes) {
      await env.DB.prepare('INSERT OR IGNORE INTO league_members (league_code, player_id, joined_at) VALUES (?, ?, ?)').bind(code, p.id, now()).run();
      return { code, name, set };
    }
  }
  throw new HttpError(500, 'code_collision');
});

route('POST', '/api/leagues/join', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const code = normCode((await body<{ code: string }>(req)).code);
  const l = await env.DB.prepare('SELECT code, name, set_key FROM leagues WHERE code = ?').bind(code).first<League>();
  if (!l) throw new HttpError(404, 'league_not_found');
  await env.DB.prepare('INSERT OR IGNORE INTO league_members (league_code, player_id, joined_at) VALUES (?, ?, ?)').bind(code, p.id, now()).run();
  return { code: l.code, name: l.name, set: l.set_key };
});

route('POST', '/api/leagues/([A-Z0-9]{6})/leave', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  await env.DB.prepare('DELETE FROM league_members WHERE league_code = ? AND player_id = ?').bind(code, p.id).run();
  return { ok: true };
});

route('GET', '/api/leagues', async (req, env) => {
  const p = await auth(env, req, true);
  const { results } = await env.DB.prepare(
    `SELECT l.code, l.name, l.set_key AS "set", l.owner_id = ? AS owner, l.lecture_active AS lecture,
       (SELECT COUNT(*) FROM league_members x WHERE x.league_code = l.code) AS members
     FROM league_members m JOIN leagues l ON l.code = m.league_code WHERE m.player_id = ? ORDER BY m.joined_at DESC`,
  ).bind(p.id, p.id).all();
  return { leagues: results };
});

route('GET', '/api/leagues/([A-Z0-9]{6})', async (req, env, [code], url) => {
  const me = await auth(env, req, false);
  const l = await env.DB.prepare('SELECT * FROM leagues WHERE code = ?').bind(code).first<League>();
  if (!l) throw new HttpError(404, 'league_not_found');
  const today = pragueDate();
  const kind = url.searchParams.get('board') === 'total' ? 'total' : 'today';
  const [board, count, member] = await Promise.all([
    leagueBoard(env, l, kind, today),
    env.DB.prepare('SELECT COUNT(*) AS n FROM league_members WHERE league_code = ?').bind(code).first<{ n: number }>(),
    me ? env.DB.prepare('SELECT 1 FROM league_members WHERE league_code = ? AND player_id = ?').bind(code, me.id).first() : null,
  ]);
  const lectureToday = l.lecture_active && l.lecture_date === today;
  return {
    code: l.code, name: l.name, set: l.set_key, members: count?.n || 0,
    isOwner: me?.id === l.owner_id, isMember: !!member,
    lecture: { active: !!lectureToday, hints: lectureToday ? JSON.parse(l.lecture_hints) : {} },
    board: kind, rows: board.map(({ pid, ...x }) => ({ ...x, me: me?.id === pid })),
  };
});

route('GET', '/api/leagues/([A-Z0-9]{6})/lecture', async (_req, env, [code]) => {
  const l = await env.DB.prepare('SELECT lecture_active, lecture_date, lecture_hints FROM leagues WHERE code = ?').bind(code).first<League>();
  if (!l) throw new HttpError(404, 'league_not_found');
  const active = !!l.lecture_active && l.lecture_date === pragueDate();
  return { active, hints: active ? JSON.parse(l.lecture_hints) : {} };
});

route('POST', '/api/leagues/([A-Z0-9]{6})/lecture', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  const l = await env.DB.prepare('SELECT * FROM leagues WHERE code = ?').bind(code).first<League>();
  if (!l) throw new HttpError(404, 'league_not_found');
  if (l.owner_id !== p.id) throw new HttpError(403, 'not_owner');
  const b = await body<{ active?: boolean; round?: number; level?: number }>(req);
  const today = pragueDate();
  let hints: Record<string, number> = l.lecture_date === today ? JSON.parse(l.lecture_hints) : {};
  let active = l.lecture_date === today ? !!l.lecture_active : false;
  if (typeof b.active === 'boolean') active = b.active;
  if (b.round != null) {
    const round = Number(b.round), level = Number(b.level);
    if (!(round >= 1 && round <= ROUNDS && level >= 1 && level <= 3)) throw new HttpError(400, 'bad_hint');
    hints = { ...hints, [round]: Math.max(hints[round] || 0, level) };
    active = true;
  }
  await env.DB.prepare('UPDATE leagues SET lecture_active = ?, lecture_date = ?, lecture_hints = ? WHERE code = ?')
    .bind(active ? 1 : 0, today, JSON.stringify(hints), code).run();
  return { active, hints };
});

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const headers = cors(env, req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const url = new URL(req.url);
    let res: Response;
    try {
      const ip = req.headers.get('CF-Connecting-IP') || 'local';
      await rateLimit(env, `ip:${ip}`, 3000); // hrubý strop na IP (celý sál za jednou NAT adresou)
      const hit = routes.find(([m, re]) => m === req.method && re.test(url.pathname));
      if (!hit) throw new HttpError(404, 'no_route');
      const params = hit[1].exec(url.pathname)!.slice(1);
      res = json(await hit[2](req, env, params, url));
    } catch (e) {
      if (e instanceof HttpError) res = json({ error: e.code, ...e.extra }, e.status);
      else { console.error(e); res = json({ error: 'server_error' }, 500); }
    }
    for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
    return res;
  },
};
