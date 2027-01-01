-- 0590: copying an old forum leaves the ready-made pages alone.
--
-- The crawl (api/import/crawl.js) saves its permit in site_settings under
-- 'import.crawl', once for every few pages it copies. No guest sees that, but
-- 0310 takes every ready-made page away for a setting it doesn't know, so a
-- copy that runs for hours would keep taking them all away. These are 0310's
-- three triggers again, with 'import.' added to the settings they skip.

DROP TRIGGER IF EXISTS page_changes_other_setting_insert;
CREATE TRIGGER page_changes_other_setting_insert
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
  AND NEW.key NOT LIKE 'import.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, NEW.key, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

DROP TRIGGER IF EXISTS page_changes_other_setting_update;
CREATE TRIGGER page_changes_other_setting_update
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
  AND NEW.key NOT LIKE 'import.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, NEW.key, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;

DROP TRIGGER IF EXISTS page_changes_other_setting_delete;
CREATE TRIGGER page_changes_other_setting_delete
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
  AND OLD.key NOT LIKE 'import.%' ESCAPE '\'
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('all', NULL, NULL, OLD.key, 0, CAST(strftime('%s', 'now') AS INTEGER));
END;
