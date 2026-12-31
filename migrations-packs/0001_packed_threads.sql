-- 0001_packed_threads.sql: a "shelf", an extra database for old posts
-- (bindings PACKS_1 to PACKS_9). A free D1 database holds 500 MB, and the packs
-- of a very big old forum need more than one. `pnpm import:shelves` makes the
-- database and applies this file to it. It is NOT for the main database:
-- packed_threads is there already (migration 0162), and on a forum with shelves
-- it keeps the first and last id of every pack, with the shelf's number for data.
--
-- The packs, as in 0162. version is packed_clean.version of the main database
-- when these bytes were made: an older rewrite that arrives late changes nothing.
CREATE TABLE IF NOT EXISTS packed_threads (
  first_id INTEGER PRIMARY KEY,
  last_id INTEGER NOT NULL,
  data BLOB NOT NULL,
  version INTEGER NOT NULL DEFAULT 0
);

-- Imports that are complete or taken out again, by their first post id. No row
-- of theirs can come in any more, however late an upload arrives.
CREATE TABLE IF NOT EXISTS packed_closed (
  first_post INTEGER PRIMARY KEY
);
