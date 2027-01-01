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

// The files Worker (ready/) and how the publisher fills it
// (api/ready/cloudflare-target.js), against a made-up Cloudflare that is as
// strict as the documented one:
// https://developers.cloudflare.com/workers/static-assets/direct-upload/
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { documentSecurityHeaders, securityHeaders } from "../api/core/http.js";
import { ReadyTargetError, cloudflareTarget, headersFile } from "../api/ready/cloudflare-target.js";
import filesWorker from "../ready/worker.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const ACCOUNT = "made-up-account";
const SCRIPT = "made-up-forum-files";
const TOKEN = "made-up-token-frogs";
const HTML = "text/html; charset=utf-8";
const bytesOf = (text) => new TextEncoder().encode(text);
const hashOf = (type, bytes) => createHash("sha256").update(type + "\n").update(bytes).digest("hex").slice(0, 32);

// ---- a made-up Cloudflare --------------------------------------------------------

const reply = (status, result, errors = []) => Response.json({ success: status < 300, errors, messages: [], result }, { status });
const refuse = (status, code, message) => reply(status, null, [{ code, message }]);

/** `trouble(request, n)` may answer the n-th request itself. */
function madeUpCloudflare({ perBucket = 2, trouble = () => null } = {}) {
  const stored = new Map();
  const uploads = new Map();
  const finished = new Map();
  const cloud = { calls: [], versions: [], live: null };

  function startUpload({ manifest }) {
    assert.ok(Object.keys(manifest).length <= 20_000);
    for (const [path, { hash, size, ...rest }] of Object.entries(manifest)) {
      if (!path.startsWith("/") || !/^[0-9a-f]{32}$/.test(hash)) return refuse(400, 10304, "bad manifest");
      assert.ok(Number.isInteger(size) && size <= 25 * 1024 * 1024);
      assert.deepEqual(rest, {});
    }
    const wanted = [...new Set(Object.values(manifest).map(({ hash }) => hash))].filter((hash) => !stored.has(hash));
    const jwt = "upload-token-" + uploads.size;
    if (!wanted.length) finished.set(jwt, manifest);
    uploads.set(jwt, { manifest, open: new Set(wanted) });
    const buckets = [];
    for (let i = 0; i < wanted.length; i += perBucket) buckets.push(wanted.slice(i, i + perBucket));
    return reply(200, { jwt, buckets });
  }

  function takeFiles(form, jwt) {
    const upload = uploads.get(jwt);
    if (!upload) return refuse(401, 10000, "bad token");
    for (const [name, file] of form) {
      assert.equal(file.name, name);
      assert.ok(upload.open.has(name), "a file nobody asked for");
      const bytes = Buffer.from(file.encoded, "base64");
      assert.equal(bytes.toString("base64"), file.encoded);
      assert.equal(hashOf(file.type, bytes), name, "the body is not what the hash says");
      assert.ok(Object.values(upload.manifest).every(({ hash, size }) => hash !== name || size === bytes.length));
      stored.set(name, { bytes, type: file.type });
      upload.open.delete(name);
    }
    if (upload.open.size) return reply(202, {});
    finished.set(jwt + "-finished", upload.manifest);
    return reply(201, { jwt: jwt + "-finished" });
  }

  function deploy(form) {
    const metadata = JSON.parse(form.get("metadata"));
    const code = form.get(metadata.main_module);
    if (code?.type !== "application/javascript+module") return refuse(400, 10021, "no code");
    if (metadata.assets && !finished.has(metadata.assets.jwt)) return refuse(400, 10025, "that upload isn't finished");
    // No assets and no keep_assets: the version has none.
    cloud.live = { metadata, code: code.encoded, files: metadata.assets ? finished.get(metadata.assets.jwt) : {} };
    cloud.versions.push(cloud.live);
    return reply(200, { id: SCRIPT });
  }

  cloud.fetch = async (url, init) => {
    const request = new Request(url, init);
    assert.ok(init.signal, "every request has a time limit");
    const bearer = request.headers.get("Authorization").replace("Bearer ", "");
    const { origin, pathname, search } = new URL(url);
    assert.equal(origin, "https://api.cloudflare.com");
    cloud.calls.push(`${request.method} ${pathname.split("/").at(-1)}`);
    const refused = await trouble(request, cloud.calls.length);
    if (refused) return refused;
    const base = `/client/v4/accounts/${ACCOUNT}/workers`;
    const route = `${request.method} ${pathname}${search}`;
    if (route === `POST ${base}/assets/upload?base64=true`) return takeFiles(await parts(request), bearer);
    if (bearer !== TOKEN) return refuse(403, 10000, "Authentication error");
    if (route === `POST ${base}/scripts/${SCRIPT}/assets-upload-session`) return startUpload(await request.json());
    if (route === `PUT ${base}/scripts/${SCRIPT}`) return deploy(await parts(request));
    return refuse(404, 7003, "no route");
  };
  /** What a visitor gets for a file's path: its text and type, or null for the forum's own answer. */
  cloud.visit = (path) => {
    const file = cloud.live?.files[path];
    if (!file) return null;
    const { bytes, type } = stored.get(file.hash);
    return { text: bytes.toString(), type };
  };
  return cloud;
}

// The form with every file already read.
async function parts(request) {
  const form = new Map();
  for (const [name, value] of await request.formData()) {
    form.set(name, typeof value === "string" ? value : { name: value.name, type: value.type, encoded: await value.text() });
  }
  return form;
}

// ---- a made-up publisher -----------------------------------------------------------

/** { path: text or [text, type] } as the set and its bodies. */
function madeUpSet(contents) {
  const files = new Map();
  const bodies = new Map();
  for (const [path, content] of Object.entries(contents)) {
    const [text, type = HTML] = [content].flat();
    const bytes = bytesOf(text);
    const hash = hashOf(type, bytes);
    files.set(path, { hash, size: bytes.length, type });
    bodies.set(hash, bytes);
  }
  const asked = [];
  const readBody = async (hash) => {
    asked.push(hash);
    return bodies.get(hash) ?? null;
  };
  return { files, bodies, readBody, asked };
}

const pauses = [];
const targetFor = (cloud, more = {}) => cloudflareTarget({
  accountId: ACCOUNT, scriptName: SCRIPT, token: TOKEN, fetch: cloud.fetch, pause: async (ms) => { pauses.push(ms); }, ...more,
});

// ---- the files Worker ----------------------------------------------------------------

test("what has no file goes to the forum as it is", async () => {
  const request = new Request("https://forum.example/posts/9?x=1", { method: "POST", body: "hi", headers: { Cookie: "a=b" } });
  const answer = new Response("made by the forum", { status: 418 });
  const env = { FORUM: { fetch: async (given) => (given === request ? answer : null) } };
  assert.equal(await filesWorker.fetch(request, env), answer);
});

test("every upload carries the code and settings that ready/ has", async () => {
  const cloud = madeUpCloudflare();
  await targetFor(cloud).publish(new Map(), async () => null);
  const { code, metadata } = cloud.live;
  assert.equal(read("ready/worker.js").replace(/^(?:\/\/.*\n|\n)+/, ""), code);
  const toml = read("ready/wrangler.toml");
  assert.equal(/^compatibility_date = "(.+)"$/m.exec(toml)[1], metadata.compatibility_date);
  assert.deepEqual(metadata.bindings, [{ type: "service", name: "FORUM", service: "made-up-forum" }]);
  assert.deepEqual(metadata.observability, { enabled: false });
  assert.equal(toml.match(/^enabled = false$/gm).length, 2);
});

test("ready/wrangler.toml: no version has its own address, no files, and beta stays with beta", () => {
  const [live, beta] = read("ready/wrangler.toml").split("[env.beta]");
  for (const [config, name, forum, host] of [
    [live, "wempos-forum-files", "wempos-forum", "wempos-forum.com"],
    [beta, "wempos-forum-beta-files", "wempos-forum-beta", "beta.wempos-forum.com"],
  ]) {
    assert.match(config, new RegExp(`^name = "${name}"$`, "m"));
    assert.match(config, new RegExp(`^service = "${forum}"$`, "m"));
    assert.match(config, /^workers_dev = false$/m);
    assert.match(config, /^preview_urls = false$/m);
    assert.doesNotMatch(config, /^\s*\[(?:env\.beta\.)?assets\]|^assets/m);
    const patterns = [...config.matchAll(/pattern = "([^"]+)"/g)].map(([, pattern]) => pattern);
    assert.ok(patterns.length >= 16);
    for (const pattern of patterns) assert.ok(pattern.startsWith(host + "/"), pattern);
    assert.ok(!patterns.includes(host + "/*"), "only the addresses with ready files");
    assert.doesNotMatch(config, /custom_domain/);
  }
  const wranglerToml = read("wrangler.toml");
  for (const name of ["wempos-forum", "wempos-forum-beta"]) assert.match(wranglerToml, new RegExp(`^name = "${name}"$`, "m"));
});

test("ready files carry the forum's own security headers, and browsers ask again every time", () => {
  const rules = new Map();
  for (const line of headersFile().split("\n").filter(Boolean)) {
    assert.ok(line.length < 2000, "Cloudflare's limit for a line");
    if (line.startsWith("/")) rules.set(line, new Map());
    else if (!line.startsWith("  !")) [...rules.values()].at(-1).set(line.slice(2, line.indexOf(":")).toLowerCase(), line.slice(line.indexOf(":") + 2));
  }
  assert.deepEqual([...rules.keys()], ["/*", "/api/*"]);
  assert.deepEqual(Object.fromEntries(rules.get("/*")), { ...Object.fromEntries(documentSecurityHeaders()), "cache-control": "no-cache" });
  assert.deepEqual(Object.fromEntries(rules.get("/api/*")), {
    "content-security-policy": securityHeaders().get("content-security-policy"), "content-disposition": 'inline; filename="image"',
  });
  assert.match(headersFile(), /^ {2}! content-security-policy\n {2}content-security-policy: /m, "replaced, not joined");
  const [, own] = read("public/_headers").replace(/^#.*\n/gm, "").split(/^\/\*$/m);
  for (const line of own.split("\n\n")[0].split("\n").filter(Boolean)) {
    assert.equal(rules.get("/*").get(line.slice(2, line.indexOf(":")).toLowerCase()), line.slice(line.indexOf(":") + 2), line);
  }
});

// ---- publishing -------------------------------------------------------------------------

test("a set goes up whole, with its types, and what is dropped is gone", async () => {
  const cloud = madeUpCloudflare();
  const target = targetFor(cloud);
  const first = madeUpSet({
    "index.html": "home", "posts/1.html": "one", "/posts/2.html": "two", "posts/3.html": "one",
    "feed.xml": ["<rss/>", "application/rss+xml; charset=utf-8"], "api/avatars/7": ["PNG", "image/png"],
  });
  assert.deepEqual(await target.publish(first.files, first.readBody), { missing: [], later: [] });
  assert.deepEqual(cloud.visit("/posts/1.html"), { text: "one", type: HTML });
  assert.deepEqual(cloud.visit("/posts/3.html"), { text: "one", type: HTML });
  assert.deepEqual(cloud.visit("/posts/2.html"), { text: "two", type: HTML });
  assert.deepEqual(cloud.visit("/api/avatars/7"), { text: "PNG", type: "image/png" });
  assert.deepEqual(cloud.visit("/feed.xml"), { text: "<rss/>", type: "application/rss+xml; charset=utf-8" });
  assert.deepEqual(cloud.live.metadata.assets.config, {
    html_handling: "auto-trailing-slash", not_found_handling: "none", run_worker_first: false, _headers: headersFile(),
  });
  assert.equal(first.asked.length, 5, "each body once");

  cloud.calls.length = 0;
  const second = new Map([...first.files].filter(([path]) => path !== "/posts/2.html"));
  await target.publish(second, first.readBody);
  assert.equal(cloud.visit("/posts/2.html"), null);
  assert.equal(cloud.visit("/posts/1.html").text, "one");
  assert.deepEqual(cloud.calls, ["POST assets-upload-session", `PUT ${SCRIPT}`], "taking a page away needs two requests");
});

test("the emergency stop is one request and leaves no file", async () => {
  const cloud = madeUpCloudflare();
  const target = targetFor(cloud);
  const { files, readBody } = madeUpSet({ "posts/1.html": "one" });
  await target.publish(files, readBody);
  cloud.calls.length = 0;
  assert.deepEqual(await target.publish(new Map(), readBody), { missing: [], later: [] });
  assert.deepEqual(cloud.calls, [`PUT ${SCRIPT}`]);
  assert.equal(cloud.visit("/posts/1.html"), null);
  assert.equal("assets" in cloud.live.metadata, false);
  assert.equal("keep_assets" in cloud.live.metadata, false);
});

test("a body nobody has leaves its pages out, and the rest goes live", async () => {
  const cloud = madeUpCloudflare();
  const { files, bodies, readBody } = madeUpSet({ "posts/1.html": "one", "posts/2.html": "two", "posts/3.html": "two", "posts/4.html": "four", "posts/5.html": "five" });
  const gone = files.get("posts/2.html").hash;
  const cut = files.get("posts/4.html").hash;
  bodies.delete(gone);
  bodies.set(cut, bytesOf("fo"));
  const { missing, later } = await targetFor(cloud).publish(files, readBody);
  assert.deepEqual(missing.sort(), [gone, cut].sort());
  assert.deepEqual(later, []);
  assert.deepEqual(Object.keys(cloud.live.files).sort(), ["/posts/1.html", "/posts/5.html"]);
});

test("when every body is missing the old files still go", async () => {
  const cloud = madeUpCloudflare();
  const target = targetFor(cloud);
  const old = madeUpSet({ "posts/1.html": "hidden words" });
  await target.publish(old.files, old.readBody);
  const { files } = madeUpSet({ "posts/2.html": "two" });
  assert.equal((await target.publish(files, async () => null)).missing.length, 1);
  assert.deepEqual(cloud.live.files, {});
});

test("more files than one run may send: what fits goes live, the rest with the next publish", async () => {
  const cloud = madeUpCloudflare({ perBucket: 1 });
  const target = targetFor(cloud);
  const { files, readBody } = madeUpSet(Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`posts/${i}.html`, `page ${i}`])));
  const rounds = [];
  let live = 0;
  for (let left = null; left === null || left.length;) {
    cloud.calls.length = 0;
    const { missing, later } = await target.publish(files, readBody);
    assert.deepEqual(missing, later);
    assert.ok(cloud.calls.length <= 40, `${cloud.calls.length} requests`);
    assert.equal(Object.keys(cloud.live.files).length, 70 - later.length);
    assert.ok(Object.keys(cloud.live.files).length > live, "every publish gets further");
    live = Object.keys(cloud.live.files).length;
    rounds.push(later.length);
    left = later;
  }
  assert.equal(live, 70);
  assert.ok(rounds.length <= 4, String(rounds));
});

test("a big group is sent in parts, two at a time", async () => {
  let open = 0;
  let most = 0;
  const cloud = madeUpCloudflare({ perBucket: 100 });
  const slow = async (url, init) => {
    open += 1;
    most = Math.max(most, open);
    if (url.includes("/upload?")) await new Promise((done) => { setTimeout(done, 5); });
    const answer = await cloud.fetch(url, init);
    open -= 1;
    return answer;
  };
  const { files, readBody } = madeUpSet(Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`posts/${i}.html`, String(i).repeat(5 * 1024 * 1024)])));
  assert.deepEqual(await targetFor(cloud, { fetch: slow }).publish(files, readBody), { missing: [], later: [] });
  assert.equal(cloud.calls.filter((call) => call === "POST upload").length, 5);
  assert.equal(most, 2);
  assert.equal(Object.keys(cloud.live.files).length, 5);
});

test("files Cloudflare would refuse or put at another address stay out", async () => {
  const cloud = madeUpCloudflare();
  const { files, readBody } = madeUpSet({ "index.html": "home", "users/index.html": "a member named index", "posts/1.html": "one" });
  files.set("posts/2.html", { hash: "ab".repeat(16), size: 25 * 1024 * 1024 + 1, type: HTML });
  await targetFor(cloud).publish(files, readBody);
  assert.deepEqual(Object.keys(cloud.live.files).sort(), ["/index.html", "/posts/1.html"]);

  const { hash, size } = madeUpSet({ x: "same" }).files.get("x");
  const many = new Map(Array.from({ length: 20_001 }, (_, i) => [`posts/${i}.html`, { hash, size, type: HTML }]));
  await targetFor(cloud).publish(many, async () => bytesOf("same"));
  assert.equal(Object.keys(cloud.live.files).length, 20_000);
});

// ---- when something goes wrong -------------------------------------------------------------

test("429 and 5xx are tried again, waiting as long as Cloudflare says", async () => {
  const cloud = madeUpCloudflare({
    trouble: (request, n) => {
      if (n === 1) return new Response("{}", { status: 429, headers: { "Retry-After": "7" } });
      if (n === 3) return new Response("<html>bad gateway", { status: 502 });
      if (n === 5) throw new TypeError("fetch failed");
      return null;
    },
  });
  const { files, readBody } = madeUpSet({ "posts/1.html": "one" });
  pauses.length = 0;
  await targetFor(cloud).publish(files, readBody);
  assert.equal(cloud.visit("/posts/1.html").text, "one");
  assert.deepEqual(pauses, [7000, 500, 500]);
});

test("a refusal changes nothing, isn't tried again, and says why without the token", async () => {
  const cloud = madeUpCloudflare({ trouble: (request, n) => (n > 3 ? refuse(403, 10000, `no entry for ${TOKEN}`) : null) });
  const target = targetFor(cloud);
  const { files, readBody } = madeUpSet({ "posts/1.html": "one" });
  await target.publish(files, readBody);
  const before = cloud.live;
  await assert.rejects(target.publish(files, readBody), (error) => {
    assert.ok(error instanceof ReadyTargetError);
    assert.deepEqual([error.status, error.code, error.maybeLive], [403, 10000, false]);
    assert.match(error.message, /starting the upload failed: HTTP 403, code 10000 no entry for \*\*\*/);
    assert.ok(!(error.stack + JSON.stringify(error)).includes(TOKEN));
    return true;
  });
  assert.equal(cloud.calls.length, 4);
  assert.equal(cloud.live, before);
});

test("no clear answer to going live is an error that says so", async () => {
  const cloud = madeUpCloudflare({ trouble: (request) => (request.method === "PUT" ? new Response("", { status: 503 }) : null) });
  await assert.rejects(targetFor(cloud).publish(new Map(), async () => null), { status: 503, maybeLive: true });
  assert.equal(cloud.calls.length, 4);
});

test("uploads that keep failing don't hold up what has to go", async () => {
  const cloud = madeUpCloudflare();
  const target = targetFor(cloud);
  const old = madeUpSet({ "posts/1.html": "hidden words", "posts/2.html": "two" });
  await target.publish(old.files, old.readBody);
  const next = madeUpSet({ "posts/2.html": "two", "posts/3.html": "three" });
  const sulking = targetFor(cloud, { fetch: (url, init) => (url.includes("/upload?") ? new Response("", { status: 500 }) : cloud.fetch(url, init)) });
  const { missing, later } = await sulking.publish(next.files, next.readBody);
  assert.deepEqual([missing, later], [[next.files.get("posts/3.html").hash], missing]);
  assert.deepEqual(Object.keys(cloud.live.files), ["/posts/2.html"]);
});

test("a set that went out of date during the upload never goes live", async () => {
  const cloud = madeUpCloudflare();
  const { files, readBody } = madeUpSet({ "posts/1.html": "one" });
  const asked = [];
  const check = async () => {
    asked.push(cloud.calls.at(-1));
    return false;
  };
  await assert.rejects(targetFor(cloud).publish(files, readBody, { check }), { maybeLive: false, message: /out of date/ });
  assert.deepEqual(asked, ["POST upload"], "after the upload, before going live");
  assert.equal(cloud.live, null);
});

test("it gives up when the time is over", async () => {
  const cloud = madeUpCloudflare();
  await assert.rejects(targetFor(cloud).publish(new Map(), async () => null, { timeLimitMs: 0 }), { message: /out of time/, maybeLive: false });
  assert.equal(cloud.calls.length, 0);
  // A hanging request is cut off.
  const hanging = (url, { signal }) => new Promise((done, failed) => { signal.addEventListener("abort", () => failed(signal.reason)); });
  const keepAlive = setInterval(() => {}, 1000);
  try {
    await assert.rejects(targetFor(cloud, { fetch: hanging }).publish(new Map(), async () => null, { timeLimitMs: 60 }), { message: /no answer \(TimeoutError\)/, maybeLive: true });
  } finally {
    clearInterval(keepAlive);
  }
});

test("Cloudflare asking for a file that isn't in the set stops everything", async () => {
  const cloud = madeUpCloudflare({ trouble: () => reply(200, { jwt: "x", buckets: [["ff".repeat(16)]] }) });
  const { files, readBody } = madeUpSet({ "posts/1.html": "one" });
  await assert.rejects(targetFor(cloud).publish(files, readBody), /makes no sense/);
  assert.equal(cloud.calls.length, 1);
});

test("a target that can't know the forum's name says so", () => {
  const options = { accountId: ACCOUNT, token: TOKEN };
  assert.throws(() => cloudflareTarget({ ...options, scriptName: "other" }), /-files/);
  assert.throws(() => cloudflareTarget({ scriptName: SCRIPT }), /accountId, scriptName and token/);
  assert.ok(cloudflareTarget({ ...options, scriptName: "other", forum: "forum" }));
});
