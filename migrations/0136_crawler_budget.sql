-- 0136_crawler_budget.sql: the daily crawler budget (api/core/crawler-budget.ts).
-- One row per UTC day: how many Worker requests and D1 rows read went to
-- crawlers and AI agents (no signed-in session, and a robot user agent or an
-- agent surface like /feed.xml, /sitemap.xml, /mcp or a markdown page), and
-- how many of their requests were turned away once they used up their share
-- (site setting crawler_share_percent). Signed-in members are never counted.
-- Each Worker isolate adds its tally in one upsert every few dozen crawler
-- requests, so the numbers are close, not exact. Rows older than 35 days are
-- pruned by the same code.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
CREATE TABLE IF NOT EXISTS crawler_budget (
  day TEXT PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0,
  rows_read INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0
);
