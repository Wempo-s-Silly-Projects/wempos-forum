// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Session hardening (security audit 2026-12-17): only the __Host- cookie
// signs anyone in, and maintenance mode lets only the owner's existing
// session through, matching maintenance sign-in.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { setMaintenanceCache } from "../api/core/maintenance-state.ts";

after(() => setMaintenanceCache(false));

test("a bare wempo_session cookie (no __Host- prefix) is not a session", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "legacy" });
  const real = forgeSession(env.__sqlite, id);
  const token = real.cookie.split("=")[1];
  const reply = await call(env, "/api/session", { headers: { Cookie: "wempo_session=" + token } });
  const body = await reply.json();
  assert.equal(body.user, null);
  const ok = await (await call(env, "/api/session", { headers: { Cookie: real.cookie } })).json();
  assert.equal(ok.user.username, "legacy");
});

test("maintenance: an admin's existing session gets 503 on the API; the owner's goes through", async () => {
  const env = makeEnv();
  const owner = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "boss", role: "admin" }));
  const admin = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "helper", role: "moderator" }));
  env.__sqlite.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('maintenance_mode', '1', 1)").run();
  await setMaintenanceCache(true);
  const asAdmin = await call(env, "/api/notifications", { session: admin });
  assert.equal(asAdmin.status, 503);
  assert.equal((await asAdmin.json()).code, "maintenance_mode");
  const asOwner = await call(env, "/api/notifications", { session: owner });
  assert.notEqual(asOwner.status, 503);
  await setMaintenanceCache(false);
});
