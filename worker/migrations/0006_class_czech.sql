-- Česká edice v režimu Pro učitele: učitel spustí pro třídu české téma (kraje, města, dovolená).
-- NIC SE NEMAŽE: jen dva nové sloupce s výchozí hodnotou a nová tabulka.
-- Spuštění (jen se souhlasem provozovatele):
--   npx wrangler d1 execute atlas --remote --file=worker/migrations/0006_class_czech.sql --config worker/wrangler.toml

ALTER TABLE class_sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'world'; -- world (země) | czech (Česká edice)
ALTER TABLE class_sessions ADD COLUMN theme TEXT;                         -- téma České edice (u mode = 'czech')

-- Výsledky českých her třídy: vlastní tabulka, takže nikdy nejdou do veřejného žebříčku, série ani páteční České edice.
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
