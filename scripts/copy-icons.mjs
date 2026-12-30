// Zkopíruje do web/public jen ty obrázky, které hra opravdu používá:
//  - 3D emoji (Microsoft Fluent Emoji 3D, MIT, balíček @lobehub/fluent-emoji-3d) → web/public/emoji/<kód>.webp
//  - vlajky (flag-icons, MIT) → web/public/flags/<iso>.png (zmenšené, viz níže)
// Spuštění: npm run icons   (po změně emoji ve web/src/icons.ts)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const EMOJI_SRC = path.join(root, 'node_modules/@lobehub/fluent-emoji-3d/assets');
const FLAG_SRC = path.join(root, 'node_modules/flag-icons/flags/4x3');
const EMOJI_OUT = path.join(root, 'web/public/emoji');
const FLAG_OUT = path.join(root, 'web/public/flags');

/** stejné pravidlo jako emojiKey() ve web/src/icons.ts: kódové body bez FE0F, malými písmeny, spojené '-' */
const key = (em) => [...em].map((c) => c.codePointAt(0)).filter((cp) => cp !== 0xfe0f).map((cp) => cp.toString(16).padStart(4, '0')).join('-');
const variants = (em) => {
  const cps = [...em].map((c) => c.codePointAt(0).toString(16).padStart(4, '0'));
  const bare = cps.filter((c) => c !== 'fe0f');
  return [cps.join('-'), bare.join('-'), [...bare, 'fe0f'].join('-')];
};

// všechna emoji z icons.ts (řetězce v uvozovkách, které obsahují obrázkový znak)
const src = fs.readFileSync(path.join(root, 'web/src/icons.ts'), 'utf8');
const emoji = new Set();
for (const m of src.matchAll(/'([^'\n]+)'/g)) if (/\p{Extended_Pictographic}/u.test(m[1]) && [...m[1]].length <= 4) emoji.add(m[1]);

fs.rmSync(EMOJI_OUT, { recursive: true, force: true });
fs.mkdirSync(EMOJI_OUT, { recursive: true });
const missing = [];
for (const em of emoji) {
  const file = variants(em).map((v) => path.join(EMOJI_SRC, v + '.webp')).find((f) => fs.existsSync(f));
  if (!file) { missing.push(em); continue; }
  fs.copyFileSync(file, path.join(EMOJI_OUT, key(em) + '.webp'));
}
if (missing.length) { console.error('✖ chybí 3D emoji:', missing.join(' ')); process.exit(1); }

// vlajky pro všechny kódy na mapě
const topo = JSON.parse(fs.readFileSync(path.join(root, 'web/public/world.lo.topo.json'), 'utf8'));
const codes = Object.values(topo.objects).flatMap((o) => o.geometries).map((g) => String(g.id ?? g.properties?.code).toLowerCase());
fs.rmSync(FLAG_OUT, { recursive: true, force: true });
fs.mkdirSync(FLAG_OUT, { recursive: true });
// Vlajky jsou ve hře jen 22–24 px široké a některá SVG mají kvůli znakům přes 100 kB (Srbsko 180 kB).
// Proto se převádějí na malé PNG 72×54 (3× ostřejší než zobrazení, 4:3). PNG místo WebP: zobrazí ho každý prohlížeč
// a nová přípona obejde případné staré odpovědi v cache (u WebP se v Safari ukazovaly otazníky).
// sharp přichází s wranglerem (miniflare); kdyby chyběl: npm i -D sharp
let sharp;
try { sharp = createRequire(import.meta.url)('sharp'); } catch { console.error('✖ chybí balíček sharp (npm i -D sharp)'); process.exit(1); }
let flags = 0;
for (const c of codes) {
  const f = path.join(FLAG_SRC, c + '.svg');
  if (!fs.existsSync(f)) continue;
  await sharp(f, { density: 300 }).resize(72, 54, { fit: 'cover' }).png({ palette: true, quality: 90, compressionLevel: 9 }).toFile(path.join(FLAG_OUT, c + '.png'));
  flags++;
}
console.log(`✔ ${emoji.size} emoji, ${flags} vlajek`);
