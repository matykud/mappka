// Sestaví web/public/cz-regions.topo.json: 14 krajů ČR pro Českou edici.
// Zdroj: Natural Earth 1:10m Admin 1 (volné dílo), výřez jen pro ČR v data/raw/ne_10m_admin_1_cz.geojson.
// Do mapy jdou jen kódy krajů (CZ-JM…) a barva; názvy krajů zná jen server (jsou to odpovědi).
// Spuštění: npm run data:cz
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology } from 'topojson-server';
import { presimplify, simplify, quantile } from 'topojson-simplify';
import { neighbors, feature } from 'topojson-client';
import { geoContains } from 'd3-geo';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = JSON.parse(fs.readFileSync(path.join(root, 'data/raw/ne_10m_admin_1_cz.geojson'), 'utf8'));
const features = src.features.map((f) => ({ type: 'Feature', id: f.properties.iso_3166_2, properties: {}, geometry: f.geometry }));
if (features.length !== 14) throw new Error(`čekám 14 krajů, je ${features.length}`);

let topo = topology({ countries: { type: 'FeatureCollection', features } }, 1e5);
topo = presimplify(topo);
topo = simplify(topo, quantile(topo, 0.35));
// barvy: sousední kraje nikdy stejnou barvou (6 barev palety glóbu)
const geoms = topo.objects.countries.geometries;
const nb = neighbors(geoms);
const order = geoms.map((_, i) => i).sort((a, b) => nb[b].length - nb[a].length);
const col = new Array(geoms.length).fill(-1);
for (const i of order) {
  const used = new Set(nb[i].map((j) => col[j]));
  let k = 0; while (used.has(k)) k++;
  col[i] = k % 6;
}
geoms.forEach((g, i) => { g.properties = { c: col[i] }; });

// kontrola: Praha leží v kraji Praha, ne ve Středočeském (výřez v polygonu)
const fc = feature(topo, topo.objects.countries);
const prague = [14.42, 50.08];
const hits = fc.features.filter((f) => geoContains(f, prague)).map((f) => f.id);
if (hits.length !== 1 || hits[0] !== 'CZ-PR') throw new Error(`Praha padá do: ${hits.join(', ')}`);

const out = path.join(root, 'web/public/cz-regions.topo.json');
fs.writeFileSync(out, JSON.stringify(topo));
console.log('✔', out, `${(fs.statSync(out).size / 1024).toFixed(0)} kB`, geoms.map((g, i) => `${g.id}:${col[i]}`).join(' '));
