-- Owner order 2026-12-18 ("remove the length limit for staff"): the lobby
-- (500), DM (1000) and group DM (1000) body CHECKs go, the same way 0125 did
-- it for posts: swap the column instead of rebuilding the table, since a
-- column's own CHECK does not block DROP COLUMN. Members keep their caps in
-- the app (api/chat.ts); admins and the owner get STAFF_BODY_MAX_CHARS
-- (api/core/roles.ts). No trigger, view or index names these body columns.
-- The default '-' only lets ADD COLUMN test the non-empty CHECK on existing
-- rows; every INSERT sets body, and the UPDATE overwrites it.

ALTER TABLE chat_messages ADD COLUMN body_new TEXT NOT NULL DEFAULT '-'
  CHECK (length(trim(body_new)) >= 1);
UPDATE chat_messages SET body_new = body;
ALTER TABLE chat_messages DROP COLUMN body;
ALTER TABLE chat_messages RENAME COLUMN body_new TO body;

ALTER TABLE dm_messages ADD COLUMN body_new TEXT NOT NULL DEFAULT '-'
  CHECK (length(trim(body_new)) >= 1);
UPDATE dm_messages SET body_new = body;
ALTER TABLE dm_messages DROP COLUMN body;
ALTER TABLE dm_messages RENAME COLUMN body_new TO body;

ALTER TABLE dm_group_messages ADD COLUMN body_new TEXT NOT NULL DEFAULT '-'
  CHECK (length(trim(body_new)) >= 1);
UPDATE dm_group_messages SET body_new = body;
ALTER TABLE dm_group_messages DROP COLUMN body;
ALTER TABLE dm_group_messages RENAME COLUMN body_new TO body;
