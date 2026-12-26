-- 0160: import redirects (2026-12-26). Old forum links are worked out by
-- rule (api/import/redirects.ts) instead of one site_settings row per old
-- address, which a big forum could never afford on the free plan's daily
-- written rows. Posts are found through import_posts (0140); topics need
-- this map because an old forum's topic id is not its first post's id.
-- One row per imported topic, written with the topic start. WITHOUT ROWID:
-- the primary key is the table, so one written row per entry, no index.
CREATE TABLE import_topics (
  job_id INTEGER NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  source_topic_id TEXT NOT NULL,
  root_post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  PRIMARY KEY (job_id, source_topic_id)
) WITHOUT ROWID;
