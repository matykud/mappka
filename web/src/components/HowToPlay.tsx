// „Jak hrát“ – popis herních módů, bodování a nápověd (CZ/EN).
import { useEffect } from 'react';
import { useT } from '../i18n';
import { Icon } from './ui';
import { BASE_POINTS, HINT_COST, SPEED_BONUS_MAX, DAILY_GAMES, STAR_MULT, COMBO_MAX, NEAR_MAX, NEAR_ZERO_KM, fmtNumber, type Lang } from '../../../shared/game';

type Section = { icon: string; title: string; body: string[] };

function sections(lang: Lang): Section[] {
  const n = (x: number) => fmtNumber(x, lang);
  if (lang === 'en') return [
    { icon: 'trophy', title: 'Daily challenge', body: [
      '7 places, the same for everyone, new every midnight (Prague time). Mode: Find.',
      `You can play up to ${DAILY_GAMES} games a day per set – each game has 7 different places. Your best game of the day counts on the leaderboard.`,
      'Your result can be shared as an emoji grid that does not reveal the places.',
    ] },
    { icon: 'target', title: 'Find', body: [
      'You see a name – find the place on the globe. First tap selects, second tap (or the button / Enter) confirms.',
      'You have 3 tries. After a wrong try you learn how far the target is from your guess (shortest border distance) – or that they share a border.',
      'Give up any time with the flag: the answer lights up orange. Small islands are pulsing dots – tap the dot.',
    ] },
    { icon: 'edit', title: 'Name (training)', body: [
      'A place lights up on the globe – type its name. Suggestions help; case and accents do not matter and common short forms work (Czechia = Czech Republic).',
    ] },
    { icon: 'globe', title: 'Sets', body: [
      'World: 193 UN members + Vatican, plus Taiwan, Kosovo and Palestine (partially recognised).',
      'Territories: dependent and autonomous territories (Greenland, Puerto Rico, Réunion, Svalbard…). Mix: both.',
    ] },
    { icon: 'check', title: 'Points', body: [
      `Hit on 1st / 2nd / 3rd try: ${BASE_POINTS.map(n).join(' / ')} points, plus up to ${n(SPEED_BONUS_MAX)} for speed (full bonus within 3 s, none after 25 s).`,
      `Difficulty ★ / ★★ / ★★★ multiplies the base ×${STAR_MULT.map((x) => n(x)).join(' / ×')} – small, little-known and island countries are worth more.`,
      `Combo: every further hit on the 1st try in a row adds +10 % to the whole round (2nd ×1.1, 3rd ×1.2 … up to ×${n(COMBO_MAX)}). A miss, 2nd try or give-up resets it.`,
      `Missed all 3 tries? A close guess still earns a consolation: up to ${n(NEAR_MAX)} points by the nearest border (0 km = neighbour, nothing beyond ${n(NEAR_ZERO_KM)} km).`,
      `Hints cost ${HINT_COST.map(n).join(' / ')}. A round never goes below 0. Given up = 0.`,
    ] },
    { icon: 'bulb', title: 'Hints (H)', body: [
      '1: continent and region – for a territory its owner, for a state with territories one of them.',
      '2: a neighbouring country – or distance and direction from the owner’s capital / the territory from hint 1.',
      '3: an economic clue from verified facts (exports, world rankings, memberships).',
    ] },
    { icon: 'flame', title: 'Training', body: [
      'Endless, no leaderboard, any set and both modes. After every round you get facts about the place: status, territories, GDP, main exports, memberships – with sources.',
    ] },
    { icon: 'users', title: 'League & lecture mode', body: [
      'Create a league and share its 6-letter code or QR. The league has its own leaderboard for today and in total.',
      'Lecture mode (for the league owner): big QR on the projector, live leaderboard and hints unlocked for everyone at once by the lecturer.',
    ] },
    { icon: 'expand', title: 'Controls', body: [
      'Drag to rotate, wheel or pinch to zoom. Enter confirm · Space next round · H hint · F fullscreen.',
    ] },
  ];
  return [
    { icon: 'trophy', title: 'Denní výzva', body: [
      '7 zemí, stejných pro všechny, nové každou půlnoc (pražský čas). Hraje se v módu Najdi.',
      `Denně můžeš v každé sadě odehrát až ${DAILY_GAMES} her – každá má jiných 7 zemí. Do žebříčku se počítá tvoje nejlepší hra dne.`,
      'Výsledek můžeš sdílet jako mřížku emoji, která země neprozradí.',
    ] },
    { icon: 'target', title: 'Najdi', body: [
      'Uvidíš název – najdi ho na glóbu. Prvním klepnutím zemi vybereš, druhým (nebo tlačítkem / Enterem) potvrdíš.',
      'Máš 3 pokusy. Po chybném pokusu se dozvíš, jak daleko je hledaná země od tvého tipu (nejkratší vzdálenost hranic) – nebo že spolu sousedí.',
      'Vlajkou se můžeš kdykoli vzdát, správná odpověď se rozsvítí oranžově. Malé ostrovy jsou pulzující body – klepni na bod.',
    ] },
    { icon: 'edit', title: 'Pojmenuj (trénink)', body: [
      'Na glóbu se zvýrazní země – napiš její název. Pomůže našeptávač, na velikosti písmen a diakritice nezáleží a platí i běžné zkratky (Česko = Česká republika).',
    ] },
    { icon: 'globe', title: 'Sady', body: [
      'Svět: 193 členů OSN + Vatikán, k tomu Tchaj-wan, Kosovo a Palestina (částečně uznané státy).',
      'Území: závislá a autonomní území (Grónsko, Portoriko, Réunion, Špicberky…). Mix: obojí.',
    ] },
    { icon: 'check', title: 'Body', body: [
      `Trefa na 1. / 2. / 3. pokus: ${BASE_POINTS.map(n).join(' / ')} b., k tomu až ${n(SPEED_BONUS_MAX)} b. za rychlost (plný bonus do 3 s, po 25 s nic).`,
      `Obtížnost ★ / ★★ / ★★★ násobí základ ×${STAR_MULT.map((x) => n(x)).join(' / ×')} – malé, méně známé a ostrovní země mají větší cenu.`,
      `Kombo: každá další trefa na 1. pokus v řadě přidá +10 % k celému kolu (2. ×1,1, 3. ×1,2 … až ×${n(COMBO_MAX)}). Netrefa, 2. pokus nebo vzdání ho vynuluje.`,
      `Netrefil(a) jsi ani na 3. pokus? Za blízký tip dostaneš útěchu: až ${n(NEAR_MAX)} b. podle nejbližší hranice (0 km = soused, nad ${n(NEAR_ZERO_KM)} km nic).`,
      `Nápovědy stojí ${HINT_COST.map(n).join(' / ')} b. Kolo nikdy neklesne pod 0. Vzdané kolo = 0.`,
    ] },
    { icon: 'bulb', title: 'Nápovědy (H)', body: [
      '1: kontinent a region – u území jeho vlastník, u státu s územími jedno z nich.',
      '2: sousední stát – nebo vzdálenost a směr od hlavního města vlastníka / od území z 1. nápovědy.',
      '3: hospodářské vodítko z ověřených faktů (vývoz, světová pořadí, členství).',
    ] },
    { icon: 'flame', title: 'Trénink', body: [
      'Nekonečný, bez žebříčku, libovolná sada i oba módy. Po každém kole uvidíš fakta o zemi: status, území, HDP, hlavní vývoz, členství – se zdroji.',
    ] },
    { icon: 'users', title: 'Liga a režim přednášky', body: [
      'Založ ligu a pošli šestimístný kód nebo QR. Liga má vlastní žebříček dne i celkový.',
      'Režim přednášky (pro zakladatele ligy): velký QR na projektor, živý žebříček a nápovědy, které přednášející odemyká všem najednou.',
    ] },
    { icon: 'expand', title: 'Ovládání', body: [
      'Tažením otáčíš glóbem, kolečkem nebo dvěma prsty přibližuješ. Enter potvrdit · Mezerník další kolo · H nápověda · F celá obrazovka.',
    ] },
  ];
}

export function HowToPlay({ onClose }: { onClose: () => void }) {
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
            </section>
          ))}
        </div>
        <button className="btn primary wide" onClick={onClose}>{t.gotIt}</button>
      </div>
    </div>
  );
}
