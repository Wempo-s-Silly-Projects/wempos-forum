-- 0180_removal_clock.sql: the 48-hour removal clock (docs/take-it-down-runbook.md).
--
-- Additive only: new columns on ncii_requests, new tables, new triggers.
-- Nothing is dropped or rewritten.
--
-- ncii_requests gains:
--   source         form (the /take-it-down page) or email (api/removal-email.ts)
--   missing        what an emailed request didn't include, comma separated
--                  (locations, good_faith, signature). good_faith = 1 is a
--                  fixed CHECK from 0129, so for emails `missing` wins.
--   mail_key       SHA-256 of the email's Message-ID, so a re-delivery
--                  doesn't open a second request
--   drill          1 = a beta drill (never shown until it's decided)
--   next_alert_at  when the next alert goes out (NULL = none due)
--   alert_step     how many alerts went out
--   first_alert_at when the first alert left the forum (push or email accepted)
--   seen_at        when the owner or a second responder first opened it
--   acked_at/by    "i'm on it"
--   held_at        when the clock hid the reported posts by itself
--   held_count     how many posts and pictures that was (the daily limit)
--   hide_after     when the clock may hide them (NULL = never by itself)
--   deciding_at    somebody is deciding it right now (a one-minute claim, so
--                  two decisions or the clock can't both act)
ALTER TABLE ncii_requests ADD COLUMN source TEXT NOT NULL DEFAULT 'form' CHECK (source IN ('form', 'email'));
ALTER TABLE ncii_requests ADD COLUMN missing TEXT NOT NULL DEFAULT '';
ALTER TABLE ncii_requests ADD COLUMN mail_key TEXT;
ALTER TABLE ncii_requests ADD COLUMN drill INTEGER NOT NULL DEFAULT 0 CHECK (drill IN (0, 1));
ALTER TABLE ncii_requests ADD COLUMN next_alert_at INTEGER;
ALTER TABLE ncii_requests ADD COLUMN alert_step INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ncii_requests ADD COLUMN first_alert_at INTEGER;
ALTER TABLE ncii_requests ADD COLUMN seen_at INTEGER;
ALTER TABLE ncii_requests ADD COLUMN acked_at INTEGER;
ALTER TABLE ncii_requests ADD COLUMN acked_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE ncii_requests ADD COLUMN held_at INTEGER;
ALTER TABLE ncii_requests ADD COLUMN held_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ncii_requests ADD COLUMN hide_after INTEGER;
ALTER TABLE ncii_requests ADD COLUMN deciding_at INTEGER;
CREATE UNIQUE INDEX idx_ncii_requests_mail ON ncii_requests(mail_key) WHERE mail_key IS NOT NULL;
CREATE INDEX idx_ncii_requests_alert ON ncii_requests(next_alert_at) WHERE next_alert_at IS NOT NULL;
CREATE INDEX idx_ncii_requests_hide ON ncii_requests(hide_after) WHERE hide_after IS NOT NULL;
CREATE INDEX idx_ncii_requests_held ON ncii_requests(held_at) WHERE held_at IS NOT NULL;
-- Requests already open get their first alert on the next minute.
UPDATE ncii_requests SET next_alert_at = created_at, hide_after = created_at + 86400 WHERE status = 'open';

-- Who can act on requests besides the owner (second responders), and the
-- address each person's deadline emails go to. An owner row only holds the
-- owner's own alert address; the owner role is what gives them access.
CREATE TABLE removal_responders (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  alert_email TEXT CHECK (alert_email IS NULL OR length(alert_email) BETWEEN 3 AND 254),
  added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);

-- Every alert that was tried: which step, which way, and if it was accepted.
CREATE TABLE removal_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES ncii_requests(id) ON DELETE CASCADE,
  step INTEGER NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('forum', 'push', 'email')),
  ok INTEGER NOT NULL CHECK (ok IN (0, 1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_removal_alerts_request ON removal_alerts(request_id, id);

-- Picture fingerprints (api/core/image-print.ts), one per distinct picture.
-- image_key is the SHA-256 for posts, GIFs, emoji and message pictures, and
-- avatar:<user id>:<version> for profile pictures. The picture
-- isn't in it, but research can redraw rough outlines from data like this, so
-- it's kept as private as the picture. Rows whose picture is gone are deleted daily.
CREATE TABLE image_prints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  image_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK (state IN ('done', 'blank', 'failed')),
  print BLOB,
  -- The same print without its tiny grey thumbnail: the only part that may
  -- outlive the picture (removal_targets.print is a copy of it).
  sealed BLOB,
  created_at INTEGER NOT NULL,
  CHECK ((state = 'done') = (print IS NOT NULL) AND (print IS NULL) = (sealed IS NULL))
);

-- The responder screen counts the ones that failed.
CREATE INDEX idx_image_prints_failed ON image_prints(id) WHERE state = 'failed';

-- Pictures waiting for a fingerprint. Filled by the triggers below so the
-- minute cron reads one row instead of searching every picture table.
CREATE TABLE print_queue (
  image_key TEXT PRIMARY KEY,
  tries INTEGER NOT NULL DEFAULT 0,
  not_before INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_print_queue_next ON print_queue(not_before);

-- The pictures a request is about. While it's open they're what the copy
-- search looks for; once it's removed (blocked = 1) every new upload is
-- checked against them for good. scan_cursor = the last image_prints.id
-- compared. revoked = 1 means the clock itself stopped the picture being
-- served, so declining puts it back.
CREATE TABLE removal_targets (
  request_id INTEGER NOT NULL REFERENCES ncii_requests(id) ON DELETE CASCADE,
  image_key TEXT NOT NULL,
  print BLOB,
  blocked INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0, 1)),
  revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
  scan_cursor INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (request_id, image_key)
);
CREATE INDEX idx_removal_targets_scan ON removal_targets(scan_cursor);

-- Altered copies the search found. copy = near certain, maybe = a person
-- has to look. state: open, removed (it was a copy) or kept (it wasn't).
CREATE TABLE removal_suspects (
  request_id INTEGER NOT NULL REFERENCES ncii_requests(id) ON DELETE CASCADE,
  image_key TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('copy', 'maybe')),
  score REAL NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'removed', 'kept')),
  revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (request_id, image_key)
);

CREATE INDEX idx_removal_targets_key ON removal_targets(image_key);
CREATE INDEX idx_removal_suspects_key ON removal_suspects(image_key);
CREATE INDEX idx_removal_suspects_open ON removal_suspects(request_id) WHERE state = 'open';

-- Removing a picture deletes it by hash everywhere; these had no index for it
-- (attachments has one since 0025).
CREATE INDEX idx_gifs_hash ON gifs(hash);
CREATE INDEX idx_community_emoji_hash ON community_emoji(hash);
CREATE INDEX idx_dm_images_hash ON dm_images(hash);

-- Drills (beta only, api/removal-drill.ts): planned at a random moment.
CREATE TABLE removal_drills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  planned_at INTEGER NOT NULL,
  request_id INTEGER REFERENCES ncii_requests(id) ON DELETE SET NULL,
  post_id INTEGER,
  copy_post_id INTEGER,
  hash TEXT,            -- the two pictures, still known after they're deleted
  copy_hash TEXT,
  copy_down INTEGER CHECK (copy_down IS NULL OR copy_down IN (0, 1)), -- kept for the report
  tried_at INTEGER,     -- last time setting it up started
  cleaned_at INTEGER,   -- when its posts and hashes were deleted
  created_at INTEGER NOT NULL,
  UNIQUE (cleaned_at, id) -- the minute tick reads only rows not cleaned yet
);
CREATE INDEX idx_removal_drills_waiting ON removal_drills(planned_at) WHERE request_id IS NULL;

-- Everything already on the forum joins the queue once...
INSERT OR IGNORE INTO print_queue (image_key)
  SELECT DISTINCT hash FROM attachments WHERE hash IS NOT NULL AND hash <> '' AND source_kind <> 'gif' AND status <> 'rejected';
INSERT OR IGNORE INTO print_queue (image_key)
  SELECT DISTINCT hash FROM gifs WHERE status <> 'rejected';
INSERT OR IGNORE INTO print_queue (image_key)
  SELECT DISTINCT hash FROM community_emoji;
INSERT OR IGNORE INTO print_queue (image_key)
  SELECT DISTINCT hash FROM dm_images;
INSERT OR IGNORE INTO print_queue (image_key)
  SELECT 'avatar:' || id || ':' || avatar_version FROM users WHERE avatar_data IS NOT NULL AND avatar_version IS NOT NULL;

-- ...and every new picture as it arrives.
CREATE TRIGGER print_queue_attachment AFTER INSERT ON attachments
WHEN NEW.hash IS NOT NULL AND NEW.hash <> '' AND NEW.source_kind <> 'gif'
  AND NOT EXISTS (SELECT 1 FROM image_prints WHERE image_key = NEW.hash)
BEGIN
  INSERT OR IGNORE INTO print_queue (image_key) VALUES (NEW.hash);
END;
CREATE TRIGGER print_queue_gif AFTER INSERT ON gifs
WHEN NOT EXISTS (SELECT 1 FROM image_prints WHERE image_key = NEW.hash)
BEGIN
  INSERT OR IGNORE INTO print_queue (image_key) VALUES (NEW.hash);
END;
CREATE TRIGGER print_queue_emoji AFTER INSERT ON community_emoji
WHEN NOT EXISTS (SELECT 1 FROM image_prints WHERE image_key = NEW.hash)
BEGIN
  INSERT OR IGNORE INTO print_queue (image_key) VALUES (NEW.hash);
END;
CREATE TRIGGER print_queue_dm AFTER INSERT ON dm_images
WHEN NOT EXISTS (SELECT 1 FROM image_prints WHERE image_key = NEW.hash)
BEGIN
  INSERT OR IGNORE INTO print_queue (image_key) VALUES (NEW.hash);
END;
CREATE TRIGGER print_queue_avatar AFTER UPDATE OF avatar_version ON users
WHEN NEW.avatar_data IS NOT NULL AND NEW.avatar_version IS NOT NULL AND NEW.avatar_version IS NOT OLD.avatar_version
BEGIN
  INSERT OR IGNORE INTO print_queue (image_key) VALUES ('avatar:' || NEW.id || ':' || NEW.avatar_version);
END;
