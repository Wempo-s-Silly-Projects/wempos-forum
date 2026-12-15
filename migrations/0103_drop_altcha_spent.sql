-- SPDX-License-Identifier: AGPL-3.0-or-later
-- SPDX-FileCopyrightText: 2026 ItsWempo
--
-- ALTCHA is gone (owner order, 2026-12-15): Anubis, built into the worker,
-- is the only CAPTCHA and keeps no per-solution state. altcha_spent (0081)
-- only held hashes of redeemed ALTCHA solutions that expired after ten
-- minutes, so nothing of value is dropped.
DROP INDEX IF EXISTS idx_altcha_spent_expiry;
DROP TABLE IF EXISTS altcha_spent;
