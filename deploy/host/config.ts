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

// Settings for a self-hosted forum. Two files in the data folder:
//   forum.env    settings the owner may edit (site address, port, switches)
//   secrets.env  random keys made once by the installer; never printed
// Process environment variables win over both, for containers and tests.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface HostConfig {
  readonly appDir: string;
  readonly dataDir: string;
  readonly port: number;
  readonly host: string;
  readonly trustProxy: "loopback" | "none" | "all";
  readonly vars: Readonly<Record<string, string>>;
}

export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const at = line.indexOf("=");
    if (at <= 0) continue;
    const key = line.slice(0, at).trim();
    let value = line.slice(at + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) {
      value = value.slice(1, -1);
    }
    if (/^[A-Z][A-Z0-9_]*$/.test(key)) out[key] = value;
  }
  return out;
}

function readEnv(path: string): Record<string, string> {
  return existsSync(path) ? parseEnvFile(readFileSync(path, "utf8")) : {};
}

// Settings the live site sets in wrangler.toml [vars] that also make sense
// on your own machine. Anything tied to wempos-forum.com stays out.
const DEFAULT_VARS: Readonly<Record<string, string>> = {
  CAPTCHA: "anubis",
  EMOJI_SET: "twemoji",
  ANALYTICS_ENABLED: "true",
  AUTOMOD_ENABLED: "false",
  SATURDAY_FOOLS: "on",
};

export function loadConfig(appDir: string, environment: NodeJS.ProcessEnv = process.env): HostConfig {
  const dataDir = resolve(environment.FORUM_DATA || join(appDir, "data"));
  const merged: Record<string, string> = {
    ...DEFAULT_VARS,
    ...readEnv(join(dataDir, "forum.env")),
    ...readEnv(join(dataDir, "secrets.env")),
  };
  for (const [key, value] of Object.entries(environment)) {
    if (/^[A-Z][A-Z0-9_]*$/.test(key) && value !== undefined && key in merged) merged[key] = value;
    if (key.startsWith("FORUM_VAR_") && value !== undefined) merged[key.slice("FORUM_VAR_".length)] = value;
  }
  const port = Number(environment.PORT || merged.PORT || 8787);
  const trust = (environment.TRUST_PROXY || merged.TRUST_PROXY || "loopback") as HostConfig["trustProxy"];
  return {
    appDir,
    dataDir,
    port,
    host: environment.LISTEN_HOST || merged.LISTEN_HOST || "127.0.0.1",
    trustProxy: ["loopback", "none", "all"].includes(trust) ? trust : "loopback",
    vars: merged,
  };
}
