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

// The smoke test's HTTP side: one client per run with a cookie jar, a time
// limit on every request and on the whole run, and one retry for a broken
// connection only (an error status is an answer, and answers are reported).
// It talks to one origin, never follows a redirect, and never lets a body, a
// cookie or a header value reach a message.

// Honest, and shaped like a visitor's on purpose: "Mozilla" is what makes
// Anubis challenge a client instead of waving it through, so the smoke takes
// the same way in as everyone else (scripts/release/anubis-pass.ts), and what
// keeps the forum from filing it under crawlers.
export const SMOKE_USER_AGENT = "Mozilla/5.0 (compatible; wempos-release-smoke/1)";

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const SAFE_CODE = /^[a-z][a-z0-9_]{0,39}$/;
const NETWORK_CODE = /^[A-Z][A-Z0-9_]{0,39}$/;
const MAINTENANCE_CODE = "maintenance_mode";
const ANUBIS_PREFIX = "/.within.website/";
const CHALLENGE_ERROR = "captcha required";

export interface Reply {
  // What a message may call this request; never holds a member's name.
  readonly label: string;
  readonly status: number;
  // Lower case, without parameters.
  readonly type: string;
  readonly location: string;
  readonly text: string;
}

export interface AskOptions {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly label?: string;
}

export interface Client {
  readonly origin: string;
  ask(path: string, options?: AskOptions): Promise<Reply>;
  requests(): number;
  // Labels of the replies that were a maintenance page or answer.
  maintenance(): readonly string[];
  msLeft(): number;
}

// A reason that is safe to print.
export class SmokeFailure extends Error {
  override readonly name = "SmokeFailure";
}

// Another build answered. Right after a release that's only the old one, still
// going at some Cloudflare location.
export class OtherBuild extends SmokeFailure {}

// There was nothing to look at and that is allowed, so this is no failure.
export class NotChecked extends Error {}

// Only our own messages are known to be safe to print.
export function failure(error: unknown): { readonly detail: string; readonly otherBuild?: boolean } {
  if (error instanceof OtherBuild) return { detail: error.message, otherBuild: true };
  if (error instanceof SmokeFailure) return { detail: error.message };
  return { detail: `could not be checked (${error instanceof Error ? error.name : "error"})` };
}

export interface ClientOptions {
  readonly origin: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly totalMs: number;
  readonly requestMs?: number;
}

export function jsonValue(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function record(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

// The forum's own error code ("maintenance_mode"), or "" for anything that
// doesn't look like one.
export function errorCode(reply: Reply): string {
  const code = record(jsonValue(reply.text))?.code;
  return typeof code === "string" && SAFE_CODE.test(code) ? code : "";
}

export function isMaintenance(reply: Reply): boolean {
  if (reply.type.includes("json")) return errorCode(reply) === MAINTENANCE_CODE;
  return reply.type === "text/html" &&
    (/<link\b[^>]*href="\/maintenance\.css"/i.test(reply.text) || (reply.status === 503 && /<title>\s*maintenance\b/i.test(reply.text)));
}

// Anubis wants a proof of work first: a page is redirected to its challenge,
// an API call gets a 401 that says so.
export function isChallenge(reply: Reply): boolean {
  if (reply.status === 307) return reply.location.startsWith(ANUBIS_PREFIX);
  return reply.status === 401 && record(jsonValue(reply.text))?.error === CHALLENGE_ERROR;
}

// "GET /api/posts: 503 maintenance_mode"
export function describe(reply: Reply): string {
  const reason = isMaintenance(reply) ? "maintenance" : isChallenge(reply) ? "Anubis challenge" : errorCode(reply);
  return `${reply.label}: ${reply.status}${reason ? " " + reason : ""}`;
}

function storeCookies(jar: Map<string, string>, headers: Headers): void {
  for (const line of headers.getSetCookie()) {
    const [pair = "", ...attributes] = line.split(";");
    const at = pair.indexOf("=");
    if (at < 1) continue;
    const name = pair.slice(0, at).trim();
    const value = pair.slice(at + 1).trim();
    const expired = attributes.some((part) => /^\s*max-age\s*=\s*(?:0|-\d+)\s*$/i.test(part));
    if (!value || expired) jar.delete(name);
    else jar.set(name, value);
  }
}

async function bodyText(response: Response, label: string): Promise<string> {
  if (!response.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new SmokeFailure(`${label}: the answer is over ${MAX_BODY_BYTES} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function networkReason(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = record(cause)?.code;
  return typeof code === "string" && NETWORK_CODE.test(code) ? code : "connection failed";
}

const timedOut = (error: unknown): boolean => error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");

export function createClient({ origin, headers, totalMs, requestMs = REQUEST_TIMEOUT_MS }: ClientOptions): Client {
  const base = new URL(origin).origin;
  const until = Date.now() + totalMs;
  const jar = new Map<string, string>();
  const maintenance: string[] = [];
  let sent = 0;
  const msLeft = () => Math.max(0, until - Date.now());

  async function once(path: string, options: AskOptions, label: string): Promise<Reply> {
    const url = new URL(path, base);
    if (url.origin !== base) throw new SmokeFailure(`${label}: not on the site being checked`);
    const sending = new Headers({ Accept: "*/*", ...options.headers });
    // The target's headers (the version override) go on every request.
    for (const [name, value] of Object.entries(headers)) sending.set(name, value);
    sending.set("User-Agent", SMOKE_USER_AGENT);
    if (jar.size) sending.set("Cookie", [...jar].map(([name, value]) => `${name}=${value}`).join("; "));
    sent += 1;
    const response = await fetch(url, {
      method: options.method ?? "GET", headers: sending, redirect: "manual",
      signal: AbortSignal.timeout(Math.min(requestMs, Math.max(1, msLeft()))),
      ...(options.body === undefined ? {} : { body: options.body }),
    });
    const text = await bodyText(response, label);
    storeCookies(jar, response.headers);
    const type = (response.headers.get("Content-Type") ?? "").split(";")[0] ?? "";
    return { label, status: response.status, type: type.trim().toLowerCase(), location: response.headers.get("Location") ?? "", text };
  }

  async function ask(path: string, options: AskOptions = {}): Promise<Reply> {
    // Some paths come out of the page itself, so they get no line breaks here.
    const label = (options.label ?? `${options.method ?? "GET"} ${path.split("?")[0]}`).replace(/[^\x20-\x7e]/g, "?");
    for (let attempt = 1; ; attempt += 1) {
      if (msLeft() === 0) throw new SmokeFailure(`${label}: not sent, the smoke test ran out of time`);
      try {
        const reply = await once(path, options, label);
        if (isMaintenance(reply)) maintenance.push(label);
        return reply;
      } catch (error) {
        if (error instanceof SmokeFailure) throw error;
        if (timedOut(error)) throw new SmokeFailure(`${label}: no answer in time`, { cause: error });
        if (attempt > 1) throw new SmokeFailure(`${label}: ${networkReason(error)}, twice`, { cause: error });
      }
    }
  }

  return { origin: base, ask, requests: () => sent, maintenance: () => [...maintenance], msLeft };
}
