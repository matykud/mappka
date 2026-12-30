// Objekty, které „vyskočí“ nad zemí (pixelové sprity z emoji).
// 1) obecně známé symboly (památky, příroda, jídlo, sport) pro vybrané země,
// 2) jinak odvozeno z OVĚŘENÝCH údajů o vývozu v countries.json (ropa → 🛢️, káva → ☕ …),
// 3) jinak podle typu/regionu. Na konec vždy vlajka (u kódů ISO 3166).
import { atlas } from './data';

const KNOWN: Record<string, string[]> = {
  CZ: ['🍺', '🏰', '🚗'], SK: ['🏔️', '🏰', '🚗'], PL: ['🏰', '🥟', '🍎'], DE: ['🥨', '🍺', '🚗'], AT: ['🏔️', '🎻', '⛷️'],
  CH: ['🧀', '🏔️', '⌚'], FR: ['🗼', '🥐', '🍷'], IT: ['🍕', '🏛️', '🛵'], ES: ['💃', '🥘', '⚽'], PT: ['🐟', '⛵', '🍷'],
  GB: ['💂', '☕', '🎡'], IE: ['☘️', '🍺', '🐑'], NL: ['🌷', '🚲', '🧀'], BE: ['🍫', '🧇', '🍟'], DK: ['🧱', '🚲', '🧜'],
  NO: ['🐟', '🏔️', '⛷️'], SE: ['🫎', '🌲', '🎶'], FI: ['🌲', '🧖', '🫎'], IS: ['🌋', '🐴', '🧊'], GR: ['🏛️', '🫒', '⛵'],
  HU: ['🌶️', '♨️', '🏰'], HR: ['⛵', '🏖️', '⚽'], RO: ['🏰', '🧛', '🌻'], UA: ['🌻', '🌾', '🌽'], RU: ['🪆', '❄️', '🐻'],
  TR: ['☕', '🕌', '🎈'], EG: ['🔺', '🐫', '🏺'], MA: ['🐪', '🏜️', '🫖'], KE: ['🦁', '🦒', '🏃'], TZ: ['🦒', '🏔️', '🦓'],
  ZA: ['🦁', '💎', '🍇'], NG: ['🛢️', '🎶', '⚽'], ET: ['☕', '🏃', '⛪'], MG: ['🐒', '🌴', '🍦'], CN: ['🐼', '🏮', '🥢'],
  JP: ['🗻', '🍣', '🎌'], KR: ['📱', '🥢', '🎤'], IN: ['🕌', '🐘', '🍛'], TH: ['🛕', '🐘', '🥥'], VN: ['🍜', '🛶', '☕'],
  ID: ['🌋', '🏝️', '🦎'], PH: ['🏝️', '🥭', '🐟'], AU: ['🦘', '🐨', '🏄'], NZ: ['🥝', '🐑', '🏉'], US: ['🗽', '🍔', '🦅'],
  CA: ['🍁', '🏒', '🦫'], MX: ['🌮', '🌵', '🪅'], CU: ['🚗', '🎺', '🌴'], JM: ['🏃', '🎶', '🏝️'], BR: ['⚽', '🦜', '☕'],
  AR: ['⚽', '🥩', '💃'], CL: ['🌋', '🍷', '🗿'], PE: ['🦙', '⛰️', '🌽'], CO: ['☕', '🌺', '⚽'], VE: ['🛢️', '🌊', '⚾'],
  SA: ['🐫', '🛢️', '🕌'], AE: ['🏙️', '🐪', '🛢️'], QA: ['🔥', '🏙️', '⚽'], IL: ['🍊', '💻', '🌊'], IR: ['🕌', '🧶', '🛢️'],
  MN: ['🐎', '⛺', '🦅'], NP: ['🏔️', '🧗', '🛕'], LK: ['🫖', '🐘', '🏝️'], MV: ['🏝️', '🐠', '🌊'], SG: ['🏙️', '🦁', '🚢'],
  MC: ['🏎️', '🎰', '⛵'], VA: ['⛪', '🗝️'], LU: ['🏰', '🏦'], LI: ['🏔️', '🏰'], MT: ['⛵', '🏰'], CY: ['🏖️', '🫒'],
  AQ: ['🐧', '🧊', '🐋'], GL: ['🧊', '🐻‍❄️', '🛶'], FO: ['🐑', '🌊'], IC: ['🌋', '🏖️'], HK: ['🏙️', '🚢'], MO: ['🎰', '🏙️'],
  PF: ['🌺', '🏝️'], GU: ['🏝️', '✈️'], PR: ['🏝️', '🎶'], NC: ['🏝️', '⛏️'], FK: ['🐑', '🐧'], RE: ['🌋', '🏝️'],
};

// klíčová slova z ověřeného „Hlavní vývoz: …“ → objekt
const EXPORT: [RegExp, string][] = [
  [/zemní plyn|lng/, '🔥'], [/ropa|ropné/, '🛢️'], [/zlato/, '🪙'], [/diamant/, '💎'], [/automobil|autodíl/, '🚗'],
  [/integrované obvody|čip/, '💾'], [/počítač/, '💻'], [/telefon|elektronik/, '📱'], [/léčiv|farmac/, '💊'], [/ryb/, '🐟'],
  [/měď|měděn|kobalt|hliník|ferroslitin|ruda|nikl|uhlí/, '⛏️'], [/káva/, '☕'], [/kakao/, '🍫'], [/banán/, '🍌'],
  [/kukuřice/, '🌽'], [/pšenice|obilí/, '🌾'], [/slunečnic/, '🌻'], [/palmový olej/, '🌴'], [/oděv|tričk/, '👕'], [/obuv/, '👟'],
  [/elektřin/, '⚡'], [/víno|vín/, '🍷'], [/čaj/, '🫖'], [/bavln/, '🧶'], [/dřev/, '🪵'], [/cukr/, '🍬'], [/maso|hověz/, '🥩'],
  [/turist|navštěv/, '🧳'], [/stroj/, '⚙️'], [/letad/, '✈️'], [/lod/, '🚢'],
];

// obecné motivy podle regionu, když o zemi nemáme nic konkrétního
const REGION: Record<string, string[]> = {
  car: ['🏝️', '🥥', '🎶'], pol: ['🌺', '🏝️', '🐠'], mic: ['🏝️', '🐠', '🛶'], mel: ['🌴', '🦜', '🐠'],
  waf: ['🥁', '🌳', '🥜'], maf: ['🦍', '🌳', '🛶'], eaf: ['🦒', '🌄', '☕'], saf: ['🦓', '🌄', '💎'], naf: ['🐪', '🏜️', '🌴'],
  cas: ['🐎', '⛰️', '🧶'], was: ['🐪', '🏜️', '🫖'], sea: ['🌾', '🛕', '🥭'], cam: ['🌋', '🦜', '🍌'], sam: ['🦙', '🌿', '⚽'],
  see: ['🏰', '🍇', '⛰️'], eeu: ['🌲', '🌾', '🏰'],
};
const CONT: Record<string, string[]> = {
  africa: ['🌍', '🌳'], asia: ['🌏', '🏯'], europe: ['🏰', '🌲'], oceania: ['🏝️', '🐠'], namerica: ['🌎', '🌲'], samerica: ['🌎', '🌿'], antarctica: ['🐧', '🧊'],
};

/** obrázek 3D emoji (Fluent Emoji 3D, zkopírované skriptem scripts/copy-icons.mjs) */
export const emojiKey = (em: string) => [...em].map((c) => c.codePointAt(0)!).filter((cp) => cp !== 0xfe0f).map((cp) => cp.toString(16).padStart(4, '0')).join('-');
export const emojiUrl = (em: string) => `/emoji/${emojiKey(em)}.webp`;
/** vlajka jako malé PNG (flag-icons, scripts/copy-icons.mjs); u území bez vlastní vlajky null */
export const flagUrl = (code: string) => (/^[A-Z]{2}$/.test(code) ? `/flags/${code.toLowerCase()}.png` : null);

const cache = new Map<string, string[]>();
export function countryIcons(code: string): string[] {
  const hit = cache.get(code);
  if (hit) return hit;
  let out: string[] = KNOWN[code] ? [...KNOWN[code]] : [];
  if (!out.length && atlas.has(code)) {
    const c = atlas.get(code);
    const text = c.facts.map((f) => f.cs.toLowerCase()).join(' · ');
    for (const [re, em] of EXPORT) if (re.test(text) && !out.includes(em)) out.push(em);
    out = out.slice(0, 3);
    if (!out.length) out = (REGION[c.region] || CONT[c.continent] || ['🗺️']).slice();
    if (c.neighbors.length === 0 && !out.includes('🏝️')) out.unshift('🏝️');
    out = out.slice(0, 3);
  }
  cache.set(code, out);
  return out;
}
