-- Česká edice: bonusová páteční hra (5 otázek, jeden pokus za den).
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
