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

// Anubis, the real one (owner order, Dec 16): "remove all the custom pizazz
// and make it stock Anubis". The forum no longer reimplements any of it.
// Upstream's own program (TecharoHQ/anubis, MIT, (c) 2025 Xe Iaso; the image
// and version are pinned in anubis/Dockerfile) runs unmodified in a
// Cloudflare Container, in the subrequest-authentication mode its docs
// describe (TARGET=" "), and this Worker plays the part nginx plays in
// upstream's recipe
// (https://anubis.techaro.lol/docs/admin/configuration/subrequest-auth):
//
//   location /.within.website/ { proxy_pass anubis; }        -> anubisProxy
//   location / { auth_request .../api/check;                 -> anubisCheck
//                error_page 401 = 307 /.within.website/?redir=...; }
//
// Every decision (who passes, who is denied, who gets a challenge, what the
// challenge page looks like, the pass cookie) is Anubis's. Nothing here reads
// a policy, a User-Agent or a cookie. The policy is upstream's default
// (anubis/botPolicies.yaml).
//
// The one forum choice: if the container cannot be reached, the request is
// served (fail open) and a warning is logged, so a sleeping or broken
// container never takes the forum down.
import { agentFromRequest } from "./agent-auth.mjs";
import { readSession } from "./auth.mjs";
import { captchaConfigured } from "./captcha.mjs";

export const ANUBIS_RESERVED_PREFIX = "/.within.website/";
export const ANUBIS_CHECK_PATH = "/.within.website/x/cmd/anubis/api/check";
// What an /api caller gets instead of a redirect to an HTML challenge.
// public/js/api.js reloads the page on it, and the page gate takes over.
export const ANUBIS_API_CHALLENGE_ERROR = "captcha required";
// Token-authenticated machine endpoints: `auth_request off`, in nginx terms.
// The same goes for any /api caller with a session or an agent token (see
// signedIn): they have already proved who they are. The agent and discovery
// surfaces (/mcp, feeds, robots.txt, llms.txt, /.well-known/) are answered
// before worker.mjs reaches the check, so they are never asked either.
const UNCHECKED_PREFIXES = Object.freeze(["/api/automod/", "/api/relay/"]);

const ANUBIS_PORT = 8923;
const CONTAINER_NAME = "anubis";
const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
const START_ATTEMPTS = 40;
const START_RETRY_MS = 250;
const ASK_TIMEOUT_MS = 12_000;
// Set here from what Cloudflare tells the Worker; a visitor's own copies are
// dropped first, so nobody can hand Anubis a made-up address.
const FORWARDED_HEADERS = Object.freeze([
  "X-Real-IP", "X-Forwarded-For", "X-Forwarded-Proto", "X-Forwarded-Host", "X-Forwarded-Uri", "X-Original-Uri",
]);
const KEY_INFO = "wempos-forum anubis ed25519 seed v1";
const SEED_BITS = 256;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A stable signing seed for Anubis (its ED25519_PRIVATE_KEY_HEX), derived
// from the forum's own secret, so passes survive a container restart. With no
// secret, Anubis makes a random key on each start, as upstream does.
async function signingSeedHex(env) {
  const secret = String((env && (env.ANUBIS_SECRET || env.PASSWORD_PEPPER)) || "");
  if (!secret) return "";
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: encoder.encode(KEY_INFO) }, material, SEED_BITS,
  );
  return [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function siteHost(env) {
  try {
    return new URL(String(env.SITE_ORIGIN)).host;
  } catch {
    return "";
  }
}

// The Durable Object that owns the one Anubis container. It starts the
// container when a request needs it, retries while the port comes up, and
// lets Cloudflare put it to sleep after INACTIVITY_TIMEOUT_MS without work.
// One instance for the whole forum, so Anubis's in-memory challenge store is
// shared by every visitor, exactly as on a single server.
export class AnubisContainer {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    const container = ctx.container;
    if (container && container.running) {
      ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
    }
  }

  async start() {
    const container = this.ctx.container;
    if (container.running) return;
    const env = {};
    const seed = await signingSeedHex(this.env);
    if (seed) env.ED25519_PRIVATE_KEY_HEX = seed;
    const host = siteHost(this.env);
    if (host) env.REDIRECT_DOMAINS = host;
    container.start({ enableInternet: false, env });
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
  }

  async fetch(request) {
    this.starting ??= this.start().finally(() => {
      this.starting = undefined;
    });
    await this.starting;
    const body = request.body ? await request.arrayBuffer() : undefined;
    let failure;
    for (let attempt = 0; attempt < START_ATTEMPTS; attempt += 1) {
      try {
        return await this.ctx.container.getTcpPort(ANUBIS_PORT).fetch(new Request(request, { body }));
      } catch (error) {
        // The port is not listening yet (a cold start takes a second or two).
        failure = error;
        await sleep(START_RETRY_MS);
      }
    }
    throw failure;
  }
}

// ask(request, env, path[, withBody]) -> Anubis's own Response for `path`,
// or null when it could not be reached. The request's headers go along as
// they are, plus the forwarding headers nginx would set.
async function ask(request, env, path, withBody = false) {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  for (const name of FORWARDED_HEADERS) headers.delete(name);
  const clientIp = request.headers.get("CF-Connecting-IP");
  if (clientIp) {
    headers.set("X-Real-IP", clientIp);
    headers.set("X-Forwarded-For", clientIp);
  }
  headers.set("X-Forwarded-Proto", url.protocol.replace(":", ""));
  headers.set("X-Forwarded-Host", url.host);
  headers.set("X-Forwarded-Uri", url.pathname + url.search);
  headers.set("X-Original-Uri", url.pathname + url.search);
  const init = { method: request.method, headers, redirect: "manual", signal: AbortSignal.timeout(ASK_TIMEOUT_MS) };
  if (withBody && request.body) {
    init.body = await request.arrayBuffer();
  } else if (!withBody) {
    // proxy_pass_request_body off: the check never needs the body.
    init.method = "GET";
    headers.delete("Content-Length");
    headers.delete("Content-Type");
  }
  try {
    return await env.ANUBIS.getByName(CONTAINER_NAME).fetch(new Request("http://" + url.host + path, init));
  } catch (error) {
    console.warn("Anubis could not be reached; serving without the check:", error && error.name ? error.name : "error");
    return null;
  }
}

function jsonReply(status, error) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

// anubisProxy(request, env) -> Anubis's answer for a /.within.website/**
// request (its challenge page, assets and pass endpoint), untouched; null for
// any other path or when Anubis is not configured.
export async function anubisProxy(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(ANUBIS_RESERVED_PREFIX) || !captchaConfigured(env)) return null;
  const answer = await ask(request, env, url.pathname + url.search, true);
  return answer || new Response("Anubis is not reachable right now. Please try again in a moment.", {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "5" },
  });
}

// A signed-in member (a session row with a user) or a configured agent
// token. Both lookups are read-only SELECTs; a lookup failure counts as no.
async function signedIn(request, env) {
  try {
    const session = await readSession(request, env);
    if (session && session.user) return true;
    return Boolean(await agentFromRequest(request, env));
  } catch {
    return false;
  }
}

// anubisCheck(request, env) -> null to serve the request, or the Response
// that replaces it. 200 from Anubis's check passes. 401 means "this visitor
// needs a challenge": a page is sent to Anubis's challenge with a 307, as in
// upstream's recipe, and an /api caller gets a JSON 401. A 403 is Anubis's
// deny, passed on as it is. Anything else means Anubis itself is in trouble,
// and the request is served (fail open).
export async function anubisCheck(request, env) {
  if (!captchaConfigured(env)) return null;
  const url = new URL(request.url);
  if (UNCHECKED_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return null;
  const api = url.pathname.startsWith("/api/");
  if (api && await signedIn(request, env)) return null;
  const verdict = await ask(request, env, ANUBIS_CHECK_PATH);
  if (!verdict || verdict.status === 200) return null;
  if (verdict.status === 401) {
    if (api) return jsonReply(401, ANUBIS_API_CHALLENGE_ERROR);
    const redir = encodeURIComponent(url.origin + url.pathname + url.search);
    return new Response(null, {
      status: 307,
      headers: { Location: ANUBIS_RESERVED_PREFIX + "?redir=" + redir, "Cache-Control": "no-store" },
    });
  }
  if (verdict.status === 403) return api ? jsonReply(403, "Access denied.") : verdict;
  console.warn("Anubis answered the check with an unexpected status; serving without the check:", verdict.status);
  return null;
}
