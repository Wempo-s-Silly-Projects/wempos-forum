-- 0141: community import runner (2026-12-26). What the every-minute job
-- runner (api/import/jobs.ts) needs on top of 0140:
--   runner_json       where the reader is, the scan plan, a batch waiting
--                     for tomorrow's budget, link counts. Never message text
--                     beyond one batch waiting to be written.
--   bot_token_sealed  the owner's Discord bot token, AES-GCM sealed
--                     (api/import/jobs-store.ts). Wiped when the job ends.
--   lease_until       unix seconds one tick holds the job, so two cron
--                     ticks never run the same job at once.
ALTER TABLE import_jobs ADD COLUMN runner_json TEXT;
ALTER TABLE import_jobs ADD COLUMN bot_token_sealed TEXT;
ALTER TABLE import_jobs ADD COLUMN lease_until INTEGER NOT NULL DEFAULT 0;
