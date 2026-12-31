-- 0410: what the flash check (docs/flash-check.md) said about a moving
-- picture. `picture` is the SHA-256 of its bytes; the oldest uploads have none
-- and use attachment:<id>, profile pictures avatar:<member>:<version>. A
-- picture without a line here is shown as a still. Only adds a table.
CREATE TABLE flash_checks (
  picture TEXT PRIMARY KEY,
  verdict TEXT NOT NULL CHECK (verdict IN ('clear', 'small', 'held', 'unreadable')),
  -- The most flashes in one second: any, and red ones.
  general REAL NOT NULL DEFAULT 0,
  red REAL NOT NULL DEFAULT 0,
  -- How many pixels flash too often, and which part of the picture that is.
  area INTEGER NOT NULL DEFAULT 0,
  share REAL NOT NULL DEFAULT 0,
  -- Which version of the rule. An older answer doesn't count.
  rule INTEGER NOT NULL,
  checked_at INTEGER NOT NULL,
  -- Staff said this one was held by mistake. It stays held.
  wrong_at INTEGER
) WITHOUT ROWID;
CREATE INDEX idx_flash_checks_held ON flash_checks(checked_at) WHERE verdict = 'held';
