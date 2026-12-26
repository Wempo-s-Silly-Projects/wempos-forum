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

const failed = (hit) => hit.exception || hit.status >= 500;

export class Traffic {
  #hits = [];

  add(hit) {
    this.#hits.push(hit);
  }

  all() {
    return [...this.#hits];
  }

  byVisit(visit) {
    return this.#hits.findLast((hit) => hit.visit === visit);
  }

  of(versionId) {
    const hits = this.#hits.filter((hit) => hit.versionId === versionId);
    const count = (test) => hits.filter(test).length;
    return {
      visitors: count((hit) => hit.kind === "visitor"),
      overrides: count((hit) => hit.kind === "override"),
      ignored: count((hit) => hit.kind === "ignored"),
      crons: count((hit) => hit.kind === "cron"),
      status5xx: count((hit) => hit.status >= 500),
      exceptions: count((hit) => hit.exception),
    };
  }

  rate(versionId, since, until, counts) {
    const hits = this.#hits.filter((hit) => hit.versionId === versionId && hit.worker && hit.at >= since && hit.at <= until);
    const bad = counts === "5xx" ? failed : (hit) => hit.exception;
    return { requests: hits.length, errors: hits.filter(bad).length };
  }
}
