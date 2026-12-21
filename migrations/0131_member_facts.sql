-- 0131_member_facts.sql: where a member lives and their age group, for the
-- forum's law-based switches only (api/core/member-facts.ts). One row per
-- account, written at sign-up or the first time an existing member answers
-- the "quick check" prompt. Never shown publicly.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- country = ISO 3166-1 alpha-2 ('' = not answered yet; sign-up's
-- signup_consents.country also counts as answered).
-- region = U.S. state / DC code when country = 'US', otherwise ''.
-- age_bracket = '' (not answered), 'under' (below the minimum age: posting
-- is locked until a person checks), '13-15', '16-17' or '18+'. '9-12' is
-- reserved for the owner-switched kids-with-parent-consent plan
-- (/mnt/project-files/coppa/kids-9plus-plan.md); nothing writes it yet.
-- A birth date or an exact age is NEVER stored.
-- The row cascades away with the account (self-delete and the owner erase).
CREATE TABLE IF NOT EXISTS member_facts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  country TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  age_bracket TEXT NOT NULL DEFAULT '' CHECK (age_bracket IN ('', 'under', '9-12', '13-15', '16-17', '18+')),
  updated_at INTEGER NOT NULL
);
