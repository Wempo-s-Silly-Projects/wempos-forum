-- 0124: quota hold for the Turso usage guard (api/core/turso-usage.ts).
--
-- Turso's free plan blocks a database for the rest of the month once a quota
-- runs out. The guard sets quota_hold = 1 near the cap, which shows the
-- maintenance page (upkeep scene) instead of letting the database get
-- blocked, and clears it once usage is back down. Kept apart from `active`
-- so the health monitor's streaks never clear it by accident.
ALTER TABLE automatic_maintenance_state ADD COLUMN quota_hold INTEGER NOT NULL DEFAULT 0 CHECK (quota_hold IN (0, 1));
