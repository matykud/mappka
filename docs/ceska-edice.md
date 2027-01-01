# Česká edice (pátek, jen česky)

Bonusová hra každý pátek 0:00–24:00 pražského času. 5 otázek, stejné pro všechny, na každou jeden tip, jeden pokus za den.
Nepočítá se do žebříčku ani do série (vlastní tabulka `czech_results`). V angličtině se karta neukáže.

## Data a zdroje

Témata a rozpis pátků: `data/czech-edition.json` (čte jen server, odpovědi do prohlížeče nejdou). Pátek bez tématu = žádná karta.

| Téma | Druh | Zdroj | Licence |
|---|---|---|---|
| Kraje | ťuknutí na kraj | Natural Earth 1:10m Admin 1 – States, Provinces (výřez ČR, `data/raw/ne_10m_admin_1_cz.geojson`) | volné dílo (public domain) |
| Krajská města | vzdálenost v km | sídla krajů: ústavní zákon č. 347/1997 Sb., čl. 1 | úřední dílo |
| Města nad 20 000 obyvatel | vzdálenost v km | 64 obcí nad 20 000 obyvatel podle ČSÚ, Počet obyvatel v obcích České republiky k 1. 1. 2025 (tabulka 1300722503); poloha: Wikidata (souřadnice obce, párováno podle kódu obce P7606) | ČSÚ: CC BY 4.0 ([podmínky](https://csu.gov.cz/podminky_pro_vyuzivani_a_dalsi_zverejnovani_statistickych_udaju_csu)); Wikidata: CC0 |
| Univerzitní města | vzdálenost v km | MŠMT – Přehled vysokých škol v ČR, veřejné VŠ (staženo 30. 12. 2026) | úřední údaje |
| Kam Češi jezdí na dovolenou | ťuknutí na zemi | ČSÚ, Výběrové šetření cestovního ruchu 2025, cesty se 4 a více noclehy | údaje ČSÚ (s uvedením zdroje) |

Poloha měst: Natural Earth 10m Populated Places (volné dílo); Karlovy Vary a Opava: Wikidata (CC0).
Téma piva je vyřazené. Téma s cenami se bez dohledatelného zdroje a roku nespouští.

## Bodování

- kraj / země: správně 1000 b., jinak 0;
- město: do 5 km 1000 b., lineárně dolů, od 150 km 0 b. (`shared/czech.ts`).

## Mapa krajů

`npm run data:cz` sestaví `web/public/cz-regions.topo.json` (14 krajů, 38 kB, sousední kraje mají jinou barvu, Praha je samostatný kraj).

## Ve třídě (režim Pro učitele)

Učitel v nastavení hry zvolí **Česká edice**, téma a počet otázek (5 / 7 / 10 / 15, nejvýš tolik, kolik má téma položek;
„Kam Češi jezdí na dovolenou“ má 6, takže jen 5). Volba se ukáže jen v češtině. Hraje se kdykoli, ne jen v pátek.

- Otázky vybere server při spuštění hry a uloží je do `class_sessions.codes` (`mode = 'czech'`, `theme`); klient dostane vždy jen zadání aktuální otázky.
- Bez nápověd a bez časového limitu, bodování stejné jako v páteční edici.
- Výsledky jsou v tabulce `class_czech_results`: počítají se do pořadí hry i celkového pořadí třídy, ne do páteční edice, veřejného žebříčku ani série.
- Po skončení hry učitel vidí otázky s nejnižším průměrem bodů.

## Nasazení

1. migrace `worker/migrations/0005_czech_edition.sql` na produkční D1 (hotovo 30. 12. 2026);
2. migrace `worker/migrations/0006_class_czech.sql` (Česká edice ve třídě; jen přidává sloupce a tabulku);
3. deploy Workeru. `CZECH_DATE` se na produkci nenastavuje (jen pro lokální testy: `wrangler dev --var CZECH_DATE:2027-01-01`).
