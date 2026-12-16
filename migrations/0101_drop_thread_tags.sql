-- 0101: was "drop thread tags" (2026-12-15). Tags came back on 2026-12-16
-- (owner: "Bring tags back I have a use now"), so this migration is now a
-- deliberate no-op. It ran once on the beta database only, where it dropped
-- empty tables; 0106 rebuilds them there. It must never drop anything on
-- production, which still holds its tags. The file stays (instead of being
-- deleted) so the name in every d1_migrations ledger keeps matching a file.
SELECT 1;
