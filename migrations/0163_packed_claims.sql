-- 0163: sign-in links for members of a packed old forum (0162).
--
-- The packed twin of import_members.claim_code_hash (0160): the owner makes a
-- link for one old member, and whoever opens it picks a password. Only the
-- hash of the code is kept, one per member, so a new link replaces the last.
-- A row goes when its link is used, or with the next link made after it ran out.
CREATE TABLE packed_claims (
  member_id INTEGER PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
