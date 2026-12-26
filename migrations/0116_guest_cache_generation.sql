-- 0116_guest_cache_generation.sql: one counter that bumps whenever something
-- a guest can see is hidden, removed, edited, banned or unlisted. Guest
-- feed pages and thread reply trees are edge-cached for 60 s
-- (api/core/edge-cache.ts) with this number in the cache key, so a
-- moderation action takes them out of every colo at once instead of
-- waiting for the cache to expire. Triggers cover every code path,
-- including ones added later. New posts do not bump it (a new post may
-- show up to a minute late for guests).
CREATE TABLE IF NOT EXISTS guest_cache_gen (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  gen INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO guest_cache_gen (id, gen) VALUES (1, 0);

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_post_update
AFTER UPDATE OF visibility, staged_at, body, parent_id ON posts
WHEN OLD.visibility IS NOT NEW.visibility OR OLD.staged_at IS NOT NEW.staged_at
  OR OLD.body IS NOT NEW.body OR OLD.parent_id IS NOT NEW.parent_id
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_post_delete
AFTER DELETE ON posts
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_ban_insert
AFTER INSERT ON bans
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_ban_update
AFTER UPDATE ON bans
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_ban_delete
AFTER DELETE ON bans
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_unlist_insert
AFTER INSERT ON site_settings
WHEN NEW.key LIKE 'unlisted.%'
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_unlist_delete
AFTER DELETE ON site_settings
WHEN OLD.key LIKE 'unlisted.%'
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS guest_cache_gen_module_update
AFTER UPDATE ON instance_modules
WHEN OLD.enabled IS NOT NEW.enabled
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;
