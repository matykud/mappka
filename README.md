# Atlas – najdi zemi na glóbu

Kvízová webová hra na hledání států a závislých území na 3D glóbu. Vznikla jako pomůcka ke zkoušce
z **Geografie světového hospodářství (VŠE)**: denní výzva, trénink, nápovědy, žebříčky, soukromé ligy
a režim přednášky pro projektor. Běží zdarma na Cloudflare (Pages + Workers + D1).

- **Denní výzva:** 7 zemí, stejných pro všechny, reset o půlnoci (Europe/Prague). V každé sadě až **5 her denně**,
  každá s jinými 7 zeměmi (hra č. 2 je ale u všech stejná); do žebříčku se počítá nejlepší hra dne.
- **Najdi:** po chybném pokusu hra prozradí, jak daleko je hledaná země od tipu (nejkratší vzdálenost hranic, „sousedí“).
- **Trénink:** nekonečný, bez žebříčku, režimy *Najdi* (klikni na glóbus) a *Pojmenuj* (napiš název).
- **Sady:** Svět (193 členů OSN + Vatikán + částečně uznané Tchaj-wan, Kosovo, Palestina) · Území (55 závislých a autonomních území) · Mix.
- **Body:** 1. pokus 1000, 2. pokus 600, 3. pokus 300, násobené obtížností země (★ ×1 / ★★ ×1,2 / ★★★ ×1,4), bonus za rychlost až +200.
  Kombo: trefy na 1. pokus v řadě násobí kolo ×1,1, ×1,2 … až ×1,5. Netrefené kolo dá útěchu až 200 b. podle nejbližší hranice
  (0 km = soused, nad 2000 km nic). Nápovědy stojí 150 / 250 / 350. Skóre kola nikdy neklesne pod 0. Vše počítá server (`roundScore` v `shared/game.ts`).
- **Vzhled:** pestrý glóbus (každá země má barvu odlišnou od sousedů), hranaté písmo Chakra Petch na nadpisy a tlačítka, skleněné panely.
  Retro pixelový glóbus jde zapnout přepínačem „Pixelový glóbus“. Najetá země se plynule zvedne do 3D; vybraná je bílá s barevnou září
  a ostatní se ztlumí.
- **Objekty zemí:** na úvodní obrazovce stačí najet nebo ťuknout na zemi – vyskočí název a typické objekty (památky, jídlo, příroda;
  jinak odvozené z ověřeného hlavního vývozu; 3D obrázky Fluent Emoji a vlajka). Ve hře se objekty ukážou až po skončení kola, aby neprozradily odpověď
  (seznam v `web/src/icons.ts`).
- **Ligy:** šestimístný kód + QR, žebříček dne a celkový. **Režim přednášky:** velký QR, živý žebříček (obnova po 5 s), nápovědy odemyká přednášející.
- **Jak hrát:** popis všech módů, bodování a nápověd v aplikaci (tlačítko „Jak hrát“, poprvé se otevře samo).
- **Jazyk:** čeština / angličtina (volba se ukládá v prohlížeči). **Ovládání:** `Enter` potvrdit · `Mezerník` další kolo · `H` nápověda · `F` celá obrazovka.

Žádná registrace, e-maily ani osobní údaje: hráč má jen přezdívku a anonymní ID uložené v `localStorage`.

---

## Struktura projektu

```
atlas/
├─ data/
│  ├─ src/entities.tsv      # seznam 252 entit: kód, typ, vlastník, názvy CZ/EN, hl. město + souřadnice, region, aliasy
│  ├─ src/economy.mjs       # hospodářská fakta (se zdrojem a rokem) + členství v organizacích
│  ├─ countries.json        # VYGENEROVANÉ – data hry (čte je frontend i Worker)
│  └─ raw/                  # cache stažených zdrojů (Natural Earth, World Bank), není v gitu
├─ scripts/
│  ├─ build-data.mjs        # generuje data/countries.json a web/public/world*.topo.json
│  ├─ test-shared.ts        # testy sdílené logiky (body, nápovědy, seed, filtr přezdívek…)
│  └─ e2e-api.mjs           # end-to-end test API proti lokálnímu Workeru
├─ shared/game.ts           # sdílená logika: bodování, nápovědy, haversine, světové strany, seed, sdílení
├─ shared/geo.ts            # nejkratší vzdálenost hranic dvou zemí (zpětná vazba po chybném pokusu)
├─ web/                     # React + Vite SPA (Cloudflare Pages)
│  ├─ public/world.topo.json     # jemné hranice pro přiblížení a klikání (Natural Earth 1:50m, ~127 kB gzip)
│  ├─ public/world.lo.topo.json  # hrubé hranice pro oddálený glóbus a výpočet vzdáleností (~40 kB gzip)
│  └─ src/…                 # glóbus (D3 orthographic na canvasu), obrazovky, i18n, API klient
└─ worker/                  # Cloudflare Worker (API) + D1
   ├─ schema.sql            # tabulky players, daily_challenges, results, leagues, league_members
   ├─ migrations/           # úpravy už existující databáze (viz Aktualizace)
   ├─ src/index.ts
   └─ wrangler.toml
```

---

## Lokální spuštění

Potřebuješ **Node.js 22+** (testy používají `--experimental-strip-types`).

```bash
npm install
```

```bash
cp worker/.dev.vars.example worker/.dev.vars
```

```bash
npm run db:local
```

V jednom terminálu spusť API (port 8787):

```bash
npm run worker:dev
```

Ve druhém frontend (port 5173; `/api` se automaticky proxyuje na 8787):

```bash
npm run dev
```

Otevři http://localhost:5173. Na mobilu ve stejné Wi-Fi otevři `http://<IP-tvého-počítače>:5173`.

Kontroly:

```bash
npm test
```

```bash
npm run typecheck
```

```bash
node scripts/e2e-api.mjs
```

(e2e test potřebuje běžící `npm run worker:dev` a v DB si založí testovací hráče.)

---

## Nasazení na Cloudflare krok za krokem

Vše se vejde do free plánu. Budeš potřebovat účet na https://dash.cloudflare.com.

### 1. Přihlášení Wrangleru

```bash
npx wrangler login
```

### 2. Databáze D1

```bash
npx wrangler d1 create atlas
```

Z výstupu zkopíruj `database_id` a vlož ho do `worker/wrangler.toml` místo `00000000-0000-0000-0000-000000000000`.
Pak vytvoř tabulky ve vzdálené DB:

```bash
npm run db:remote
```

### 3. Tajný seed denní výzvy

Denní země se losují ze seedu `DAILY_SECRET|datum|sada`. Kód hry je veřejný, takže **bez tajného seedu by
šly odpovědi dopočítat** – Worker proto bez něj (nebo s kratším než 16 znaků) denní výzvu odmítne.

```bash
openssl rand -hex 24
```

```bash
npx wrangler secret put DAILY_SECRET --config worker/wrangler.toml
```

(na výzvu vlož vygenerovaný řetězec)

### 4. Nasazení (hra + API jedním příkazem)

Hra i API běží v jednom Workeru: `/api/*` obslouží kód Workeru, všechno ostatní jsou statické soubory
z `web/dist` (nastaveno v sekci `[assets]` ve `worker/wrangler.toml`). Frontend volá API na stejné adrese,
takže není potřeba `VITE_API_URL` ani CORS.

```bash
npm run deploy
```

Příkaz sestaví web a nasadí ho. Wrangler vypíše adresu, např. `https://atlas.<tvuj-subdomena>.workers.dev`. Ověř:
`https://atlas.<…>.workers.dev/api/health` → `{"ok":true,…}`. Každá další úprava = znovu `npm run deploy`.

### 5. (Volitelně) Oddělený frontend na Cloudflare Pages

Kdybys chtěl web jinde než API: sestav ho s `VITE_API_URL=https://atlas.<…>.workers.dev npm run build`,
nasaď `npx wrangler pages deploy web/dist --project-name atlas-geo` a ve `worker/wrangler.toml` nastav
`ALLOWED_ORIGINS = "https://atlas-geo.pages.dev"`.

### 6. Ikony

3D obrázky objektů (Microsoft Fluent Emoji 3D, MIT) a vlajky (flag-icons, MIT) jsou zkopírované ve
`web/public/emoji` a `web/public/flags`. Po změně emoji ve `web/src/icons.ts` spusť `npm run icons`.

### 7. (Volitelně) Rate limiting od Cloudflare

Worker má vestavěný paměťový limit (per IP a per hráč). Pro robustnější limit odkomentuj blok
`[[ratelimits]]` ve `wrangler.toml` a nasaď znovu. Limity jsou nastavené velkoryse, aby celá posluchárna za
jedním NATem (stejná IP) nenarazila.

### 8. (Volitelně) Vlastní doména

*Workers & Pages → atlas → Settings → Domains & Routes → Add → Custom domain* (doména musí být na Cloudflare).

---

## Jak to funguje

### Anti-cheat

- Frontend **nikdy nedostane odpovědi denní výzvy** – zná jen název hledané země aktuálního kola (Najdi).
  Klient posílá pokusy (kód kliknuté země), server měří čas, vyhodnocuje, počítá body a vrací i obsah nápověd.
- Správná odpověď kola se klientovi pošle až po jeho skončení (trefa, 3 chyby nebo „Vzdát“).
- Každý hráč hraje danou sadu nejvýš 5× denně (`UNIQUE(player_id, date, set_key, game)`, limit `DAILY_GAMES`
  v `shared/game.ts`), rozehranou hru lze po obnovení stránky dohrát, ale ne začít znovu. Hry dne jsou po sobě
  jdoucí sedmice z jednoho zamíchání, takže se v nich země neopakují a z první hry se nedá naučit druhá.
- Vzdálenost po chybném pokusu počítá server (z hrubé mapy, bez prozrazení odpovědi); trvá řádově 1 ms. Souběžné požadavky hlídá optimistický zámek (`version`).
- Autentizace: anonymní `id.secret` v `localStorage`, server ukládá jen SHA-256 hash tajemství.
- Rate limiting per IP a per hráč, filtr přezdívek (CZ + EN, včetně „l33t“ zápisů).

### Nápovědy

| | Závislé území | Stát s územími | Ostatní státy |
|---|---|---|---|
| **1** (−150) | vlastník (zvýrazní se) | jedno jeho území (zvýrazní se) | kontinent + region |
| **2** (−250) | vzdálenost a směr od hl. města vlastníka | vzdálenost a směr od území z nápovědy 1 | jeden soused (ostrovní stát: nejbližší stát) |
| **3** (−350) | hospodářské vodítko z ověřených faktů | totéž | totéž |

Vzdálenost = haversine mezi hlavními městy (u území správní centrum), směr v 8 světových stranách.

### Integrální části států

Francouzská zámořská departementa (Guyana, Guadeloupe, Martinik, Réunion, Mayotte), Karibské Nizozemsko,
Svalbard, Alandy, Hongkong, Macao, Kanárské ostrovy, Azory, Madeira, Ceuta a Melilla jsou v sadě *Území*
samostatné otázky. V sadě *Svět* se klik na ně počítá jako zásah mateřského státu (jsou jeho součástí).

---

## Data a fakta

Zdroje: hranice **Natural Earth admin-0 1:50m** (public domain), HDP na obyvatele (PPP) **World Bank WDI API**
(`NY.GDP.PCAP.PP.CD`, nejnovější rok 2019–2025), hospodářská fakta s uvedeným zdrojem a rokem
(**OEC, USGS, FAO, World Bank, CIA World Factbook**, oficiální weby organizací).

Pravidlo: **neověřený údaj se nevymýšlí** – kde fakt chybí, hra zobrazí „k doplnění“ (a nápověda 3 použije
členství v organizacích, nebo oznámí, že vodítko chybí).

> ⚠️ Hospodářská fakta v `data/src/economy.mjs` jsou ručně sestavená s uvedeným zdrojem a rokem. Před zkouškou
> doporučuju namátkově ověřit zejména pořadí „1./2./3. na světě“ – produkční statistiky se rok od roku mění.

Úprava dat:

1. Uprav `data/src/entities.tsv` (entity, názvy, aliasy, hlavní města) nebo `data/src/economy.mjs` (fakta, organizace).
2. Přegeneruj (chybějící zdroje se samy stáhnou do `data/raw/`):

```bash
npm run data
```

3. Spusť `npm test` a nasaď Worker i frontend znovu (oba čtou `data/countries.json`).

Formát faktu: `[druh, 'text CZ', 'text EN', 'zdroj', rok]`, kde druh je `rank` (světové pořadí), `export`
(hlavní vývoz) nebo `info`.

---

## Aktualizace existující databáze

Pokud jsi databázi vytvořil(a) ještě před zavedením 5 her denně, spusť jednou migraci (přidá sloupec `game`,
dosavadní výsledky zůstanou jako hra č. 1):

```bash
npx wrangler d1 execute atlas --remote --file=worker/migrations/0002_daily_games.sql --config worker/wrangler.toml
```

Nová instalace ji nepotřebuje – `schema.sql` je aktuální.

---

## Free tier – na co si dát pozor

- **Workers:** 100 000 požadavků/den. Jedna denní hra ≈ 15–30 požadavků.
- **D1:** 5 mil. čtení a 100 000 zápisů/den, 5 GB.
- **Přednáška:** projektor obnovuje žebříček každých 5 s, hráči v režimu přednášky zjišťují stav nápověd
  každé 4 s. 100 studentů × 20 minut hraní ≈ 30 000 požadavků – v limitu, ale víc přednášek denně s velkými
  sály by se k němu mohlo přiblížit.

---

## Známá omezení

- Liga hraje **denní výzvu své sady** – všichni v sále mají stejných 7 zemí, pokud hrají svou první hru dne;
  výsledek se započítá i do globálního žebříčku. Kdo už dnes danou sadu hrál, dostane v lize další hru dne
  (jiné země). Na přednášce proto ať studenti hrají až v sále.
- V režimu přednášky stojí nápovědy body stejně jako jindy; odemčená nápověda se hráčům zobrazí automaticky.
- Malá území (např. Gibraltar, Tokelau, Ceuta, Melilla) nemají v měřítku 1:50m vlastní polygon – na glóbu
  jsou pulzujícím bodem (drobné ostrovy jen při malém přiblížení); na bod lze ťuknout s tolerancí ~22 px na moři a ~8 px na pevnině.
- Žebříček „Týden“ počítá od pondělí (Europe/Prague).

Název, logo ani grafika nejsou převzaté z žádné existující hry.
