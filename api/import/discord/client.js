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

// Asking Discord's API as the owner's own bot. The token is never logged and
// never part of an error.
// https://docs.discord.com/developers/topics/rate-limits (read 2026-12-26)
//
// 401 and 403 are never tried again: 10,000 refused requests in ten minutes
// ban the address, and all free Workers share a few.
import { SourceClient, secondsToMs } from "../source.js";

const CODES = { 401: "bad_token", 403: "missing_permission", 404: "not_found" };
const codeFor = (status) => CODES[status] ?? (status >= 500 ? "discord_down" : "invalid_request");
const resetMs = (response) => secondsToMs(response.headers.get("x-ratelimit-reset-after"));

async function waitFor(response) {
  const asked = (await response.json().catch(() => null))?.retry_after;
  if (typeof asked === "number" && asked >= 0) return secondsToMs(asked);
  return secondsToMs(response.headers.get("retry-after")) ?? resetMs(response) ?? 1000;
}

async function read(response, path, client) {
  if (!response.ok) throw client.error(codeFor(response.status), response.status, path);
  // "None left": the next request waits until the count starts over.
  client.waitFirst = response.headers.get("x-ratelimit-remaining") === "0" ? resetMs(response) ?? 0 : 0;
  try {
    return await response.json();
  } catch {
    throw client.error("discord_down", response.status, path);
  }
}

export const discordClient = (tick, token) => new SourceClient(tick, {
  name: "discord", base: "https://discord.com/api/v10", downCode: "discord_down", waitFor, read,
  headers: { Authorization: `Bot ${token}`, "User-Agent": `DiscordBot (${tick.forumUrl}, 1)` },
});

/** What Discord's no does to the job: wait a minute, wait for the owner, or stop. */
export function effectOfRefusal({ code }) {
  if (code === "rate_limited" || code === "discord_down") return { error: code };
  return { error: code, status: code === "invalid_request" ? "failed" : "paused" };
}
