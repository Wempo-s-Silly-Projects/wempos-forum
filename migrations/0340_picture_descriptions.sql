-- 0340: what's in a picture, in words, for members who can't see it.
--
-- description is what a post's picture shows. description_is_draft is 1 while
-- only a computer wrote it and no person said it's right. Both only add
-- something: no row is rewritten, and they go when the picture's row goes.
ALTER TABLE attachments ADD COLUMN description TEXT CHECK (description IS NULL OR length(description) BETWEEN 1 AND 1000);
ALTER TABLE attachments ADD COLUMN description_is_draft INTEGER NOT NULL DEFAULT 0 CHECK (description_is_draft IN (0, 1));

-- How many new pictures get a description, and how often a computer's draft is
-- changed first. Totals for the whole forum and nothing about who: one row.
CREATE TABLE IF NOT EXISTS picture_description_totals (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pictures INTEGER NOT NULL DEFAULT 0,
  described INTEGER NOT NULL DEFAULT 0,
  drafts_kept INTEGER NOT NULL DEFAULT 0,
  drafts_changed INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO picture_description_totals (id) VALUES (1);

-- Guests read a kept copy of a page; a changed description has to reach it.
CREATE TRIGGER IF NOT EXISTS guest_cache_gen_attachment_description
AFTER UPDATE OF description, description_is_draft ON attachments
WHEN OLD.description IS NOT NEW.description OR OLD.description_is_draft IS NOT NEW.description_is_draft
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;
