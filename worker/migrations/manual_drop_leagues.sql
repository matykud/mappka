-- RUČNÍ KROK – NESPOUŠTĚT bez výslovného souhlasu provozovatele.
-- Smaže tabulky staré ligy. Výsledky her (tabulka results) ani hráči se NEMAŽOU.
--
-- 1) Nejdřív záloha celé databáze (soubor zůstane u provozovatele):
--      npx wrangler d1 export atlas --remote --output=backups/atlas-pred-smazanim-lig.sql --config worker/wrangler.toml
--    a kontrola, že soubor existuje a obsahuje "CREATE TABLE leagues".
-- 2) Teprve potom:
--      npx wrangler d1 execute atlas --remote --file=worker/migrations/manual_drop_leagues.sql --config worker/wrangler.toml
--
-- Staré kódy lig pak web hlásí jako neexistující (místo „Ligy skončily“), proto ho spouštěj až po pár týdnech.
DROP INDEX IF EXISTS league_members_player;
DROP TABLE IF EXISTS league_members;
DROP TABLE IF EXISTS leagues;
