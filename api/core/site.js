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

// The instance's public addresses come from config, so one codebase serves
// the owner's forum and anyone else's copy.
//   SITE_ORIGIN       the canonical origin. Unset: pages name the request's
//                     own origin and *.workers.dev isn't redirected.
//   ACCOUNTS_ORIGIN   Wempo Accounts, where sign-in links go.
//   RELAY_WORKER_NAME this worker's name on the Accounts redeem call.
//   SOURCE_URL        AGPL section 13: where network users get the source.

export const DEFAULT_SOURCE_REPO = "https://github.com/Wempo-s-Silly-Projects/wempos-forum";
const DEFAULT_RELAY_WORKER_NAME = "wempos-forum";
const WORKER_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const COMMIT_SHA = /^[0-9a-f]{7,40}$/i;

/** "https://host[:port]" from an http(s) URL, or "" when it isn't one. */
export function configuredOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : "";
  } catch {
    return "";
  }
}

/** SITE_ORIGIN, else the request's own origin. */
export function siteOrigin(env, request) {
  return configuredOrigin(env?.SITE_ORIGIN) || new URL(request.url).origin;
}

export function accountsOrigin(env) {
  return configuredOrigin(env?.ACCOUNTS_ORIGIN);
}

export function relayWorkerName(env) {
  const name = typeof env?.RELAY_WORKER_NAME === "string" ? env.RELAY_WORKER_NAME.trim() : "";
  return WORKER_NAME.test(name) ? name : DEFAULT_RELAY_WORKER_NAME;
}

/** A trimmed absolute https:// URL without credentials, or "". */
export function httpsUrlOrEmpty(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

/**
 * The footer's "Source code" link: SOURCE_URL when it's a valid https:// URL
 * (a self-hoster who changes the forum points it at their source), else this
 * repository at the running commit, else "".
 */
export function sourceUrl(env) {
  const configured = httpsUrlOrEmpty(env?.SOURCE_URL);
  if (configured) return configured;
  const commit = typeof env?.COMMIT_SHA === "string" ? env.COMMIT_SHA.trim() : "";
  return COMMIT_SHA.test(commit) ? `${DEFAULT_SOURCE_REPO}/tree/${commit}` : "";
}
