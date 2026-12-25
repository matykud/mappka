// End-to-end test API proti lokálnímu `wrangler dev` (http://localhost:8787).
// Odpovědi zjišťuje z lokální D1 (to klient nikdy nemůže).
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';

const API = process.env.API || 'http://localhost:8787';
const call = async (method, path, body, token) => {
  const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, ...(await r.json()) };
};
const d1 = (sql) => JSON.parse(execSync(`npx wrangler d1 execute atlas --local --json --config worker/wrangler.toml --command "${sql}"`, { encoding: 'utf8' }))[0].results;

assert.equal((await call('POST', '/api/players', { nickname: 'kurva' })).error, 'nickname_bad');
const a = await call('POST', '/api/players', { nickname: 'Tester A' });
const b = await call('POST', '/api/players', { nickname: 'Tester B' });
assert.ok(a.token && b.token);
assert.equal((await call('GET', '/api/me', null, 'x')).status, 401);

// liga + přednáška
const lg = await call('POST', '/api/leagues', { name: 'GSH cvičení', set: 'world' }, a.token);
assert.match(lg.code, /^[A-Z0-9]{6}$/);
assert.equal((await call('POST', '/api/leagues/join', { code: lg.code.toLowerCase() }, b.token)).code, lg.code);
assert.equal((await call('POST', `/api/leagues/${lg.code}/lecture`, { active: true }, b.token)).error, 'not_owner');
assert.equal((await call('POST', `/api/leagues/${lg.code}/lecture`, { active: true }, a.token)).active, true);

// B hraje v režimu přednášky
let s = await call('POST', '/api/daily/start', { set: 'world', league: lg.code }, b.token);
assert.equal(s.lecture, true);
assert.equal(s.round, 1);
assert.ok(s.prompt.cs && !('codes' in s));
const codesOf = (game) => JSON.parse(d1(`SELECT codes FROM daily_challenges WHERE set_key='world' AND game=${game} ORDER BY date DESC LIMIT 1`)[0].codes);
const codes = codesOf(1);
assert.equal((await call('POST', '/api/daily/hint', { resultId: s.resultId, round: 1, level: 1 }, b.token)).error, 'locked_by_lecturer');
await call('POST', `/api/leagues/${lg.code}/lecture`, { round: 1, level: 1 }, a.token);
const h = await call('POST', '/api/daily/hint', { resultId: s.resultId, round: 1, level: 1 }, b.token);
assert.ok(h.hint.text.cs, 'hint after unlock');

// kolo 1: chyba, pak trefa
const wrong = codes[0] === 'CZ' ? 'SK' : 'CZ';
const g1 = await call('POST', '/api/daily/guess', { resultId: s.resultId, round: 1, code: wrong }, b.token);
assert.equal(g1.correct, false); assert.equal(g1.attemptsLeft, 2);
assert.equal((await call('POST', '/api/daily/guess', { resultId: s.resultId, round: 1, code: wrong }, b.token)).error, 'duplicate_guess');
const g2 = await call('POST', '/api/daily/guess', { resultId: s.resultId, round: 1, code: codes[0] }, b.token);
assert.equal(g2.correct, true); assert.equal(g2.round.cost, 150);
assert.ok([1, 2, 3].includes(g2.round.stars)); assert.equal(g2.round.base, Math.round(600 * [1, 1.2, 1.4][g2.round.stars - 1]));
assert.equal(g2.round.combo, 1); // trefa na 2. pokus → bez komba
console.log('round 1', g2.round);

// kola 2–7: trefa / 3 chyby / vzdání
let total = g2.score;
for (let r = 2; r <= 7; r++) {
  s = await call('POST', '/api/daily/next', { resultId: s.resultId }, b.token);
  assert.equal(s.round, r);
  let res;
  if (r === 3) {
    const bad = ['FR', 'DE', 'IT', 'ES'].filter((c) => c !== codes[2]);
    for (const c of bad.slice(0, 3)) res = await call('POST', '/api/daily/guess', { resultId: s.resultId, round: r, code: c }, b.token);
    assert.equal(res.round.outcome, 'miss'); assert.equal(res.round.answer, codes[2]);
    assert.equal(typeof res.round.near, 'number'); assert.equal(res.round.points, Math.max(0, res.round.near - res.round.cost));
    console.log('round 3 miss, consolation', res.round.near);
  } else if (r === 4) {
    res = await call('POST', '/api/daily/giveup', { resultId: s.resultId, round: r }, b.token);
    assert.equal(res.round.outcome, 'gaveup');
  } else {
    res = await call('POST', '/api/daily/guess', { resultId: s.resultId, round: r, code: codes[r - 1] }, b.token);
    assert.equal(res.correct, true);
  }
  total = res.score;
  if (r === 7) assert.equal(res.done, true);
}
const again = await call('POST', '/api/daily/start', { set: 'world' }, b.token);
assert.equal(again.alreadyPlayed, true); assert.equal(again.game, 1); assert.equal(again.gamesLeft, 4);
assert.equal((await call('POST', '/api/daily/next', { resultId: s.resultId }, b.token)).error, 'finished');

// další hry dne (again): jiných 7 zemí, chybný pokus vrací vzdálenost hranic, do žebříčku nejlepší hra
for (let game = 2; game <= 5; game++) {
  const g = await call('POST', '/api/daily/start', { set: 'world', again: true }, b.token);
  assert.equal(g.game, game); assert.notEqual(g.resultId, s.resultId);
  const gc = codesOf(game);
  assert.equal(gc.filter((c) => codes.includes(c)).length, 0, 'hra ' + game + ' nesdílí země s hrou 1');
  for (let r = 1; r <= 7; r++) {
    if (r === 1 && game === 2) {
      const wrongCode = gc[0] === 'BR' ? 'AR' : 'BR';
      const w = await call('POST', '/api/daily/guess', { resultId: g.resultId, round: 1, code: wrongCode }, b.token);
      assert.equal(w.correct, false); assert.equal(typeof w.distanceKm, 'number'); assert.ok(!('answer' in w));
      console.log('distance', wrongCode, '→', gc[0], w.distanceKm, 'km');
    }
    const gu = await call('POST', '/api/daily/giveup', { resultId: g.resultId, round: r }, b.token);
    if (r < 7) await call('POST', '/api/daily/next', { resultId: g.resultId }, b.token);
    else assert.equal(gu.done, true);
  }
}
const sixth = await call('POST', '/api/daily/start', { set: 'world', again: true }, b.token);
assert.equal(sixth.alreadyPlayed, true); assert.equal(sixth.game, 5); assert.equal(sixth.gamesLeft, 0);

const me = await call('GET', '/api/me', null, b.token);
assert.equal(me.streak, 1); assert.equal(me.today.world.status, 'done'); assert.equal(me.today.world.games, 5); assert.equal(me.today.world.best, total);
const lb = await call('GET', '/api/leaderboard?set=world&period=today', null, b.token);
assert.equal(lb.top[0].nickname, 'Tester B'); assert.equal(lb.me.rank, 1); assert.equal(lb.top[0].score, total);
const league = await call('GET', `/api/leagues/${lg.code}`, null, a.token);
assert.equal(league.isOwner, true); assert.equal(league.rows[0].score, total); assert.equal(league.lecture.active, true);
const lt = await call('GET', `/api/leagues/${lg.code}?board=total`, null, a.token);
assert.equal(lt.rows[0].games, 1);
console.log('total', total, 'leaderboard', lb.top, 'league', league.rows);
console.log('✔ e2e API ok');
