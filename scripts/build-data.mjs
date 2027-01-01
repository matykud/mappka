// Sestaví data/countries.json a web/public/world.topo.json
// z Natural Earth 1:50m (admin-0), data/src/entities.tsv, data/src/economy.mjs a API Světové banky.
// Spuštění: npm run data   (stažené zdroje se cachují v data/raw)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology } from 'topojson-server';
import { presimplify, simplify, quantile } from 'topojson-simplify';
import { neighbors, feature, quantize, mergeArcs } from 'topojson-client';
import { geoArea, geoBounds, geoCentroid, geoDistance, geoLength } from 'd3-geo';
import { GROUPS, FACTS } from '../data/src/economy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = (f) => path.join(root, 'data/raw', f);

async function cached(file, url) {
  if (!fs.existsSync(raw(file))) {
    console.log('↓', url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    fs.writeFileSync(raw(file), Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(raw(file), 'utf8'));
}

// ---------- 1. entity table ----------
const rows = fs.readFileSync(path.join(root, 'data/src/entities.tsv'), 'utf8').split('\n').filter((l) => /^[A-Z]/.test(l));
const split = (s) => (s ? s.split(';').map((x) => x.trim()).filter(Boolean) : []);
const entities = rows.map((line) => {
  const c = line.split('|');
  const [code, type, owner, integral, cs, en, capCs, capEn, lat, lon, region, aCs, aEn, status, gen] = c;
  return {
    code, type, owner: owner || null, integral: integral === '1',
    name: { cs, en }, aliases: { cs: split(aCs), en: split(aEn) },
    capital: { cs: capCs, en: capEn, lat: +lat, lon: +lon },
    region, status: status || null, gen: gen || null,
  };
});
const byCode = new Map(entities.map((e) => [e.code, e]));
if (byCode.size !== entities.length) throw new Error('duplicate code');

const REGIONS = {
  naf: ['Severní Afrika', 'Northern Africa', 'africa'], waf: ['Západní Afrika', 'Western Africa', 'africa'],
  maf: ['Střední Afrika', 'Middle Africa', 'africa'], eaf: ['Východní Afrika', 'Eastern Africa', 'africa'],
  saf: ['Jižní Afrika (region)', 'Southern Africa', 'africa'],
  nam: ['Angloamerika', 'Northern America', 'namerica'], cam: ['Střední Amerika', 'Central America', 'namerica'],
  car: ['Karibik', 'Caribbean', 'namerica'], sam: ['Jižní Amerika', 'South America', 'samerica'],
  cas: ['Střední Asie', 'Central Asia', 'asia'], eas: ['Východní Asie', 'Eastern Asia', 'asia'],
  sas: ['Jižní Asie', 'Southern Asia', 'asia'], sea: ['Jihovýchodní Asie', 'South-Eastern Asia', 'asia'],
  was: ['Jihozápadní Asie (Blízký východ)', 'Western Asia (Middle East)', 'asia'],
  neu: ['Severní Evropa', 'Northern Europe', 'europe'], weu: ['Západní Evropa', 'Western Europe', 'europe'],
  ceu: ['Střední Evropa', 'Central Europe', 'europe'], seu: ['Jižní Evropa', 'Southern Europe', 'europe'],
  see: ['Jihovýchodní Evropa (Balkán)', 'South-Eastern Europe (Balkans)', 'europe'], eeu: ['Východní Evropa', 'Eastern Europe', 'europe'],
  anz: ['Austrálie a Nový Zéland', 'Australia and New Zealand', 'oceania'], mel: ['Melanésie', 'Melanesia', 'oceania'],
  mic: ['Mikronésie', 'Micronesia', 'oceania'], pol: ['Polynésie', 'Polynesia', 'oceania'],
  ant: ['Subantarktické ostrovy', 'Sub-Antarctic islands', 'antarctica'],
};
const CONTINENTS = {
  africa: ['Afrika', 'Africa'], namerica: ['Severní Amerika', 'North America'], samerica: ['Jižní Amerika', 'South America'],
  asia: ['Asie', 'Asia'], europe: ['Evropa', 'Europe'], oceania: ['Austrálie a Oceánie', 'Oceania'], antarctica: ['Antarktida', 'Antarctica'],
};
const STATUSES = {
  'dk-at': ['autonomní území Dánského království', 'autonomous territory of the Kingdom of Denmark'],
  'us-ui': ['nezačleněné území USA', 'unincorporated territory of the United States'],
  'us-cw': ['nezačleněné území USA se statusem společenství (commonwealth)', 'unincorporated U.S. territory (commonwealth)'],
  'fr-dom': ['zámořský departement a region Francie', 'overseas department and region of France'],
  'fr-com': ['zámořské společenství Francie', 'overseas collectivity of France'],
  'fr-nc': ['zvláštní společenství Francie (sui generis)', 'sui generis collectivity of France'],
  'fr-taaf': ['zámořské území Francie', 'overseas territory of France'],
  'uk-ot': ['britské zámořské území', 'British Overseas Territory'],
  'uk-ot-fk': ['britské zámořské území; nárokuje ho Argentina', 'British Overseas Territory; claimed by Argentina'],
  'uk-ot-io': ['britské zámořské území; dohoda z r. 2025 o předání suverenity Mauriciu', 'British Overseas Territory; 2025 agreement to transfer sovereignty to Mauritius'],
  'uk-cd': ['korunní závislé území britské koruny (není součástí Spojeného království)', 'Crown Dependency (not part of the United Kingdom)'],
  'nl-cc': ['konstituční země Nizozemského království', 'constituent country of the Kingdom of the Netherlands'],
  'nl-sm': ['zvláštní obce Nizozemska (Bonaire, Sint Eustatius, Saba)', 'special municipalities of the Netherlands (Bonaire, Sint Eustatius, Saba)'],
  'nz-fa': ['stát ve volném přidružení k Novému Zélandu', 'self-governing state in free association with New Zealand'],
  'nz-t': ['závislé území Nového Zélandu', 'dependent territory of New Zealand'],
  'au-et': ['vnější území Austrálie', 'external territory of Australia'],
  'no-sv': ['součást Norska se zvláštním režimem (Špicberská smlouva)', 'part of Norway under a special regime (Svalbard Treaty)'],
  'fi-ar': ['autonomní oblast Finska', 'autonomous region of Finland'],
  'cn-sar': ['zvláštní administrativní oblast Číny', 'Special Administrative Region of China'],
  'es-ac': ['autonomní společenství Španělska', 'autonomous community of Spain'],
  'es-acity': ['autonomní město Španělska v severní Africe', 'Spanish autonomous city in North Africa'],
  'pt-ar': ['autonomní oblast Portugalska', 'autonomous region of Portugal'],
  eh: ['sporné nesamosprávné území – většinu spravuje Maroko, nárokuje ho Saharská arabská demokratická republika', 'disputed non-self-governing territory – mostly administered by Morocco, claimed by the Sahrawi Republic'],
  partial: ['částečně uznaný stát', 'partially recognised state'],
};

// ---------- 2. Natural Earth geometry ----------
const ne = await cached('ne_50m_admin_0_countries.geojson',
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson');

const A3_FIX = { CYN: 'CY', SOL: 'SO', KAS: 'IN', ATC: null, ATA: 'AQ', IOA: 'IOA' };
// carve-outs: polygons of a parent that fall into a lon/lat box become a separate entity
const CARVE = [
  ['FR', 'GF', [-55, 1, -51, 6.5]], ['FR', 'GP', [-62, 15.8, -60.9, 16.6]], ['FR', 'MQ', [-61.4, 14.3, -60.7, 15]],
  ['FR', 'RE', [55, -21.6, 56, -20.7]], ['FR', 'YT', [44.8, -13.2, 45.4, -12.5]],
  ['NO', 'SJ', [0, 74, 40, 82]], ['NL', 'BQ', [-68.5, 11.9, -68, 12.4]], ['NL', 'BQ', [-63.4, 17.4, -62.8, 17.8]],
  ['ES', 'IC', [-19, 27, -13, 30]], ['PT', 'XAZ', [-32, 36, -24, 40.5]], ['PT', 'XMD', [-17.6, 32, -15.8, 33.3]],
  ['IOA', 'CX', [105, -11, 106.2, -10]], ['IOA', 'CC', [96, -12.6, 97.5, -11.5]],
];
const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const geoms = new Map(); // code -> array of polygons
// entity složené z víc prvků Natural Earth (Somaliland → Somálsko, Severní Kypr → Kypr, Kašmír → Indie):
// jejich společnou hranici je potřeba v topologii sloučit, jinak zůstane uvnitř státu vidět jako čára
const mergedCodes = new Set();
const nePop = {}, neFormal = {}; // jen z prvků, které odpovídají entitě 1:1 (ne sloučené jako Severní Kypr → Kypr)
for (const f of ne.features) {
  const p = f.properties;
  let code = p.ADM0_A3 in A3_FIX ? A3_FIX[p.ADM0_A3] : p.ISO_A2_EH;
  if (code === null) continue;
  if (code === '-99') { console.warn('unmapped', p.NAME); continue; }
  if (!byCode.has(code) && !['AQ', 'IOA'].includes(code)) { console.warn('no entity for', code, p.NAME); continue; }
  if (geoms.has(code)) mergedCodes.add(code);
  geoms.set(code, [...(geoms.get(code) || []), ...polysOf(f.geometry)]);
  if (!(p.ADM0_A3 in A3_FIX)) {
    if (p.POP_EST > 0 && p.POP_YEAR > 0) nePop[code] = { value: Math.round(p.POP_EST), year: p.POP_YEAR, src: 'Natural Earth (odhad World Bank)' };
    if (p.FORMAL_EN) neFormal[code] = p.FORMAL_EN;
  }
}
const inBox = (poly, [x0, y0, x1, y1]) => {
  const ring = poly[0];
  let sx = 0, sy = 0;
  for (const [x, y] of ring) { sx += x; sy += y; }
  const cx = sx / ring.length, cy = sy / ring.length;
  return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
};
for (const [parent, child, box] of CARVE) {
  const polys = geoms.get(parent) || [];
  const take = polys.filter((p) => inBox(p, box));
  if (!take.length) { console.warn(`carve ${parent}->${child}: nothing in box`); continue; }
  geoms.set(parent, polys.filter((p) => !inBox(p, box)));
  geoms.set(child, [...(geoms.get(child) || []), ...take]);
}
geoms.delete('IOA');

const features = {};
for (const [code, polys] of geoms) {
  if (!polys.length) continue;
  features[code] = { type: 'Feature', id: code, properties: {}, geometry: { type: 'MultiPolygon', coordinates: polys } };
}

// sloučené entity vstupují do topologie po jednotlivých mnohoúhelnících, aby topologie našla jejich společné hranice;
// mergeArcs je pak spojí do jednoho tvaru bez vnitřních hranic
const topoInput = [];
for (const [code, f] of Object.entries(features)) {
  if (!mergedCodes.has(code)) { topoInput.push(f); continue; }
  f.geometry.coordinates.forEach((poly, i) => topoInput.push({ type: 'Feature', id: `${code}#${i}`, properties: {}, geometry: { type: 'Polygon', coordinates: poly } }));
}
let topo = topology({ countries: { type: 'FeatureCollection', features: topoInput } }, 5e4);
{
  const out = [], parts = new Map();
  for (const g of topo.objects.countries.geometries) {
    const code = String(g.id).split('#')[0];
    if (!mergedCodes.has(code)) { out.push(g); continue; }
    if (!parts.has(code)) parts.set(code, []);
    parts.get(code).push(g);
  }
  for (const [code, gs] of parts) out.push({ ...mergeArcs(topo, gs), id: code });
  topo.objects.countries.geometries = out;
}
const pre = presimplify(topo);
// Malé ostrovy jsou uzavřený oblouk s jediným koncovým bodem → zjednodušení by z nich udělalo bod s nulovou
// plochou a v hrubé mapě by zmizely (Kanárské ostrovy, Kapverdy, Azory…). Každému uzavřenému oblouku proto
// ponecháme jeho nejdůležitější body (podle váhy Visvalingam), aby zůstal vidět jako malý mnohoúhelník.
const KEEP_RING_POINTS = 7;
for (const arc of pre.arcs) {
  const n = arc.length;
  if (n < 4 || arc[0][0] !== arc[n - 1][0] || arc[0][1] !== arc[n - 1][1]) continue;
  const idx = [];
  for (let i = 1; i < n - 1; i++) if (isFinite(arc[i][2])) idx.push(i);
  idx.sort((a, b) => arc[b][2] - arc[a][2]);
  for (const i of idx.slice(0, KEEP_RING_POINTS)) arc[i][2] = Infinity;
}
// hrubá verze pro oddálený glóbus a pohyb (vykreslování ~10× rychlejší), jemná pro přiblížení a klikání
const lo = quantize(simplify(pre, quantile(pre, 0.08)), 2e4);
topo = quantize(simplify(pre, quantile(pre, 0.5)), 1e5); // quantile p = podíl PONECHANÝCH bodů
// keep small islands: simplify never removes rings entirely in topojson-simplify (rings keep >= 4 points)
const geomsArr = topo.objects.countries.geometries;
const nb = neighbors(geomsArr);
const neighborMap = {};
geomsArr.forEach((g, i) => { neighborMap[g.id] = nb[i].map((j) => geomsArr[j].id); });

fs.writeFileSync(path.join(root, 'web/public/world.topo.json'), JSON.stringify(topo));
fs.writeFileSync(path.join(root, 'web/public/world.lo.topo.json'), JSON.stringify(lo));
const topoSize = fs.statSync(path.join(root, 'web/public/world.topo.json')).size;

// area per code (km²) from the simplified shapes
const areaKm2 = {};
for (const g of geomsArr) areaKm2[g.id] = geoArea(feature(topo, g)) * 6371 * 6371;

// ---------- 2b. zeměpisné údaje vypočtené z mapy (Natural Earth 1:50m, nezjednodušené tvary) ----------
const R = 6371;
const round3 = (x) => { const m = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 2); return Math.round(x / m) * m; };
const geo = {};
for (const [code, f] of Object.entries(features)) {
  const polys = f.geometry.coordinates;
  const area = geoArea(f) * R * R;
  const [[w, s], [e, n]] = geoBounds(f);
  // střed: těžiště největšího mnohoúhelníku (u souostroví a států se zámořím zůstane na hlavní části)
  let big = polys[0], bigA = 0;
  for (const p of polys) { const a = geoArea({ type: 'Polygon', coordinates: p }); if (a > bigA) { bigA = a; big = p; } }
  const [cx, cy] = geoCentroid({ type: 'Polygon', coordinates: big });
  geo[code] = { area: area >= 1 ? round3(area) : Math.round(area * 10) / 10, bbox: [w, s, e, n].map((v) => Math.round(v * 10) / 10), center: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10] };
}
// pobřeží = oblouky hranic, které nesdílí žádný jiný tvar (moře, oceán nebo Kaspické moře / jezero na hranici mapy)
const arcUse = new Map();
const arcsOf = (g) => (g.type === 'Polygon' ? g.arcs.flat() : g.arcs.flat(2));
for (const g of geomsArr) for (const a of new Set(arcsOf(g).map((i) => (i < 0 ? ~i : i)))) arcUse.set(a, (arcUse.get(a) || 0) + 1);
const arcKm = (i) => {
  // délka oblouku ve fine topologii (kvantizované souřadnice → stupně)
  const { scale: [kx, ky], translate: [tx, ty] } = topo.transform;
  let x = 0, y = 0; const pts = [];
  for (const [dx, dy] of topo.arcs[i]) { x += dx; y += dy; pts.push([x * kx + tx, y * ky + ty]); }
  return geoLength({ type: 'LineString', coordinates: pts }) * R;
};
const coastKm = {};
for (const g of geomsArr) coastKm[g.id] = [...new Set(arcsOf(g).map((i) => (i < 0 ? ~i : i)))].filter((a) => arcUse.get(a) === 1).reduce((t, a) => t + arcKm(a), 0);
// státy, jejichž jediné „pobřeží“ je Kaspické moře (bezodtoké jezero) – vnitrozemské; ověřeno podle polohy v mapě níže
const CASPIAN_ONLY = ['KZ', 'TM', 'AZ'];
// nejbližší velký stát (≥ 30 000 km²) k území: nejmenší vzdálenost mezi body obou tvarů
const BIG_KM2 = 30000;
const sample = (code) => { const pts = []; for (const p of features[code].geometry.coordinates) for (const ring of p) for (let i = 0; i < ring.length; i += Math.max(1, Math.floor(ring.length / 400))) pts.push(ring[i]); return pts; };
const samples = new Map();
const pointsOf = (code) => { if (!samples.has(code)) samples.set(code, sample(code)); return samples.get(code); };
function nearestBig(code) {
  const mine = pointsOf(code);
  let best = null, bestKm = Infinity;
  for (const e of entities) {
    if (e.code === code || e.type !== 'S' || !features[e.code] || geo[e.code].area < BIG_KM2) continue;
    const [w, s, ee, n] = geo[e.code].bbox; const [cx, cy] = geo[code].center;
    // rychlé odfiltrování vzdálených (víc než 40° mimo obdélník), pokud obdélník nepřekračuje 180. poledník
    if (w <= ee && (cy < s - 40 || cy > n + 40)) continue;
    let km = Infinity;
    for (const a of mine) for (const b of pointsOf(e.code)) { const d = geoDistance(a, b) * R; if (d < km) km = d; }
    if (km < bestKm) { bestKm = km; best = e.code; }
  }
  return best ? { code: best, km: Math.round(bestKm) } : null;
}

// ---------- 3. World Bank GDP per capita, PPP ----------
const wb = await cached('wb_gdp_ppp.json',
  'https://api.worldbank.org/v2/country/all/indicator/NY.GDP.PCAP.PP.CD?format=json&per_page=20000&date=2019:2025');
const gdp = {};
for (const r of wb[1] || []) {
  if (r.value == null) continue;
  const id = r.country.id; // ISO2 (XK = Kosovo, PS = West Bank and Gaza)
  if (!gdp[id] || +r.date > gdp[id].year) gdp[id] = { value: Math.round(r.value), year: +r.date, src: 'World Bank (WDI)' };
}

// ---------- 4. capital cross-check with Natural Earth populated places ----------
try {
  const pp = await cached('ne_10m_populated_places_simple.geojson',
    'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson');
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const idx = new Map();
  for (const f of pp.features) {
    const p = f.properties;
    for (const n of [p.name, p.nameascii, p.namealt].filter(Boolean)) idx.set(`${p.iso_a2}|${norm(n)}`, [p.longitude, p.latitude]);
  }
  for (const e of entities) {
    const hit = idx.get(`${e.code}|${norm(e.capital.en)}`);
    if (!hit) continue;
    const km = geoDistance(hit, [e.capital.lon, e.capital.lat]) * 6371;
    if (km > 40) console.warn(`capital check ${e.code} ${e.capital.en}: ${km.toFixed(0)} km off (NE ${hit[1].toFixed(2)},${hit[0].toFixed(2)})`);
  }
} catch (err) { console.warn('capital cross-check skipped:', err.message); }

// ---------- 5. assemble ----------
const groupsOf = {};
for (const [k, g] of Object.entries(GROUPS)) for (const m of g.members) {
  if (!byCode.has(m)) throw new Error(`group ${k}: unknown ${m}`);
  (groupsOf[m] ||= []).push(k);
}
for (const k of Object.keys(FACTS)) if (!byCode.has(k)) throw new Error(`facts: unknown ${k}`);

const SMALL_KM2 = 2600;
const sovereign = (c) => ['S', 'P'].includes(byCode.get(c)?.type);
const out = entities.map((e) => {
  const reg = REGIONS[e.region];
  if (!reg) throw new Error(`${e.code}: bad region ${e.region}`);
  if (e.owner && !byCode.has(e.owner)) throw new Error(`${e.code}: bad owner`);
  const hasShape = !!features[e.code];
  const dependents = entities.filter((x) => x.owner === e.code && x.type === 'T').map((x) => x.code);
  const status = e.type === 'P' ? 'partial' : e.status;
  if (status && !STATUSES[status]) throw new Error(`${e.code}: bad status ${status}`);
  const ownParts = new Set(dependents);
  return {
    code: e.code,
    type: e.type,
    ...(e.owner ? { owner: e.owner } : {}),
    ...(e.integral ? { integral: true } : {}),
    name: e.name,
    aliases: e.aliases,
    capital: e.capital,
    ...(e.gen ? { gen: e.gen } : {}),
    region: e.region,
    continent: reg[2],
    ...(status ? { status } : {}),
    neighbors: (neighborMap[e.code] || []).filter((n) => n !== e.code && n !== e.owner && !ownParts.has(n) && byCode.has(n)).sort(),
    dependents,
    shape: hasShape,
    small: !hasShape || areaKm2[e.code] < SMALL_KM2,
    groups: groupsOf[e.code] || [],
    gdp: gdp[e.code] || null,
    facts: (FACTS[e.code] || []).map(([kind, cs, en, src, year]) => ({ kind, cs, en, src, year })),
    ...(geo[e.code] ? { geo: {
      ...geo[e.code],
      coast: CASPIAN_ONLY.includes(e.code) ? 'caspian' : coastKm[e.code] > 5 ? 'sea' : 'none',
      ...(e.type !== 'S' ? { near: nearestBig(e.code) } : {}),
    } } : {}),
    ...(nePop[e.code] ? { pop: nePop[e.code] } : {}),
    ...(neFormal[e.code] ? { formal: neFormal[e.code] } : {}),
  };
});

const meta = {
  generated: new Date().toISOString().slice(0, 10),
  sources: {
    borders: 'Natural Earth 1:50m Admin 0 – Countries (public domain), naturalearthdata.com',
    gdp: 'World Bank WDI, NY.GDP.PCAP.PP.CD (GDP per capita, PPP, current international $)',
    geo: 'rozloha, poloha a pobřeží vypočtené z mapy Natural Earth 1:50m (přibližné); obyvatelé a oficiální název: Natural Earth Admin 0',
  },
  regions: Object.fromEntries(Object.entries(REGIONS).map(([k, [cs, en, continent]]) => [k, { cs, en, continent }])),
  continents: Object.fromEntries(Object.entries(CONTINENTS).map(([k, [cs, en]]) => [k, { cs, en }])),
  statuses: Object.fromEntries(Object.entries(STATUSES).map(([k, [cs, en]]) => [k, { cs, en }])),
  groups: Object.fromEntries(Object.entries(GROUPS).map(([k, g]) => [k, { cs: g.cs, en: g.en, src: g.src, year: g.year }])),
};
fs.writeFileSync(path.join(root, 'data/countries.json'), JSON.stringify({ meta, countries: out }, null, 1));

const missingGdp = out.filter((c) => !c.gdp && c.type !== 'T').map((c) => c.code);
console.log(`✔ ${out.length} entit (${out.filter((c) => sovereign(c.code)).length} států), topo ${(topoSize / 1024).toFixed(0)} kB`);
console.log(`  bez tvaru (jen bod): ${out.filter((c) => !c.shape).map((c) => c.code).join(' ')}`);
console.log(`  malé (bod + tvar):   ${out.filter((c) => c.shape && c.small).map((c) => c.code).join(' ')}`);
console.log(`  státy bez HDP PPP:   ${missingGdp.join(' ')}`);
console.log(`  vnitrozemské (výpočet): ${out.filter((c) => c.geo?.coast !== 'sea' && c.type === 'S').map((c) => c.code + (c.geo?.coast === 'caspian' ? '(K)' : '')).join(' ')}`);
console.log(`  bez počtu obyvatel:  ${out.filter((c) => !c.pop).map((c) => c.code).join(' ')}`);
