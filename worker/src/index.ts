// Mappka API – Cloudflare Worker + D1
// Server drží odpovědi denní výzvy, měří čas, počítá a ověřuje skóre a vrací obsah nápověd.
import rawData from '../../data/countries.json';
import loTopo from '../../web/public/world.lo.topo.json';
import { BorderIndex, type TopoLike } from '../../shared/geo';
import czechRaw from '../../data/czech-edition.json';
import { czechThemeFor, czechQuestions, czechClassQuestions, kmBetween, cityPoints, CZECH_MAX, CZECH_QUESTIONS, type CzechData, type CzechItem, type CzechTheme } from '../../shared/czech';
import {
  Atlas, buildHint, roundScore, streakOf, difficulty, pickDaily, pickClass, mulberry32, pragueDate, addDays, weekStart, msToPragueMidnight, nicknameProblem,
  MAX_ATTEMPTS, DAILY_HISTORY_DAYS, ROUND_LIMIT_MS, LIMIT_GRACE_MS, SCORE_RULES, CLASS_COUNTS, CLASS_LIMITS, CLASS_CONTINENTS, type Data, type SetKey, type Hint,
} from '../../shared/game';

export interface Env {
  DB: D1Database;
  DAILY_SECRET?: string;
  ALLOWED_ORIGINS?: string; // čárkou oddělené originy; prázdné = '*'
  RATE_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Jen pro lokální vývoj a testy: „dnešní“ datum České edice (YYYY-MM-DD). Na produkci se nenastavuje. */
  CZECH_DATE?: string;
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

// ---------- denní výzva, třída ----------
// Druhy her (sloupec results.kind):
//   daily – 1 hra denně v každé sadě (game = 1), stejná pro všechny; do veřejného žebříčku
//   class – hra třídy v režimu Pro učitele (session = class_sessions.id), vlastní země i pořadí; nikam jinam se nepočítá
//   league – jen staré hry z doby lig (ligy skončily); nové se nezakládají
async function getChallenge(env: Env, date: string, set: SetKey, game: number): Promise<string[]> {
  const stored = async () => {
    const row = await env.DB.prepare('SELECT codes FROM daily_challenges WHERE date = ? AND set_key = ? AND game = ?').bind(date, set, game).first<{ codes: string }>();
    return row ? (JSON.parse(row.codes) as string[]) : null;
  };
  const have = await stored();
  if (have) return have; // jednou vybrané země dne se už nemění
  if (game !== 1) throw new HttpError(410, 'league_ended'); // staré ligové hry: nové země se už nelosují
  // Bez tajného seedu by šly denní země dopočítat z veřejného kódu → raději odmítnout.
  if (!env.DAILY_SECRET || env.DAILY_SECRET.length < 16) throw new HttpError(500, 'daily_secret_missing');
  // země z předchozích dnů se nějakou dobu neopakují
  const { results } = await env.DB.prepare('SELECT date, codes FROM daily_challenges WHERE set_key = ? AND game = 1 AND date < ? AND date >= ? ORDER BY date DESC')
    .bind(set, date, addDays(date, -DAILY_HISTORY_DAYS)).all<{ date: string; codes: string }>();
  // recent[i] = výzva před i + 1 dny (dny, kdy nikdo nehrál, zůstanou prázdné)
  const recent: string[][] = Array.from({ length: DAILY_HISTORY_DAYS }, () => []);
  for (const r of results) {
    const back = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${r.date}T12:00:00Z`)) / 86_400_000);
    if (back >= 1 && back <= DAILY_HISTORY_DAYS) recent[back - 1] = JSON.parse(r.codes);
  }
  const codes = pickDaily(atlas, set, date, env.DAILY_SECRET, recent);
  await env.DB.prepare('INSERT OR IGNORE INTO daily_challenges (date, set_key, game, codes, created_at) VALUES (?, ?, ?, ?, ?)').bind(date, set, game, JSON.stringify(codes), now()).run();
  return (await stored())!;
}

type Kind = 'daily' | 'league' | 'class';
type Outcome = 'hit' | 'miss' | 'gaveup' | 'timeout';
interface RoundState { attempts: string[]; hints: number; at?: number; outcome?: Outcome; ms?: number; base?: number; bonus?: number; cost?: number; points?: number; stars?: number; combo?: number; near?: number; starBonus?: number }
interface ResultRow {
  id: string; player_id: string; date: string; set_key: SetKey; kind: Kind; game: number; session: string; rules: number; limit_ms: number | null;
  league_code: string | null; status: 'playing' | 'done'; round: number; round_started_at: number; rounds: string; score: number; version: number;
}
const hintSeed = (r: ResultRow, round: number) =>
  `${r.date}|${r.set_key}|${r.kind === 'class' ? `c${r.session}|` : r.game > 1 ? `g${r.game}|` : ''}${round}`;

async function codesFor(env: Env, r: ResultRow): Promise<string[]> {
  if (r.kind !== 'class') return getChallenge(env, r.date, r.set_key, r.game);
  const s = await env.DB.prepare('SELECT codes FROM class_sessions WHERE id = ?').bind(r.session).first<{ codes: string }>();
  if (!s) throw new HttpError(404, 'class_not_found');
  return JSON.parse(s.codes);
}

function publicState(r: ResultRow, codes: string[], humor = false) {
  const rounds: RoundState[] = JSON.parse(r.rounds);
  const cur = rounds[r.round - 1] || { attempts: [], hints: 0 };
  const code = codes[r.round - 1];
  return {
    resultId: r.id,
    date: r.date,
    kind: r.kind,
    total: codes.length,
    limitMs: r.limit_ms,
    set: r.set_key,
    status: r.status,
    round: r.round,
    score: r.score,
    classCode: r.kind === 'class' ? r.league_code : null,
    // dohraná kola včetně správné odpovědi; rozehrané kolo jen název k hledání (další země se pošle až s během jejího času)
    rounds: rounds.map(({ at: _at, ...x }, i) => (x.outcome ? { ...x, answer: codes[i] } : { attempts: x.attempts, hints: x.hints })),
    prompt: { cs: atlas.get(code).name.cs, en: atlas.get(code).name.en },
    stars: difficulty(atlas, code),
    hints: [1, 2, 3].slice(0, cur.hints).map((l) => buildHint(atlas, code, l as 1 | 2 | 3, hintSeed(r, r.round), { humor })),
    elapsedMs: cur.outcome ? null : now() - r.round_started_at,
    // časový limit platí pro každý pokus zvlášť: po chybném tipu běží znovu od nuly
    attemptElapsedMs: cur.outcome ? null : now() - attemptStart(r, cur),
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
  Object.assign(r, patch, { version: r.version + 1 });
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
  const last = r.round >= codes.length;
  await saveResult(env, r, {
    rounds: JSON.stringify(rounds), score,
    ...(last ? { status: 'done' as const, finished_at: now() } : {}),
  });
  if (last && r.kind === 'daily') {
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

// ---------- časový limit (měří server) ----------
// Limit (limit_ms) platí pro KAŽDÝ pokus zvlášť: po chybném tipu se uloží čas (cur.at) a odpočet běží znovu od nuly.
/** Od kdy běží čas aktuálního pokusu: od posledního chybného tipu, jinak od začátku kola. */
function attemptStart(r: ResultRow, cur?: RoundState) {
  const c = cur ?? (JSON.parse(r.rounds) as RoundState[])[r.round - 1];
  return c?.at ?? r.round_started_at;
}
/** Kolik ms zbývá aktuálnímu pokusu; null = bez limitu. Záporné = vypršelo. */
const remainingMs = (r: ResultRow, cur?: RoundState) => (r.limit_ms ? r.limit_ms - (now() - attemptStart(r, cur)) : null);
/** Vypršel čas i s tolerancí na síť? (tip, který dorazí v toleranci, ještě platí) */
const overdue = (r: ResultRow, cur?: RoundState) => { const left = remainingMs(r, cur); return left != null && left < -LIMIT_GRACE_MS; };
/** Celkový čas kola (pro bonus za rychlost a statistiky), nejvýš součet limitů všech pokusů. */
const roundMs = (r: ResultRow) => Math.min(now() - r.round_started_at, r.limit_ms ? r.limit_ms * MAX_ATTEMPTS : Infinity);
/**
 * Ukončí kolo kvůli vypršenému času: kombo se přeruší, správná odpověď se ukáže.
 * Kdo už tipoval, dostane útěchu za nejbližší tip jako po 3 chybách; jinak 0 bodů. Nápovědy se odečtou jako vždy.
 */
async function timeoutRound(env: Env, r: ResultRow, p: Player, rounds: RoundState[], cur: RoundState, codes: string[]) {
  const target = codes[r.round - 1];
  const s = roundScore({
    hitAttempt: null, ms: roundMs(r), hints: cur.hints, stars: difficulty(atlas, target),
    nearKm: cur.attempts.length ? Math.min(...cur.attempts.map((a) => distanceKm(a, target))) : null,
  });
  delete cur.at;
  Object.assign(cur, { outcome: 'timeout', ms: roundMs(r), ...s });
  const fin = await finishRound(env, r, p, rounds, codes);
  return { correct: false, timeout: true, round: { ...cur, answer: fin.answer }, score: fin.score, done: fin.done };
}
/** Pokud rozehranému kolu vypršel čas, ukonči ho (při obnovení stránky i u pozdního tipu / nápovědy). */
async function expireIfOverdue(env: Env, r: ResultRow, p: Player) {
  if (r.status !== 'playing') return null;
  const rounds: RoundState[] = JSON.parse(r.rounds);
  rounds[r.round - 1] ||= { attempts: [], hints: 0 };
  const cur = rounds[r.round - 1];
  if (cur.outcome || !overdue(r, cur)) return null;
  return timeoutRound(env, r, p, rounds, cur, await codesFor(env, r));
}

// ---------- třídy (režim Pro učitele) ----------
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() {
  const a = new Uint8Array(6); crypto.getRandomValues(a);
  return [...a].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
const normCode = (c: unknown) => {
  const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{6}$/.test(s)) throw new HttpError(400, 'bad_code');
  return s;
};
interface ClassRow { code: string; name: string; owner_id: string; created_at: number; humor: number; session: string | null; status: 'idle' | 'live' | 'ended'; hints: string }
interface ClassSession { id: string; league_code: string; date: string; set_key: SetKey; continents: string; codes: string; limit_ms: number | null; requested: number; available: number; created_at: number; mode: 'world' | 'czech'; theme: string | null }
/** Žák je „připojený“, když měl třídu otevřenou v posledních 2 minutách. */
const ONLINE_MS = 120_000;
/** Kolik žáků může mít třída (pořadí i seznam žáků mají strop, ať je projektor čitelný a dotazy levné). */
const CLASS_MAX_MEMBERS = 200;

async function getClass(env: Env, code: string) {
  const c = await env.DB.prepare('SELECT * FROM classes WHERE code = ?').bind(code).first<ClassRow>();
  if (c) return c;
  // starý kód ligy: ligy skončily – klient ukáže „Ligy skončily, zkus denní výzvu“ místo chyby
  let league = null;
  try { league = await env.DB.prepare('SELECT 1 FROM leagues WHERE code = ?').bind(code).first(); } catch { /* tabulka lig už může být smazaná */ }
  throw league ? new HttpError(410, 'league_ended') : new HttpError(404, 'class_not_found');
}
async function ownClass(env: Env, code: string, p: Player) {
  const c = await getClass(env, code);
  if (c.owner_id !== p.id) throw new HttpError(403, 'not_owner'); // učitelská akce: jen zakladatel třídy
  return c;
}
/** Žák a aktuální hra třídy: musí být ve třídě a nesmí být odebraný. */
async function studentSession(env: Env, code: string, p: Player) {
  const c = await getClass(env, code);
  const m = await env.DB.prepare('SELECT removed FROM class_members WHERE class_code = ? AND player_id = ?').bind(code, p.id).first<{ removed: number }>();
  if (!m) throw new HttpError(403, 'not_member');
  if (m.removed) throw new HttpError(403, 'removed');
  const s = c.session ? await env.DB.prepare('SELECT * FROM class_sessions WHERE id = ?').bind(c.session).first<ClassSession>() : null;
  if (!s) throw new HttpError(409, 'no_class');
  return { c, s };
}
/** Otázky české hry třídy v pořadí, jak je hra uložila (id položek tématu drží jen server). */
function classCzechQuestions(s: ClassSession) {
  const theme = s.mode === 'czech' && s.theme ? czechData.themes[s.theme] : undefined;
  if (!theme) return null;
  const items = (JSON.parse(s.codes) as string[]).map((id) => theme.items.find((q) => q.id === id)).filter((q): q is CzechItem => !!q);
  return items.length ? { id: s.theme!, theme, items } : null;
}
/** Nápovědy hry třídy odemyká učitel: vrací odemčené úrovně, nebo null, když hra nemá zámek. */
async function lectureLock(env: Env, r: ResultRow): Promise<null | Record<string, number>> {
  if (r.kind !== 'class' || !r.league_code) return null;
  const c = await env.DB.prepare('SELECT status, session, hints FROM classes WHERE code = ?').bind(r.league_code).first<{ status: string; session: string | null; hints: string }>();
  if (!c || c.status !== 'live' || c.session !== r.session) return null;
  return JSON.parse(c.hints);
}
/** Jméno žáka v pořadí třídy: skrytá přezdívka = jen pořadové číslo žáka (klient z něj udělá „Žák N“). */
const shownName = (x: { nickname: string; hidden: number; no: number }) => (x.hidden ? { nickname: null, anon: x.no } : { nickname: x.nickname, anon: null });
const MEMBER_NO = `(SELECT COUNT(*) FROM class_members y WHERE y.class_code = m.class_code AND y.joined_at <= m.joined_at)`;

/** Pořadí jedné hry třídy (odebraní žáci v něm nejsou). */
async function sessionBoard(env: Env, code: string, s: ClassSession) {
  const session = s.id;
  if (s.mode === 'czech') {
    const { results } = await env.DB.prepare(
      `SELECT p.id AS pid, p.nickname, m.hidden, ${MEMBER_NO} AS no, r.score, r.status, json_array_length(r.answers) AS progress
       FROM class_czech_results r JOIN players p ON p.id = r.player_id
       JOIN class_members m ON m.class_code = ? AND m.player_id = r.player_id AND m.removed = 0
       WHERE r.session = ? ORDER BY r.score DESC, r.finished_at ASC LIMIT 500`,
    ).bind(code, session).all<{ pid: string; nickname: string; hidden: number; no: number; score: number; status: string; progress: number }>();
    return results.map((x, i) => ({ rank: i + 1, ...shownName(x), score: x.score, progress: x.progress, done: x.status === 'done', pid: x.pid }));
  }
  const { results } = await env.DB.prepare(
    `SELECT p.id AS pid, p.nickname, m.hidden, ${MEMBER_NO} AS no, r.score, r.status,
       json_array_length(r.rounds) - (r.status = 'playing' AND json_extract(r.rounds, '$[#-1].outcome') IS NULL) AS progress
     FROM results r JOIN players p ON p.id = r.player_id
     JOIN class_members m ON m.class_code = ? AND m.player_id = r.player_id AND m.removed = 0
     WHERE r.kind = 'class' AND r.session = ? ORDER BY r.score DESC, r.finished_at ASC LIMIT 500`,
  ).bind(code, session).all<{ pid: string; nickname: string; hidden: number; no: number; score: number; status: string; progress: number }>();
  return results.map((x, i) => ({ rank: i + 1, ...shownName(x), score: x.score, progress: x.progress, done: x.status === 'done', pid: x.pid }));
}
/** Celkové pořadí třídy: součet bodů ze všech jejích her (zeměpisných i České edice). */
async function totalBoard(env: Env, code: string) {
  const { results } = await env.DB.prepare(
    `SELECT p.id AS pid, p.nickname, m.hidden, ${MEMBER_NO} AS no, SUM(r.score) AS score, COUNT(*) AS games
     FROM (SELECT player_id, score FROM results WHERE kind = 'class' AND league_code = ?
           UNION ALL SELECT player_id, score FROM class_czech_results WHERE class_code = ?) r
     JOIN players p ON p.id = r.player_id
     JOIN class_members m ON m.class_code = ? AND m.player_id = r.player_id AND m.removed = 0
     GROUP BY p.id ORDER BY score DESC LIMIT 500`,
  ).bind(code, code, code).all<{ pid: string; nickname: string; hidden: number; no: number; score: number; games: number }>();
  return results.map((x, i) => ({ rank: i + 1, ...shownName(x), score: x.score, games: x.games, pid: x.pid }));
}
/** Země, které třídě v dané hře dělaly největší problém (jen pro učitele a jen po skončení hry – jinak by prozradily odpovědi). */
async function hardestOf(env: Env, code: string, s: ClassSession) {
  const codes: string[] = JSON.parse(s.codes);
  const { results } = await env.DB.prepare(
    `SELECT r.rounds FROM results r JOIN class_members m ON m.class_code = ? AND m.player_id = r.player_id AND m.removed = 0
     WHERE r.kind = 'class' AND r.session = ? LIMIT 500`,
  ).bind(code, s.id).all<{ rounds: string }>();
  const per = codes.map((c) => ({ code: c, plays: 0, hits: 0, first: 0 }));
  for (const row of results) (JSON.parse(row.rounds) as RoundState[]).forEach((x, i) => {
    if (!x.outcome || !per[i]) return;
    per[i].plays++;
    if (x.outcome === 'hit') { per[i].hits++; if (x.attempts.length === 1) per[i].first++; }
  });
  return per.filter((x) => x.plays > 0)
    .map((x) => ({ code: x.code, plays: x.plays, hitRate: x.hits / x.plays, firstRate: x.first / x.plays }))
    .sort((a, b) => a.hitRate - b.hitRate || a.firstRate - b.firstRate)
    .slice(0, 5);
}
/** Česká hra třídy: otázky, na kterých třída získala nejméně bodů (jen pro učitele a jen po skončení hry). */
async function hardestCzechOf(env: Env, code: string, s: ClassSession) {
  const qs = classCzechQuestions(s);
  if (!qs) return [];
  const { results } = await env.DB.prepare(
    `SELECT r.answers FROM class_czech_results r JOIN class_members m ON m.class_code = ? AND m.player_id = r.player_id AND m.removed = 0
     WHERE r.session = ? LIMIT 500`,
  ).bind(code, s.id).all<{ answers: string }>();
  const per = qs.items.map((q) => ({ name: q.name, plays: 0, points: 0 }));
  for (const row of results) (JSON.parse(row.answers) as CzechStored[]).forEach((a, i) => { if (per[i]) { per[i].plays++; per[i].points += a.points; } });
  return per.filter((x) => x.plays > 0)
    .map((x) => ({ name: x.name, plays: x.plays, avgPoints: Math.round(x.points / x.plays) }))
    .sort((a, b) => a.avgPoints - b.avgPoints)
    .slice(0, 5);
}
function sessionInfo(s: ClassSession) {
  const t = s.mode === 'czech' && s.theme ? czechData.themes[s.theme] : undefined;
  return {
    id: s.id, set: s.set_key, total: (JSON.parse(s.codes) as string[]).length, requested: s.requested, available: s.available, limitMs: s.limit_ms, continents: JSON.parse(s.continents) as string[], date: s.date,
    mode: s.mode || 'world', theme: t ? { id: s.theme, title: t.title, kind: t.kind } : null,
  };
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
  const { results } = await env.DB.prepare(`SELECT set_key, status, score FROM results WHERE player_id = ? AND date = ? AND kind = 'daily' AND game = 1`)
    .bind(p.id, today).all<{ set_key: SetKey; status: string; score: number }>();
  // za sadu: stav dnešní denní výzvy
  const today_: Record<string, { daily: { status: string; score: number } | null }> = {};
  for (const s of SETS) today_[s] = { daily: null };
  for (const r of results) today_[r.set_key].daily = { status: r.status, score: r.score };
  return {
    id: p.id, nickname: p.nickname, streak: effectiveStreak(p, today), bestStreak: p.best_streak,
    today: today_, date: today, msToReset: msToPragueMidnight(),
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

/** Stav hry pro klienta; rozehrané kolo s prošlým časem se nejdřív ukončí (obnovení stránky čas nevynuluje). */
async function stateOf(env: Env, r: ResultRow, p: Player, extra: Record<string, unknown> = {}) {
  await expireIfOverdue(env, r, p);
  const codes = await codesFor(env, r);
  const lock = await lectureLock(env, r);
  const humor = await humorOf(env, r);
  return { ...publicState(r, codes, humor), lecture: !!lock, humor, ...extra };
}
/** „Vtipné komentáře“: v denní výzvě vždy, ve hře třídy jen když je učitel zapnul (výchozí vypnuto). */
async function humorOf(env: Env, r: ResultRow): Promise<boolean> {
  if (r.kind !== 'class') return true;
  return !!(await env.DB.prepare('SELECT humor FROM classes WHERE code = ?').bind(r.league_code).first<{ humor: number }>())?.humor;
}
async function insertResult(env: Env, v: { player: string; date: string; set: SetKey; kind: Kind; game: number; session?: string; limit: number | null; classCode?: string | null }) {
  const t = now();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO results (id, player_id, date, set_key, kind, game, session, rules, limit_ms, league_code, round_started_at, rounds, started_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(crypto.randomUUID(), v.player, v.date, v.set, v.kind, v.game, v.session || '', SCORE_RULES, v.limit, v.classCode || null, t, JSON.stringify([{ attempts: [], hints: 0 }]), t).run();
}

route('POST', '/api/daily/start', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const b = await body<{ set?: string; kind?: string; classCode?: string }>(req);
  if (b.kind === 'league') throw new HttpError(410, 'league_ended'); // starý klient: ligy skončily
  const date = pragueDate();

  if (b.kind === 'class') {
    // hra třídy: aktuální hra, kterou spustil učitel; žák musí být ve třídě a nesmí být odebraný
    const code = normCode(b.classCode);
    const { c, s } = await studentSession(env, code, p);
    if (c.status !== 'live' || s.mode === 'czech') throw new HttpError(409, 'no_class'); // česká hra třídy má vlastní cestu
    const find = () => env.DB.prepare(`SELECT * FROM results WHERE player_id = ? AND kind = 'class' AND session = ?`).bind(p.id, s.id).first<ResultRow>();
    let r = await find();
    if (!r) { await insertResult(env, { player: p.id, date: s.date, set: s.set_key, kind: 'class', game: 1, session: s.id, limit: s.limit_ms, classCode: code }); r = await find(); }
    return stateOf(env, r!, p, { alreadyPlayed: r!.status === 'done' });
  }

  // denní výzva: jeden soutěžní pokus denně v každé sadě; obnovení stránky pokračuje v rozehrané hře
  const set = asSet(b.set);
  const find = () => env.DB.prepare(`SELECT * FROM results WHERE player_id = ? AND date = ? AND set_key = ? AND kind = 'daily' AND game = 1`).bind(p.id, date, set).first<ResultRow>();
  let r = await find();
  if (!r) { await insertResult(env, { player: p.id, date, set, kind: 'daily', game: 1, limit: ROUND_LIMIT_MS }); r = await find(); }
  return stateOf(env, r!, p, { alreadyPlayed: r!.status === 'done' });
});

route('POST', '/api/daily/guess', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const b = await body<{ resultId: string; round: number; code: string }>(req);
  const r = await loadResult(env, p, b.resultId);
  const { rounds, cur } = openRound(r, b.round);
  if (typeof b.code !== 'string' || !atlas.has(b.code)) throw new HttpError(400, 'bad_code');
  const codes = await codesFor(env, r);
  if (overdue(r, cur)) return timeoutRound(env, r, p, rounds, cur, codes); // pozdní tip se nepočítá
  const target = codes[r.round - 1];
  if (cur.attempts.includes(b.code)) throw new HttpError(409, 'duplicate_guess');
  cur.attempts.push(b.code);
  const correct = atlas.isCorrect(target, b.code);
  if (correct || cur.attempts.length >= MAX_ATTEMPTS) {
    const ms = roundMs(r);
    delete cur.at;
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
  cur.at = now(); // chybný tip: další pokus má zase celý limit
  await saveResult(env, r, { rounds: JSON.stringify(rounds) });
  return { correct: false, attemptsLeft: MAX_ATTEMPTS - cur.attempts.length, distanceKm: distanceKm(b.code, target), remainingMs: remainingMs(r, cur) };
});

// klient ohlásí, že mu doběhl odpočet; server to ověří podle svého času
route('POST', '/api/daily/timeout', async (req, env) => {
  const p = await auth(env, req, true);
  const b = await body<{ resultId: string; round: number }>(req);
  const r = await loadResult(env, p, b.resultId);
  const { rounds, cur } = openRound(r, b.round);
  const left = remainingMs(r, cur);
  if (left == null) throw new HttpError(409, 'no_limit');
  if (left > 300) throw new HttpError(409, 'too_early', { remainingMs: left });
  return timeoutRound(env, r, p, rounds, cur, await codesFor(env, r));
});

route('POST', '/api/daily/giveup', async (req, env) => {
  const p = await auth(env, req, true);
  const b = await body<{ resultId: string; round: number }>(req);
  const r = await loadResult(env, p, b.resultId);
  const { rounds, cur } = openRound(r, b.round);
  const codes = await codesFor(env, r);
  if (overdue(r, cur)) return timeoutRound(env, r, p, rounds, cur, codes);
  delete cur.at;
  Object.assign(cur, { outcome: 'gaveup', ms: roundMs(r), base: 0, bonus: 0, cost: 0, points: 0, stars: difficulty(atlas, codes[r.round - 1]), combo: 1, near: 0, starBonus: 0 });
  const fin = await finishRound(env, r, p, rounds, codes);
  return { round: { ...cur, answer: fin.answer }, score: fin.score, done: fin.done };
});

route('POST', '/api/daily/hint', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const b = await body<{ resultId: string; round: number; level: number }>(req);
  const r = await loadResult(env, p, b.resultId);
  const { rounds, cur } = openRound(r, b.round);
  const codes = await codesFor(env, r);
  if (overdue(r, cur)) return timeoutRound(env, r, p, rounds, cur, codes);
  const level = cur.hints + 1;
  if (level > 3) throw new HttpError(409, 'no_more_hints');
  if (b.level !== level) throw new HttpError(409, 'wrong_level', { level });
  const lock = await lectureLock(env, r);
  if (lock && (lock[String(r.round)] || 0) < level) throw new HttpError(403, 'locked_by_lecturer');
  const hint: Hint = buildHint(atlas, codes[r.round - 1], level as 1 | 2 | 3, hintSeed(r, r.round), { humor: await humorOf(env, r) });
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
  // čas dalšího kola začne běžet teprve teď – a teprve teď se pošle název další země
  await saveResult(env, r, { round: r.round + 1, round_started_at: now(), rounds: JSON.stringify(rounds) });
  return publicState(r, await codesFor(env, r));
});

route('GET', '/api/leaderboard', async (req, env, _p, url) => {
  const me = await auth(env, req, false);
  const set = asSet(url.searchParams.get('set') || 'world');
  const period = url.searchParams.get('period') || 'today';
  const today = pragueDate();
  const from = period === 'today' ? today : period === 'week' ? weekStart(today) : '0000-00-00';
  // veřejný žebříček = jen denní výzva (1 hra denně), jen aktuální verze bodování (staré výsledky zůstávají v databázi)
  const DAILY = `WITH d AS (SELECT player_id, date, score, finished_at AS fin FROM results
     WHERE set_key = ? AND kind = 'daily' AND game = 1 AND rules = ? AND date >= ? AND date <= ? AND status = 'done')`;
  const { results } = await env.DB.prepare(
    `${DAILY} SELECT p.id AS pid, p.nickname, SUM(d.score) AS score, COUNT(*) AS games FROM d JOIN players p ON p.id = d.player_id
     GROUP BY p.id ORDER BY score DESC, MIN(d.fin) ASC LIMIT 100`,
  ).bind(set, SCORE_RULES, from, today).all<{ pid: string; nickname: string; score: number; games: number }>();
  let mine = null;
  if (me) {
    const row = await env.DB.prepare(`${DAILY} SELECT SUM(score) AS score FROM d WHERE player_id = ?`)
      .bind(set, SCORE_RULES, from, today, me.id).first<{ score: number | null }>();
    if (row?.score != null) {
      const better = await env.DB.prepare(
        `${DAILY} SELECT COUNT(*) AS n FROM (SELECT SUM(score) AS s FROM d GROUP BY player_id) WHERE s > ?`,
      ).bind(set, SCORE_RULES, from, today, row.score).first<{ n: number }>();
      mine = { rank: (better?.n || 0) + 1, score: row.score };
    }
  }
  return { set, period, top: results.map((x, i) => ({ rank: i + 1, nickname: x.nickname, score: x.score, games: x.games, me: me?.id === x.pid })), me: mine };
});

// ---------- komunita: které země dělají hráčům největší problém ----------
// Počítá se z denních výzev za posledních COMMUNITY_DAYS dní, ale BEZ dneška – jinak by statistiky
// prozradily, které země jsou v dnešní výzvě. Malé vzorky (méně než COMMUNITY_MIN odehrání) vynecháme.
const COMMUNITY_DAYS = 60;
const COMMUNITY_MIN = 3;
const COMMUNITY_ENOUGH = 10; // kolik zemí s COMMUNITY_MIN odehráními stačí, aby se méně odehrané vynechaly
route('GET', '/api/community', async (_req, env, _p, url) => {
  const set = asSet(url.searchParams.get('set') || 'world');
  const today = pragueDate();
  const from = addDays(today, -COMMUNITY_DAYS);
  const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
  const key = new Request(`https://cache.mappka/community/v3/${set}/${today}`);
  const hit = cache && (await cache.match(key));
  if (hit) return await hit.json();

  const { results } = await env.DB.prepare(
    `SELECT r.player_id AS pid, r.rounds, d.codes FROM results r
     JOIN daily_challenges d ON d.date = r.date AND d.set_key = r.set_key AND d.game = r.game
     WHERE r.set_key = ? AND r.date >= ? AND r.date < ? AND r.kind != 'class' LIMIT 50000`,
  ).bind(set, from, today).all<{ pid: string; rounds: string; codes: string }>();

  const per = new Map<string, { plays: number; hits: number; first: number; ms: number }>();
  const conf = new Map<string, number>(); // "cíl>tip" → počet
  const players = new Set<string>();
  let games = 0, rounds = 0;
  for (const row of results) {
    const codes: string[] = JSON.parse(row.codes);
    const rs: RoundState[] = JSON.parse(row.rounds);
    let played = false;
    rs.forEach((r, i) => {
      const target = codes[i];
      if (!target || !r.outcome) return;
      played = true; rounds++;
      const c = per.get(target) || { plays: 0, hits: 0, first: 0, ms: 0 };
      c.plays++;
      if (r.outcome === 'hit') { c.hits++; c.ms += r.ms || 0; if (r.attempts.length === 1) c.first++; }
      per.set(target, c);
      for (const g of new Set(r.attempts)) if (!atlas.isCorrect(target, g)) conf.set(`${target}>${g}`, (conf.get(`${target}>${g}`) || 0) + 1);
    });
    if (played) { games++; players.add(row.pid); }
  }
  // Dokud je her málo, skoro žádná země nemá COMMUNITY_MIN odehrání a seznamy by ukazovaly jednu zemi.
  // Pak bereme i země odehrané jednou (u každé je vidět, kolikrát se hrála).
  const enough = [...per.values()].filter((c) => c.plays >= COMMUNITY_MIN).length >= COMMUNITY_ENOUGH;
  const minPlays = enough ? COMMUNITY_MIN : 1;
  const countries = [...per].filter(([, c]) => c.plays >= minPlays).map(([code, c]) => ({
    code, plays: c.plays, hitRate: c.hits / c.plays, firstRate: c.first / c.plays, avgMs: c.hits ? Math.round(c.ms / c.hits) : null,
  }));
  const confusions = [...conf].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => {
    const [target, guess] = k.split('>');
    return { target, guess, n, share: n / (per.get(target)?.plays || n) };
  });
  const body = { set, from, to: addDays(today, -1), players: players.size, games, rounds, minPlays, countries, confusions };
  if (cache) await cache.put(key, new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=600' } }));
  return body;
});

// ---------- režim Pro učitele: třídy ----------
// Učitel založí třídu (kód + QR), žáci se připojí, učitel spouští hry, odemyká nápovědy a vidí pořadí.
// Všechna učitelská akce ověřuje server (ownClass). Výsledky tříd nejdou do veřejného žebříčku ani do série.
route('POST', '/api/classes', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `class-new:${p.id}`, 20, 3600_000);
  const b = await body<{ name: string }>(req);
  const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const problem = nicknameProblem(name.slice(0, 20));
  if (name.length < 2 || problem === 'bad' || problem === 'chars') throw new HttpError(400, 'bad_name');
  for (let i = 0; i < 8; i++) {
    const code = newCode();
    // kód nesmí kolidovat se starou ligou (starý odkaz by jinak vedl do cizí třídy)
    let taken = null;
    try { taken = await env.DB.prepare('SELECT 1 FROM leagues WHERE code = ?').bind(code).first(); } catch { /* bez tabulky lig */ }
    if (taken) continue;
    const res = await env.DB.prepare('INSERT OR IGNORE INTO classes (code, name, owner_id, created_at) VALUES (?, ?, ?, ?)').bind(code, name, p.id, now()).run();
    if (res.meta.changes) return { code, name };
  }
  throw new HttpError(500, 'code_collision');
});

route('GET', '/api/classes', async (req, env) => {
  const p = await auth(env, req, true);
  const { results } = await env.DB.prepare(
    `SELECT c.code, c.name, c.status, c.created_at AS createdAt,
       (SELECT COUNT(*) FROM class_members m WHERE m.class_code = c.code AND m.removed = 0) AS members,
       (SELECT COUNT(*) FROM class_sessions s WHERE s.league_code = c.code) AS games
     FROM classes c WHERE c.owner_id = ? ORDER BY c.created_at DESC LIMIT 100`,
  ).bind(p.id).all();
  return { classes: results };
});

route('POST', '/api/classes/join', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const code = normCode((await body<{ code: string }>(req)).code);
  const c = await getClass(env, code);
  const m = await env.DB.prepare('SELECT removed FROM class_members WHERE class_code = ? AND player_id = ?').bind(code, p.id).first<{ removed: number }>();
  if (m?.removed) throw new HttpError(403, 'removed');
  if (!m) {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM class_members WHERE class_code = ?').bind(code).first<{ n: number }>();
    if ((n?.n || 0) >= CLASS_MAX_MEMBERS) throw new HttpError(409, 'class_full');
  }
  await env.DB.prepare('INSERT INTO class_members (class_code, player_id, joined_at, seen_at) VALUES (?, ?, ?, ?) ON CONFLICT (class_code, player_id) DO UPDATE SET seen_at = excluded.seen_at')
    .bind(code, p.id, now(), now()).run();
  return { code: c.code, name: c.name };
});

// stav třídy: pro projektor učitele i pro žáky (obnovuje se každé 1,5–2 s)
route('GET', '/api/classes/([A-Z0-9]{6})', async (req, env, [code], url) => {
  const me = await auth(env, req, false);
  const c = await getClass(env, code);
  const isOwner = me?.id === c.owner_id;
  const m = me ? await env.DB.prepare('SELECT seen_at, hidden, removed FROM class_members WHERE class_code = ? AND player_id = ?').bind(code, me.id).first<{ seen_at: number; hidden: number; removed: number }>() : null;
  // „připojený“ = otevřel třídu nedávno; zápis nejvýš jednou za 30 s, ať 30 žáků nezahlcuje databázi
  if (m && !m.removed && now() - m.seen_at > 30_000) await env.DB.prepare('UPDATE class_members SET seen_at = ? WHERE class_code = ? AND player_id = ?').bind(now(), code, me!.id).run();
  const s = c.session ? await env.DB.prepare('SELECT * FROM class_sessions WHERE id = ?').bind(c.session).first<ClassSession>() : null;
  const live = c.status === 'live' && !!s;
  const strip = <T extends { pid: string }>(rows: T[]) => rows.map(({ pid, ...x }) => ({ ...x, me: me?.id === pid }));
  const total = url.searchParams.get('board') === 'total';
  const lite = url.searchParams.get('lite') === '1'; // hra žáka: stačí stav a odemčené nápovědy
  const out: Record<string, unknown> = {
    code: c.code, name: c.name, status: s ? c.status : 'idle', isOwner, humor: !!c.humor,
    member: m ? { removed: !!m.removed, hidden: !!m.hidden } : null,
    session: s ? sessionInfo(s) : null,
    hints: live ? JSON.parse(c.hints) : {},
    board: total ? 'total' : 'session',
    rows: lite ? [] : total ? strip(await totalBoard(env, code)) : s ? strip(await sessionBoard(env, code, s)) : [],
  };
  if (isOwner && !lite) {
    const { results } = await env.DB.prepare(
      `SELECT m.rowid AS id, p.nickname, m.hidden, m.removed, m.seen_at, ${MEMBER_NO} AS no
       FROM class_members m JOIN players p ON p.id = m.player_id WHERE m.class_code = ? ORDER BY m.joined_at LIMIT ${CLASS_MAX_MEMBERS}`,
    ).bind(code).all<{ id: number; nickname: string; hidden: number; removed: number; seen_at: number; no: number }>();
    out.members = results.map((x) => ({ id: x.id, no: x.no, nickname: x.nickname, hidden: !!x.hidden, removed: !!x.removed, online: now() - x.seen_at < ONLINE_MS }));
    if (s && c.status === 'ended') {
      if (s.mode === 'czech') out.hardestCz = await hardestCzechOf(env, code, s);
      else out.hardest = await hardestOf(env, code, s);
    }
  }
  return out;
});

// spuštění hry třídy: kontinenty, počet zemí, čas na pokus; připojení žáci ji hned dostanou, pozdě příchozí se přidají
route('POST', '/api/classes/([A-Z0-9]{6})/start', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `class:${p.id}`, 60, 3600_000);
  await ownClass(env, code, p);
  const b = await body<{ mode?: unknown; theme?: unknown; continents?: unknown; count?: unknown; limitMs?: unknown }>(req);
  if (b.mode === 'czech') {
    // Česká edice pro třídu: téma a počet otázek volí učitel; bez časového limitu a bez nápověd
    const themeId = String(b.theme || '');
    const t = Object.hasOwn(czechData.themes, themeId) ? czechData.themes[themeId] : undefined;
    if (!t) throw new HttpError(400, 'bad_theme');
    const count = Number(b.count);
    if (!(CLASS_COUNTS as readonly number[]).includes(count)) throw new HttpError(400, 'bad_count');
    const id = crypto.randomUUID();
    const ids = czechClassQuestions(t, id, count).map((q) => q.id);
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO class_sessions (id, league_code, owner_id, date, set_key, continents, codes, limit_ms, requested, available, created_at, mode, theme) VALUES (?, ?, ?, ?, 'world', '[]', ?, NULL, ?, ?, ?, 'czech', ?)`)
        .bind(id, code, p.id, pragueDate(), JSON.stringify(ids), count, t.items.length, now(), themeId),
      env.DB.prepare(`UPDATE classes SET session = ?, status = 'live', hints = '{}' WHERE code = ?`).bind(id, code),
    ]);
    return { ok: true, session: id };
  }
  const continents = Array.isArray(b.continents) ? [...new Set(b.continents.map(String))] : [];
  if (continents.some((c) => !(CLASS_CONTINENTS as readonly string[]).includes(c))) throw new HttpError(400, 'bad_continent');
  const count = Number(b.count);
  if (!(CLASS_COUNTS as readonly number[]).includes(count)) throw new HttpError(400, 'bad_count');
  const limit = Number(b.limitMs);
  if (!(CLASS_LIMITS as readonly number[]).includes(limit)) throw new HttpError(400, 'bad_limit');
  const seed = new Uint32Array(1); crypto.getRandomValues(seed);
  const set: SetKey = 'world';
  const pick = pickClass(atlas, set, continents, count, mulberry32(seed[0]));
  if (!pick.codes.length) throw new HttpError(400, 'empty_selection');
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO class_sessions (id, league_code, owner_id, date, set_key, continents, codes, limit_ms, requested, available, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, code, p.id, pragueDate(), set, JSON.stringify(continents), JSON.stringify(pick.codes), limit || null, count, pick.available, now()),
    env.DB.prepare(`UPDATE classes SET session = ?, status = 'live', hints = '{}' WHERE code = ?`).bind(id, code),
  ]);
  return { ok: true, session: id };
});

// odemčení nápovědy pro celou třídu (úroveň 1–3 v daném kole aktuální hry)
route('POST', '/api/classes/([A-Z0-9]{6})/hint', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  const c = await ownClass(env, code, p);
  const s = c.session ? await env.DB.prepare('SELECT codes, mode FROM class_sessions WHERE id = ?').bind(c.session).first<{ codes: string; mode: string }>() : null;
  if (!s || c.status !== 'live') throw new HttpError(409, 'no_class');
  if (s.mode === 'czech') throw new HttpError(409, 'no_hints'); // Česká edice nápovědy nemá
  const b = await body<{ round?: number; level?: number }>(req);
  const total = (JSON.parse(s.codes) as string[]).length;
  const round = Number(b.round), level = Number(b.level);
  if (!(round >= 1 && round <= total && level >= 1 && level <= 3)) throw new HttpError(400, 'bad_hint');
  const hints: Record<string, number> = JSON.parse(c.hints || '{}');
  hints[round] = Math.max(hints[round] || 0, level);
  await env.DB.prepare('UPDATE classes SET hints = ? WHERE code = ?').bind(JSON.stringify(hints), code).run();
  return { hints };
});

route('POST', '/api/classes/([A-Z0-9]{6})/end', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  const c = await ownClass(env, code, p);
  if (c.status === 'live') await env.DB.prepare(`UPDATE classes SET status = 'ended' WHERE code = ?`).bind(code).run();
  return { ok: true };
});

// nastavení třídy: „Vtipné komentáře“ (výchozí vypnuto)
route('POST', '/api/classes/([A-Z0-9]{6})/settings', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  await ownClass(env, code, p);
  const b = await body<{ humor?: unknown }>(req);
  if (typeof b.humor !== 'boolean') throw new HttpError(400, 'bad_settings');
  await env.DB.prepare('UPDATE classes SET humor = ? WHERE code = ?').bind(b.humor ? 1 : 0, code).run();
  return { humor: b.humor };
});

// učitel odebere žáka nebo skryje nevhodnou přezdívku (a obojí může vrátit)
route('POST', '/api/classes/([A-Z0-9]{6})/member', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  await ownClass(env, code, p);
  const b = await body<{ id?: unknown; action?: unknown }>(req);
  const set = ({ remove: 'removed = 1', restore: 'removed = 0', hide: 'hidden = 1', show: 'hidden = 0' } as Record<string, string>)[String(b.action)];
  if (!set || !Number.isInteger(b.id)) throw new HttpError(400, 'bad_action');
  const res = await env.DB.prepare(`UPDATE class_members SET ${set} WHERE rowid = ? AND class_code = ?`).bind(b.id, code).run();
  if (!res.meta.changes) throw new HttpError(404, 'member_not_found');
  return { ok: true };
});

// smazání třídy: jen učitel. Smaže se třída a seznam žáků; odehrané hry žáků zůstávají v databázi.
route('POST', '/api/classes/([A-Z0-9]{6})/delete', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  await ownClass(env, code, p);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM class_members WHERE class_code = ?').bind(code),
    env.DB.prepare('DELETE FROM classes WHERE code = ?').bind(code),
  ]);
  return { ok: true };
});

// ---------- Česká edice (bonus každý pátek, jen česky) ----------
// Odpovědi (souřadnice měst, kódy krajů a zemí) zná jen server; klient dostane vždy jen zadání aktuální otázky.
// Výsledky jsou ve vlastní tabulce czech_results → do žebříčku ani do série se nepočítají.
const czechData = czechRaw as unknown as CzechData;
interface CzechRow { id: string; player_id: string; date: string; theme: string; answers: string; score: number; status: 'playing' | 'done'; started_at: number; finished_at: number | null }
interface CzechStored { pick?: string; lat?: number; lon?: number; km?: number; correct?: boolean; points: number }
const czechToday = (env: Env) => (env.CZECH_DATE && /^\d{4}-\d{2}-\d{2}$/.test(env.CZECH_DATE) ? env.CZECH_DATE : pragueDate());
function themeInfo(id: string, t: CzechTheme, total = CZECH_QUESTIONS) {
  return { id, title: t.title, intro: t.intro, kind: t.kind, view: t.view, source: t.source, total, max: total * CZECH_MAX };
}
const answerOf = (t: CzechTheme, q: CzechItem) => ({ id: t.kind === 'city' ? null : q.id, name: q.name, note: q.note ?? null, ...(t.kind === 'city' ? { lat: q.lat, lon: q.lon } : {}) });
function czechState(date: string, id: string, t: CzechTheme, r: Pick<CzechRow, 'answers' | 'score' | 'status'>, qs = czechQuestions(t, id, date), classCode: string | null = null) {
  const done: CzechStored[] = JSON.parse(r.answers);
  const cur = r.status === 'done' ? null : qs[done.length];
  return {
    date, theme: themeInfo(id, t, qs.length), score: r.score, done: r.status === 'done', classCode,
    round: cur ? done.length + 1 : null,
    prompt: cur ? { name: cur.name } : null, // jen název – bez kódu, souřadnic a poznámky
    answers: done.map((a, i) => ({ ...a, prompt: qs[i].name, answer: answerOf(t, qs[i]) })),
  };
}
/** Vyhodnocení jednoho tipu (stejné pro páteční edici i hru třídy). */
function scoreCzech(t: CzechTheme, q: CzechItem, b: { code?: unknown; lat?: unknown; lon?: unknown }): CzechStored {
  if (t.kind === 'city') {
    const ok = (v: unknown, lim: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
    if (!ok(b.lat, 90) || !ok(b.lon, 180)) throw new HttpError(400, 'bad_point');
    const km = kmBetween({ lat: b.lat, lon: b.lon }, { lat: q.lat!, lon: q.lon! });
    return { lat: Math.round(b.lat * 1e4) / 1e4, lon: Math.round(b.lon * 1e4) / 1e4, km: Math.round(km * 10) / 10, points: cityPoints(km) };
  }
  const code = typeof b.code === 'string' ? b.code : '';
  const valid = t.kind === 'region' ? /^CZ-[A-Z]{2}$/.test(code) : atlas.has(code);
  if (!valid) throw new HttpError(400, 'bad_code');
  const correct = code === q.id;
  return { pick: code, correct, points: correct ? CZECH_MAX : 0 };
}
async function czechRow(env: Env, p: Player, date: string) {
  return env.DB.prepare('SELECT * FROM czech_results WHERE player_id = ? AND date = ?').bind(p.id, date).first<CzechRow>();
}

route('GET', '/api/czech/today', async (req, env) => {
  const p = await auth(env, req, false);
  const date = czechToday(env);
  const today = czechThemeFor(czechData, date);
  if (!today) return { date, theme: null };
  const r = p ? await czechRow(env, p, date) : null;
  return { date, theme: themeInfo(today.id, today.theme), result: r ? { score: r.score, done: r.status === 'done', answered: (JSON.parse(r.answers) as unknown[]).length } : null };
});

route('POST', '/api/czech/start', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const date = czechToday(env);
  const today = czechThemeFor(czechData, date);
  if (!today) throw new HttpError(404, 'no_edition');
  let r = await czechRow(env, p, date);
  if (!r) {
    await env.DB.prepare('INSERT OR IGNORE INTO czech_results (id, player_id, date, theme, started_at) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), p.id, date, today.id, now()).run();
    r = await czechRow(env, p, date);
  }
  // téma se uloží při prvním startu; pozdější úprava rozpisu rozehranou hru nezmění
  const t = czechData.themes[r!.theme];
  if (!t) throw new HttpError(404, 'no_edition');
  return czechState(date, r!.theme, t, r!);
});

route('POST', '/api/czech/answer', async (req, env) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const b = await body<{ round: number; code?: string; lat?: number; lon?: number }>(req);
  const date = czechToday(env);
  const r = await czechRow(env, p, date);
  if (!r) throw new HttpError(404, 'not_started');
  if (r.status === 'done') throw new HttpError(409, 'finished');
  const t = czechData.themes[r.theme];
  if (!t) throw new HttpError(404, 'no_edition');
  const qs = czechQuestions(t, r.theme, date);
  const answers: CzechStored[] = JSON.parse(r.answers);
  if (b.round !== answers.length + 1) throw new HttpError(409, 'wrong_round', { round: answers.length + 1 }); // na každou otázku jen jeden tip
  answers.push(scoreCzech(t, qs[answers.length], b));
  const score = answers.reduce((x, y) => x + y.points, 0);
  const finished = answers.length >= qs.length;
  // podmínka na počet odpovědí: dva souběžné tipy na stejnou otázku nezapíšou obě
  const res = await env.DB.prepare(`UPDATE czech_results SET answers = ?, score = ?, status = ?, finished_at = ? WHERE id = ? AND json_array_length(answers) = ?`)
    .bind(JSON.stringify(answers), score, finished ? 'done' : 'playing', finished ? now() : null, r.id, answers.length - 1).run();
  if (!res.meta.changes) throw new HttpError(409, 'wrong_round');
  return czechState(date, r.theme, t, { ...r, answers: JSON.stringify(answers), score, status: finished ? 'done' : 'playing' });
});

// témata České edice pro učitele (jen názvy a počty – bez odpovědí)
route('GET', '/api/czech/themes', async () => ({
  themes: Object.entries(czechData.themes).map(([id, t]) => ({ id, title: t.title, kind: t.kind, items: t.items.length })),
}));

// ---------- Česká edice ve třídě ----------
// Učitel ji spustí v režimu Pro učitele (POST /api/classes/:code/start s mode = 'czech'). Hraje se stejně jako páteční edice,
// jen otázky zvolil učitel a body jdou do pořadí třídy (tabulka class_czech_results), ne do páteční edice.
interface ClassCzechRow { session: string; player_id: string; class_code: string; answers: string; score: number; status: 'playing' | 'done'; started_at: number; finished_at: number | null }
const classCzechRow = (env: Env, s: ClassSession, p: Player) =>
  env.DB.prepare('SELECT * FROM class_czech_results WHERE session = ? AND player_id = ?').bind(s.id, p.id).first<ClassCzechRow>();

route('POST', '/api/classes/([A-Z0-9]{6})/czech/start', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const { c, s } = await studentSession(env, code, p);
  const q = classCzechQuestions(s);
  if (!q) throw new HttpError(409, 'no_class');
  let r = await classCzechRow(env, s, p);
  if (!r) {
    if (c.status !== 'live') throw new HttpError(409, 'no_class'); // po skončení hry už nový žák nezačne
    await env.DB.prepare('INSERT OR IGNORE INTO class_czech_results (session, player_id, class_code, started_at) VALUES (?, ?, ?, ?)').bind(s.id, p.id, code, now()).run();
    r = await classCzechRow(env, s, p);
  }
  return czechState(s.date, q.id, q.theme, r!, q.items, code);
});

route('POST', '/api/classes/([A-Z0-9]{6})/czech/answer', async (req, env, [code]) => {
  const p = await auth(env, req, true);
  await rateLimit(env, `p:${p.id}`, 120);
  const b = await body<{ round: number; code?: string; lat?: number; lon?: number }>(req);
  const { s } = await studentSession(env, code, p);
  const q = classCzechQuestions(s);
  if (!q) throw new HttpError(409, 'no_class');
  const r = await classCzechRow(env, s, p);
  if (!r) throw new HttpError(404, 'not_started');
  if (r.status === 'done') throw new HttpError(409, 'finished');
  const answers: CzechStored[] = JSON.parse(r.answers);
  if (b.round !== answers.length + 1) throw new HttpError(409, 'wrong_round', { round: answers.length + 1 });
  answers.push(scoreCzech(q.theme, q.items[answers.length], b));
  const score = answers.reduce((x, y) => x + y.points, 0);
  const finished = answers.length >= q.items.length;
  const res = await env.DB.prepare(`UPDATE class_czech_results SET answers = ?, score = ?, status = ?, finished_at = ? WHERE session = ? AND player_id = ? AND json_array_length(answers) = ?`)
    .bind(JSON.stringify(answers), score, finished ? 'done' : 'playing', finished ? now() : null, s.id, p.id, answers.length - 1).run();
  if (!res.meta.changes) throw new HttpError(409, 'wrong_round');
  return czechState(s.date, q.id, q.theme, { answers: JSON.stringify(answers), score, status: finished ? 'done' : 'playing' }, q.items, code);
});

// staré klienty a odkazy na ligy: ligy skončily (ne chyba)
for (const m of ['GET', 'POST']) route(m, '/api/leagues(?:/.*)?', async () => { throw new HttpError(410, 'league_ended'); });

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
