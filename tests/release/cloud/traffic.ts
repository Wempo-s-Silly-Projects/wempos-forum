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

// Every request the local cloud answered: who asked, which version answered,
// and whether it went wrong. The numbers behind errorRate() and the proof
// that no visitor saw a build.
import type { ErrorRate } from "../../../scripts/release/types.ts";
import type { RequestKind } from "./routing.ts";

export interface Hit {
  readonly at: number;
  readonly versionId: string;
  readonly kind: RequestKind | "cron";
  readonly method: string;
  readonly path: string;
  readonly status: number;
  // The Worker threw and nothing caught it (Cloudflare error 1101).
  readonly exception: boolean;
  // False for static assets served without starting the Worker.
  readonly worker: boolean;
  // Set by visitor(), so it can look up who answered.
  readonly visit: string | null;
}

export interface VersionTraffic {
  // Requests without an override header.
  readonly visitors: number;
  readonly overrides: number;
  // Requests whose override header was ignored.
  readonly ignored: number;
  readonly crons: number;
  readonly status5xx: number;
  readonly exceptions: number;
}

const failed = (hit: Hit): boolean => hit.exception || hit.status >= 500;

export class Traffic {
  #hits: Hit[] = [];

  add(hit: Hit): void {
    this.#hits.push(hit);
  }

  all(): readonly Hit[] {
    return [...this.#hits];
  }

  byVisit(visit: string): Hit | undefined {
    return this.#hits.findLast((hit) => hit.visit === visit);
  }

  of(versionId: string): VersionTraffic {
    const hits = this.#hits.filter((hit) => hit.versionId === versionId);
    const count = (test: (hit: Hit) => boolean): number => hits.filter(test).length;
    return {
      visitors: count((hit) => hit.kind === "visitor"),
      overrides: count((hit) => hit.kind === "override"),
      ignored: count((hit) => hit.kind === "ignored"),
      crons: count((hit) => hit.kind === "cron"),
      status5xx: count((hit) => hit.status >= 500),
      exceptions: count((hit) => hit.exception),
    };
  }

  rate(versionId: string, since: number, until: number, counts: "5xx" | "exceptions"): ErrorRate {
    const hits = this.#hits.filter((hit) => hit.versionId === versionId && hit.worker && hit.at >= since && hit.at <= until);
    const bad = counts === "5xx" ? failed : (hit: Hit) => hit.exception;
    return { requests: hits.length, errors: hits.filter(bad).length };
  }
}
