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

// Where a self-hosted forum keeps its things and how it is set up. The data
// folder holds two settings files:
//   forum.env    what the owner may edit: site address, port, switches
//   secrets.env  random keys the installer makes once; never printed
// A process environment variable beats both, for containers and tests.
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { join, resolve } from "node:path";

const SETTING_NAME = /^[A-Z][A-Z0-9_]*$/;
const EXTRA_VAR_PREFIX = "FORUM_VAR_";
const DEFAULT_PORT = 8787;
const TRUST_WORDS = Object.freeze(["loopback", "none", "all"]);

// The live site's [vars] that also make sense on your own machine. Nothing
// tied to wempos-forum.com is here.
const DEFAULTS = Object.freeze({
  CAPTCHA: "anubis",
  EMOJI_SET: "twemoji",
  ANALYTICS_ENABLED: "true",
  AUTOMOD_ENABLED: "false",
  SATURDAY_FOOLS: "on",
});

function unquoted(value) {
  const quote = value[0];
  return value.length >= 2 && (quote === '"' || quote === "'") && value.endsWith(quote) ? value.slice(1, -1) : value;
}

/** KEY=VALUE lines into an object. Comments and odd lines are skipped. */
export function parseEnvFile(text) {
  const pairs = text.split("\n")
    .map((line) => line.trim())
    .filter((line) => !line.startsWith("#") && line.includes("="))
    .map((line) => [line.slice(0, line.indexOf("=")).trim(), unquoted(line.slice(line.indexOf("=") + 1).trim())]);
  return Object.fromEntries(pairs.filter(([key]) => SETTING_NAME.test(key)));
}

/** A file's text, or null if there is no such file. */
export function textIfThere(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** The settings in an env file; {} if there is no such file. */
export const readEnvFile = (path) => parseEnvFile(textIfThere(path) ?? "");

function isProxyEntry(entry) {
  const [address, prefix, ...rest] = entry.split("/");
  const family = isIP(address);
  if (!family || rest.length) return false;
  return prefix === undefined || (/^\d{1,3}$/.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128));
}

/**
 * Whose X-Forwarded-For to believe: "loopback" (a proxy on this machine),
 * "none", "all", or a comma list like 172.31.240.2 or 10.0.0.0/24. Anything
 * unreadable means loopback, never everybody.
 */
export function parseTrustProxy(raw) {
  const value = (raw || "loopback").trim();
  if (TRUST_WORDS.includes(value)) return value;
  const entries = value.split(",").map((part) => part.trim()).filter(Boolean);
  return entries.length && entries.every(isProxyEntry) ? Object.freeze(entries) : "loopback";
}

export function loadConfig(appDir, environment = process.env) {
  const dataDir = resolve(environment.FORUM_DATA || join(appDir, "data"));
  const saved = { ...DEFAULTS, ...readEnvFile(join(dataDir, "forum.env")), ...readEnvFile(join(dataDir, "secrets.env")) };
  // The environment is full of things that aren't ours, so it can only change
  // a setting that exists. FORUM_VAR_X=y adds a new one, X.
  const given = Object.entries(environment).filter(([, value]) => value !== undefined);
  const overrides = given.filter(([key]) => Object.hasOwn(saved, key));
  const extras = given.filter(([key]) => key.startsWith(EXTRA_VAR_PREFIX)).map(([key, value]) => [key.slice(EXTRA_VAR_PREFIX.length), value]);
  const vars = Object.freeze({ ...saved, ...Object.fromEntries(overrides), ...Object.fromEntries(extras) });
  return Object.freeze({
    appDir,
    dataDir,
    port: Number(environment.PORT || vars.PORT || DEFAULT_PORT),
    host: environment.LISTEN_HOST || vars.LISTEN_HOST || "127.0.0.1",
    trustProxy: parseTrustProxy(environment.TRUST_PROXY || vars.TRUST_PROXY),
    vars,
  });
}
