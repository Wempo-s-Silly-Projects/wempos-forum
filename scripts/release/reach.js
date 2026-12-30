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

// Can this machine reach the site at all? Build machines are all over the world,
// and the zone's firewall turns some countries away. The smoke test then fails
// everywhere, for the live version too, and that looks like a broken build. So
// this is asked first, before anything is uploaded.
import { isFirewall, SMOKE_USER_AGENT } from "./smoke/http.js";

const TIMEOUT_MS = 10_000;
// Never on the firewall's list of open pages: those are for people.
const PROBE = "/api/version";
// Cloudflare answers this itself, before any firewall rule of the zone.
const TRACE = "/cdn-cgi/trace";
const COUNTRY = /^loc=([A-Z]{2})$/m;

async function look(origin, path) {
  try {
    const response = await fetch(new URL(path, origin), {
      headers: { "User-Agent": SMOKE_USER_AGENT }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const type = (response.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
    return { status: response.status, type, text: await response.text() };
  } catch {
    return null; // a site that doesn't answer is the train's to judge
  }
}

async function whereAmI(origin) {
  const reply = await look(origin, TRACE);
  const code = reply?.status === 200 ? COUNTRY.exec(reply.text)?.[1] : undefined;
  return code ? new Intl.DisplayNames(["en"], { type: "region" }).of(code) : "an unknown place";
}

// Throws only when Cloudflare's firewall is what answered.
export async function requireWayIn(origin) {
  const reply = await look(origin, PROBE);
  if (!reply || !isFirewall(reply)) return;
  throw new Error(`Cloudflare's firewall turned this build machine away from ${origin}. The machine is in ${await whereAmI(origin)}. `
    + "If the zone blocks that country, nothing is broken, here or on the site: run this build again, it usually gets another machine. "
    + "If it keeps happening, look at the zone's firewall events");
}
