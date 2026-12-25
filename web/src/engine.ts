// Herní „motor“: denní výzva (vše ověřuje server) a trénink (lokálně, bez žebříčku) mají stejné rozhraní.
import { api, type DailyState, type RoundOutcome } from './api';
import { atlas, borderDistanceKm } from './data';
import { buildHint, roundScore, streakOf, difficulty, pickN, MAX_ATTEMPTS, ROUNDS, type Bi, type Hint, type SetKey } from '../../shared/game';

export type Mode = 'find' | 'name';
export interface RoundView { round: number; prompt: Bi; target?: string; hints: Hint[]; attempts: string[]; startedAt: number }
export type Outcome = RoundOutcome;
export interface StartResult {
  round: RoundView | null; pending: Outcome | null; history: Outcome[]; score: number; done: boolean;
  lecture: string | null; alreadyPlayed?: boolean; date?: string;
}
export interface GuessResult { correct: boolean; attemptsLeft?: number; distanceKm?: number; outcome?: Outcome; score?: number; done?: boolean }
export interface Engine {
  kind: 'daily' | 'training';
  mode: Mode;
  set: SetKey;
  total: number | null;
  start(): Promise<StartResult>;
  guess(code: string): Promise<GuessResult>;
  hint(level: number): Promise<Hint>;
  giveUp(): Promise<{ outcome: Outcome; score: number; done: boolean }>;
  next(): Promise<RoundView>;
}

export class DailyEngine implements Engine {
  kind = 'daily' as const;
  mode: Mode = 'find';
  total = ROUNDS;
  private resultId = '';
  private round = 1;
  /** kolikátá hra dne (1–5) a kolik dalších zbývá – známé po start() */
  game = 1;
  gamesLeft = 0;
  constructor(public set: SetKey, private league: string | null, private again = false) {}

  private view(s: DailyState): RoundView {
    const cur = s.rounds[s.round - 1] || { attempts: [], hints: 0 };
    return { round: s.round, prompt: s.prompt!, hints: s.hints, attempts: cur.attempts, startedAt: performance.now() - (s.elapsedMs || 0) };
  }
  async start(): Promise<StartResult> {
    const s = await api.start(this.set, this.league, this.again);
    this.resultId = s.resultId; this.round = s.round;
    this.game = s.game; this.gamesLeft = s.gamesLeft;
    const outcomes = s.rounds.filter((r): r is Outcome => 'outcome' in r && !!r.outcome);
    const cur = s.rounds[s.round - 1];
    const pending = cur && 'outcome' in cur && cur.outcome ? (cur as Outcome) : null;
    return {
      round: s.status === 'done' || pending ? null : this.view(s),
      pending: s.status === 'done' ? null : pending,
      history: outcomes, // včetně právě dohraného kola (pending)
      score: s.score, done: s.status === 'done', lecture: s.lecture ? s.league : null,
      alreadyPlayed: s.alreadyPlayed, date: s.date,
    };
  }
  async guess(code: string): Promise<GuessResult> {
    const r = await api.guess(this.resultId, this.round, code);
    return { correct: r.correct, attemptsLeft: r.attemptsLeft, distanceKm: r.distanceKm, outcome: r.round, score: r.score, done: r.done };
  }
  async hint(level: number) { return (await api.hint(this.resultId, this.round, level)).hint; }
  async giveUp() { const r = await api.giveUp(this.resultId, this.round); return { outcome: r.round, score: r.score, done: r.done }; }
  async next() { const s = await api.next(this.resultId); this.round = s.round; return this.view(s); }
}

export class TrainingEngine implements Engine {
  kind = 'training' as const;
  total = null;
  private queue: string[] = [];
  private round = 0;
  private target = '';
  private attempts: string[] = [];
  private hints = 0;
  private started = 0;
  private score = 0;
  private seed = Math.random().toString(36).slice(2);
  private past: { outcome?: string; attempts: string[] }[] = [];
  constructor(public set: SetKey, public mode: Mode) {}

  private newRound(): RoundView {
    if (!this.queue.length) this.queue = pickN(atlas.pool(this.set), 9999, Math.random);
    this.target = this.queue.shift()!;
    this.round++; this.attempts = []; this.hints = 0; this.started = performance.now();
    const c = atlas.get(this.target);
    return { round: this.round, prompt: c.name, target: this.target, hints: [], attempts: [], startedAt: this.started };
  }
  private async finish(kind: 'hit' | 'miss' | 'gaveup'): Promise<Outcome> {
    const ms = performance.now() - this.started;
    const stars = difficulty(atlas, this.target);
    let nearKm: number | null = null;
    if (kind === 'miss') {
      const ds = await Promise.all(this.attempts.map((a) => borderDistanceKm(a, this.target).catch(() => Infinity)));
      nearKm = Math.min(...ds);
    }
    const s = kind === 'gaveup'
      ? { base: 0, bonus: 0, cost: 0, points: 0, stars, combo: 1, near: 0 }
      : roundScore({ hitAttempt: kind === 'hit' ? this.attempts.length : null, ms, hints: this.hints, stars, streak: streakOf(this.past), nearKm });
    this.score += s.points;
    this.past.push({ outcome: kind, attempts: this.attempts.slice() });
    return { attempts: this.attempts.slice(), hints: this.hints, outcome: kind, ms, ...s, answer: this.target };
  }
  async start(): Promise<StartResult> {
    return { round: this.newRound(), pending: null, history: [], score: 0, done: false, lecture: null };
  }
  async guess(code: string): Promise<GuessResult> {
    if (this.attempts.includes(code)) return { correct: false, attemptsLeft: MAX_ATTEMPTS - this.attempts.length };
    this.attempts.push(code);
    const correct = atlas.isCorrect(this.target, code);
    if (correct || this.attempts.length >= MAX_ATTEMPTS) {
      const outcome = await this.finish(correct ? 'hit' : 'miss');
      return { correct, outcome, score: this.score, done: false };
    }
    const distanceKm = await borderDistanceKm(code, this.target).catch(() => undefined);
    return { correct: false, attemptsLeft: MAX_ATTEMPTS - this.attempts.length, distanceKm };
  }
  async hint(level: number) {
    this.hints = level;
    return buildHint(atlas, this.target, level as 1 | 2 | 3, `${this.seed}:${this.round}`);
  }
  async giveUp() { return { outcome: await this.finish('gaveup'), score: this.score, done: false }; }
  async next() { return this.newRound(); }
}
