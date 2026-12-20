-- 0129: TAKE IT DOWN Act requests and legal holds (2026-12-20).
--
-- ncii_requests: removal requests for intimate images shared without consent
-- (47 USC 223a). Anyone can file one, signed in or not, from /take-it-down.
-- It holds only what the statute asks for: where the image is, a good-faith
-- statement (good_faith = 1, plus optional details), a typed signature and a
-- way to reach the person. due_at = created_at + 48 hours, the removal
-- deadline. The owner decides; signature, contact and details are cleared one year
-- after the decision (personal_cleared_at), the rest stays as the record.
--
-- ncii_hashes: SHA-256 of image bytes removed under a request. Uploads with
-- one of these hashes are refused, and an admin can't approve them back
-- (revoked_attachment_hashes alone can be undone by an approval).
--
-- legal_holds: owner-only flag on a post or an account that has to be kept
-- (for example material reported to NCMEC, kept for a year under 18 USC
-- 2258A(h), or a law-enforcement preservation request). No reason column on
-- purpose. While a hold is on, the triggers below refuse to delete the held
-- post, the held account, the account that wrote a held post, their uploads
-- and their private archive rows, whatever route tries. A thread delete that
-- would cascade onto a held reply is refused too. Hidden is fine; deleted
-- isn't. The worker turns the trigger error into a 409 (legal_hold).
-- target_id has no foreign key: a hold must outlive what it points at.
-- A later migration that rebuilds posts, users, attachments or post_archive
-- has to create these triggers again.
CREATE TABLE ncii_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'removed', 'declined')),
  locations TEXT NOT NULL CHECK (length(locations) BETWEEN 1 AND 2000),
  details TEXT NOT NULL DEFAULT '' CHECK (length(details) <= 2000),
  acting_for TEXT NOT NULL CHECK (acting_for IN ('self', 'behalf')),
  good_faith INTEGER NOT NULL CHECK (good_faith = 1),
  signature TEXT CHECK (signature IS NULL OR length(signature) BETWEEN 1 AND 200),
  contact TEXT CHECK (contact IS NULL OR length(contact) BETWEEN 1 AND 320),
  created_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  removed_posts INTEGER NOT NULL DEFAULT 0,
  removed_copies INTEGER NOT NULL DEFAULT 0,
  personal_cleared_at INTEGER
);
CREATE INDEX idx_ncii_requests_status ON ncii_requests(status, due_at);
CREATE INDEX idx_ncii_requests_decided ON ncii_requests(decided_at) WHERE personal_cleared_at IS NULL;

CREATE TABLE ncii_hashes (
  hash TEXT PRIMARY KEY,
  request_id INTEGER REFERENCES ncii_requests(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE legal_holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('post', 'user')),
  target_id INTEGER NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (target_kind, target_id)
);

CREATE TRIGGER IF NOT EXISTS legal_hold_post_delete
BEFORE DELETE ON posts
WHEN EXISTS (SELECT 1 FROM legal_holds h WHERE
  (h.target_kind = 'post' AND h.target_id = OLD.id) OR (h.target_kind = 'user' AND h.target_id = OLD.author_id))
BEGIN
  SELECT RAISE(ABORT, 'legal_hold_active');
END;

CREATE TRIGGER IF NOT EXISTS legal_hold_user_delete
BEFORE DELETE ON users
WHEN EXISTS (SELECT 1 FROM legal_holds h WHERE
  (h.target_kind = 'user' AND h.target_id = OLD.id)
  OR (h.target_kind = 'post' AND h.target_id IN (SELECT p.id FROM posts p WHERE p.author_id = OLD.id)))
BEGIN
  SELECT RAISE(ABORT, 'legal_hold_active');
END;

CREATE TRIGGER IF NOT EXISTS legal_hold_attachment_delete
BEFORE DELETE ON attachments
WHEN EXISTS (SELECT 1 FROM legal_holds h WHERE
  (h.target_kind = 'post' AND h.target_id = OLD.post_id) OR (h.target_kind = 'user' AND h.target_id = OLD.created_by))
BEGIN
  SELECT RAISE(ABORT, 'legal_hold_active');
END;

CREATE TRIGGER IF NOT EXISTS legal_hold_archive_delete
BEFORE DELETE ON post_archive
WHEN EXISTS (SELECT 1 FROM legal_holds h WHERE
  (h.target_kind = 'user' AND h.target_id = OLD.author_id) OR (h.target_kind = 'post' AND h.target_id = OLD.original_post_id))
BEGIN
  SELECT RAISE(ABORT, 'legal_hold_active');
END;
