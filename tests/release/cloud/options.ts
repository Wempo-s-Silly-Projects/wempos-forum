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

// The shapes and small helpers of the local cloud (../local-cloud.ts).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { Share } from "../../../scripts/release/types.ts";
import type { Source } from "./builds.ts";
import type { StackVersion } from "./stack.ts";

export interface LocalCloudOptions {
  // What is live at the start, and "the checkout" until setSource().
  readonly source: Source;
  // A second app, as a directory: always up under its own Worker name, so the
  // source's service binding finds it, on the same databases. Accounts needs
  // the forum: its migrations go first, and it holds the key the forum accepts.
  readonly beside?: string;
  readonly worker?: string;
  // Added to random PASSWORD_PEPPER, SETUP_SECRET and RELAY_KEYS_ACCOUNTS; with
  // `beside`, to RELAY_KEY only.
  readonly secrets?: Readonly<Record<string, string>>;
  readonly dashboardVars?: Readonly<Record<string, string>>;
  // COMMIT_SHA of the first version; git's short SHA of the source otherwise.
  readonly commit?: string;
  readonly captcha?: boolean;
  readonly raiseRateLimits?: boolean;
  // How long the old deployment still answers some requests after a deploy.
  readonly propagationMs?: number;
  // How far behind errorRate() is.
  readonly metricsDelayMs?: number;
  // Cloudflare's own error count only knows uncaught exceptions; "5xx" also
  // counts the 500s a Worker answered itself.
  readonly errorsAre?: "5xx" | "exceptions";
  readonly random?: () => number;
}

export interface Version extends StackVersion {
  readonly order: number;
  readonly createdOn: string;
  readonly message: string;
}

export interface Deployment {
  readonly at: number;
  readonly shares: readonly Share[];
  readonly message: string;
}

export interface SettingsChange {
  // null takes the setting away.
  readonly vars?: Readonly<Record<string, string | null>>;
  readonly secrets?: Readonly<Record<string, string | null>>;
}

export interface Triggers { readonly crons: readonly string[]; readonly routes: readonly string[] }

export type Text = Readonly<Record<string, string>>;

export const STAMP = "COMMIT_SHA";
export const randomSecret = (): string => randomBytes(32).toString("hex");

export function changed(before: Text, change: Readonly<Record<string, string | null>> = {}): Text {
  const merged = Object.entries({ ...before, ...change });
  return Object.fromEntries(merged.filter((entry): entry is [string, string] => entry[1] !== null));
}

export const without = (values: Text, names: Text): Text => Object.fromEntries(Object.entries(values).filter(([name]) => !(name in names)));

export function stampOf(source: Source): string {
  if (typeof source !== "string") return "baseline";
  try {
    return execFileSync("git", ["-C", source, "rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "baseline";
  }
}
