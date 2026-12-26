-- 0153_lookout.sql: Lookout, the round-the-clock report-only reader
-- (api/lookout/lookout.ts). The every-minute cron reads each new public post
-- and reply once, runs the free rule checks, then the Clef-flash screen and
-- (for risky ones) the Clef judge, and files an AutoMod 'report' row when it
-- is sure enough. It never hides, bans, warns or messages anyone.
--
-- lookout_verdicts: one row per post it read. post_id has no foreign key on
-- purpose: when an admin deletes a post the verdict stays, so the scores can
-- still count "it flagged what admins removed". No post text is stored, only
-- a hash (to skip copy-paste raids) and short masked rule evidence.
--   ai_status: 'done' (screen ran), 'judged' (judge ran too), 'pending'
--   (budget spent or AI resting: rules ran, AI catches up later), 'skipped'
--   (too short to be worth a call), 'failed' (the call or its answer broke).
CREATE TABLE IF NOT EXISTS lookout_verdicts (
  post_id INTEGER PRIMARY KEY,
  author_id INTEGER,
  lang TEXT NOT NULL DEFAULT 'und' CHECK (length(lang) BETWEEN 2 AND 8),
  text_hash TEXT NOT NULL CHECK (length(text_hash) BETWEEN 8 AND 64),
  rules TEXT NOT NULL DEFAULT '[]' CHECK (length(rules) <= 2000),
  screen REAL CHECK (screen IS NULL OR (screen >= 0 AND screen <= 1)),
  judge TEXT CHECK (judge IS NULL OR length(judge) <= 400),
  ai_status TEXT NOT NULL DEFAULT 'pending' CHECK (ai_status IN ('done', 'judged', 'pending', 'skipped', 'failed')),
  flagged_kind TEXT CHECK (flagged_kind IS NULL OR flagged_kind IN ('spam', 'abuse', 'threat', 'personal_info')),
  flag_score REAL CHECK (flag_score IS NULL OR (flag_score >= 0 AND flag_score <= 1)),
  reported INTEGER NOT NULL DEFAULT 0 CHECK (reported IN (0, 1)),
  raid INTEGER NOT NULL DEFAULT 0 CHECK (raid IN (0, 1)),
  version TEXT NOT NULL CHECK (length(version) <= 40),
  posted_at INTEGER NOT NULL,
  read_at INTEGER NOT NULL,
  flagged_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_lookout_verdicts_pending ON lookout_verdicts (ai_status, post_id);
CREATE INDEX IF NOT EXISTS idx_lookout_verdicts_read ON lookout_verdicts (read_at);
CREATE INDEX IF NOT EXISTS idx_lookout_verdicts_hash ON lookout_verdicts (text_hash);

-- Posts to read later: an edit, or a post whose attachment was still
-- uploading. Posts an admin approved or restored aren't added: a person has
-- already read those. The cron drains it (small, LIMITed).
CREATE TABLE IF NOT EXISTS lookout_queue (
  post_id INTEGER PRIMARY KEY,
  queued_at INTEGER NOT NULL
);
