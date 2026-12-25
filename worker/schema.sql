-- Atlas – schéma databáze Cloudflare D1 (SQLite)
-- Spuštění: npm run db:local   /   npm run db:remote

CREATE TABLE IF NOT EXISTS players (
  id          TEXT PRIMARY KEY,           -- anonymní UUID (uložené v localStorage)
  token_hash  TEXT NOT NULL,              -- SHA-256 tajného tokenu; samotný token zná jen klient
  nickname    TEXT NOT NULL,
  created_at  INTEGER NOT NULL,           -- ms od epochy
  streak      INTEGER NOT NULL DEFAULT 0, -- dny v řadě s odehranou denní výzvou
  best_streak INTEGER NOT NULL DEFAULT 0,
  last_daily  TEXT                        -- YYYY-MM-DD (Europe/Prague) poslední dohrané denní výzvy
);

CREATE TABLE IF NOT EXISTS daily_challenges (
  date       TEXT NOT NULL,               -- YYYY-MM-DD (Europe/Prague)
  set_key    TEXT NOT NULL,               -- world | territories | mix
  game       INTEGER NOT NULL DEFAULT 1,  -- pořadí hry dne (1–5), každá má jiných 7 zemí
  codes      TEXT NOT NULL,               -- JSON pole 7 kódů – NIKDY se neposílá klientovi celé
  created_at INTEGER NOT NULL,
  PRIMARY KEY (date, set_key, game)
);

CREATE TABLE IF NOT EXISTS results (
  id               TEXT PRIMARY KEY,
  player_id        TEXT NOT NULL REFERENCES players(id),
  date             TEXT NOT NULL,
  set_key          TEXT NOT NULL,
  game             INTEGER NOT NULL DEFAULT 1,      -- kolikátá hra dne v této sadě (max. 5, viz DAILY_GAMES)
  league_code      TEXT,                  -- hraje se v rámci ligy (režim přednášky)
  status           TEXT NOT NULL DEFAULT 'playing', -- playing | done
  round            INTEGER NOT NULL DEFAULT 1,      -- aktuální kolo 1–7
  round_started_at INTEGER NOT NULL,      -- kdy server prozradil název aktuálního kola (měření rychlosti)
  rounds           TEXT NOT NULL DEFAULT '[]',      -- JSON: [{attempts:[kód], hints, outcome, ms, base, bonus, cost, points}]
  score            INTEGER NOT NULL DEFAULT 0,      -- průběžný součet dohraných kol
  version          INTEGER NOT NULL DEFAULT 0,      -- optimistické zamykání proti souběžným požadavkům
  started_at       INTEGER NOT NULL,
  finished_at      INTEGER,
  UNIQUE (player_id, date, set_key, game) -- až 5 her denně; do žebříčku se počítá nejlepší
);
CREATE INDEX IF NOT EXISTS results_board  ON results (set_key, date, status, score DESC);
CREATE INDEX IF NOT EXISTS results_player ON results (player_id, date);

CREATE TABLE IF NOT EXISTS leagues (
  code           TEXT PRIMARY KEY,        -- 6místný kód
  name           TEXT NOT NULL,
  set_key        TEXT NOT NULL,
  owner_id       TEXT NOT NULL REFERENCES players(id),
  created_at     INTEGER NOT NULL,
  created_date   TEXT NOT NULL,           -- od kdy se počítá žebříček „celkem“
  lecture_active INTEGER NOT NULL DEFAULT 0,
  lecture_date   TEXT,                    -- den, ke kterému patří odemčené nápovědy
  lecture_hints  TEXT NOT NULL DEFAULT '{}' -- JSON {"kolo": úroveň}, např. {"3": 2}
);

CREATE TABLE IF NOT EXISTS league_members (
  league_code TEXT NOT NULL REFERENCES leagues(code),
  player_id   TEXT NOT NULL REFERENCES players(id),
  joined_at   INTEGER NOT NULL,
  PRIMARY KEY (league_code, player_id)
);
CREATE INDEX IF NOT EXISTS league_members_player ON league_members (player_id);
