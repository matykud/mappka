// Herní „motor“: soutěžní hry (denní výzva a hra třídy – vše ověřuje a měří server)
// a trénink (lokálně, bez bodů, bez limitu, bez žebříčku) mají stejné rozhraní.
import { api, ApiError, type DailyState, type GameKind, type MoveResult, type RoundOutcome } from './api';
import { atlas, borderDistanceKm } from './data';
import { geoClues } from './format';
import { buildHint, fmtNumber, difficulty, pickN, MAX_ATTEMPTS, type Bi, type Hint, type SetKey } from '../../shared/game';

export type Mode = 'find' | 'name' | 'econ' | 'clues';
export { geoClues };
/** Ekonomická stopa: místo názvu ukážeme ověřená hospodářská fakta (světová pořadí, vývoz). */
export const econClues = (code: string): Bi[] => {
  const order = { rank: 0, export: 1, info: 2 } as const;
  const c = atlas.get(code);
  const out: Bi[] = c.facts.slice().sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 2).map((f) => ({ cs: f.cs, en: f.en }));
  // HDP na obyvatele (PPP, Světová banka) zúží výběr, když je fakt jen jeden a obecný (např. „ropa, plyn“)
  if (c.gdp) out.push({
    cs: `HDP na obyvatele (PPP): ${fmtNumber(c.gdp.value, 'cs')} mezinár. $ (${c.gdp.year})`,
    en: `GDP per capita (PPP): ${fmtNumber(c.gdp.value, 'en')} int. $ (${c.gdp.year})`,
  });
  return out;
};
export interface RoundView {
  round: number; prompt: Bi; target?: string; hints: Hint[]; attempts: string[]; startedAt: number; clues?: Bi[];
  stars: number;
  /** konec času kola v performance.now() (podle serveru); null = bez limitu */
  deadline: number | null;
}
export type Outcome = RoundOutcome;
export interface StartResult {
  round: RoundView | null; pending: Outcome | null; history: Outcome[]; score: number; done: boolean;
  lecture: string | null; alreadyPlayed?: boolean; date?: string;
  /** „Vtipné komentáře“ (v hře třídy je zapíná učitel) */
  humor: boolean;
}
export interface GuessResult { correct: boolean; timeout?: boolean; attemptsLeft?: number; distanceKm?: number; remainingMs?: number | null; outcome?: Outcome; score?: number; done?: boolean }
export interface Engine {
  kind: GameKind | 'training';
  /** soutěžní hra = body, kombo, časový limit; trénink = jen trefa a fakta */
  competitive: boolean;
  mode: Mode;
  set: SetKey;
  total: number | null;
  limitMs: number | null;
  start(): Promise<StartResult>;
  guess(code: string): Promise<GuessResult>;
  hint(level: number): Promise<{ hint?: Hint; ended?: GuessResult }>;
  giveUp(): Promise<{ outcome: Outcome; score: number; done: boolean }>;
  /** ohlásí serveru doběhlý odpočet; vrací ukončené kolo */
  timeout(): Promise<GuessResult | null>;
  next(): Promise<RoundView>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const moveToGuess = (r: MoveResult): GuessResult => ({ correct: !!r.correct, timeout: r.timeout, attemptsLeft: r.attemptsLeft, distanceKm: r.distanceKm, remainingMs: r.remainingMs, outcome: r.round, score: r.score, done: r.done });

/** Denní výzva nebo hra třídy (režim Pro učitele). */
export class CompetitiveEngine implements Engine {
  competitive = true;
  mode: Mode = 'find';
  total: number | null = 7;
  limitMs: number | null = null;
  private resultId = '';
  private round = 1;
  constructor(public kind: GameKind, public set: SetKey, public classCode: string | null = null) {}

  private view(s: DailyState): RoundView {
    const cur = s.rounds[s.round - 1] || { attempts: [], hints: 0 };
    const startedAt = performance.now() - (s.elapsedMs || 0);
    // limit platí pro každý pokus zvlášť – odpočet běží od začátku aktuálního pokusu (po obnovení stránky)
    const attemptAt = performance.now() - (s.attemptElapsedMs ?? s.elapsedMs ?? 0);
    return { round: s.round, prompt: s.prompt!, hints: s.hints, attempts: cur.attempts, startedAt, stars: s.stars, deadline: s.limitMs ? attemptAt + s.limitMs : null };
  }
  async start(): Promise<StartResult> {
    const s = await api.start(this.kind, this.set, this.classCode);
    this.resultId = s.resultId; this.round = s.round; this.set = s.set;
    this.total = s.total; this.limitMs = s.limitMs;
    const outcomes = s.rounds.filter((r): r is Outcome => 'outcome' in r && !!r.outcome);
    const cur = s.rounds[s.round - 1];
    const pending = cur && 'outcome' in cur && cur.outcome ? (cur as Outcome) : null;
    return {
      round: s.status === 'done' || pending ? null : this.view(s),
      pending: s.status === 'done' ? null : pending,
      history: outcomes, // včetně právě dohraného kola (pending)
      score: s.score, done: s.status === 'done', lecture: s.lecture ? s.classCode : null, humor: s.humor !== false,
      alreadyPlayed: s.alreadyPlayed, date: s.date,
    };
  }
  async guess(code: string): Promise<GuessResult> { return moveToGuess(await api.guess(this.resultId, this.round, code)); }
  async hint(level: number) {
    const r = await api.hint(this.resultId, this.round, level);
    return r.hint ? { hint: r.hint } : { ended: moveToGuess(r) };
  }
  async giveUp() { const r = await api.giveUp(this.resultId, this.round); return { outcome: r.round!, score: r.score!, done: !!r.done }; }
  async timeout(): Promise<GuessResult | null> {
    for (let i = 0; i < 3; i++) {
      try { return moveToGuess(await api.timeout(this.resultId, this.round)); }
      catch (e) {
        // hodiny klienta běží o chlup napřed → počkej, kolik server říká, a zkus to znovu
        if (e instanceof ApiError && e.code === 'too_early') { await sleep(Math.min(5000, (e.data.remainingMs || 300) + 150)); continue; }
        if (e instanceof ApiError && (e.code === 'round_over' || e.code === 'finished')) return null;
        throw e;
      }
    }
    return null;
  }
  async next() { const s = await api.next(this.resultId); this.round = s.round; return this.view(s); }
}

/** Trénink: nekonečný, bez bodů, komba, limitu a žebříčku; nápovědy zdarma. Počítá jen trefy. */
export class TrainingEngine implements Engine {
  kind = 'training' as const;
  competitive = false;
  total = null;
  limitMs = null;
  private queue: string[] = [];
  private round = 0;
  private target = '';
  private attempts: string[] = [];
  private hints = 0;
  private started = 0;
  private hits = 0;
  private seed = Math.random().toString(36).slice(2);
  constructor(public set: SetKey, public mode: Mode) {}

  private newRound(): RoundView {
    if (!this.queue.length) {
      let pool = atlas.pool(this.set);
      if (this.mode === 'econ') {
        // jen země s ověřenými hospodářskými fakty; u malé sady (území) vezmeme všechny takové země
        const withFacts = (c: string) => atlas.get(c).facts.length > 0;
        const p = pool.filter(withFacts);
        pool = p.length >= 10 ? p : atlas.pool('mix').filter(withFacts);
      }
      if (this.mode === 'clues') pool = pool.filter((c) => !!atlas.get(c).geo);
      this.queue = pickN(pool, 9999, Math.random);
    }
    this.target = this.queue.shift()!;
    this.round++; this.attempts = []; this.hints = 0; this.started = performance.now();
    const c = atlas.get(this.target);
    const clues = this.mode === 'econ' ? econClues(this.target) : this.mode === 'clues' ? geoClues(this.target) : undefined;
    return { round: this.round, prompt: c.name, target: this.target, hints: [], attempts: [], startedAt: this.started, clues, stars: difficulty(atlas, this.target), deadline: null };
  }
  private finish(kind: 'hit' | 'miss' | 'gaveup'): Outcome {
    if (kind === 'hit') this.hits++;
    return { attempts: this.attempts.slice(), hints: this.hints, outcome: kind, ms: performance.now() - this.started, base: 0, bonus: 0, cost: 0, points: 0, stars: difficulty(atlas, this.target), combo: 1, near: 0, starBonus: 0, answer: this.target };
  }
  async start(): Promise<StartResult> {
    return { round: this.newRound(), pending: null, history: [], score: 0, done: false, lecture: null, humor: true };
  }
  async guess(code: string): Promise<GuessResult> {
    if (this.attempts.includes(code)) return { correct: false, attemptsLeft: MAX_ATTEMPTS - this.attempts.length };
    this.attempts.push(code);
    const correct = atlas.isCorrect(this.target, code);
    if (correct || this.attempts.length >= MAX_ATTEMPTS) return { correct, outcome: this.finish(correct ? 'hit' : 'miss'), score: this.hits, done: false };
    const distanceKm = await borderDistanceKm(code, this.target).catch(() => undefined);
    return { correct: false, attemptsLeft: MAX_ATTEMPTS - this.attempts.length, distanceKm };
  }
  async hint(level: number) {
    this.hints = level;
    return { hint: buildHint(atlas, this.target, level as 1 | 2 | 3, `${this.seed}:${this.round}`, { humor: true }) };
  }
  async giveUp() { return { outcome: this.finish('gaveup'), score: this.hits, done: false }; }
  async timeout() { return null; }
  async next() { return this.newRound(); }
}
