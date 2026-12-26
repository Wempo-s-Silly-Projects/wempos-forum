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

// Ordinary people: requests with no override, over the same front door, and a
// record of what they saw and which version showed it to them.
import { randomUUID } from "node:crypto";
import { call } from "./http.ts";
import { AFFINITY_HEADER } from "./routing.ts";
import type { Traffic } from "./traffic.ts";

export const VISIT_HEADER = "x-rehearsal-visit";
const EXCERPT = 300;

export interface Sighting {
  readonly at: number;
  readonly path: string;
  // 0: no answer at all.
  readonly status: number;
  readonly versionId: string | null;
  readonly excerpt: string;
}

export interface VisitorReport {
  readonly sightings: readonly Sighting[];
  readonly byVersion: Readonly<Record<string, number>>;
  // Answers of 500 and up, and requests that got none.
  readonly broken: readonly Sighting[];
}

export interface VisitOptions {
  // Cloudflare-Workers-Version-Key: this visitor keeps one version.
  readonly key?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface CrowdOptions extends VisitOptions {
  readonly paths: readonly string[];
  readonly everyMs?: number;
}

export interface Crowd {
  stop(): Promise<VisitorReport>;
}

const BROWSER = Object.freeze({
  "user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0", "accept-language": "en-CA,en;q=0.8",
});

export function reportOf(sightings: readonly Sighting[]): VisitorReport {
  const byVersion: Record<string, number> = {};
  for (const { versionId } of sightings) if (versionId) byVersion[versionId] = (byVersion[versionId] ?? 0) + 1;
  return { sightings, byVersion, broken: sightings.filter(({ status }) => status === 0 || status >= 500) };
}

export async function visit(port: number, traffic: Traffic, path: string, { key, headers }: VisitOptions = {}): Promise<Sighting> {
  const id = randomUUID();
  const at = Date.now();
  const accept = path.startsWith("/api/") ? "application/json" : "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8";
  try {
    const answer = await call(port, path, {
      headers: { host: `localhost:${port}`, accept, ...BROWSER, ...(key ? { [AFFINITY_HEADER]: key } : {}), ...headers, [VISIT_HEADER]: id },
    });
    return { at, path, status: answer.status, versionId: traffic.byVisit(id)?.versionId ?? null, excerpt: answer.text.slice(0, EXCERPT) };
  } catch (error) {
    return { at, path, status: 0, versionId: traffic.byVisit(id)?.versionId ?? null, excerpt: error instanceof Error ? error.message : "no answer" };
  }
}

// Keeps visiting until stopped, one request at a time, or until `over` says
// that the cloud is gone.
export function startCrowd(port: number, traffic: Traffic, options: CrowdOptions, over: () => boolean): Crowd {
  const { paths, everyMs = 50, ...visitOptions } = options;
  const sightings: Sighting[] = [];
  let going = true;
  const loop = (async () => {
    for (let turn = 0; going && !over(); turn += 1) {
      sightings.push(await visit(port, traffic, paths[turn % paths.length] ?? "/", visitOptions));
      await new Promise((wake) => setTimeout(wake, everyMs));
    }
  })();
  return {
    stop: async () => {
      going = false;
      await loop;
      return reportOf(sightings);
    },
  };
}
