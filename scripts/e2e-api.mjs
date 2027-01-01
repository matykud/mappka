// End-to-end test API proti lokálnímu `wrangler dev` (http://localhost:8787) s čistou lokální D1.
// Spuštění (stejná složka --persist-to jako u wrangler dev):
//   PERSIST=/cesta/k/d1 node scripts/e2e-api.mjs
// Odpovědi a časy kol test zjišťuje / posouvá přímo v lokální D1 (to klient nikdy nemůže).
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const API = process.env.API || 'http://localhost:8787';
const PERSIST = process.env.PERSIST ? `--persist-to "${process.env.PERSIST}"` : '';
const data = JSON.parse(fs.readFileSync(new URL('../data/countries.json', import.meta.url), 'utf8'));
const country = new Map(data.countries.map((c) => [c.code, c]));
const MULT = [1, 1.25, 1.5];

const call = async (method, path, body, token) => {
  const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, ...(await r.json()) };
};
const d1 = (sql) => JSON.parse(execSync(`npx wrangler d1 execute atlas --local ${PERSIST} --json --config worker/wrangler.toml --command "${sql.replace(/"/g, '\\"')}"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;
const codesOf = (set, game) => JSON.parse(d1(`SELECT codes FROM daily_challenges WHERE set_key='${set}' AND game=${game} ORDER BY date DESC LIMIT 1`)[0].codes);
/** posune začátek rozehraného kola o ms do minulosti (simulace uplynulého času) */
const age = (resultId, ms) => d1(`UPDATE results SET round_started_at = round_started_at - ${ms} WHERE id = '${resultId}'`);
/** posune začátek aktuálního POKUSU (uložený po chybném tipu v rounds[i].at) o ms do minulosti */
const ageAttempt = (resultId, i, ms) => d1(`UPDATE results SET rounds = json_set(rounds, '\\$[${i}].at', json_extract(rounds, '\\$[${i}].at') - ${ms}) WHERE id = '${resultId}'`);
const setElapsed = (resultId, ms) => d1(`UPDATE results SET round_started_at = ${Date.now() - ms} WHERE id = '${resultId}'`);
const wrongFor = (target, n = 1) => ['CZ', 'SK', 'PL', 'HU', 'AT', 'FR'].filter((c) => c !== target && country.get(target)?.owner !== c && !(country.get(c)?.dependents || []).includes(target)).slice(0, n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (label) => console.log('✔', label);

// ---------- hráči ----------
assert.equal((await call('POST', '/api/players', { nickname: 'kurva' })).error, 'nickname_bad');
const [A, B, C, D] = await Promise.all(['Učitel A', 'Hráč B', 'Student C', 'Hráč D'].map((n) => call('POST', '/api/players', { nickname: n })));
assert.ok(A.token && B.token && C.token && D.token);
assert.equal((await call('GET', '/api/me', null, 'x')).status, 401);
ok('hráči');

// ---------- 1. denní výzva: 1 pokus, limit 15 s na každý tip (měří server) ----------
let s = await call('POST', '/api/daily/start', { set: 'world' }, A.token);
assert.equal(s.kind, 'daily'); assert.equal(s.limitMs, 15_000); assert.equal(s.total, 7); assert.equal(s.round, 1);
assert.ok(!('codes' in s) && s.prompt.cs && s.elapsedMs < 3000);
const daily = codesOf('world', 1);
assert.equal(s.prompt.cs, country.get(daily[0]).name.cs);
const id = s.resultId;
// obnovení stránky: stejná hra, čas běží dál (nevynuluje se)
await sleep(1200);
let again = await call('POST', '/api/daily/start', { set: 'world' }, A.token);
assert.equal(again.resultId, id); assert.ok(again.elapsedMs >= 1100, `elapsed po obnovení ${again.elapsedMs}`);
ok(`obnovení stránky drží čas (${again.elapsedMs} ms)`);

// kolo 1: trefa na 1. pokus → násobek obtížnosti v základu, starBonus = kolik přidal
let g = await call('POST', '/api/daily/guess', { resultId: id, round: 1, code: daily[0] }, A.token);
assert.equal(g.correct, true);
assert.equal(g.round.stars, s.stars);
assert.equal(g.round.base, Math.round(1000 * MULT[s.stars - 1])); assert.equal(g.round.starBonus, g.round.base - 1000);
assert.equal(g.round.combo, 1);
ok(`násobek ★${s.stars}: základ ${g.round.base}, přidal ${g.round.starBonus}`);
// další země se nepošle dřív, než jí začne běžet čas
const before = JSON.stringify(await call('POST', '/api/daily/start', { set: 'world' }, A.token));
assert.ok(!before.includes(country.get(daily[1]).name.cs) && !before.includes(`"${daily[1]}"`), 'další země prozrazena před během jejího času');
ok('další země až po „další kolo“');

// kolo 2: chybný tip po 12 s → čas dalšího pokusu běží znovu od 15 s; pak tip po limitu → timeout, útěcha, kombo pryč
s = await call('POST', '/api/daily/next', { resultId: id }, A.token);
assert.equal(s.round, 2); assert.ok(s.elapsedMs < 1500);
setElapsed(id, 12_000);
const w2 = wrongFor(daily[1])[0];
g = await call('POST', '/api/daily/guess', { resultId: id, round: 2, code: w2 }, A.token);
assert.equal(g.correct, false); assert.ok(g.remainingMs > 14_000 && g.remainingMs <= 15_000, `po chybě zbývá ${g.remainingMs} ms`);
again = await call('POST', '/api/daily/start', { set: 'world' }, A.token);
assert.ok(again.attemptElapsedMs < 1500 && again.elapsedMs >= 12_000, `obnovení po chybě: pokus ${again.attemptElapsedMs} ms, kolo ${again.elapsedMs} ms`);
assert.ok(!JSON.stringify(again.rounds).includes('"at"'), 'čas pokusu se klientovi neposílá v kolech');
ok(`chybný tip po 12 s: další pokus má znovu ${Math.round(g.remainingMs / 1000)} s`);
ageAttempt(id, 1, 17_000);
g = await call('POST', '/api/daily/guess', { resultId: id, round: 2, code: daily[1] }, A.token);
assert.equal(g.timeout, true); assert.equal(g.round.outcome, 'timeout'); assert.equal(g.round.answer, daily[1]);
assert.equal(g.round.base, 0); assert.equal(g.round.points, Math.max(0, g.round.near - g.round.cost));
assert.deepEqual(g.round.attempts, [w2], 'pozdní tip se nepočítá');
ok(`pozdní tip = vypršený čas, útěcha ${g.round.near}`);

// kolo 3: klient ohlásí konec odpočtu příliš brzy → 409; v toleranci → timeout bez tipu = 0 b.
s = await call('POST', '/api/daily/next', { resultId: id }, A.token);
let t = await call('POST', '/api/daily/timeout', { resultId: id, round: 3 }, A.token);
assert.equal(t.status, 409); assert.equal(t.error, 'too_early'); assert.ok(t.remainingMs > 13_000);
setElapsed(id, 14_850);
t = await call('POST', '/api/daily/timeout', { resultId: id, round: 3 }, A.token);
assert.equal(t.round.outcome, 'timeout'); assert.equal(t.round.points, 0); assert.equal(t.round.answer, daily[2]);
ok('timeout: příliš brzy odmítnut, po limitu 0 b.');

// kolo 4: čas vyprší, zatímco je stránka zavřená → obnovení kolo ukončí
s = await call('POST', '/api/daily/next', { resultId: id }, A.token);
age(id, 40_000);
again = await call('POST', '/api/daily/start', { set: 'world' }, A.token);
assert.equal(again.rounds[3].outcome, 'timeout'); assert.equal(again.rounds[3].answer, daily[3]); assert.equal(again.elapsedMs, null);
ok('zavřená stránka: kolo po limitu skončí při obnovení');

// kolo 5: vzdání; 6–7: trefy (kombo se po timeoutu znovu buduje: 7. kolo = 2. trefa v řadě)
s = await call('POST', '/api/daily/next', { resultId: id }, A.token);
g = await call('POST', '/api/daily/giveup', { resultId: id, round: 5 }, A.token);
assert.equal(g.round.outcome, 'gaveup'); assert.equal(g.round.points, 0);
s = await call('POST', '/api/daily/next', { resultId: id }, A.token);
g = await call('POST', '/api/daily/guess', { resultId: id, round: 6, code: daily[5] }, A.token);
assert.equal(g.round.combo, 1);
s = await call('POST', '/api/daily/next', { resultId: id }, A.token);
g = await call('POST', '/api/daily/guess', { resultId: id, round: 7, code: daily[6] }, A.token);
assert.equal(g.round.combo, 1.1); assert.equal(g.done, true);
const dailyScore = g.score;
// druhý pokus: stejná dohraná hra, žádný nový pokus; další tip odmítnut
again = await call('POST', '/api/daily/start', { set: 'world' }, A.token);
assert.equal(again.resultId, id); assert.equal(again.alreadyPlayed, true); assert.equal(again.status, 'done'); assert.equal(again.score, dailyScore);
assert.equal((await call('POST', '/api/daily/guess', { resultId: id, round: 7, code: daily[6] }, A.token)).error, 'finished');
assert.equal(d1(`SELECT COUNT(*) AS n FROM results WHERE player_id = (SELECT player_id FROM results WHERE id='${id}') AND kind='daily'`)[0].n, 1);
ok(`2. pokus denní výzvy odmítnut (skóre ${dailyScore})`);

// ---------- 2. ligy skončily: starý klient i starý kód ligy dostanou „league_ended“, ne chybu ----------
assert.equal((await call('POST', '/api/daily/start', { set: 'world', kind: 'league' }, B.token)).error, 'league_ended');
assert.equal((await call('POST', '/api/leagues', { name: 'x', set: 'world' }, B.token)).error, 'league_ended');
assert.equal((await call('GET', '/api/leagues/ABC234')).error, 'league_ended');
// stará liga v databázi (data zůstávají): její kód při připojení do třídy = „Ligy skončily“
const B_ID = d1(`SELECT id FROM players WHERE nickname='Hráč B'`)[0].id;
d1(`INSERT OR IGNORE INTO leagues (code, name, set_key, owner_id, created_at, created_date) VALUES ('OLDLG2', 'Stará liga', 'world', '${B_ID}', 0, '2026-01-01')`);
let r410 = await call('POST', '/api/classes/join', { code: 'oldlg2' }, C.token);
assert.equal(r410.status, 410); assert.equal(r410.error, 'league_ended');
assert.equal((await call('GET', '/api/classes/OLDLG2')).error, 'league_ended');
assert.equal((await call('POST', '/api/classes/join', { code: 'ZZZZ22' }, C.token)).error, 'class_not_found');
const meB = await call('GET', '/api/me', null, B.token);
assert.ok(!('leagueSets' in meB) && !('league' in meB.today.world));
ok('ligy skončily: staré API a staré kódy hlásí league_ended, data lig zůstávají');

// ---------- 3. veřejný žebříček = jen denní výzva aktuálních pravidel ----------
// starý výsledek (rules = 1) zůstává v databázi, ale v žebříčku není
const dId = d1(`SELECT id FROM players WHERE nickname='Hráč D'`)[0].id;
const today = (await call('GET', '/api/health')).date;
d1(`INSERT INTO results (id, player_id, date, set_key, kind, game, session, rules, limit_ms, round, round_started_at, rounds, score, status, started_at, finished_at) VALUES ('old-${dId}', '${dId}', '${today}', 'world', 'daily', 1, '', 1, NULL, 7, 0, '[]', 99999, 'done', 0, 0)`);
const board = await call('GET', '/api/leaderboard?set=world&period=today', null, A.token);
assert.deepEqual(board.top.map((x) => x.nickname), ['Učitel A']);
assert.equal(board.top[0].score, dailyScore); assert.equal(board.me.rank, 1);
for (const period of ['week', 'all']) assert.ok(!(await call('GET', `/api/leaderboard?set=world&period=${period}`)).top.some((x) => x.nickname === 'Hráč D'));
ok('veřejný žebříček: jen denní výzva, starý výsledek (rules=1) vynechán, ne smazán');

// ---------- 4. režim Pro učitele ----------
const T = await call('POST', '/api/classes', { name: 'Třída 8.B' }, A.token);
assert.ok(/^[A-Z0-9]{6}$/.test(T.code));
assert.equal((await call('POST', '/api/classes', { name: 'x' }, A.token)).error, 'bad_name');
// oprávnění učitele ověřuje server
for (const [path, body] of [['start', { continents: ['europe'], count: 5, limitMs: 40_000 }], ['hint', { round: 1, level: 1 }], ['end', {}], ['settings', { humor: true }], ['member', { id: 1, action: 'remove' }], ['delete', {}]])
  assert.equal((await call('POST', `/api/classes/${T.code}/${path}`, body, B.token)).error, 'not_owner', path);
assert.equal((await call('POST', `/api/classes/${T.code}/start`, { continents: [], count: 5, limitMs: 40_000 })).error, 'unauthorized');
assert.equal((await call('POST', `/api/classes/${T.code}/start`, { continents: ['atlantis'], count: 5, limitMs: 40_000 }, A.token)).error, 'bad_continent');
assert.equal((await call('POST', `/api/classes/${T.code}/start`, { continents: [], count: 6, limitMs: 40_000 }, A.token)).error, 'bad_count');
assert.equal((await call('POST', `/api/classes/${T.code}/start`, { continents: [], count: 5, limitMs: 30_000 }, A.token)).error, 'bad_limit');
ok('třída: oprávnění učitele a kontrola nastavení na serveru');

// žáci: připojení před startem, čekání, výchozí stav bez vtipů
assert.equal((await call('POST', '/api/classes/join', { code: T.code.toLowerCase() }, C.token)).code, T.code);
let cs = await call('GET', `/api/classes/${T.code}`, null, C.token);
assert.equal(cs.status, 'idle'); assert.equal(cs.isOwner, false); assert.equal(cs.humor, false); assert.ok(!('members' in cs));
assert.equal((await call('POST', `/api/daily/start`, { kind: 'class', classCode: T.code }, C.token)).error, 'no_class');
assert.equal((await call('POST', `/api/daily/start`, { kind: 'class', classCode: T.code }, D.token)).error, 'not_member');
let ts = await call('GET', `/api/classes/${T.code}`, null, A.token);
assert.equal(ts.isOwner, true); assert.equal(ts.members.length, 1); assert.equal(ts.members[0].nickname, 'Student C'); assert.equal(ts.members[0].online, true);

// 30 žáků najednou (jako ve třídě za jednou IP adresou)
const kids = await Promise.all(Array.from({ length: 30 }, (_, i) => call('POST', '/api/players', { nickname: `Žák ${String(i + 1).padStart(2, '0')}` })));
await Promise.all(kids.map((k) => call('POST', '/api/classes/join', { code: T.code }, k.token)));
ts = await call('GET', `/api/classes/${T.code}`, null, A.token);
assert.equal(ts.members.length, 31); assert.ok(ts.members.every((m) => m.online));

let cl = await call('POST', `/api/classes/${T.code}/start`, { continents: ['europe'], count: 5, limitMs: 40_000 }, A.token);
const sid = cl.session;
const classCodes = JSON.parse(d1(`SELECT codes FROM class_sessions WHERE id='${sid}'`)[0].codes);
assert.ok(classCodes.every((c) => country.get(c).continent === 'europe'), 'hra třídy mimo zvolený kontinent');
assert.equal(d1(`SELECT league_code FROM class_sessions WHERE id='${sid}'`)[0].league_code, T.code);
// žákovi se během hry odpovědi neposílají (ani ve stavu třídy)
cs = await call('GET', `/api/classes/${T.code}`, null, C.token);
assert.equal(cs.status, 'live'); assert.ok(!('hardest' in cs) && !JSON.stringify(cs).includes(`"${classCodes[0]}"`));
assert.ok(!('hardest' in (await call('GET', `/api/classes/${T.code}`, null, A.token))), 'nejtěžší země až po konci hry');

s = await call('POST', '/api/daily/start', { kind: 'class', classCode: T.code }, C.token);
assert.equal(s.kind, 'class'); assert.equal(s.total, 5); assert.equal(s.limitMs, 40_000); assert.equal(s.lecture, true); assert.equal(s.humor, false); assert.equal(s.classCode, T.code);
assert.equal((await call('POST', '/api/daily/hint', { resultId: s.resultId, round: 1, level: 1 }, C.token)).error, 'locked_by_lecturer');
assert.equal((await call('POST', `/api/classes/${T.code}/hint`, { round: 6, level: 1 }, A.token)).error, 'bad_hint');
await call('POST', `/api/classes/${T.code}/hint`, { round: 1, level: 1 }, A.token);
assert.ok((await call('POST', '/api/daily/hint', { resultId: s.resultId, round: 1, level: 1 }, C.token)).hint.text.cs);
g = await call('POST', '/api/daily/guess', { resultId: s.resultId, round: 1, code: classCodes[0] }, C.token);
assert.equal(g.correct, true); assert.equal(g.round.cost, 150);
for (let r = 2; r <= 5; r++) {
  s = await call('POST', '/api/daily/next', { resultId: s.resultId }, C.token);
  g = await call('POST', '/api/daily/guess', { resultId: s.resultId, round: r, code: classCodes[r - 1] }, C.token);
}
assert.equal(g.done, true);
const classScore = g.score;
// 30 žáků hraje souběžně: každý 1. kolo vedle (3×), zbytek vzdá
const wrong = wrongFor(classCodes[0], 3);
await Promise.all(kids.map(async (k, i) => {
  let st = await call('POST', '/api/daily/start', { kind: 'class', classCode: T.code }, k.token);
  assert.equal(st.kind, 'class');
  for (const w of (i % 2 ? wrong : [classCodes[0]])) { const x = await call('POST', '/api/daily/guess', { resultId: st.resultId, round: 1, code: w }, k.token); if (x.round) break; }
  for (let r = 2; r <= 5; r++) {
    st = await call('POST', '/api/daily/next', { resultId: st.resultId }, k.token);
    await call('POST', '/api/daily/giveup', { resultId: st.resultId, round: r }, k.token);
  }
}));
// pozdní příchod: připojí se až během hry a ještě hraje
const late = await call('POST', '/api/players', { nickname: 'Pozdní Petr' });
await call('POST', '/api/classes/join', { code: T.code }, late.token);
assert.equal((await call('POST', '/api/daily/start', { kind: 'class', classCode: T.code }, late.token)).kind, 'class');
ts = await call('GET', `/api/classes/${T.code}`, null, A.token);
assert.equal(ts.rows.length, 32); assert.equal(ts.rows[0].nickname, 'Student C'); assert.equal(ts.rows[0].score, classScore); assert.equal(ts.rows[0].done, true);
ok(`třída: 30 žáků + pozdní příchod, živé pořadí (${ts.rows.length} řádků, 1. ${classScore} b.)`);

// učitel skryje přezdívku a odebere žáka
const m05 = ts.members.find((m) => m.nickname === 'Žák 05');
const m06 = ts.members.find((m) => m.nickname === 'Žák 06');
assert.equal((await call('POST', `/api/classes/${T.code}/member`, { id: m05.id, action: 'hide' }, A.token)).ok, true);
assert.equal((await call('POST', `/api/classes/${T.code}/member`, { id: m06.id, action: 'remove' }, A.token)).ok, true);
cs = await call('GET', `/api/classes/${T.code}`, null, C.token);
assert.ok(!cs.rows.some((r) => r.nickname === 'Žák 05' || r.nickname === 'Žák 06'));
assert.ok(cs.rows.some((r) => r.nickname === null && r.anon === m05.no));
const k06 = kids[5];
assert.equal((await call('POST', '/api/classes/join', { code: T.code }, k06.token)).error, 'removed');
assert.equal((await call('GET', `/api/classes/${T.code}`, null, k06.token)).member.removed, true);
ok('třída: skrytá přezdívka = „Žák N“, odebraný žák není v pořadí a nemůže se vrátit');

// vtipné komentáře: ve třídě výchozí vypnuto = 3. nápověda věcná; po zapnutí učitelem vtip (jen u zemí, které vtip mají)
for (const level of [2, 3]) await call('POST', `/api/classes/${T.code}/hint`, { round: 1, level }, A.token);
let ls = await call('POST', '/api/daily/start', { kind: 'class', classCode: T.code }, late.token);
let h3;
for (const level of [1, 2, 3]) h3 = (await call('POST', '/api/daily/hint', { resultId: ls.resultId, round: 1, level }, late.token)).hint;
assert.equal(h3.level, 3); assert.ok(!h3.quip, 'vtip ve třídě s vypnutými komentáři');
assert.equal((await call('POST', `/api/classes/${T.code}/settings`, { humor: true }, A.token)).humor, true);
ls = await call('POST', '/api/daily/start', { kind: 'class', classCode: T.code }, late.token);
assert.equal(ls.humor, true);
const hasQuip = new RegExp(`^  ${classCodes[0]}: \\[`, 'm').test(fs.readFileSync(new URL('../shared/texts/humor.cs.ts', import.meta.url), 'utf8'));
assert.equal(!!ls.hints[2].quip, hasQuip); assert.equal(ls.hints[2].text.en, h3.text.en);
ok(`třída: vtipy vypnuté = věcná 3. nápověda, zapnuté = ${hasQuip ? 'vtip' : 'věcná (země bez vtipu)'} (${classCodes[0]})`);

// konec hry: pořadí + nejtěžší země (jen učitel), žáci už nezačnou
assert.equal((await call('POST', `/api/classes/${T.code}/end`, {}, A.token)).ok, true);
ts = await call('GET', `/api/classes/${T.code}`, null, A.token);
assert.equal(ts.status, 'ended'); assert.ok(ts.hardest.length > 0 && ts.hardest.length <= 5);
assert.ok(ts.hardest[0].hitRate <= ts.hardest[ts.hardest.length - 1].hitRate);
assert.ok(!('hardest' in (await call('GET', `/api/classes/${T.code}`, null, C.token))));
const lateKid = await call('POST', '/api/players', { nickname: 'Pozdější Pavla' });
await call('POST', '/api/classes/join', { code: T.code }, lateKid.token);
assert.equal((await call('POST', '/api/daily/start', { kind: 'class', classCode: T.code }, lateKid.token)).error, 'no_class');
ok(`konec hry: nejtěžší ${ts.hardest.map((h) => `${h.code} ${Math.round(h.hitRate * 100)} %`).join(', ')}`);

// další hodina: nová hra, celkové pořadí sčítá obě
cl = await call('POST', `/api/classes/${T.code}/start`, { continents: ['oceania'], count: 15, limitMs: 0 }, A.token);
s = await call('POST', '/api/daily/start', { kind: 'class', classCode: T.code }, C.token);
assert.equal(s.limitMs, null); assert.ok(s.total <= 15 && s.total > 0);
assert.equal((await call('POST', '/api/daily/timeout', { resultId: s.resultId, round: 1 }, C.token)).error, 'no_limit');
const oc = JSON.parse(d1(`SELECT codes FROM class_sessions WHERE id='${cl.session}'`)[0].codes);
g = await call('POST', '/api/daily/guess', { resultId: s.resultId, round: 1, code: oc[0] }, C.token);
const tot = await call('GET', `/api/classes/${T.code}?board=total`, null, A.token);
const cTot = tot.rows.find((r) => r.nickname === 'Student C');
assert.equal(cTot.games, 2); assert.equal(cTot.score, classScore + g.score);
const mine = await call('GET', '/api/classes', null, A.token);
assert.equal(mine.classes[0].code, T.code); assert.equal(mine.classes[0].games, 2);
ok(`další hodina: celkové pořadí za 2 hry (${cTot.score} b.)`);

// Česká edice pro třídu: učitel zvolí téma a počet otázek, body jdou do pořadí třídy
{
  const czData = JSON.parse(fs.readFileSync(new URL('../data/czech-edition.json', import.meta.url), 'utf8'));
  const th = await call('GET', '/api/czech/themes');
  assert.ok(th.themes.some((x) => x.id === 'kraje' && x.items === 14));
  assert.ok(!JSON.stringify(th).includes('Sídlo kraje') && !JSON.stringify(th).includes('"lat"'), 'seznam témat bez odpovědí');
  assert.equal((await call('POST', `/api/classes/${T.code}/start`, { mode: 'czech', theme: 'pivo', count: 10 }, A.token)).error, 'bad_theme');
  assert.equal((await call('POST', `/api/classes/${T.code}/start`, { mode: 'czech', theme: 'kraje', count: 10 }, C.token)).status, 403);
  const cz = await call('POST', `/api/classes/${T.code}/start`, { mode: 'czech', theme: 'kraje', count: 10 }, A.token);
  const czSt = await call('GET', `/api/classes/${T.code}`, null, A.token);
  assert.equal(czSt.session.mode, 'czech'); assert.equal(czSt.session.theme.id, 'kraje'); assert.equal(czSt.session.total, 10);
  assert.ok(!JSON.stringify(czSt).includes('CZ-'), 'stav třídy neprozradí kraje');
  assert.equal((await call('POST', `/api/classes/${T.code}/hint`, { round: 1, level: 1 }, A.token)).error, 'no_hints');
  assert.equal((await call('POST', '/api/daily/start', { kind: 'class', classCode: T.code }, C.token)).error, 'no_class');
  const outsider = await call('POST', '/api/players', { nickname: 'Cizí Cyril' });
  assert.equal((await call('POST', `/api/classes/${T.code}/czech/start`, {}, outsider.token)).error, 'not_member');
  let st = await call('POST', `/api/classes/${T.code}/czech/start`, {}, C.token);
  assert.equal(st.theme.total, 10); assert.equal(st.theme.max, 10000); assert.equal(st.classCode, T.code);
  assert.deepEqual(Object.keys(st.prompt), ['name']);
  const ids = JSON.parse(d1(`SELECT codes FROM class_sessions WHERE id='${cz.session}'`)[0].codes);
  const items = ids.map((x) => czData.themes.kraje.items.find((q) => q.id === x));
  assert.equal(st.prompt.name, items[0].name);
  let exp = 0;
  for (let i = 0; i < 10; i++) {
    const right = i % 3 !== 1;
    const code = right ? ids[i] : czData.themes.kraje.items.find((q) => q.id !== ids[i]).id;
    st = await call('POST', `/api/classes/${T.code}/czech/answer`, { round: i + 1, code }, C.token);
    assert.equal(st.status, 200, JSON.stringify(st));
    exp += right ? 1000 : 0;
    if (i === 0) assert.equal((await call('POST', `/api/classes/${T.code}/czech/answer`, { round: 1, code }, C.token)).error, 'wrong_round');
  }
  assert.equal(st.done, true); assert.equal(st.score, exp);
  // žák uprostřed hry: pořadí ukazuje postup
  const kid = kids[0];
  await call('POST', `/api/classes/${T.code}/czech/start`, {}, kid.token);
  await call('POST', `/api/classes/${T.code}/czech/answer`, { round: 1, code: ids[0] }, kid.token);
  const sb = await call('GET', `/api/classes/${T.code}`, null, A.token);
  assert.equal(sb.rows[0].nickname, 'Student C'); assert.equal(sb.rows[0].score, exp); assert.equal(sb.rows[0].done, true);
  const kr = sb.rows.find((r) => r.nickname === 'Žák 01'); assert.equal(kr.progress, 1); assert.equal(kr.done, false);
  // konec: nejtěžší otázky pro učitele, nový žák už nezačne, rozehraný dohraje
  await call('POST', `/api/classes/${T.code}/end`, {}, A.token);
  const ended = await call('GET', `/api/classes/${T.code}`, null, A.token);
  assert.ok(ended.hardestCz.length > 0 && ended.hardestCz[0].avgPoints <= ended.hardestCz[ended.hardestCz.length - 1].avgPoints);
  assert.equal((await call('POST', `/api/classes/${T.code}/czech/start`, {}, kids[1].token)).error, 'no_class');
  assert.equal((await call('POST', `/api/classes/${T.code}/czech/answer`, { round: 2, code: ids[1] }, kid.token)).status, 200);
  // celkové pořadí sčítá i českou hru; do páteční edice ani žebříčku nic nejde
  const tot3 = await call('GET', `/api/classes/${T.code}?board=total`, null, A.token);
  const c3 = tot3.rows.find((r) => r.nickname === 'Student C');
  assert.equal(c3.games, 3); assert.equal(c3.score, cTot.score + exp);
  assert.equal(d1(`SELECT COUNT(*) AS n FROM czech_results`)[0].n, 0);
  // téma s méně položkami: víc otázek, než má, nedostane
  await call('POST', `/api/classes/${T.code}/start`, { mode: 'czech', theme: 'dovolena', count: 10 }, A.token);
  assert.equal((await call('GET', `/api/classes/${T.code}`, null, A.token)).session.total, czData.themes.dovolena.items.length);
  await call('POST', `/api/classes/${T.code}/end`, {}, A.token);
  ok(`česká edice ve třídě: 10 otázek (kraje), ${exp} b., pořadí a celkové pořadí, bez nápověd, mimo páteční edici`);
}

// výsledky tříd nejdou do veřejného žebříčku ani do série
const meC = await call('GET', '/api/me', null, C.token);
assert.equal(meC.today.world.daily, null); assert.equal(meC.streak, 0);
assert.ok(!(await call('GET', '/api/leaderboard?set=world&period=today')).top.some((x) => x.nickname === 'Student C'));
ok('výsledky třídy: mimo veřejný žebříček i sérii');

// ---------- 5. smazání třídy nesmaže odehrané hry ----------
const nC = () => d1(`SELECT COUNT(*) AS n FROM results r JOIN players p ON p.id = r.player_id WHERE p.nickname='Student C'`)[0].n;
const beforeDel = nC();
assert.equal((await call('POST', `/api/classes/${T.code}/delete`, {}, A.token)).ok, true);
assert.equal((await call('GET', `/api/classes/${T.code}`)).error, 'class_not_found');
assert.equal(nC(), beforeDel);
assert.equal(d1(`SELECT COUNT(*) AS n FROM leagues WHERE code='OLDLG2'`)[0].n, 1);
ok('smazání třídy: hry žáků zůstávají, stará liga v databázi také');

// ---------- 6. Česká edice (wrangler dev s --var CZECH_DATE:<pátek>) ----------
// Bonus jen v pátek: odpovědi zná jen server, jeden tip na otázku, jeden pokus za den, mimo žebříček i sérii.
{
  const { czechThemeFor, czechQuestions, kmBetween, cityPoints } = await import('../shared/czech.ts');
  const cz = JSON.parse(fs.readFileSync(new URL('../data/czech-edition.json', import.meta.url), 'utf8'));
  const today = await call('GET', '/api/czech/today');
  const exp = czechThemeFor(cz, today.date);
  if (!exp) {
    assert.equal(today.theme, null);
    assert.equal((await call('POST', '/api/czech/start', {}, B.token)).error, 'no_edition');
    ok(`česká edice: ${today.date} není pátek s tématem → žádná karta (spusť s --var CZECH_DATE:2027-01-01 pro celý test)`);
  } else {
    assert.equal(today.theme.id, exp.id);
    // zadání bez odpovědí: žádné kódy, souřadnice ani položky tématu
    const raw = JSON.stringify(today);
    assert.ok(!('items' in today.theme) && !/"lat"|"lon"|"items"/.test(raw));
    assert.equal((await call('POST', '/api/czech/start', {})).status, 401);
    const qs = czechQuestions(exp.theme, exp.id, today.date);
    const boardB = async () => (await call('GET', '/api/leaderboard?set=world&period=today')).top.find((x) => x.nickname === 'Hráč B')?.score ?? 0;
    const meBefore = await call('GET', '/api/me', null, B.token);
    const lbBefore = await boardB();
    let st = await call('POST', '/api/czech/start', {}, B.token);
    assert.equal(st.round, 1); assert.equal(st.prompt.name, qs[0].name);
    assert.ok(!/"lat"|"lon"|"id":"CZ-|"note"/.test(JSON.stringify(st.prompt)), 'zadání neprozradí odpověď');
    // obnovení = pokračování ve stejné hře
    assert.equal((await call('POST', '/api/czech/start', {}, B.token)).round, 1);
    let expected = 0;
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i];
      let body;
      if (exp.theme.kind === 'city') {
        // 1. otázka přesně, ostatní o ~0,3° vedle
        const off = i === 0 ? 0 : 0.3;
        body = { round: i + 1, lat: q.lat + off, lon: q.lon };
        expected += cityPoints(kmBetween({ lat: body.lat, lon: body.lon }, q));
      } else {
        const right = i % 2 === 0;
        const wrong = exp.theme.items.find((x) => x.id !== q.id).id;
        body = { round: i + 1, code: right ? q.id : wrong };
        expected += right ? 1000 : 0;
      }
      st = await call('POST', '/api/czech/answer', body, B.token);
      assert.equal(st.status, 200, JSON.stringify(st));
      assert.equal(st.answers.length, i + 1);
      // po tipu se ukáže správná odpověď této otázky, ale ne té příští
      assert.equal(st.answers[i].answer.name, q.name);
      if (i + 1 < qs.length) assert.equal(st.prompt.name, qs[i + 1].name);
      // druhý tip na tutéž otázku neprojde
      if (i === 0) assert.equal((await call('POST', '/api/czech/answer', body, B.token)).error, 'wrong_round');
    }
    assert.equal(st.done, true); assert.equal(st.score, expected); assert.equal(st.round, null);
    assert.equal((await call('POST', '/api/czech/answer', { round: 6, code: 'CZ-PR' }, B.token)).error, 'finished');
    // druhý start = jen výsledek, žádný nový pokus
    const again = await call('POST', '/api/czech/start', {}, B.token);
    assert.equal(again.done, true); assert.equal(again.score, expected);
    const t2 = await call('GET', '/api/czech/today', null, B.token);
    assert.deepEqual(t2.result, { score: expected, done: true, answered: 5 });
    // špatný vstup
    const D2 = await call('POST', '/api/players', { nickname: 'Hráč E' });
    await call('POST', '/api/czech/start', {}, D2.token);
    const bad = exp.theme.kind === 'city' ? { round: 1, lat: 'x', lon: 14 } : { round: 1, code: 'XX-YY' };
    assert.equal((await call('POST', '/api/czech/answer', bad, D2.token)).status, 400);
    // mimo žebříček a sérii: výsledek je jen v czech_results
    const meB = await call('GET', '/api/me', null, B.token);
    assert.equal(await boardB(), lbBefore, 'žebříček beze změny');
    assert.equal(meB.streak, meBefore.streak, 'série beze změny');
    assert.equal(d1(`SELECT score FROM czech_results r JOIN players p ON p.id = r.player_id WHERE p.nickname='Hráč B'`)[0].score, expected);
    ok(`česká edice ${today.date} (${exp.id}): 5 otázek, 1 tip, ${expected} b., odpovědi jen na serveru, mimo žebříček`);
  }
}

console.log('\n✔ e2e API passed');
