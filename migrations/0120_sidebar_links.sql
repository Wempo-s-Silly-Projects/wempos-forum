-- 0120_sidebar_links.sql: custom links in the Browse / More menus
-- (Discourse-parity G4, the "custom-sidebar-sections" module, off by default;
-- api/sidebar-links.ts). user_id NULL = a community link the admins keep for
-- everyone; otherwise the member's own private link. Personal rows go with
-- the account.
CREATE TABLE IF NOT EXISTS sidebar_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  href TEXT NOT NULL,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sidebar_links_owner ON sidebar_links (user_id, position);
