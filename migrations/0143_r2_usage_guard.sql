-- 0143: hard usage guard for R2 (docs/r2-migration.md, api/core/media-store.js).
-- R2 bills anything over its free allowance instead of blocking it, so the
-- Worker counts its own R2 operations per calendar month (UTC) and stops
-- calling R2 at 80% of the free amount. bytes is the total stored in R2 as
-- the ledgers record it, refreshed by the minute cron. d1_fallbacks counts
-- image reads at step 3+ that R2 should have answered and D1 had to (step 4
-- waits until that stays at zero for a while).
CREATE TABLE IF NOT EXISTS r2_usage (
  month TEXT PRIMARY KEY CHECK (length(month) = 7),
  class_a INTEGER NOT NULL DEFAULT 0,
  class_b INTEGER NOT NULL DEFAULT 0,
  d1_fallbacks INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
