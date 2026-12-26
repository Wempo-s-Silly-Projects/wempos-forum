-- 0108_clef_sorts.sql: WempoGPT's Clef-flash first-pass sorter
-- (api/ai/clef-sorter.mjs). One row per public post, reply or chatroom
-- message it sorted: the claim row is written BEFORE the model call (so the
-- daily cap counts every spent call, failures included), then filled with
-- the verdict and the fine / spam / abuse probabilities for tuning.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- verdict NULL = the call failed or its answer couldn't be read.
-- sorter_version = CLEF_SORTER_VERSION (model + question setup) per row.
CREATE TABLE IF NOT EXISTS clef_sorts (
  source_kind TEXT NOT NULL CHECK (source_kind IN ('post', 'chat')),
  source_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  verdict TEXT CHECK (verdict IS NULL OR verdict IN ('fine', 'spam', 'abuse')),
  fine REAL,
  spam REAL,
  abuse REAL,
  input_tokens INTEGER,
  sorter_version TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (source_kind, source_id)
);
CREATE INDEX IF NOT EXISTS idx_clef_sorts_day ON clef_sorts (day);
CREATE INDEX IF NOT EXISTS idx_clef_sorts_author ON clef_sorts (author_id);
