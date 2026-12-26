-- 0117_user_fields.sql: "about me" profile fields (Discourse-parity D7, the
-- "user-fields" module, off by default; api/user-fields.ts). The owner
-- defines up to 20 fields (short text, dropdown or checkbox); members fill
-- them in on their settings page. A value goes away with its field or with
-- the member's account. Fields marked private never leave through any route
-- but the member's own (CVE-2026-26265 was Discourse leaking them).
CREATE TABLE IF NOT EXISTS user_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'dropdown', 'checkbox')),
  options TEXT NOT NULL DEFAULT '[]',
  show_on_profile INTEGER NOT NULL DEFAULT 1 CHECK (show_on_profile IN (0, 1)),
  editable INTEGER NOT NULL DEFAULT 1 CHECK (editable IN (0, 1)),
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_field_values (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  field_id INTEGER NOT NULL REFERENCES user_fields(id) ON DELETE CASCADE,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, field_id)
);
CREATE INDEX IF NOT EXISTS idx_user_field_values_field ON user_field_values (field_id);
