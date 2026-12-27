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

// A fake Discord REST API (v10) for the importer tests. It serves the
// made-up "Pancake Club" fixture (no real community data) and pages the
// way Discord does: messages?after= returns the `limit` oldest messages
// after the id, newest first; archived threads come in pages of
// `archivedPageSize` with has_more.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export function loadFixture() {
  const here = dirname(fileURLToPath(import.meta.url));
  return JSON.parse(readFileSync(join(here, "pancake-club.json"), "utf8"));
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

function byId(a, b) {
  const x = BigInt(a.id);
  const y = BigInt(b.id);
  return x < y ? -1 : x > y ? 1 : 0;
}

function route(fx, fake, path, q) {
  const g = fx.guild.id;
  if (path === `/guilds/${g}`) return json(200, fx.guild);
  if (path === `/guilds/${g}/roles`) return json(200, fx.roles);
  if (path === `/guilds/${g}/channels`) return json(200, fx.channels);
  if (path === `/guilds/${g}/threads/active`) return json(200, { threads: fx.activeThreads, members: [] });
  const archived = /^\/channels\/(\d+)\/threads\/archived\/public$/.exec(path);
  if (archived) {
    const before = q.get("before");
    const all = (fx.archived[archived[1] ?? ""] ?? [])
      .filter((t) => !before || (t.thread_metadata?.archive_timestamp ?? "") < before)
      .sort((a, b) => ((b.thread_metadata?.archive_timestamp ?? "") < (a.thread_metadata?.archive_timestamp ?? "") ? -1 : 1));
    const page = all.slice(0, fake.archivedPageSize);
    return json(200, { threads: page, members: [], has_more: all.length > page.length });
  }
  const messages = /^\/channels\/(\d+)\/messages$/.exec(path);
  if (messages) {
    const list = fx.messages[messages[1] ?? ""];
    if (!list) return json(404, { message: "Unknown Channel", code: 10003 });
    const after = BigInt(q.get("after") ?? "0");
    const limit = Number(q.get("limit") ?? "50");
    const page = [...list].sort(byId).filter((m) => BigInt(m.id) > after).slice(0, limit);
    return json(200, page.reverse());
  }
  return json(404, { message: "Unknown", code: 0 });
}

export function fakeDiscord(fx) {
  const fake = {
    calls: [],
    lastHeaders: {},
    queue: [],
    archivedPageSize: 2,
    fetchImpl: async (url, init) => {
      const u = new URL(url);
      const path = u.pathname.replace(/^\/api\/v10/, "");
      fake.calls.push(path + u.search);
      fake.lastHeaders = { ...init.headers };
      const canned = fake.queue.shift();
      if (canned) return json(canned.status, canned.body ?? {}, canned.headers ?? {});
      return route(fx, fake, path, u.searchParams);
    },
  };
  return fake;
}
