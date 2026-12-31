-- 0310_page_changes.sql: what changed, for the ready-made pages (api/ready/).
--
-- A guest's page can be a ready-made file, and a file doesn't check anything
-- when it's opened. So whatever hides, removes or changes something a guest can
-- see leaves a row here, and every file that mentions it is taken away
-- (docs/ready-pages.md). Triggers do it, so no code path can forget.
--
-- kind   post, user, picture, hash, tag: files that mention it must go.
--        all: every file must go. fresh: nothing to hide, a page is only behind.
-- ref    the post's or member's id; root: the post a reply sits under.
-- word   a board, a member's name, a picture's id or hash, a tag.
-- bumps  1 for the one row that goes with a bump of guest_cache_gen. If the
--        bumps don't add up to the generation, something changed that this log
--        doesn't know, and every file must go.
--
-- Each guest_cache_gen_X trigger has a page_changes_X twin with the same WHEN.
-- Adding one without the other fails tests/ready-changes.test.js.

CREATE TABLE IF NOT EXISTS page_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  ref INTEGER,
  root INTEGER,
  word TEXT,
  bumps INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS page_changes_post_delete
AFTER DELETE ON posts
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', OLD.id, COALESCE((SELECT parent_id FROM posts WHERE id = OLD.parent_id), OLD.parent_id, OLD.id), OLD.board, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_ban_insert
AFTER INSERT ON bans
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_ban_update
AFTER UPDATE ON bans
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_ban_delete
AFTER DELETE ON bans
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.user_id, NULL, (SELECT username_key FROM users WHERE id = OLD.user_id), 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_unlist_insert
AFTER INSERT ON site_settings
WHEN NEW.key LIKE 'unlisted.%'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES (CASE WHEN NEW.key LIKE 'unlisted.%' THEN 'post' WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN 'user' ELSE 'all' END, CASE WHEN NEW.key LIKE 'unlisted.%' THEN CAST(substr(NEW.key, 10) AS INTEGER) WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN CAST(substr(NEW.key, 14) AS INTEGER) END, NULL, CASE WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN (SELECT username_key FROM users WHERE id = CAST(substr(NEW.key, 14) AS INTEGER)) ELSE NEW.key END, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_unlist_delete
AFTER DELETE ON site_settings
WHEN OLD.key LIKE 'unlisted.%'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES (CASE WHEN OLD.key LIKE 'unlisted.%' THEN 'post' WHEN OLD.key LIKE 'hide\_profile.%' ESCAPE '\' THEN 'user' ELSE 'all' END, CASE WHEN OLD.key LIKE 'unlisted.%' THEN CAST(substr(OLD.key, 10) AS INTEGER) WHEN OLD.key LIKE 'hide\_profile.%' ESCAPE '\' THEN CAST(substr(OLD.key, 14) AS INTEGER) END, NULL, CASE WHEN OLD.key LIKE 'hide\_profile.%' ESCAPE '\' THEN (SELECT username_key FROM users WHERE id = CAST(substr(OLD.key, 14) AS INTEGER)) ELSE OLD.key END, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_module_update
AFTER UPDATE ON instance_modules
WHEN OLD.enabled IS NOT NEW.enabled
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, NEW.id, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_update
AFTER UPDATE OF visibility, staged_at, body, parent_id ON posts
WHEN OLD.visibility IS NOT NEW.visibility OR OLD.staged_at IS NOT NEW.staged_at
  OR OLD.body IS NOT NEW.body OR OLD.parent_id IS NOT NEW.parent_id
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.id, COALESCE((SELECT parent_id FROM posts WHERE id = NEW.parent_id), NEW.parent_id, NEW.id), NEW.board, 1, CAST(strftime('%s', 'now') AS INTEGER));
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  SELECT 'post', OLD.parent_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER) WHERE OLD.parent_id IS NOT NEW.parent_id;
END;

CREATE TRIGGER IF NOT EXISTS page_changes_setting_insert
AFTER INSERT ON site_settings
WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' OR NEW.key LIKE 'setting.%'
  OR NEW.key LIKE 'published\_page.%' ESCAPE '\' OR NEW.key LIKE 'published\_slug.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES (CASE WHEN NEW.key LIKE 'unlisted.%' THEN 'post' WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN 'user' ELSE 'all' END, CASE WHEN NEW.key LIKE 'unlisted.%' THEN CAST(substr(NEW.key, 10) AS INTEGER) WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN CAST(substr(NEW.key, 14) AS INTEGER) END, NULL, CASE WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN (SELECT username_key FROM users WHERE id = CAST(substr(NEW.key, 14) AS INTEGER)) ELSE NEW.key END, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_setting_update
AFTER UPDATE ON site_settings
WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' OR NEW.key LIKE 'setting.%' OR NEW.key LIKE 'unlisted.%'
  OR NEW.key LIKE 'published\_page.%' ESCAPE '\' OR NEW.key LIKE 'published\_slug.%' ESCAPE '\'
  OR OLD.key LIKE 'hide\_profile.%' ESCAPE '\' OR OLD.key LIKE 'setting.%' OR OLD.key LIKE 'unlisted.%'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES (CASE WHEN NEW.key LIKE 'unlisted.%' THEN 'post' WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN 'user' ELSE 'all' END, CASE WHEN NEW.key LIKE 'unlisted.%' THEN CAST(substr(NEW.key, 10) AS INTEGER) WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN CAST(substr(NEW.key, 14) AS INTEGER) END, NULL, CASE WHEN NEW.key LIKE 'hide\_profile.%' ESCAPE '\' THEN (SELECT username_key FROM users WHERE id = CAST(substr(NEW.key, 14) AS INTEGER)) ELSE NEW.key END, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_setting_delete
AFTER DELETE ON site_settings
WHEN OLD.key LIKE 'hide\_profile.%' ESCAPE '\' OR OLD.key LIKE 'setting.%'
  OR OLD.key LIKE 'published\_page.%' ESCAPE '\' OR OLD.key LIKE 'published\_slug.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES (CASE WHEN OLD.key LIKE 'unlisted.%' THEN 'post' WHEN OLD.key LIKE 'hide\_profile.%' ESCAPE '\' THEN 'user' ELSE 'all' END, CASE WHEN OLD.key LIKE 'unlisted.%' THEN CAST(substr(OLD.key, 10) AS INTEGER) WHEN OLD.key LIKE 'hide\_profile.%' ESCAPE '\' THEN CAST(substr(OLD.key, 14) AS INTEGER) END, NULL, CASE WHEN OLD.key LIKE 'hide\_profile.%' ESCAPE '\' THEN (SELECT username_key FROM users WHERE id = CAST(substr(OLD.key, 14) AS INTEGER)) ELSE OLD.key END, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_kid_insert
AFTER INSERT ON kid_accounts
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_kid_update
AFTER UPDATE ON kid_accounts
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_kid_delete
AFTER DELETE ON kid_accounts
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.user_id, NULL, (SELECT username_key FROM users WHERE id = OLD.user_id), 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_update
AFTER UPDATE OF username, role, avatar_version, avatar_mime, flair ON users
WHEN OLD.username IS NOT NEW.username OR OLD.role IS NOT NEW.role
  OR OLD.avatar_version IS NOT NEW.avatar_version OR OLD.avatar_mime IS NOT NEW.avatar_mime
  OR OLD.flair IS NOT NEW.flair
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.id, NULL, OLD.username_key, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_delete
AFTER DELETE ON users
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.id, NULL, OLD.username_key, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_revoke_insert
AFTER INSERT ON revoked_attachment_hashes
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('hash', NULL, NULL, NEW.hash, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_revoke_update
AFTER UPDATE ON revoked_attachment_hashes
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('hash', NULL, NULL, NEW.hash, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_revoke_delete
AFTER DELETE ON revoked_attachment_hashes
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('hash', NULL, NULL, OLD.hash, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_attachment_update
AFTER UPDATE OF status, post_id, hash ON attachments
WHEN OLD.status IS NOT NEW.status OR OLD.post_id IS NOT NEW.post_id OR OLD.hash IS NOT NEW.hash
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('picture', NEW.post_id, NULL, NEW.id, 1, CAST(strftime('%s', 'now') AS INTEGER));
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  SELECT 'picture', OLD.post_id, NULL, OLD.id, 0, CAST(strftime('%s', 'now') AS INTEGER) WHERE OLD.post_id IS NOT NEW.post_id;
END;

CREATE TRIGGER IF NOT EXISTS page_changes_attachment_delete
AFTER DELETE ON attachments
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('picture', OLD.post_id, NULL, OLD.id, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_move
AFTER UPDATE OF board, author_id ON posts
WHEN OLD.board IS NOT NEW.board OR OLD.author_id IS NOT NEW.author_id
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.id, COALESCE((SELECT parent_id FROM posts WHERE id = NEW.parent_id), NEW.parent_id, NEW.id), NEW.board, 1, CAST(strftime('%s', 'now') AS INTEGER));
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('fresh', NEW.id, NULL, OLD.board, 0, CAST(strftime('%s', 'now') AS INTEGER));
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  SELECT 'user', OLD.author_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER) WHERE OLD.author_id IS NOT NEW.author_id;
END;

CREATE TRIGGER IF NOT EXISTS page_changes_module_insert
AFTER INSERT ON instance_modules
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, NEW.id, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_module_delete
AFTER DELETE ON instance_modules
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, OLD.id, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_other_setting_insert
AFTER INSERT ON site_settings
WHEN NEW.key NOT LIKE 'hide\_profile.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'setting.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'unlisted.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'published\_page.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'published\_slug.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'translate\_off.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'translate\_usage.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'lookout.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'fediverse.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'experiment%' ESCAPE '\'
  AND NEW.key NOT LIKE 'invite\_code.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'composer\_nudge.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'ai.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'signup\_ip.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'member\_counts.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'demo\_seed%' ESCAPE '\'
  AND NEW.key NOT LIKE 'solved.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'featured\_link.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, NEW.key, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_setting_insert
AFTER INSERT ON site_settings
WHEN NEW.key LIKE 'solved.%' OR NEW.key LIKE 'featured\_link.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', CAST(substr(NEW.key, instr(NEW.key, '.') + 1) AS INTEGER), NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_other_setting_update
AFTER UPDATE ON site_settings
WHEN OLD.value IS NOT NEW.value AND NEW.key NOT LIKE 'hide\_profile.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'setting.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'unlisted.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'published\_page.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'published\_slug.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'translate\_off.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'translate\_usage.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'lookout.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'fediverse.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'experiment%' ESCAPE '\'
  AND NEW.key NOT LIKE 'invite\_code.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'composer\_nudge.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'ai.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'signup\_ip.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'member\_counts.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'demo\_seed%' ESCAPE '\'
  AND NEW.key NOT LIKE 'solved.%' ESCAPE '\'
  AND NEW.key NOT LIKE 'featured\_link.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, NEW.key, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_setting_update
AFTER UPDATE ON site_settings
WHEN NEW.key LIKE 'solved.%' OR NEW.key LIKE 'featured\_link.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', CAST(substr(NEW.key, instr(NEW.key, '.') + 1) AS INTEGER), NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_other_setting_delete
AFTER DELETE ON site_settings
WHEN OLD.key NOT LIKE 'hide\_profile.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'setting.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'unlisted.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'published\_page.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'published\_slug.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'translate\_off.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'translate\_usage.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'lookout.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'fediverse.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'experiment%' ESCAPE '\'
  AND OLD.key NOT LIKE 'invite\_code.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'composer\_nudge.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'ai.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'signup\_ip.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'member\_counts.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'demo\_seed%' ESCAPE '\'
  AND OLD.key NOT LIKE 'solved.%' ESCAPE '\'
  AND OLD.key NOT LIKE 'featured\_link.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, OLD.key, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_setting_delete
AFTER DELETE ON site_settings
WHEN OLD.key LIKE 'solved.%' OR OLD.key LIKE 'featured\_link.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', CAST(substr(OLD.key, instr(OLD.key, '.') + 1) AS INTEGER), NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_insert
AFTER INSERT ON posts
WHEN NEW.visibility = 'public' AND NEW.staged_at IS NULL
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('fresh', NEW.id, COALESCE((SELECT parent_id FROM posts WHERE id = NEW.parent_id), NEW.parent_id, NEW.id), NEW.board, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_marks
AFTER UPDATE OF pinned_at, suggestion_status ON posts
WHEN OLD.pinned_at IS NOT NEW.pinned_at OR OLD.suggestion_status IS NOT NEW.suggestion_status
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('fresh', NEW.id, COALESCE((SELECT parent_id FROM posts WHERE id = NEW.parent_id), NEW.parent_id, NEW.id), NEW.board, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_profile
AFTER UPDATE OF bio, social_youtube, social_x, social_reddit, social_github, social_discord, social_gitlab, social_instagram, social_tiktok, social_twitch, polytoria_username, avatar_status, profile_accent, banner_color, banner_text, approved_css, css_status, social_facebook, social_tumblr, social_indiegogo, social_shopify, social_buymeacoffee, social_substack, social_kickstarter, social_cameo, social_paypal, social_kofi, social_patreon, social_cashapp, social_venmo, social_linktree, social_beacons, social_soundcloud, social_spotify ON users
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.id, NULL, OLD.username_key, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_pronouns_insert
AFTER INSERT ON profile_pronouns
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_pronouns_update
AFTER UPDATE ON profile_pronouns
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_pronouns_delete
AFTER DELETE ON profile_pronouns
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.user_id, NULL, (SELECT username_key FROM users WHERE id = OLD.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_pins_insert
AFTER INSERT ON profile_pins
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_pins_update
AFTER UPDATE ON profile_pins
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_pins_delete
AFTER DELETE ON profile_pins
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.user_id, NULL, (SELECT username_key FROM users WHERE id = OLD.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_status_insert
AFTER INSERT ON user_status
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_status_update
AFTER UPDATE ON user_status
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_status_delete
AFTER DELETE ON user_status
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.user_id, NULL, (SELECT username_key FROM users WHERE id = OLD.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_header_styles_insert
AFTER INSERT ON profile_header_styles
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_header_styles_update
AFTER UPDATE ON profile_header_styles
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_profile_header_styles_delete
AFTER DELETE ON profile_header_styles
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.user_id, NULL, (SELECT username_key FROM users WHERE id = OLD.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_field_values_insert
AFTER INSERT ON user_field_values
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_field_values_update
AFTER UPDATE ON user_field_values
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', NEW.user_id, NULL, (SELECT username_key FROM users WHERE id = NEW.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_user_field_values_delete
AFTER DELETE ON user_field_values
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('user', OLD.user_id, NULL, (SELECT username_key FROM users WHERE id = OLD.user_id), 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_locks_insert
AFTER INSERT ON thread_locks
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_locks_update
AFTER UPDATE ON thread_locks
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_locks_delete
AFTER DELETE ON thread_locks
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', OLD.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_slowmode_insert
AFTER INSERT ON thread_slowmode
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_slowmode_update
AFTER UPDATE ON thread_slowmode
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_slowmode_delete
AFTER DELETE ON thread_slowmode
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', OLD.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_tags_insert
AFTER INSERT ON thread_tags
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_tags_update
AFTER UPDATE ON thread_tags
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_thread_tags_delete
AFTER DELETE ON thread_tags
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', OLD.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_polls_insert
AFTER INSERT ON polls
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_polls_update
AFTER UPDATE ON polls
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_polls_delete
AFTER DELETE ON polls
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', OLD.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_poll_deadlines_insert
AFTER INSERT ON poll_deadlines
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_poll_deadlines_update
AFTER UPDATE ON poll_deadlines
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_poll_deadlines_delete
AFTER DELETE ON poll_deadlines
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', OLD.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_policies_insert
AFTER INSERT ON post_policies
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_policies_update
AFTER UPDATE ON post_policies
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_post_policies_delete
AFTER DELETE ON post_policies
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', OLD.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_featured_posts_insert
AFTER INSERT ON featured_posts
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_featured_posts_update
AFTER UPDATE ON featured_posts
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_featured_posts_delete
AFTER DELETE ON featured_posts
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('post', OLD.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_ncii_insert
AFTER INSERT ON ncii_hashes
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('hash', NULL, NULL, NEW.hash, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_attachment_insert
AFTER INSERT ON attachments
WHEN NEW.status = 'approved'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('fresh', NEW.post_id, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_emoji_update
AFTER UPDATE OF name, status, version ON community_emoji
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('picture', NULL, NULL, NEW.id, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_emoji_delete
AFTER DELETE ON community_emoji
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('picture', NULL, NULL, OLD.id, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_gif_update
AFTER UPDATE OF status, hash ON gifs
WHEN OLD.status IS NOT NEW.status OR OLD.hash IS NOT NEW.hash
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('hash', NULL, NULL, OLD.hash, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_gif_delete
AFTER DELETE ON gifs
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('hash', NULL, NULL, OLD.hash, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_tag_update
AFTER UPDATE ON forum_tags
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('tag', NULL, NULL, OLD.slug, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS page_changes_tag_delete
AFTER DELETE ON forum_tags
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('tag', NULL, NULL, OLD.slug, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;
