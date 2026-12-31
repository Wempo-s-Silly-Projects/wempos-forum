-- 0210_guest_cache_more_triggers.sql: more changes that alter what a guest
-- sees now bump guest_cache_gen (0116), so edge-cached guest pages (feeds,
-- reply trees, markdown, RSS, sitemap, member directory) drop at once:
--   - a member hiding or unhiding their profile (hide_profile.<id> rows),
--     any admin setting switch (setting.<key>), unlist re-saves, and
--     published pages (site_settings, including upserts, which fire UPDATE);
--   - kid-account rows (kid accounts leave the member directory and search);
--   - a rename, a role change, a new or removed avatar, a deleted account;
--   - attachment revocations, rejections and status changes;
--   - a post moved to another board or author;
--   - a module row added or removed (0116 only covered an UPDATE).
-- Private per-member rows (translate usage, experiments, signup IPs...) do
-- not bump it: they never change a guest page and are written often.

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_setting_insert
AFTER INSERT ON site_settings
WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' OR NEW.key LIKE 'setting.%'
  OR NEW.key LIKE 'published\_page.%' ESCAPE '\' OR NEW.key LIKE 'published\_slug.%' ESCAPE '\'
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_setting_update
AFTER UPDATE ON site_settings
WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' OR NEW.key LIKE 'setting.%' OR NEW.key LIKE 'unlisted.%'
  OR NEW.key LIKE 'published\_page.%' ESCAPE '\' OR NEW.key LIKE 'published\_slug.%' ESCAPE '\'
  OR OLD.key LIKE 'hide\_profile.%' ESCAPE '\' OR OLD.key LIKE 'setting.%' OR OLD.key LIKE 'unlisted.%'
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_setting_delete
AFTER DELETE ON site_settings
WHEN OLD.key LIKE 'hide\_profile.%' ESCAPE '\' OR OLD.key LIKE 'setting.%'
  OR OLD.key LIKE 'published\_page.%' ESCAPE '\' OR OLD.key LIKE 'published\_slug.%' ESCAPE '\'
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_kid_insert
AFTER INSERT ON kid_accounts
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_kid_update
AFTER UPDATE ON kid_accounts
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_kid_delete
AFTER DELETE ON kid_accounts
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_user_update
AFTER UPDATE OF username, role, avatar_version, avatar_mime, flair ON users
WHEN OLD.username IS NOT NEW.username OR OLD.role IS NOT NEW.role
  OR OLD.avatar_version IS NOT NEW.avatar_version OR OLD.avatar_mime IS NOT NEW.avatar_mime
  OR OLD.flair IS NOT NEW.flair
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_user_delete
AFTER DELETE ON users
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_revoke_insert
AFTER INSERT ON revoked_attachment_hashes
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_revoke_update
AFTER UPDATE ON revoked_attachment_hashes
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_revoke_delete
AFTER DELETE ON revoked_attachment_hashes
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_attachment_update
AFTER UPDATE OF status, post_id, hash ON attachments
WHEN OLD.status IS NOT NEW.status OR OLD.post_id IS NOT NEW.post_id OR OLD.hash IS NOT NEW.hash
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_attachment_delete
AFTER DELETE ON attachments
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_post_move
AFTER UPDATE OF board, author_id ON posts
WHEN OLD.board IS NOT NEW.board OR OLD.author_id IS NOT NEW.author_id
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_module_insert
AFTER INSERT ON instance_modules
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_module_delete
AFTER DELETE ON instance_modules
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;
