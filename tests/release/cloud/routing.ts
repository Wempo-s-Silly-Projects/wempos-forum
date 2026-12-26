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

// Which version answers a request, the way Cloudflare documents it
// (2026-12-26):
// https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/
// https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/version-affinity/
import { createHash } from "node:crypto";
import type { Share } from "../../../scripts/release/types.ts";

export const OVERRIDE_HEADER = "Cloudflare-Workers-Version-Overrides";
export const AFFINITY_HEADER = "Cloudflare-Workers-Version-Key";

// visitor: no override header. override: the header was honoured.
// ignored: a header that named another Worker, a version outside the
// deployment, or nothing readable; Cloudflare then routes it like a visitor.
export type RequestKind = "visitor" | "override" | "ignored";

export interface Pick {
  readonly versionId: string;
  readonly kind: RequestKind;
}

const MEMBER = /^\s*([a-z*][a-z0-9_.*-]*)\s*=\s*"([^"\\]*)"\s*$/;

// The header is a structured-field dictionary: worker="version id", ...
// One unreadable member makes the whole header invalid (RFC 9651, 4.2).
export function overrideFor(header: string | undefined, worker: string): string | null {
  if (header === undefined) return null;
  let found: string | null = null;
  for (const member of header.split(",")) {
    const match = MEMBER.exec(member);
    if (!match) return null;
    if (match[1] === worker) found = match[2] ?? null;
  }
  return found;
}

// 0 <= point < 100, always the same for the same key.
export function affinityPoint(key: string): number {
  return (createHash("sha256").update(key).digest().readUInt32BE(0) / 2 ** 32) * 100;
}

// `shares` newest version first: a key the new version already has stays with
// it while its percentage grows, as the affinity docs promise.
export function pickByPoint(shares: readonly Share[], point: number): string {
  let edge = 0;
  for (const share of shares) {
    edge += share.percentage;
    if (point < edge) return share.versionId;
  }
  const last = shares.filter((share) => share.percentage > 0).at(-1);
  if (!last) throw new Error("no version in this deployment gets any traffic");
  return last.versionId;
}

export function pickVersion(
  shares: readonly Share[], worker: string,
  headers: { readonly override: string | undefined; readonly key: string | undefined }, random: () => number,
): Pick {
  const wanted = overrideFor(headers.override, worker);
  if (wanted !== null && shares.some((share) => share.versionId === wanted)) return { versionId: wanted, kind: "override" };
  const point = headers.key ? affinityPoint(headers.key) : random() * 100;
  return { versionId: pickByPoint(shares, point), kind: headers.override === undefined ? "visitor" : "ignored" };
}

// Why Cloudflare would refuse this deployment, or null.
export function deploymentProblem(shares: readonly Share[], known: (versionId: string) => boolean): string | null {
  if (shares.length < 1 || shares.length > 2) return "a deployment holds one or two versions";
  if (new Set(shares.map((share) => share.versionId)).size !== shares.length) return "the same version is listed twice";
  if (shares.some(({ percentage }) => !Number.isFinite(percentage) || percentage < 0 || percentage > 100)) return "a percentage is outside 0 to 100";
  if (Math.abs(shares.reduce((sum, share) => sum + share.percentage, 0) - 100) > 0.001) return "the percentages don't add up to 100";
  const unknown = shares.find((share) => !known(share.versionId));
  return unknown ? `there is no version ${unknown.versionId}` : null;
}

function globMatches(glob: string, path: string): boolean {
  const pattern = glob.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${pattern}$`).test(path);
}

// False for paths Cloudflare serves from static assets without starting the
// Worker (assets.run_worker_first); those never show up in Worker metrics.
export function startsWorker(rules: boolean | readonly string[] | undefined, path: string): boolean {
  if (rules === undefined || typeof rules === "boolean") return true;
  if (rules.some((rule) => rule.startsWith("!") && globMatches(rule.slice(1), path))) return false;
  return rules.some((rule) => !rule.startsWith("!") && globMatches(rule, path));
}
