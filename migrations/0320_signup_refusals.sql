-- 0320_signup_refusals.sql: why sign-ups were refused, as totals.
-- CREATE-only, no existing table changes.
--
-- One row per (UTC day, reason). There is deliberately no column for an IP
-- address, a name, an age, a country, a user agent or a single try: nothing
-- here can tell anyone who was refused. Rows older than 90 days are deleted by
-- the daily job (api/core/daily-counts.js).
CREATE TABLE IF NOT EXISTS signup_refusals (
  day TEXT NOT NULL,
  reason TEXT NOT NULL,
  times INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, reason)
);
