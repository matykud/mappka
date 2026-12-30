-- Migrace na: 1 denní výzva denně, 5 ligových her, časový limit, hra pro třídu, verze bodování.
-- NIC SE NEMAŽE: původní tabulka výsledků zůstane jako results_v1_backup (dá se smazat ručně, až bude jisté, že je vše v pořádku).
-- Nová instalace ji nepotřebuje (schema.sql už je aktuální).
-- Spuštění (jen se souhlasem provozovatele):
--   npx wrangler d1 execute atlas --remote --file=worker/migrations/0003_kinds_limit_class.sql --config worker/wrangler.toml

CREATE TABLE results_new (
  id               TEXT PRIMARY KEY,
  player_id        TEXT NOT NULL REFERENCES players(id),
  date             TEXT NOT NULL,
  set_key          TEXT NOT NULL,
  kind             TEXT NOT NULL DEFAULT 'daily',
  game             INTEGER NOT NULL DEFAULT 1,
  session          TEXT NOT NULL DEFAULT '',
  rules            INTEGER NOT NULL DEFAULT 2,
  limit_ms         INTEGER,
  league_code      TEXT,
  status           TEXT NOT NULL DEFAULT 'playing',
  round            INTEGER NOT NULL DEFAULT 1,
  round_started_at INTEGER NOT NULL,
  rounds           TEXT NOT NULL DEFAULT '[]',
  score            INTEGER NOT NULL DEFAULT 0,
  version          INTEGER NOT NULL DEFAULT 0,
  started_at       INTEGER NOT NULL,
  finished_at      INTEGER,
  UNIQUE (player_id, date, set_key, kind, game, session)
);
-- všechny dosavadní hry = denní výzvy podle starého bodování (rules = 1, bez časového limitu)
INSERT INTO results_new (id, player_id, date, set_key, kind, game, session, rules, limit_ms, league_code, status, round, round_started_at, rounds, score, version, started_at, finished_at)
  SELECT id, player_id, date, set_key, 'daily', game, '', 1, NULL, league_code, status, round, round_started_at, rounds, score, version, started_at, finished_at FROM results;
DROP INDEX IF EXISTS results_board;
DROP INDEX IF EXISTS results_player;
ALTER TABLE results RENAME TO results_v1_backup;
ALTER TABLE results_new RENAME TO results;
CREATE INDEX IF NOT EXISTS results_board   ON results (set_key, kind, date, status, score DESC);
CREATE INDEX IF NOT EXISTS results_player  ON results (player_id, date);
CREATE INDEX IF NOT EXISTS results_session ON results (session) WHERE session != '';

CREATE TABLE IF NOT EXISTS class_sessions (
  id          TEXT PRIMARY KEY,
  league_code TEXT NOT NULL,
  owner_id    TEXT NOT NULL,
  date        TEXT NOT NULL,
  set_key     TEXT NOT NULL,
  continents  TEXT NOT NULL DEFAULT '[]',
  codes       TEXT NOT NULL,
  limit_ms    INTEGER,
  requested   INTEGER NOT NULL,
  available   INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS class_sessions_league ON class_sessions (league_code, created_at);

ALTER TABLE leagues ADD COLUMN class_session TEXT;
-- dosavadní režim přednášky byl vázaný na denní výzvu; ukončíme ho (učitel spustí novou hru pro třídu)
UPDATE leagues SET lecture_active = 0, lecture_hints = '{}';
