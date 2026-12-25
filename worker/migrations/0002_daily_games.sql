-- Migrace pro databázi vytvořenou PŘED zavedením 5 her denně (sloupec `game`).
-- Nová instalace ji nepotřebuje (schema.sql už je aktuální).
-- Spuštění: npx wrangler d1 execute atlas --remote --file=worker/migrations/0002_daily_games.sql --config worker/wrangler.toml

-- daily_challenges je jen cache (země se dají znovu spočítat ze seedu; hra č. 1 vyjde stejně)
DROP TABLE IF EXISTS daily_challenges;
CREATE TABLE daily_challenges (
  date       TEXT NOT NULL,
  set_key    TEXT NOT NULL,
  game       INTEGER NOT NULL DEFAULT 1,
  codes      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (date, set_key, game)
);

CREATE TABLE results_new (
  id               TEXT PRIMARY KEY,
  player_id        TEXT NOT NULL REFERENCES players(id),
  date             TEXT NOT NULL,
  set_key          TEXT NOT NULL,
  game             INTEGER NOT NULL DEFAULT 1,
  league_code      TEXT,
  status           TEXT NOT NULL DEFAULT 'playing',
  round            INTEGER NOT NULL DEFAULT 1,
  round_started_at INTEGER NOT NULL,
  rounds           TEXT NOT NULL DEFAULT '[]',
  score            INTEGER NOT NULL DEFAULT 0,
  version          INTEGER NOT NULL DEFAULT 0,
  started_at       INTEGER NOT NULL,
  finished_at      INTEGER,
  UNIQUE (player_id, date, set_key, game)
);
INSERT INTO results_new (id, player_id, date, set_key, game, league_code, status, round, round_started_at, rounds, score, version, started_at, finished_at)
  SELECT id, player_id, date, set_key, 1, league_code, status, round, round_started_at, rounds, score, version, started_at, finished_at FROM results;
DROP TABLE results;
ALTER TABLE results_new RENAME TO results;
CREATE INDEX IF NOT EXISTS results_board  ON results (set_key, date, status, score DESC);
CREATE INDEX IF NOT EXISTS results_player ON results (player_id, date);
