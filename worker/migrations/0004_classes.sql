-- Režim „Pro učitele“ místo ligy: samostatné třídy.
-- NIC SE NEMAŽE: tabulky leagues a league_members zůstávají beze změny (ligy už rozhraní ani API nepoužívají).
-- Jejich záloha a smazání je samostatný krok: worker/migrations/manual_drop_leagues.sql (jen se souhlasem provozovatele).
-- Spuštění (jen se souhlasem provozovatele):
--   npx wrangler d1 execute atlas --remote --file=worker/migrations/0004_classes.sql --config worker/wrangler.toml

CREATE TABLE IF NOT EXISTS classes (
  code        TEXT PRIMARY KEY,            -- 6místný kód (nikdy stejný jako kód staré ligy)
  name        TEXT NOT NULL,
  owner_id    TEXT NOT NULL REFERENCES players(id), -- učitel; všechna učitelská akce ověřuje server
  created_at  INTEGER NOT NULL,
  humor       INTEGER NOT NULL DEFAULT 0,  -- „Vtipné komentáře“ ve hrách třídy (výchozí vypnuto)
  session     TEXT,                        -- aktuální / poslední hra (class_sessions.id)
  status      TEXT NOT NULL DEFAULT 'idle', -- idle (ještě nehráli) | live (hra běží) | ended (poslední hra skončila)
  hints       TEXT NOT NULL DEFAULT '{}'   -- odemčené nápovědy aktuální hry: {"kolo": úroveň}
);
CREATE INDEX IF NOT EXISTS classes_owner ON classes (owner_id, created_at);

CREATE TABLE IF NOT EXISTS class_members (
  class_code TEXT NOT NULL REFERENCES classes(code),
  player_id  TEXT NOT NULL REFERENCES players(id),
  joined_at  INTEGER NOT NULL,
  seen_at    INTEGER NOT NULL,             -- naposledy otevřel třídu (učitel vidí, kdo je připojený)
  hidden     INTEGER NOT NULL DEFAULT 0,   -- učitel skryl nevhodnou přezdívku → ve třídě „Žák N“
  removed    INTEGER NOT NULL DEFAULT 0,   -- učitel žáka odebral (nesmí hrát, nezobrazuje se v pořadí)
  PRIMARY KEY (class_code, player_id)
);
CREATE INDEX IF NOT EXISTS class_members_player ON class_members (player_id);

-- class_sessions.league_code a results.league_code u nových her = kód třídy (sloupce zůstávají kvůli starým hrám)
CREATE INDEX IF NOT EXISTS results_class ON results (league_code, kind) WHERE kind = 'class';
