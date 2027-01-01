-- Mappka – schéma databáze Cloudflare D1 (SQLite)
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
  game       INTEGER NOT NULL DEFAULT 1,  -- sedmice dne: 1 = denní výzva (2–6 = staré ligové hry)
  codes      TEXT NOT NULL,               -- JSON pole 7 kódů – NIKDY se neposílá klientovi celé
  -- řádky hry 1 slouží i jako historie (posledních 30 dní), aby se země denní výzvy neopakovaly – nemazat
  created_at INTEGER NOT NULL,
  PRIMARY KEY (date, set_key, game)
);

CREATE TABLE IF NOT EXISTS results (
  id               TEXT PRIMARY KEY,
  player_id        TEXT NOT NULL REFERENCES players(id),
  date             TEXT NOT NULL,
  set_key          TEXT NOT NULL,
  kind             TEXT NOT NULL DEFAULT 'daily',   -- daily (1 denně) | class (hra třídy) | league (jen staré hry, ligy skončily)
  game             INTEGER NOT NULL DEFAULT 1,      -- sedmice dne v daily_challenges: 1 = denní výzva (2–6 = staré ligové hry); u třídy 1
  session          TEXT NOT NULL DEFAULT '',        -- class_sessions.id u hry pro třídu, jinak ''
  rules            INTEGER NOT NULL DEFAULT 2,      -- verze bodování (1 = staré, 2 = s časovým limitem); žebříčky ukazují aktuální
  limit_ms         INTEGER,                         -- časový limit na jeden pokus; NULL = bez limitu
  league_code      TEXT,                            -- u hry třídy: kód třídy (u starých her kód ligy)
  status           TEXT NOT NULL DEFAULT 'playing', -- playing | done
  round            INTEGER NOT NULL DEFAULT 1,      -- aktuální kolo
  round_started_at INTEGER NOT NULL,      -- kdy server prozradil název aktuálního kola (od toho běží čas)
  rounds           TEXT NOT NULL DEFAULT '[]',      -- JSON: [{attempts:[kód], hints, outcome, ms, base, bonus, cost, points}]
  score            INTEGER NOT NULL DEFAULT 0,      -- průběžný součet dohraných kol
  version          INTEGER NOT NULL DEFAULT 0,      -- optimistické zamykání proti souběžným požadavkům
  started_at       INTEGER NOT NULL,
  finished_at      INTEGER,
  UNIQUE (player_id, date, set_key, kind, game, session)
);
CREATE INDEX IF NOT EXISTS results_board   ON results (set_key, kind, date, status, score DESC);
CREATE INDEX IF NOT EXISTS results_player  ON results (player_id, date);
CREATE INDEX IF NOT EXISTS results_session ON results (session) WHERE session != '';

-- Staré ligy (skončily): tabulky zůstávají jen kvůli starým odkazům („Ligy skončily“). Nová data do nich nepřibývají.
-- Záloha a smazání: worker/migrations/manual_drop_leagues.sql (jen se souhlasem provozovatele).
CREATE TABLE IF NOT EXISTS leagues (
  code           TEXT PRIMARY KEY,        -- 6místný kód
  name           TEXT NOT NULL,
  set_key        TEXT NOT NULL,
  owner_id       TEXT NOT NULL REFERENCES players(id),
  created_at     INTEGER NOT NULL,
  created_date   TEXT NOT NULL,           -- od kdy se počítá žebříček „celkem“
  lecture_active INTEGER NOT NULL DEFAULT 0,
  lecture_date   TEXT,                    -- den, ke kterému patří odemčené nápovědy
  lecture_hints  TEXT NOT NULL DEFAULT '{}', -- JSON {"kolo": úroveň}, např. {"3": 2}
  class_session  TEXT                      -- aktuální / poslední hra pro třídu (class_sessions.id)
);

CREATE TABLE IF NOT EXISTS league_members (
  league_code TEXT NOT NULL REFERENCES leagues(code),
  player_id   TEXT NOT NULL REFERENCES players(id),
  joined_at   INTEGER NOT NULL,
  PRIMARY KEY (league_code, player_id)
);
CREATE INDEX IF NOT EXISTS league_members_player ON league_members (player_id);

-- Režim „Pro učitele“: třída (kód + QR), její žáci a hry
CREATE TABLE IF NOT EXISTS classes (
  code        TEXT PRIMARY KEY,            -- 6místný kód (nikdy stejný jako kód staré ligy)
  name        TEXT NOT NULL,
  owner_id    TEXT NOT NULL REFERENCES players(id), -- učitel; všechna učitelská akce ověřuje server
  created_at  INTEGER NOT NULL,
  humor       INTEGER NOT NULL DEFAULT 0,  -- „Vtipné komentáře“ ve hrách třídy (výchozí vypnuto)
  session     TEXT,                        -- aktuální / poslední hra (class_sessions.id)
  status      TEXT NOT NULL DEFAULT 'idle', -- idle | live | ended
  hints       TEXT NOT NULL DEFAULT '{}'   -- odemčené nápovědy aktuální hry: {"kolo": úroveň}
);
CREATE INDEX IF NOT EXISTS classes_owner ON classes (owner_id, created_at);

CREATE TABLE IF NOT EXISTS class_members (
  class_code TEXT NOT NULL REFERENCES classes(code),
  player_id  TEXT NOT NULL REFERENCES players(id),
  joined_at  INTEGER NOT NULL,
  seen_at    INTEGER NOT NULL,             -- naposledy otevřel třídu (učitel vidí, kdo je připojený)
  hidden     INTEGER NOT NULL DEFAULT 0,   -- učitel skryl přezdívku → ve třídě „Žák N“
  removed    INTEGER NOT NULL DEFAULT 0,   -- učitel žáka odebral
  PRIMARY KEY (class_code, player_id)
);
CREATE INDEX IF NOT EXISTS class_members_player ON class_members (player_id);

-- jedna hra třídy: vlastní země, čas a žebříček
CREATE TABLE IF NOT EXISTS class_sessions (
  id          TEXT PRIMARY KEY,
  league_code TEXT NOT NULL,               -- kód třídy (u starých her kód ligy)
  owner_id    TEXT NOT NULL,
  date        TEXT NOT NULL,
  set_key     TEXT NOT NULL,
  continents  TEXT NOT NULL DEFAULT '[]', -- JSON pole kontinentů; [] = celý svět
  codes       TEXT NOT NULL,              -- JSON pole kódů – NIKDY se neposílá klientovi
  limit_ms    INTEGER,                    -- NULL = bez limitu
  requested   INTEGER NOT NULL,           -- zvolený počet zemí
  available   INTEGER NOT NULL,           -- kolik zemí výběr nabízel (může být méně než requested)
  created_at  INTEGER NOT NULL,
  mode        TEXT NOT NULL DEFAULT 'world', -- world (země) | czech (Česká edice pro třídu)
  theme       TEXT                        -- téma České edice (u mode = 'czech'); codes pak drží id položek tématu
);
CREATE INDEX IF NOT EXISTS class_sessions_league ON class_sessions (league_code, created_at);
CREATE INDEX IF NOT EXISTS results_class ON results (league_code, kind) WHERE kind = 'class';

-- Vlastní tabulka, takže se výsledky nikdy nepromítnou do veřejného žebříčku ani do série.
CREATE TABLE IF NOT EXISTS czech_results (
  id          TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL REFERENCES players(id),
  date        TEXT NOT NULL,               -- pražský den (pátek)
  theme       TEXT NOT NULL,               -- id tématu z data/czech-edition.json
  answers     TEXT NOT NULL DEFAULT '[]',  -- JSON: odpovědi a body po otázkách
  score       INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'playing',
  started_at  INTEGER NOT NULL,
  finished_at INTEGER,
  UNIQUE (player_id, date)
);

-- Česká edice ve třídě (učitel ji spustí v režimu Pro učitele): vlastní tabulka mimo žebříček, sérii i páteční edici.
CREATE TABLE IF NOT EXISTS class_czech_results (
  session     TEXT NOT NULL,                 -- class_sessions.id
  player_id   TEXT NOT NULL REFERENCES players(id),
  class_code  TEXT NOT NULL,
  answers     TEXT NOT NULL DEFAULT '[]',
  score       INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'playing',
  started_at  INTEGER NOT NULL,
  finished_at INTEGER,
  PRIMARY KEY (session, player_id)
);
CREATE INDEX IF NOT EXISTS class_czech_results_class ON class_czech_results (class_code);
