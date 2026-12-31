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

// A small Cloudflare API client: a time limit on every call, retries only for
// what a retry can fix, and errors that say what Cloudflare said.

export const VERSION_NOT_FOUND = 100146;
export const SECRET_CHANGED = 10220;

const API = "https://api.cloudflare.com/client/v4";
const TIMEOUT_MS = 20_000;
const ATTEMPTS = 4;
// A version can take some seconds to become readable after its upload
// (wrangler waits up to 12 s for the same reason).
const NOT_FOUND_ATTEMPTS = 6;
const BACKOFF_MS = 500;
const MAX_WAIT_MS = 30_000;

export class ApiError extends Error {
  // null: no answer at all, so nobody knows whether the call took effect.
  status;
  codes;
  retryAfterMs;

  constructor(message, status, codes = [], retryAfterMs = 0) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.codes = codes;
    this.retryAfterMs = retryAfterMs;
  }

  // 429, 5xx and network trouble may pass by themselves; a refusal won't.
  get retryable() {
    return this.status === null || this.status === 429 || this.status >= 500;
  }
}

export function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function list(value) {
  return Array.isArray(value) ? value : [];
}

export function backoff(attempt, error) {
  return Math.min(Math.max(BACKOFF_MS * 2 ** (attempt - 1), error.retryAfterMs), MAX_WAIT_MS);
}

function retryAfter(response) {
  const seconds = Number(response.headers.get("retry-after") ?? "0");
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

function describe(errors) {
  const parts = list(errors).filter(isRecord);
  const codes = parts.map((part) => part.code).filter((code) => typeof code === "number");
  const text = parts
    .map((part) => [part.code, part.message].filter((bit) => typeof bit === "string" || typeof bit === "number").join(": "))
    .join("; ");
  return { text: text.slice(0, 600), codes };
}

async function readBody(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    // An HTML error page, say. Its text doesn't belong in our logs.
    return undefined;
  }
}

function attemptsFor(error) {
  if (error.codes.includes(VERSION_NOT_FOUND)) return NOT_FOUND_ATTEMPTS;
  return error.retryable ? ATTEMPTS : 1;
}

export function createApi({ token, fetch, sleep, scrubber }) {
  const call = async (method, path, what, body) => {
    const secret = await token();
    if (!secret) throw new ApiError(`${what}: there is no API token`, 401);
    scrubber.add(secret);
    let response;
    let answer;
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${secret}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      answer = await readBody(response);
    } catch (error) {
      const why = error instanceof Error ? `${error.name}: ${error.message}` : "network error";
      throw new ApiError(scrubber.clean(`${what}: no answer from Cloudflare (${why})`), null);
    }
    if (response.ok && isRecord(answer)) return answer;
    const { text, codes } = describe(isRecord(answer) ? answer.errors : undefined);
    // "OK" with something that isn't JSON: the call may well have worked.
    const status = response.ok ? null : response.status;
    const detail = text || (response.ok ? "an answer that isn't JSON" : "no reason given");
    throw new ApiError(scrubber.clean(`${what}: HTTP ${response.status}, ${detail}`), status, codes, retryAfter(response));
  };

  const send = async (method, path, what, body) => {
    const answer = await call(method, path, what, body);
    if (isRecord(answer) && answer.success === true) return answer.result;
    const { text, codes } = describe(isRecord(answer) ? answer.errors : undefined);
    throw new ApiError(scrubber.clean(`${what}: Cloudflare said no: ${text || "no reason given"}`), 400, codes);
  };

  const retrying = async (run) => {
    for (let attempt = 1;; attempt += 1) {
      try {
        return await run();
      } catch (error) {
        if (!(error instanceof ApiError) || attempt >= attemptsFor(error)) throw error;
        await sleep(backoff(attempt, error));
      }
    }
  };

  return {
    send,
    repeat: (method, path, what, body) => retrying(() => send(method, path, what, body)),
    graphql: (query, variables) => retrying(() => call("POST", "/graphql", "read analytics", { query, variables })),
  };
}
