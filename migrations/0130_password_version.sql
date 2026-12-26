-- 0130: password-hash version marker (2026-12-20). users.password_version
-- names the derivation that made password_hash (api/core/passwords.ts), so
-- the algorithm can be swapped later and each member upgraded at their next
-- sign-in. Every row that exists today was made by scheme 1 (HMAC-SHA-256
-- pepper + PBKDF2-SHA-256), and so are Wempo Accounts' placeholder inserts,
-- which don't name the column: the default covers both. No algorithm changes
-- here.
ALTER TABLE users ADD COLUMN password_version INTEGER NOT NULL DEFAULT 1 CHECK (password_version >= 1);
