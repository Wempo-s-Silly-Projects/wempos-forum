-- 0170: sign-in epoch (2026-12-26). users.auth_epoch moves on every password
-- set, sign out everywhere, role change and ban (api/core/auth-epoch.ts).
-- Wempo Accounts, the blog and the chat keep the number they saw at sign-in
-- and end their own session when it no longer matches. Existing rows start
-- at 0, and so do rows Wempo Accounts inserts without naming the column.
ALTER TABLE users ADD COLUMN auth_epoch INTEGER NOT NULL DEFAULT 0;
