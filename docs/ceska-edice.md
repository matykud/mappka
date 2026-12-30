# Česká edice (pátek, jen česky)

Bonusová hra každý pátek 0:00–24:00 pražského času. 5 otázek, stejné pro všechny, na každou jeden tip, jeden pokus za den.
Nepočítá se do žebříčku ani do série (vlastní tabulka `czech_results`). V angličtině se karta neukáže.

## Data a zdroje

Témata a rozpis pátků: `data/czech-edition.json` (čte jen server, odpovědi do prohlížeče nejdou). Pátek bez tématu = žádná karta.

| Téma | Druh | Zdroj | Licence |
|---|---|---|---|
| Kraje | ťuknutí na kraj | Natural Earth 1:10m Admin 1 – States, Provinces (výřez ČR, `data/raw/ne_10m_admin_1_cz.geojson`) | volné dílo (public domain) |
| Krajská města | vzdálenost v km | sídla krajů: ústavní zákon č. 347/1997 Sb., čl. 1 | úřední dílo |
| Univerzitní města | vzdálenost v km | MŠMT – Přehled vysokých škol v ČR, veřejné VŠ (staženo 30. 12. 2026) | úřední údaje |
| Kam Češi jezdí na dovolenou | ťuknutí na zemi | ČSÚ, Výběrové šetření cestovního ruchu 2025, cesty se 4 a více noclehy | údaje ČSÚ (s uvedením zdroje) |

Poloha měst: Natural Earth 10m Populated Places (volné dílo); Karlovy Vary a Opava: Wikidata (CC0).
Téma piva je vyřazené. Téma s cenami se bez dohledatelného zdroje a roku nespouští.

## Bodování

- kraj / země: správně 1000 b., jinak 0;
- město: do 5 km 1000 b., lineárně dolů, od 150 km 0 b. (`shared/czech.ts`).

## Mapa krajů

`npm run data:cz` sestaví `web/public/cz-regions.topo.json` (14 krajů, 38 kB, sousední kraje mají jinou barvu, Praha je samostatný kraj).

## Nasazení (zatím neprovedeno)

1. migrace `worker/migrations/0005_czech_edition.sql` na produkční D1;
2. deploy Workeru. `CZECH_DATE` se na produkci nenastavuje (jen pro lokální testy: `wrangler dev --var CZECH_DATE:2027-01-01`).
