-- 0166: old posts that don't fit in one database.
--
-- A free D1 database holds 500 MB. A forum with more old posts than that gets
-- extra databases, "shelves" (bindings PACKS_1 to PACKS_9, their tables are in
-- migrations-packs/), and they hold nothing but the packs. Everything else stays
-- here. packed_threads here still has a row for every pack, so all that asks for
-- first_id and last_id works as before, but its data is one byte: the number of
-- the shelf with the real bytes. No pack is ever that short.

-- Which ids are where, for reading a thread without asking here first:
-- [[first id, last id, shelf], ...], written when the import opens. Whole runs of
-- packs share a line, so it is a few lines for millions of posts.
ALTER TABLE packed_forums ADD COLUMN shelves_json TEXT NOT NULL DEFAULT '[]';

-- A pack that was rewritten here and still has to reach its shelf
-- (api/packed/clean.js). Empty data: the pack goes.
CREATE TABLE packed_shelf_moves (
  first_id INTEGER PRIMARY KEY,
  shelf INTEGER NOT NULL,
  version INTEGER NOT NULL,
  data BLOB NOT NULL
);
