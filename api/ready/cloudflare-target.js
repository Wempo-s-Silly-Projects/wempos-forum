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

// Puts the ready files on Cloudflare: a new version of the files Worker
// (ready/) with the complete set attached, which gets all visitors at once.
// https://developers.cloudflare.com/workers/static-assets/direct-upload/
//
// The new set always goes up, with files left out if need be: a page without a
// file is made by the forum as before, but a file that should be gone must go.
import { documentSecurityHeaders, securityHeaders } from "../core/http.js";

const API = "https://api.cloudflare.com/client/v4";
const COMPATIBILITY_DATE = "2026-12-08";
const MODULE_NAME = "worker.js";
const NAME_END = "-files";

// The code in ready/worker.js; tests/ready-target.test.js keeps them the same.
const MODULE_TEXT = `export default {
  fetch: (request, env) => env.FORUM.fetch(request),
};
`;

// What the free plan takes: https://developers.cloudflare.com/workers/platform/limits/
const MAX_FILES = 20_000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
// The free plan allows 50 requests to the outside per run of a Worker. Some
// are kept for starting again without a few files and going live.
const MAX_CALLS = 40;
const CALLS_TO_FINISH = 8;
// A Worker has 128 MB. A file is in memory about three times while it's sent.
const MAX_BATCH_BYTES = 8 * 1024 * 1024;
const BATCHES_AT_ONCE = 2;
const MAX_SESSIONS = 3;

const TIME_LIMIT_MS = 120_000;
const CALL_LIMIT_MS = 30_000;
const TRIES = 4;
const FIRST_PAUSE_MS = 500;

/** Something Cloudflare's API said no to. Never holds the token. */
export class ReadyTargetError extends Error {
  constructor(message, { status = 0, code = 0, maybeLive = false } = {}) {
    super(message);
    this.name = "ReadyTargetError";
    this.status = status;
    this.code = code;
    /** true when the last step got no clear answer: the new set may be live after all. */
    this.maybeLive = maybeLive;
  }
}

/** The headers of a ready file, besides its type and ETag. `path` is its name in the set. */
export function readyHeaders(path) {
  const picture = path.replace(/^\//, "").startsWith("api/");
  const headers = picture ? securityHeaders() : documentSecurityHeaders();
  // Browsers ask again every time (and get a 304), so nothing hidden stays in them.
  headers.set("Cache-Control", "no-cache");
  if (picture) headers.set("Content-Disposition", 'inline; filename="image"');
  return headers;
}

/** The same as a _headers file: https://developers.cloudflare.com/workers/static-assets/headers/ */
export function headersFile() {
  const everything = readyHeaders("/");
  const pictures = [...readyHeaders("/api/")].filter(([name, value]) => everything.get(name) !== value);
  return [
    "/*", ...[...everything].map(([name, value]) => `  ${name}: ${value}`),
    "/api/*", ...pictures.flatMap(([name, value]) => [`  ! ${name}`, `  ${name}: ${value}`]), "",
  ].join("\n");
}

const slashed = (path) => (path.startsWith("/") ? path : "/" + path);

// Cloudflare would answer /users/index with the file of "/users/", so a member
// or board with that name has no file.
const canBeServed = ([path, { size }]) => size <= MAX_FILE_BYTES && (path === "/index.html" || !path.endsWith("/index.html"));

const base64 = (bytes) => (bytes.toBase64 ? bytes.toBase64() : globalThis.Buffer.from(bytes).toString("base64"));
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const worthRetrying = (status) => status === 0 || status === 429 || status >= 500;

// Cloudflare groups the files it wants. A group too big for our memory goes in
// parts: the answer to the part that completes the set has the final token.
function inBatches(buckets, sizes) {
  const batches = [];
  for (const bucket of buckets) {
    let batch = null;
    let bytes = 0;
    for (const hash of bucket) {
      const size = sizes.get(hash);
      if (!batch || bytes + size > MAX_BATCH_BYTES) {
        batch = [];
        bytes = 0;
        batches.push(batch);
      }
      batch.push(hash);
      bytes += size;
    }
  }
  return batches;
}

/**
 * Where ready files go on Cloudflare. The files Worker must exist already
 * (ready/wrangler.toml): its addresses are set there, not here.
 * @param {{ accountId: string, scriptName: string, token: string, forum?: string,
 *   fetch?: typeof globalThis.fetch, pause?: (ms: number) => Promise<void> }} options
 *   `forum`: the forum's own Worker, the name of the files Worker without "-files".
 */
export function cloudflareTarget({ accountId, scriptName, token, forum, fetch = globalThis.fetch, pause = sleep }) {
  if (!accountId || !scriptName || !token) throw new TypeError("cloudflareTarget needs accountId, scriptName and token");
  if (!forum && !scriptName.endsWith(NAME_END)) throw new TypeError(`the files Worker's name must end in ${NAME_END}, or say which Worker is the forum`);
  const script = `/accounts/${encodeURIComponent(accountId)}/workers/scripts/${encodeURIComponent(scriptName)}`;
  const assets = `/accounts/${encodeURIComponent(accountId)}/workers/assets/upload?base64=true`;
  const service = forum ?? scriptName.slice(0, -NAME_END.length);

  // `make` builds the request again for every try. `auth` is the API token, or
  // the upload's own token.
  async function call(run, what, path, auth, make, until = run.end) {
    let failure;
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      const left = until - Date.now();
      if (left <= 0 || run.calls >= run.maxCalls) break;
      const init = await make();
      run.calls += 1;
      let wait = FIRST_PAUSE_MS * 2 ** attempt;
      try {
        const response = await fetch(API + path, {
          ...init, redirect: "manual", headers: { ...init.headers, Authorization: `Bearer ${auth}` },
          signal: AbortSignal.timeout(Math.min(CALL_LIMIT_MS, left)),
        });
        const answer = await response.json().catch(() => null);
        if (response.ok && answer?.success !== false) return answer?.result ?? {};
        const [{ code = 0, message = "" } = {}] = answer?.errors ?? [];
        const said = String(message).replaceAll(token, "***").replaceAll(auth, "***").slice(0, 200);
        failure = new ReadyTargetError(`${what} failed: HTTP ${response.status}, code ${code} ${said}`.trim(), { status: response.status, code });
        wait = Math.max(wait, Number(response.headers.get("Retry-After")) * 1000 || 0);
      } catch (error) {
        // The name only: a message could quote the request.
        failure = new ReadyTargetError(`${what} failed: no answer (${error?.name ?? "error"})`);
      }
      if (!worthRetrying(failure.status) || attempt === TRIES - 1 || Date.now() + wait >= until) break;
      await pause(wait);
    }
    throw failure ?? new ReadyTargetError(`${what} failed: out of time or requests`);
  }

  const startUpload = (run, set) => {
    const manifest = Object.fromEntries([...set].map(([path, { hash, size }]) => [path, { hash, size }]));
    const body = JSON.stringify({ manifest });
    return call(run, "starting the upload", script + "/assets-upload-session", token, () => (
      { method: "POST", headers: { "Content-Type": "application/json" }, body }));
  };

  // Sends what it can. Answers the final token, if there is one, and what
  // wasn't sent: `gone` nobody has, `later` just didn't fit or didn't work.
  async function upload(run, session, set, readBody) {
    const files = new Map([...set.values()].map((file) => [file.hash, file]));
    const batches = inBatches(session.buckets, new Map([...files].map(([hash, { size }]) => [hash, size])));
    const room = Math.max(0, run.maxCalls - run.calls - CALLS_TO_FINISH);
    const gone = new Set();
    const later = new Set(batches.splice(room).flat());
    let jwt = null;
    async function sendBatch(hashes) {
      const form = new FormData();
      const sent = [];
      for (const hash of hashes) {
        const { size, type } = files.get(hash);
        const bytes = await readBody(hash);
        if (bytes?.byteLength !== size) {
          gone.add(hash);
          continue;
        }
        form.append(hash, new File([base64(bytes)], hash, { type }), hash);
        sent.push(hash);
      }
      if (!sent.length) return;
      try {
        const answer = await call(run, "uploading files", assets, session.jwt, () => ({ method: "POST", body: form }), run.lastUpload);
        jwt = answer.jwt ?? jwt;
      } catch (error) {
        if (!(error instanceof ReadyTargetError)) throw error;
        for (const hash of sent) later.add(hash);
      }
    }
    async function lane() {
      while (batches.length) {
        const batch = batches.shift();
        if (Date.now() < run.lastUpload) await sendBatch(batch);
        else for (const hash of batch) later.add(hash);
      }
    }
    await Promise.all(Array.from({ length: BATCHES_AT_ONCE }, lane));
    return { jwt, gone, later };
  }

  // Every upload replaces the code, the bindings and the assets settings, so
  // all of them go along. Without `jwt` the version has no files at all.
  async function goLive(run, jwt, check) {
    let tries = 0;
    const metadata = JSON.stringify({
      main_module: MODULE_NAME,
      compatibility_date: COMPATIBILITY_DATE,
      bindings: [{ type: "service", name: "FORUM", service }],
      observability: { enabled: false },
      ...(jwt && { assets: {
        jwt,
        config: { html_handling: "auto-trailing-slash", not_found_handling: "none", run_worker_first: false, _headers: headersFile() },
      } }),
    });
    const request = async () => {
      if (check && !(await check())) throw new ReadyTargetError("stopped before going live: the set is out of date");
      tries += 1;
      const body = new FormData();
      body.set("metadata", metadata);
      body.set(MODULE_NAME, new File([MODULE_TEXT], MODULE_NAME, { type: "application/javascript+module" }));
      return { method: "PUT", body };
    };
    try {
      await call(run, "going live", script, token, request);
    } catch (error) {
      if (error instanceof ReadyTargetError) error.maybeLive = tries > 1 || (tries === 1 && worthRetrying(error.status));
      throw error;
    }
  }

  return {
    /**
     * Makes `files` the complete set, except those Cloudflare can't serve as
     * they are (over 25 MiB, after the first 20,000, or named index). Resolves once Cloudflare took it; the
     * change then still has to reach every one of its places, which takes
     * seconds and which the API doesn't report.
     * @param {Map<string, { hash: string, size: number, type: string }>} files
     * @param {(hash: string) => Promise<Uint8Array | null>} readBody
     * @param {{ check?: () => boolean | Promise<boolean>, timeLimitMs?: number, maxCalls?: number }} [options]
     *   `check` is asked right before every try to go live; false stops it.
     * @returns {Promise<{ missing: string[], later: string[] }>} `missing`: the
     *   hashes left out. `later`: those of them that only need another publish,
     *   because they didn't fit in this one.
     */
    async publish(files, readBody, { check, timeLimitMs = TIME_LIMIT_MS, maxCalls = MAX_CALLS } = {}) {
      const end = Date.now() + timeLimitMs;
      const run = { calls: 0, maxCalls, end, lastUpload: end - timeLimitMs / 4 };
      let set = new Map([...files].map(([path, file]) => [slashed(path), file]).filter(canBeServed).slice(0, MAX_FILES));
      const missing = new Set();
      const later = new Set();
      let jwt = null;
      for (let round = 1; set.size && !jwt; round += 1) {
        const session = await startUpload(run, set);
        const wanted = (session.buckets ?? []).flat();
        const known = new Set([...set.values()].map(({ hash }) => hash));
        if (!session.jwt || wanted.some((hash) => !known.has(hash))) throw new ReadyTargetError("starting the upload failed: an answer that makes no sense");
        if (!wanted.length) {
          jwt = session.jwt;
          break;
        }
        const result = round > MAX_SESSIONS ? { jwt: null, gone: new Set(), later: new Set(wanted) } : await upload(run, session, set, readBody);
        const leftOut = new Set([...result.gone, ...result.later]);
        for (const hash of leftOut) missing.add(hash);
        for (const hash of result.later) later.add(hash);
        // A token for a set that isn't whole can't be: start again without those.
        if (!leftOut.size) jwt = result.jwt;
        set = new Map([...set].filter(([, { hash }]) => !leftOut.has(hash)));
      }
      await goLive(run, jwt, check);
      return { missing: [...missing], later: [...later] };
    },
  };
}
