-- 0311: pictures on old posts that are still in packs, in the log of 0310.
--
-- packed_picture_removed (0165) raises guest_cache_gen for each picture that
-- goes, so each needs a row here too. The other changes of a packed forum are
-- written down by the code that makes them (api/packed/changes.js).
CREATE TRIGGER page_changes_packed_picture_delete
AFTER DELETE ON packed_pictures
WHEN OLD.id IS NOT NULL AND OLD.is_moved = 0
BEGIN
  INSERT INTO page_changes (kind, ref, root, word, bumps, at)
  VALUES ('picture', OLD.post_id, NULL, OLD.id, 1, CAST(strftime('%s', 'now') AS INTEGER));
END;
