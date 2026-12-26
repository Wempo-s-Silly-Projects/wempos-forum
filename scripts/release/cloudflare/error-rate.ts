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

// Server-side errors of one version, from Workers analytics (GraphQL). Needs
// the "Account Analytics: Read" permission, which the token Workers Builds
// makes by default does not have.
import type { ErrorRate } from "../types.ts";
import { isRecord, list, type Api } from "./api.ts";

export interface ErrorQuery {
  readonly accountId: string;
  readonly worker: string;
  readonly versionId: string;
  readonly since: Date;
  readonly now: Date;
}

export type Reading = { readonly rate: ErrorRate } | { readonly problem: string };

const LIMIT = 1000;
const FIRST_SERVER_ERROR = 500;
// The visitor went away; that says nothing about the version. Every status
// we don't know counts as an error.
const FINE = new Set(["success", "clientDisconnected", "responseStreamDisconnected"]);

const QUERY = `query ReleaseErrors($account: string!, $worker: string!, $version: string!, $since: Time!, $until: Time!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      workersInvocationsAdaptive(
        limit: ${LIMIT}
        filter: { scriptName: $worker, scriptVersion: $version, datetime_geq: $since, datetime_leq: $until }
      ) {
        sum { requests errors }
        dimensions { status httpResponseStatus }
      }
    }
  }
}`;

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

// `sum.errors` only has invocations that crashed. The forum catches its own
// exceptions and answers 5xx, which Cloudflare files under "success" with 0
// errors (seen live, 2026-12-26), so the HTTP status counts as well.
function addRow(total: ErrorRate, row: unknown): ErrorRate | null {
  if (!isRecord(row) || !isRecord(row.sum) || !isRecord(row.dimensions)) return null;
  const requests = count(row.sum.requests);
  const errors = count(row.sum.errors);
  const httpStatus = count(row.dimensions.httpResponseStatus);
  const { status } = row.dimensions;
  if (requests === null || errors === null || httpStatus === null || typeof status !== "string") return null;
  const allBad = !FINE.has(status) || httpStatus >= FIRST_SERVER_ERROR;
  return { requests: total.requests + requests, errors: total.errors + (allBad ? Math.max(requests, errors) : errors) };
}

export function parseErrorRate(answer: unknown): Reading {
  if (!isRecord(answer)) return { problem: "analytics gave an unexpected answer" };
  const refusals = list(answer.errors).filter(isRecord);
  if (refusals.length > 0) {
    const why = refusals.map(({ message }) => (typeof message === "string" ? message : "no reason")).join("; ");
    return { problem: `analytics refused: ${why.slice(0, 300)}` };
  }
  const viewer = isRecord(answer.data) ? answer.data.viewer : undefined;
  const [account] = list(isRecord(viewer) ? viewer.accounts : undefined);
  const rows = isRecord(account) ? account.workersInvocationsAdaptive : undefined;
  if (!Array.isArray(rows)) return { problem: "analytics shows nothing for this account" };
  if (rows.length >= LIMIT) return { problem: "analytics cut the answer short" };
  let rate: ErrorRate = { requests: 0, errors: 0 };
  for (const row of rows) {
    const next = addRow(rate, row);
    if (!next) return { problem: "analytics gave a row that doesn't add up" };
    rate = next;
  }
  return { rate };
}

export async function readErrorRate(api: Api, query: ErrorQuery): Promise<Reading> {
  try {
    return parseErrorRate(await api.graphql(QUERY, {
      account: query.accountId,
      worker: query.worker,
      version: query.versionId,
      since: query.since.toISOString(),
      until: query.now.toISOString(),
    }));
  } catch (error) {
    return { problem: error instanceof Error ? error.message : "analytics can't be read" };
  }
}
