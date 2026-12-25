// Rychlé testy sdílené logiky: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Atlas, buildHint, roundScore, streakOf, difficulty, matchName, suggest, nicknameProblem, pickDaily, pragueDate, weekStart, shareText, type Data } from '../shared/game.ts';

const data: Data = JSON.parse(fs.readFileSync(new URL('../data/countries.json', import.meta.url), 'utf8'));
const atlas = new Atlas(data);

// skóre
const rs = (hitAttempt: number | null, ms: number, hints: number, x: object = {}) => roundScore({ hitAttempt, ms, hints, ...x });
assert.equal(rs(1, 1000, 0).points, 1200);
assert.equal(rs(2, 30000, 0).points, 600);
assert.equal(rs(3, 30000, 3).points, 0); // 300 − 750 → 0, nikdy záporné
assert.equal(rs(null, 100, 0).points, 0);
assert.equal(rs(1, 14000, 1).points, 1000 + 100 - 150);
// obtížnost: ×1,2 / ×1,4 na základ
assert.equal(rs(1, 30000, 0, { stars: 3 }).points, 1400);
assert.equal(rs(2, 30000, 0, { stars: 2 }).points, 720);
// kombo: 3. trefa na první pokus v řadě ×1,2, strop ×1,5; na 2. pokus kombo neplatí
assert.equal(rs(1, 1000, 0, { streak: 2 }).points, 1440);
assert.equal(rs(1, 1000, 0, { streak: 20 }).points, 1800);
assert.equal(rs(2, 30000, 0, { streak: 5 }).points, 600);
// útěcha za blízký tip
assert.equal(rs(null, 1000, 0, { nearKm: 0 }).points, 200);
assert.equal(rs(null, 1000, 0, { nearKm: 1000 }).points, 100);
assert.equal(rs(null, 1000, 0, { nearKm: 5000 }).points, 0);
assert.equal(rs(null, 1000, 1, { nearKm: 0 }).points, 50);
assert.equal(streakOf([{ outcome: 'hit', attempts: ['A'] }, { outcome: 'miss', attempts: ['A', 'B', 'C'] }, { outcome: 'hit', attempts: ['A'] }, { outcome: 'hit', attempts: ['B'] }]), 2);

// správnost kliku
assert.ok(atlas.isCorrect('FR', 'GF'));
assert.ok(atlas.isCorrect('ES', 'IC'));
assert.ok(!atlas.isCorrect('DK', 'GL'));
assert.ok(!atlas.isCorrect('GF', 'FR'));

// sady
assert.equal(atlas.pool('world').length, 197);
assert.equal(atlas.pool('territories').length, 55);
const d1 = pickDaily(atlas, 'world', '2026-12-19', 's');
assert.equal(new Set(d1).size, 7);
assert.deepEqual(d1, pickDaily(atlas, 'world', '2026-12-19', 's'));
assert.notDeepEqual(d1, pickDaily(atlas, 'world', '2026-12-20', 's'));
// hry 2–5 téhož dne: jiné země, hra 1 se nezměnila
{
  const all = [1, 2, 3, 4, 5].flatMap((g) => pickDaily(atlas, 'territories', '2026-12-19', 's', g));
  assert.equal(new Set(all).size, 35);
  assert.deepEqual(pickDaily(atlas, 'world', '2026-12-19', 's', 1), d1);
}

// názvy
for (const [q, code] of [['česko', 'CZ'], ['Česká republika', 'CZ'], ['czechia', 'CZ'], ['CZECH REPUBLIC', 'CZ'], ['pobrezi slonoviny', 'CI'],
  ['USA', 'US'], ['velka britanie', 'GB'], ['Holandsko', 'NL'], ['spicberky', 'SJ'], ['Malvíny', 'FK'], ['dr kongo', 'CD'], ['Türkiye', 'TR'], ['curacao', 'CW']] as const) {
  assert.equal(matchName(atlas, q), code, q);
}
assert.equal(suggest(atlas, 'gu', 'cs', atlas.pool('mix'))[0].code !== undefined, true);

// nápovědy – výpis pro kontrolu očima
for (const code of ['GF', 'FR', 'CZ', 'JP', 'GL', 'DK', 'EH', 'TW', 'HK', 'VA', 'TK']) {
  const h = [1, 2, 3].map((l) => buildHint(atlas, code, l as 1 | 2 | 3, 'seed').text.cs);
  console.log(code.padEnd(3), h.join('  |  '));
}

// přezdívky
for (const ok of ['Matyáš', 'Picasso', 'Kyselý', 'Dickens fan', 'geo_master', 'Anička 2']) assert.equal(nicknameProblem(ok), null, ok);
for (const bad of ['kurva', 'K0k0t', 'fuuuck', 'xX_sh1t_Xx', 'pica', 'Hitler', 'zmrd123']) assert.equal(nicknameProblem(bad), 'bad', bad);
assert.equal(nicknameProblem('a'), 'length');
assert.equal(nicknameProblem('<script>'), 'chars');

// datum
assert.match(pragueDate(new Date('2026-12-19T23:30:00Z')), /2026-12-20/); // v Praze už je 0:30
assert.equal(weekStart('2026-12-19'), '2026-12-14');

console.log(shareText([{ outcome: 'hit', attempt: 1, hints: 0, points: 1100 }, { outcome: 'hit', attempt: 2, hints: 1, points: 500 }, { outcome: 'miss', attempt: 3, hints: 2, points: 0 }], 1600, '2026-12-19', 'Svět', 'https://atlas.example', 'cs'));
console.log('✔ shared tests passed');

// ---------- vzdálenost hranic ----------
{
  const { BorderIndex } = await import('../shared/geo.ts');
  const fsx = await import('node:fs');
  const topo = JSON.parse(fsx.readFileSync(new URL('../web/public/world.lo.topo.json', import.meta.url), 'utf8'));
  const bi = new BorderIndex(topo);
  const cap = (c: string): [number, number] => { const x = atlas.get(c).capital; return [x.lon, x.lat]; };
  const d = (a: string, b: string) => Math.round(bi.distanceKm(a, b, cap));
  assert(d('CZ', 'SK') === 0, 'CZ-SK neighbors');
  assert(d('PL', 'DE') === 0, 'PL-DE neighbors');
  const gbfr = d('GB', 'FR'); assert(gbfr > 20 && gbfr < 60, `GB-FR ~30 km, got ${gbfr}`);
  const ptpl = d('PT', 'PL'); assert(ptpl > 1700 && ptpl < 2300, `PT-PL ~2000 km, got ${ptpl}`);
  const gi = d('GI', 'ES'); assert(gi < 15, `GI (bod) - ES blízko, got ${gi}`);
  const t0 = performance.now(); d('RU', 'CA'); d('RU', 'US'); d('CA', 'AU');
  console.log('distances: GB-FR', gbfr, 'PT-PL', ptpl, 'GI-ES', gi, 'RU-CA', d('RU', 'CA'), 'worst-case ms', (performance.now() - t0).toFixed(1));
}

// ---------- nápovědy nesmí prozradit cíl ----------
{
  let n = 0;
  for (const c of atlas.data.countries) for (const lvl of [1, 2, 3] as const) {
    const h = buildHint(atlas, c.code, lvl, 'seed');
    for (const x of h.highlight || []) {
      assert.notEqual(x, c.code, `hint ${lvl} pro ${c.code} zvýrazní cíl`);
      assert.ok(!atlas.isCorrect(c.code, x), `hint ${lvl} pro ${c.code} zvýrazní ${x}, který se počítá jako cíl`);
      n++;
    }
  }
  const cz = buildHint(atlas, 'CZ', 2, 'seed');
  assert.ok(cz.highlight?.length === 1 && atlas.get('CZ').neighbors.includes(cz.highlight[0]), 'hint 2 u CZ zvýrazní souseda');
  const ic = buildHint(atlas, 'IC', 1, 'seed');
  assert.deepEqual(ic.highlight, ['ES']);
  console.log('hint highlights ok:', n, '· IC h1:', ic.text.cs, '· CZ h2:', cz.text.cs);
}

// ---------- obtížnost ----------
{
  const dist = [0, 0, 0, 0];
  for (const c of atlas.data.countries) dist[difficulty(atlas, c.code)]++;
  assert.equal(difficulty(atlas, 'US'), 1);
  assert.equal(difficulty(atlas, 'DE'), 1);
  assert.equal(difficulty(atlas, 'VA'), 3);
  console.log('difficulty ★1/★2/★3:', dist.slice(1).join(' / '), '· CZ', difficulty(atlas, 'CZ'), '· TV', difficulty(atlas, 'TV'));
}
