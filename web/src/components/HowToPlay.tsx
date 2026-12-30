// „Jak hrát“ – popis herních módů, bodování a nápověd (CZ/EN). Čísla se berou přímo z konstant hry.
import { useEffect } from 'react';
import { useT } from '../i18n';
import { Icon } from './ui';
import {
  BASE_POINTS, HINT_COST, SPEED_BONUS_MAX, SPEED_FULL_MS, SPEED_ZERO_MS, ROUND_LIMIT_MS, ROUNDS, STAR_MULT, COMBO_MAX, COMBO_STEP,
  NEAR_MAX, NEAR_ZERO_KM, CLASS_COUNTS, CLASS_LIMITS, fmtNumber, fmtMult, type Lang,
} from '../../../shared/game';

type Section = { icon: string; title: string; body: string[] };

function sections(lang: Lang): Section[] {
  const n = (x: number) => fmtNumber(x, lang);
  const m = (x: number) => fmtMult(x, lang);
  const lim = ROUND_LIMIT_MS / 1000;
  const mults = STAR_MULT.map((x) => `×${m(x)}`).join(' / ');
  const combo2 = m(1 + COMBO_STEP), combo3 = m(1 + 2 * COMBO_STEP);
  const counts = CLASS_COUNTS.join(' / ');
  const limits = CLASS_LIMITS.map((x) => (x ? `${x / 1000} s` : lang === 'cs' ? 'bez limitu' : 'no limit')).join(' / ');
  if (lang === 'en') return [
    { icon: 'trophy', title: 'Daily challenge', body: [
      `${ROUNDS} places, the same for everyone in the same order, new every midnight (Prague time). Mode: Find.`,
      'One competitive try a day in each set (World / Territories / Mix). If you reload the page, the game in progress carries on – it does not restart.',
      'Only the daily challenge counts on the public leaderboard. Share your result as an emoji grid that does not reveal the places.',
    ] },
    { icon: 'clock', title: `Time limit: ${lim} s per try`, body: [
      `In the daily challenge you have ${lim} seconds for each try. After a wrong guess the countdown starts again from ${lim} s, so you always have time for the next try (at most ${lim * 3} s per place). The countdown is on screen; the last 5 seconds are highlighted.`,
      'The server measures the time, so reloading or switching tabs does not stop or reset it. The next place is only sent when its time starts.',
      `When time runs out, the round ends, the combo resets and the answer is shown. If you already guessed, you get the close-guess consolation; otherwise 0 points.`,
    ] },
    { icon: 'target', title: 'Find', body: [
      'You see a name – find the place on the globe. First tap selects, second tap (or the button / Enter) confirms.',
      'You have 3 tries. After a wrong try you learn how far the target is from your guess (shortest border distance) – or that they share a border.',
      'Give up any time with the flag: the answer lights up orange. Small islands are pulsing dots – tap the dot. The globe has a 15° grid of latitude and longitude.',
    ] },
    { icon: 'edit', title: 'Name (training)', body: [
      'A place lights up on the globe – type its name. Suggestions help; case and accents do not matter and common short forms work (Czechia = Czech Republic).',
    ] },
    { icon: 'bulb', title: 'Economic trail and Clues (training)', body: [
      'Economic trail: no name – just verified economic facts: world rankings, main exports, key industries (sources: OEC, FAO, USGS, World Bank…). Find the country on the globe.',
      'Clues: three geographic clues – continent and region, sea access and neighbours, area and population. Find the place they describe.',
    ] },
    { icon: 'globe', title: 'Sets', body: [
      'World: 193 UN members + Vatican, plus Taiwan, Kosovo and Palestine (partially recognised).',
      'Territories: dependent and autonomous territories (Greenland, Puerto Rico, Réunion, Svalbard…). Mix: both.',
    ] },
    { icon: 'check', title: 'Points (daily challenge, class game)', body: [
      `Hit on 1st / 2nd / 3rd try: ${BASE_POINTS.map(n).join(' / ')} points, plus up to ${n(SPEED_BONUS_MAX)} for speed (full bonus within ${SPEED_FULL_MS / 1000} s, none at ${SPEED_ZERO_MS / 1000} s).`,
      `Difficulty ★ / ★★ / ★★★ multiplies the base ${mults}. The stars and multiplier are shown next to the name, and after the round you see how many points the multiplier added.`,
      `Combo: every further hit on the 1st try in a row adds +${Math.round(COMBO_STEP * 100)} % to the whole round (2nd ×${combo2}, 3rd ×${combo3} … up to ×${m(COMBO_MAX)}). A miss, 2nd try, give-up or timeout resets it.`,
      `Missed all 3 tries or ran out of time after guessing? A close guess still earns up to ${n(NEAR_MAX)} points by the nearest border (0 km = neighbour, nothing beyond ${n(NEAR_ZERO_KM)} km).`,
      `Hints cost ${HINT_COST.map(n).join(' / ')}. A round never goes below 0. Given up = 0.`,
    ] },
    { icon: 'bulb', title: 'Hints (H)', body: [
      '1: continent and region. For a territory: which large country it lies near and its approximate latitude and longitude (use the 15° grid). For a country with territories: one of them.',
      '2: a neighbouring country, or distance and direction. For a territory: who it belongs to and how far it is from that country’s capital.',
      '3: an economic clue from verified facts (exports, world rankings, memberships).',
    ] },
    { icon: 'flame', title: 'Training', body: [
      'Endless and free: no points, combo, time limit or leaderboard, and hints cost nothing. Any set and all modes. You still have 3 tries and see the distance after a miss.',
      'After every round you see whether you hit it, the correct place and facts about it: geography (area, population, sea, neighbours), status, territories, GDP, exports, memberships – with sources.',
    ] },
    { icon: 'present', title: 'For teachers', body: [
      'Create a class (a name is enough) and you get a code and a QR. Students scan the QR or enter the code, pick a nickname and play on their phones. Latecomers can still join.',
      `Choose the continents (one, several or the whole world), the number of places (${counts}) and the time per try (${limits}). You see who has joined and start the game when you are ready.`,
      'The projector shows a live ranking and you unlock hints for everyone at once. At the end you see the ranking and the places the class struggled with most.',
      'The class stays saved: next lesson start another game and see both the lesson ranking and the overall ranking. You can hide an unsuitable nickname or remove a student. “Funny comments” are off by default.',
      'Class games do not count towards the daily challenge, your streak or the public leaderboard. If the chosen continents have fewer places than selected, all of them are used and the screen says so.',
    ] },
    { icon: 'expand', title: 'Controls', body: [
      'Drag to rotate, wheel or pinch to zoom. Enter confirm · Space next round · H hint · F fullscreen.',
    ] },
  ];
  return [
    { icon: 'trophy', title: 'Denní výzva', body: [
      `${ROUNDS} zemí, pro všechny stejných a ve stejném pořadí, nové každou půlnoc (pražský čas). Hraje se v módu Najdi.`,
      'Jeden soutěžní pokus denně v každé sadě (Svět / Území / Mix). Když obnovíš stránku, rozehraná hra pokračuje – nezačne znovu.',
      'Do veřejného žebříčku se počítá jen denní výzva. Výsledek můžeš sdílet jako mřížku emoji, která země neprozradí.',
    ] },
    { icon: 'clock', title: `Časový limit: ${lim} s na pokus`, body: [
      `V denní výzvě máš na každý pokus ${lim} sekund. Po chybném tipu běží odpočet znovu od ${lim} s, takže na další pokus máš vždycky čas (na jednu zemi nejvýš ${lim * 3} s). Odpočet vidíš na obrazovce, posledních 5 sekund se zvýrazní.`,
      'Čas měří server, takže obnovení stránky ani přepnutí panelu ho nezastaví ani nevynuluje. Další země se pošle až ve chvíli, kdy jí začne běžet čas.',
      'Když čas vyprší, kolo skončí, kombo se vynuluje a ukáže se správná odpověď. Pokud jsi už tipoval(a), dostaneš útěchu za blízký tip, jinak 0 bodů.',
    ] },
    { icon: 'target', title: 'Najdi', body: [
      'Uvidíš název – najdi ho na glóbu. Prvním klepnutím zemi vybereš, druhým (nebo tlačítkem / Enterem) potvrdíš.',
      'Máš 3 pokusy. Po chybném pokusu se dozvíš, jak daleko je hledaná země od tvého tipu (nejkratší vzdálenost hranic) – nebo že spolu sousedí.',
      'Vlajkou se můžeš kdykoli vzdát, správná odpověď se rozsvítí oranžově. Malé ostrovy jsou pulzující body – klepni na bod. Na glóbu je síť zeměpisné šířky a délky po 15°.',
    ] },
    { icon: 'edit', title: 'Pojmenuj (trénink)', body: [
      'Na glóbu se zvýrazní země – napiš její název. Pomůže našeptávač, na velikosti písmen a diakritice nezáleží a platí i běžné zkratky (Česko = Česká republika).',
    ] },
    { icon: 'bulb', title: 'Ekonomická stopa a Indicie (trénink)', body: [
      'Ekonomická stopa: žádný název – jen ověřená hospodářská fakta: světová pořadí, hlavní vývoz, klíčová odvětví (zdroje OEC, FAO, USGS, Světová banka…). Najdi zemi na glóbu.',
      'Indicie: tři zeměpisné indicie – kontinent a region, přístup k moři a sousedé, rozloha a počet obyvatel. Najdi zemi, kterou popisují.',
    ] },
    { icon: 'globe', title: 'Sady', body: [
      'Svět: 193 členů OSN + Vatikán, k tomu Tchaj-wan, Kosovo a Palestina (částečně uznané státy).',
      'Území: závislá a autonomní území (Grónsko, Portoriko, Réunion, Špicberky…). Mix: obojí.',
    ] },
    { icon: 'check', title: 'Body (denní výzva, hra pro třídu)', body: [
      `Trefa na 1. / 2. / 3. pokus: ${BASE_POINTS.map(n).join(' / ')} b., k tomu až ${n(SPEED_BONUS_MAX)} b. za rychlost (plný bonus do ${SPEED_FULL_MS / 1000} s, ve ${SPEED_ZERO_MS / 1000}. s nic).`,
      `Obtížnost ★ / ★★ / ★★★ násobí základ ${mults}. Hvězdy a násobek vidíš u názvu země a po kole i to, kolik bodů násobek přidal.`,
      `Kombo: každá další trefa na 1. pokus v řadě přidá +${Math.round(COMBO_STEP * 100)} % k celému kolu (2. ×${combo2}, 3. ×${combo3} … až ×${m(COMBO_MAX)}). Netrefa, 2. pokus, vzdání nebo vypršený čas ho vynuluje.`,
      `Netrefil(a) jsi ani na 3. pokus, nebo ti po tipu došel čas? Za blízký tip dostaneš útěchu: až ${n(NEAR_MAX)} b. podle nejbližší hranice (0 km = soused, nad ${n(NEAR_ZERO_KM)} km nic).`,
      `Nápovědy stojí ${HINT_COST.map(n).join(' / ')} b. Kolo nikdy neklesne pod 0. Vzdané kolo = 0.`,
    ] },
    { icon: 'bulb', title: 'Nápovědy (H)', body: [
      '1: kontinent a region. U území: u jakého velkého státu leží a jeho přibližná zeměpisná šířka a délka (pomůže síť po 15°). U státu s územími jedno z nich.',
      '2: sousední stát, nebo vzdálenost a směr. U území: komu patří a jak daleko je od hlavního města tohoto státu.',
      '3: hospodářské vodítko z ověřených faktů (vývoz, světová pořadí, členství).',
    ] },
    { icon: 'flame', title: 'Trénink', body: [
      'Nekonečný a volný: bez bodů, komba, časového limitu i žebříčku, nápovědy zdarma. Libovolná sada i všechny módy. Pořád máš 3 pokusy a po chybě vidíš vzdálenost.',
      'Po každém kole uvidíš, jestli jsi trefil(a), správnou zemi a fakta o ní: zeměpis (rozloha, obyvatelé, moře, sousedé), status, území, HDP, vývoz, členství – se zdroji.',
    ] },
    { icon: 'present', title: 'Pro učitele', body: [
      'Založ třídu (stačí název) a dostaneš kód a QR. Žáci načtou QR nebo zadají kód, napíšou přezdívku a hrají na mobilech. Kdo přijde pozdě, může se přidat.',
      `Vyber kontinenty (jeden, několik nebo celý svět), počet zemí (${counts}) a čas na pokus (${limits}). Vidíš, kdo se připojil, a hru spustíš, až budete připravení.`,
      'Na projektoru běží živé pořadí a nápovědy odemykáš všem najednou. Na konci uvidíš pořadí a země, které třídě dělaly největší problém.',
      'Třída zůstane uložená: příště spustíš další hru a vidíš pořadí z hodiny i celkové pořadí za všechny hodiny. Nevhodnou přezdívku můžeš skrýt a žáka odebrat. „Vtipné komentáře“ jsou ve výchozím stavu vypnuté.',
      'Hry třídy se nepočítají do denní výzvy, série ani veřejného žebříčku. Když zvolené kontinenty mají méně zemí, než je zvolený počet, použijí se všechny a hra to oznámí.',
    ] },
    { icon: 'expand', title: 'Ovládání', body: [
      'Tažením otáčíš glóbem, kolečkem nebo dvěma prsty přibližuješ. Enter potvrdit · Mezerník další kolo · H nápověda · F celá obrazovka.',
    ] },
  ];
}

export interface DisplaySettings { pixel: boolean; setPixel: (b: boolean) => void; projector: boolean; setProjector: (b: boolean) => void }

export function HowToPlay({ onClose, display }: { onClose: () => void; display?: DisplaySettings }) {
  const { lang, t } = useT();
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal glass howto" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h2>{t.howTo}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="×"><Icon name="x" /></button>
        </div>
        <div className="howto-body">
          {sections(lang).map((s) => (
            <section key={s.title}>
              <h3><Icon name={s.icon} size={17} />{s.title}</h3>
              {s.body.map((p, i) => <p key={i}>{p}</p>)}
              {s.icon === 'expand' && <p>{t.exploreHint}</p>}
            </section>
          ))}
          {display && (
            <section>
              <h3><Icon name="present" size={17} />{t.displayTitle}</h3>
              <div className="howto-toggles">
                <label className="toggle"><input type="checkbox" checked={display.pixel} onChange={(e) => display.setPixel(e.target.checked)} /><span />{t.pixelStyle}</label>
                <label className="toggle"><input type="checkbox" checked={display.projector} onChange={(e) => display.setProjector(e.target.checked)} /><span />{t.projector}</label>
              </div>
            </section>
          )}
          <section>
            <h3><Icon name="globe" size={17} />{t.sourcesTitle}</h3>
            <p>{t.sources}</p>
          </section>
        </div>
        <button className="btn primary wide" onClick={onClose}>{t.gotIt}</button>
      </div>
    </div>
  );
}
