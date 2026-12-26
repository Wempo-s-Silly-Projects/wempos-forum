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

// Ways Cloudflare itself can fail during a release.
export type Fault =
  // The upload is refused; no version is made.
  | "upload"
  // The version is made, but the answer never arrives.
  | "upload-answer-lost"
  // The deployment is refused; nothing changes.
  | "deploy"
  // The deployment happens, but the call times out.
  | "deploy-answer-lost"
  // Same two, only for deployments that go back to an older version.
  | "rollback"
  | "rollback-answer-lost"
  | "live"
  | "version"
  | "triggers"
  // errorRate() answers null: unknown.
  | "error-rate";

export class Faults {
  #left = new Map<Fault, number>();

  // The next `times` calls fail; Infinity for all of them.
  inject(fault: Fault, times = 1): void {
    this.#left.set(fault, times);
  }

  clear(): void {
    this.#left.clear();
  }

  take(fault: Fault): boolean {
    const left = this.#left.get(fault) ?? 0;
    if (left <= 0) return false;
    this.#left.set(fault, left - 1);
    return true;
  }

  check(fault: Fault, message: string): void {
    if (this.take(fault)) throw new Error(message);
  }
}

export function lostAnswer(what: string): Error {
  return new DOMException(`${what}: the request timed out`, "TimeoutError");
}
