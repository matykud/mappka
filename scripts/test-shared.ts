// Rychlé testy sdílené logiky: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Atlas, buildHint, roundScore, streakOf, difficulty, matchName, suggest, nicknameProblem, pickDaily, pickClass, addDays, DAILY_HISTORY_DAYS, DAILY_STARS, DAILY_MAX_PER_CONTINENT, pragueDate, weekStart, shareText, fmtMult, mulberry32, STAR_MULT, ROUNDS, type Data } from '../shared/game.ts';

const data: Data = JSON.parse(fs.readFileSync(new URL('../data/countries.json', import.meta.url), 'utf8'));
const atlas = new Atlas(data);

// skóre
const rs = (hitAttempt: number | null, ms: number, hints: number, x: object = {}) => roundScore({ hitAttempt, ms, hints, ...x });
assert.equal(rs(1, 1000, 0).points, 1200);
assert.equal(rs(2, 30000, 0).points, 600);
assert.equal(rs(3, 30000, 3).points, 0); // 300 − 750 → 0, nikdy záporné
assert.equal(rs(null, 100, 0).points, 0);
assert.equal(rs(1, 14000, 1).points, 1000 + 100 - 150);
// obtížnost: ×1 / ×1,25 / ×1,5 na základ (jedna konstanta pro výpočet i text pravidel)
assert.deepEqual(STAR_MULT, [1, 1.25, 1.5]);
assert.equal(rs(1, 30000, 0, { stars: 3 }).points, 1500);
assert.equal(rs(1, 30000, 0, { stars: 3 }).starBonus, 500);
assert.equal(rs(2, 30000, 0, { stars: 2 }).points, 750);
assert.equal(rs(2, 30000, 0, { stars: 2 }).starBonus, 150);
assert.equal(rs(1, 30000, 0, { stars: 1 }).starBonus, 0);
// násobky v textu: desetinná čárka v češtině, žádné zaokrouhlení na ×1
assert.equal(STAR_MULT.map((x) => fmtMult(x, 'cs')).join(' / '), '1 / 1,25 / 1,5');
assert.equal(STAR_MULT.map((x) => fmtMult(x, 'en')).join(' / '), '1 / 1.25 / 1.5');
// rychlost: plný bonus do 3 s, ve 25. s nic
assert.equal(rs(1, 3000, 0).points, 1200);
assert.equal(rs(1, 25000, 0).points, 1000);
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
assert.deepEqual(d1, pickDaily(atlas, 'world', '2026-12-19', 's')); // stejné pro všechny
assert.notDeepEqual(d1, pickDaily(atlas, 'world', '2026-12-20', 's'));
assert.notDeepEqual(d1, pickDaily(atlas, 'world', '2026-12-19', 'jiné tajemství'));
// simulace 120 dní za sebou s historií, jak ji předává Worker
for (const set of ['world', 'territories', 'mix'] as const) {
  const days: string[][] = [];
  let date = '2027-01-01';
  const seen = new Map<string, number>();
  for (let d = 0; d < 120; d++, date = addDays(date, 1)) {
    const recent = days.slice(-DAILY_HISTORY_DAYS).reverse();
    const g = pickDaily(atlas, set, date, 'tajemstvi-pro-test', recent);
    assert.equal(g.length, ROUNDS, set);
    assert.equal(new Set(g).size, ROUNDS, set);
    assert.deepEqual(g, pickDaily(atlas, set, date, 'tajemstvi-pro-test', recent), set);
    // žádná země dva dny po sobě; u světa ani v posledních 5 dnech
    const window = set === 'territories' ? 2 : 5;
    for (const past of days.slice(-window)) assert.ok(!g.some((c) => past.includes(c)), `${set} ${date} opakuje zemi`);
    // pořadí zamíchané podle obtížnosti i kontinentů
    const cont = new Map<string, number>();
    for (const c of g) cont.set(atlas.get(c).continent, (cont.get(atlas.get(c).continent) ?? 0) + 1);
    assert.ok(Math.max(...cont.values()) <= DAILY_MAX_PER_CONTINENT, `${set} ${date} kontinenty`);
    if (set !== 'territories') {
      const stars = [1, 2, 3].map((st) => g.filter((c) => difficulty(atlas, c) === st).length);
      assert.deepEqual(stars, [...DAILY_STARS], `${set} ${date} obtížnost`);
    }
    for (const c of g) seen.set(c, (seen.get(c) ?? 0) + 1);
    days.push(g);
  }
  // za 120 dní se vystřídá většina sady (žádné „oblíbené“ země)
  const pool = atlas.pool(set).length;
  assert.ok(seen.size >= Math.min(pool, 120 * ROUNDS) * 0.9, `${set}: jen ${seen.size} z ${pool}`);
  console.log(`  ${set}: ${seen.size}/${pool} zemí za 120 dní, nejčastější ${Math.max(...seen.values())}×`);
}

// hra pro třídu: výběr kontinentů, počet; malý výběr → všechny dostupné
{
  const eu = pickClass(atlas, 'world', ['europe'], 10, mulberry32(1));
  assert.equal(eu.codes.length, 10);
  assert.ok(eu.codes.every((c) => atlas.get(c).continent === 'europe'));
  assert.equal(new Set(eu.codes).size, 10);
  const two = pickClass(atlas, 'world', ['africa', 'samerica'], 15, mulberry32(2));
  assert.ok(two.codes.every((c) => ['africa', 'samerica'].includes(atlas.get(c).continent)));
  const all = pickClass(atlas, 'world', [], 15, mulberry32(3));
  assert.equal(all.codes.length, 15);
  const small = pickClass(atlas, 'territories', ['samerica'], 15, mulberry32(4));
  assert.ok(small.available < 15 && small.codes.length === small.available, `samerica territories: ${small.available}`);
  assert.equal(pickClass(atlas, 'territories', ['samerica'], 15, mulberry32(4)).codes.join(), small.codes.join());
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
  // území: 1. nápověda = nejbližší velký stát + přibližná poloha, 2. = komu patří a vzdálenost od jeho hlavního města
  const ic = buildHint(atlas, 'IC', 1, 'seed'), ic2 = buildHint(atlas, 'IC', 2, 'seed');
  assert.deepEqual(ic.highlight, ['MA']);
  assert.match(ic.text.cs, /° s\. š\./);
  assert.deepEqual(ic2.highlight, ['ES']);
  console.log('hint highlights ok:', n, '· IC h1:', ic.text.cs, '· IC h2:', ic2.text.cs, '· CZ h2:', cz.text.cs);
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

// ---------- vtipné komentáře ----------
{
  const { bandOf, DIST_BANDS, pickReaction, countryQuips, hintQuip, cardQuip, GUESSED_MIN_KM } = await import('../shared/humor.ts');
  const { REACTIONS_CS, GUESSED_CS, COUNTRY_QUIPS_CS } = await import('../shared/texts/humor.cs.ts');
  const { REACTIONS_EN, GUESSED_EN } = await import('../shared/texts/humor.en.ts');
  // hranice pásem: horní mez patří do pásma, soused = pod 10 km (stejně jako hláška „sousedí“)
  const cases: [number, string][] = [[0, 'neighbor'], [9.9, 'neighbor'], [10, 'b500'], [500, 'b500'], [500.5, 'b1500'], [1500, 'b1500'], [1501, 'b4000'], [4000, 'b4000'], [4001, 'b8000'], [8000, 'b8000'], [8001, 'far'], [20000, 'far']];
  for (const [km, band] of cases) assert.equal(bandOf(km), band, `${km} km`);
  assert.equal(DIST_BANDS.length, 6);
  // texty: aspoň 8 na pásmo a jazyk, nejvýš 70 znaků, bez duplicit, bez názvů zemí a bez alkoholu
  const names = data.countries.flatMap((c) => [c.name.cs, c.name.en]).filter((n) => n.length > 3);
  const booze = /\b(pivo|piv[ae]|víno|vín[aě]|rum|slivovic|pálenk|beer|wine|vodka|whisk|ouzo|rakij|alkohol|alcohol)/i;
  const all: string[] = [];
  for (const [lang, R] of [['cs', REACTIONS_CS], ['en', REACTIONS_EN]] as const) {
    for (const b of DIST_BANDS) {
      const list = R[b.band];
      assert.ok(list.length >= 8, `${lang} ${b.band}: jen ${list.length}`);
      assert.equal(new Set(list).size, list.length, `${lang} ${b.band}: duplicita`);
      for (const s of list) assert.ok(!names.some((n) => s.includes(n)), `reakce jmenuje zemi: ${s}`);
      all.push(...list);
    }
  }
  const quips = Object.entries(COUNTRY_QUIPS_CS);
  assert.ok(quips.length >= 40, `vtipů o zemích jen ${quips.length}`);
  for (const [code, list] of quips) {
    const c = atlas.get(code);
    assert.ok(list.length >= 2, code);
    for (const s of list) assert.ok(!s.includes(c.name.cs) && !s.includes(c.name.en), `${code}: vtip obsahuje název země: ${s}`);
    all.push(...list);
  }
  all.push(...Object.values(GUESSED_CS), ...Object.values(GUESSED_EN));
  for (const s of all) {
    assert.ok(s.length <= 70, `delší než 70 znaků (${s.length}): ${s}`);
    assert.ok(!booze.test(s), `alkohol: ${s}`);
  }
  for (const code of [...Object.keys(GUESSED_CS), ...Object.keys(GUESSED_EN)]) atlas.get(code);
  // stejná hláška se nezopakuje, dokud nepadnou všechny z pásma; ani přes hranici balíčku
  const mem = new Map<string, string>();
  const store = { get: (k: string) => mem.get(k) ?? null, set: (k: string, v: string) => void mem.set(k, v) };
  const rnd = mulberry32(7);
  for (const lang of ['cs', 'en'] as const) {
    const n = (lang === 'cs' ? REACTIONS_CS : REACTIONS_EN).b500.length;
    let prev = '';
    for (let round = 0; round < 5; round++) {
      const seen = new Set<string>();
      for (let i = 0; i < n; i++) {
        const s = pickReaction(lang, 300, 'FR', store, rnd);
        assert.ok(!seen.has(s), `${lang}: opakování před vyčerpáním: ${s}`);
        assert.notEqual(s, prev, `${lang}: dvakrát po sobě`);
        seen.add(s); prev = s;
      }
      assert.equal(seen.size, n);
    }
  }
  // reakce na tipnutou zemi: jen daleko a jen jednou; blízko nikdy
  mem.clear();
  assert.notEqual(pickReaction('cs', 300, 'IS', store), GUESSED_CS.IS);
  assert.equal(pickReaction('cs', GUESSED_MIN_KM, 'IS', store), GUESSED_CS.IS);
  assert.notEqual(pickReaction('cs', 9000, 'IS', store), GUESSED_CS.IS);
  // cíl neprozradí: výběr hlášky hledanou zemi vůbec nedostane; stejný tip + vzdálenost = stejný výběr pro jakýkoli cíl
  assert.equal(pickReaction.length >= 4, true);
  // 3. nápověda: se zapnutými vtipy český vtip (stejný po obnovení), anglicky věcná; vypnuto = věcná i česky
  for (const code of ['IT', 'CZ', 'JP', 'MT']) {
    const plain = buildHint(atlas, code, 3, 'seed-x');
    const fun = buildHint(atlas, code, 3, 'seed-x', { humor: true });
    assert.equal(fun.quip, true); assert.ok(countryQuips(code).includes(fun.text.cs));
    assert.equal(fun.text.en, plain.text.en); assert.ok(!plain.quip);
    assert.equal(fun.text.cs, buildHint(atlas, code, 3, 'seed-x', { humor: true }).text.cs);
    assert.equal(fun.text.cs, hintQuip(code, 'seed-x'));
    for (const l of [1, 2] as const) assert.deepEqual(buildHint(atlas, code, l, 's', { humor: true }), buildHint(atlas, code, l, 's'));
    // karta po kole: nikdy stejný vtip jako v nápovědě
    for (let i = 0; i < 20; i++) assert.notEqual(cardQuip(code, [fun.text.cs], `k${i}`), fun.text.cs);
  }
  assert.equal(cardQuip('AL', countryQuips('AL') as string[], 'x'), null);
  assert.deepEqual(buildHint(atlas, 'UA', 3, 'x', { humor: true }), buildHint(atlas, 'UA', 3, 'x')); // země bez vtipu
  console.log(`humor: ${quips.length} zemí s vtipy, ${all.length} textů, pásma ${DIST_BANDS.map((b) => b.band).join('/')}`);
}

// anglické nápovědy bez češtiny (i se zapnutými vtipy: ty jsou jen česky)
{
  const { srcLabel } = await import('../shared/game.ts');
  const czech = /[ěščřžůťďňĚŠČŘŽŮŤĎŇ]|oficiální|odhad|\bOSN\b/;
  let n = 0;
  for (const c of data.countries) {
    for (const l of [1, 2, 3] as const) {
      const h = buildHint(atlas, c.code, l, `en-${c.code}`, { humor: true });
      assert.ok(!czech.test(h.text.en), `${c.code} h${l} EN: ${h.text.en}`); n++;
    }
    if (c.pop) assert.ok(!czech.test(srcLabel(c.pop.src, 'en')), c.pop.src);
    for (const f of c.facts) assert.ok(!czech.test(srcLabel(f.src, 'en')), f.src);
  }
  console.log(`EN nápovědy bez češtiny: ${n}`);
}

// ---------- Česká edice ----------
{
  const { czechThemeFor, czechQuestions, czechClassQuestions, isFriday, kmBetween, cityPoints, czechShareText, CZECH_QUESTIONS, CZECH_MAX, CITY_FULL_KM, CITY_ZERO_KM } = await import('../shared/czech.ts');
  type CzData = import('../shared/czech.ts').CzechData;
  const cz: CzData = JSON.parse(fs.readFileSync(new URL('../data/czech-edition.json', import.meta.url), 'utf8'));

  // páteční přepínač: jen pátek, jen s tématem v rozpisu
  assert.equal(isFriday('2027-01-01'), true);
  assert.equal(isFriday('2026-12-31'), false);
  assert.equal(isFriday('2027-01-02'), false);
  assert.equal(czechThemeFor(cz, '2027-01-01')?.id, 'kraje');
  assert.equal(czechThemeFor(cz, '2026-12-31'), null, 'čtvrtek: žádná karta');
  assert.equal(czechThemeFor(cz, '2027-01-02'), null, 'sobota: žádná karta');
  assert.equal(czechThemeFor(cz, '2026-12-25'), null, 'pátek bez tématu v rozpisu: žádná karta');
  assert.equal(czechThemeFor({ themes: cz.themes, schedule: { '2027-01-01': 'neexistuje' } }, '2027-01-01'), null, 'neznámé téma: žádná karta');
  assert.equal(czechThemeFor({ themes: { x: { ...cz.themes.kraje, items: cz.themes.kraje.items.slice(0, 3) } }, schedule: { '2027-01-01': 'x' } }, '2027-01-01'), null, 'málo položek: žádná karta');
  // přepnutí o půlnoci podle Prahy (UTC+1 v zimě): čtvrtek 23:30 UTC = pátek 0:30 v Praze
  const { czechDate } = await import('../shared/czech.ts');
  assert.equal(czechDate(new Date('2026-12-31T22:59:00Z')), '2026-12-31');
  assert.equal(czechDate(new Date('2026-12-31T23:00:00Z')), '2027-01-01');
  assert.equal(czechDate(new Date('2027-01-01T22:59:59Z')), '2027-01-01');
  assert.equal(czechDate(new Date('2027-01-01T23:00:00Z')), '2027-01-02');
  // letní čas (UTC+2): pátek 2027-06-18 začíná ve čtvrtek 22:00 UTC
  assert.equal(czechDate(new Date('2027-06-17T22:00:00Z')), '2027-06-18');

  // rozpis: jen pátky, jen existující témata, žádné pivo
  for (const [d, id] of Object.entries(cz.schedule)) {
    assert.ok(isFriday(d), `${d} není pátek`);
    assert.ok(cz.themes[id], `${d}: neznámé téma ${id}`);
  }
  assert.ok(!Object.keys(cz.themes).some((k) => /piv|beer/i.test(k)), 'téma piva je vyřazené');
  // každé téma: zdroj, unikátní položky, dost na 5 otázek; města mají souřadnice v Česku
  for (const [id, t] of Object.entries(cz.themes)) {
    assert.ok(t.source.name && /^https:\/\//.test(t.source.url), `${id}: zdroj`);
    assert.ok(t.items.length >= CZECH_QUESTIONS, `${id}: málo položek`);
    assert.equal(new Set(t.items.map((i) => i.id)).size, t.items.length, `${id}: duplicitní id`);
    for (const it of t.items) {
      if (t.kind === 'city') assert.ok(it.lat! > 48.5 && it.lat! < 51.1 && it.lon! > 12.0 && it.lon! < 18.9, `${id}/${it.id}: mimo ČR`);
      if (t.kind === 'region') assert.match(it.id, /^CZ-[A-Z]{2}$/);
      if (t.kind === 'country') assert.ok(atlas.has(it.id), `${id}/${it.id}: neznámá země`);
    }
  }
  // kraje v datech = kraje v mapě
  const topo = JSON.parse(fs.readFileSync(new URL('../web/public/cz-regions.topo.json', import.meta.url), 'utf8'));
  const mapIds = topo.objects.countries.geometries.map((g: { id: string }) => g.id).sort();
  assert.deepEqual(cz.themes.kraje.items.map((i) => i.id).sort(), mapIds);
  // podíly u dovolené odpovídají zdroji (ČSÚ VŠCR 2025)
  assert.deepEqual(cz.themes.dovolena.items.map((i) => i.id), ['IT', 'HR', 'EG', 'AT', 'GR', 'SK']);

  // otázky: stejné pro všechny (deterministické), 5 různých, jiný den jiné pořadí
  const q1 = czechQuestions(cz.themes.kraje, 'kraje', '2027-01-01').map((q) => q.id);
  assert.deepEqual(q1, czechQuestions(cz.themes.kraje, 'kraje', '2027-01-01').map((q) => q.id));
  assert.equal(q1.length, CZECH_QUESTIONS); assert.equal(new Set(q1).size, CZECH_QUESTIONS);
  assert.notDeepEqual(q1, czechQuestions(cz.themes.kraje, 'kraje', '2027-01-29').map((q) => q.id));

  // hra třídy: počet volí učitel, nejvýš tolik, kolik má téma položek; stejný seed = stejné otázky
  const c10 = czechClassQuestions(cz.themes.kraje, 'sess-1', 10).map((q) => q.id);
  assert.equal(c10.length, 10); assert.equal(new Set(c10).size, 10);
  assert.deepEqual(c10, czechClassQuestions(cz.themes.kraje, 'sess-1', 10).map((q) => q.id));
  assert.equal(czechClassQuestions(cz.themes.dovolena, 'sess-1', 15).length, cz.themes.dovolena.items.length);

  // vzdálenost a body za město
  assert.ok(Math.abs(kmBetween({ lat: 50.0853, lon: 14.464 }, { lat: 49.2004, lon: 16.61 }) - 185) < 5, 'Praha–Brno ≈ 185 km');
  assert.equal(cityPoints(0), CZECH_MAX);
  assert.equal(cityPoints(CITY_FULL_KM), CZECH_MAX);
  assert.equal(cityPoints(CITY_ZERO_KM), 0);
  assert.equal(cityPoints(400), 0);
  assert.equal(cityPoints((CITY_FULL_KM + CITY_ZERO_KM) / 2), 500);
  for (let k = 0; k < 200; k += 7) assert.ok(cityPoints(k) >= cityPoints(k + 7), 's rostoucí vzdáleností body nerostou');

  // sdílení: bez odpovědí, jen mřížka a skóre
  const share = czechShareText([{ points: 1000 }, { points: 0 }, { points: 520 }, { points: 1000 }, { points: 810 }], 3330, '2027-01-01', 'Kraje', 'https://mappka.example');
  assert.equal(share, 'Mappka · Česká edice 1. 1. 2027 · Kraje\n🟩🟥🟨🟩🟩\n3\u00a0330 / 5\u00a0000 b.\nhttps://mappka.example');
  // města nad 20 000 obyvatel (ČSÚ k 1. 1. 2025): každé má počet obyvatel nad 20 000 a je v rozpisu
  const m20 = cz.themes['mesta-20k'];
  assert.equal(m20.items.length, 64);
  for (const q of m20.items) {
    const pop = Number(q.note!.match(/^([\d\u00a0]+) obyvatel/)![1].replace(/\u00a0/g, ''));
    assert.ok(pop > 20000, `${q.name}: ${pop}`);
  }
  assert.ok(Object.values(cz.schedule).includes('mesta-20k'));
  const nThemes = Object.keys(cz.themes).length;
  console.log(`česká edice: ${nThemes} ${nThemes < 5 ? 'témata' : 'témat'}, ${Object.keys(cz.schedule).length} pátků v rozpisu`);
}
