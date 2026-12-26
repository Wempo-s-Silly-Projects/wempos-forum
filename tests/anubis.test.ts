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

// Stock Anubis (upstream's Go program as WebAssembly) runs in a Durable
// Object. These tests pin the Worker's side of it, the seam in
// api/core/anubis.ts, which plays nginx in upstream's subrequest-auth
// recipe. A fake ANUBIS binding stands in for the Durable Object and answers
// the way stock Anubis does; one test at the end runs the real program.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import worker, { AnubisRuntime } from "../worker.ts";
import { ANUBIS_API_CHALLENGE_ERROR, ANUBIS_CHECK_PATH, anubisEnv, anubisProxy, anubisRequestParts, anubisResponse } from "../api/core/anubis.ts";
import { CAPTCHA_REQUIRED_ERROR, shouldReloadForCAPTCHA } from "#client/api.js";
import { makeEnv } from "./helpers/d1.ts";
import { forgeSession, makeRequest, seedUser } from "./helpers/seed.ts";

const ORIGIN = "https://wempos-forum.com";
const ctx = {} as unknown as ExecutionContext;
const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

// fakeAnubis(answer) -> { binding, seen }. `answer(request)` gives the
// program's Response; every request it was sent is kept in `seen`.
function fakeAnubis(answer: (request: Request) => Response | Promise<Response>) {
  const seen: Request[] = [];
  const stub = {
    fetch: async (request: Request) => {
      seen.push(request);
      return answer(request);
    },
  };
  return { binding: { getByName: (name: string) => (assert.equal(name, "anubis"), stub) }, seen };
}
const checkAnswers = (status: number, body = "") => fakeAnubis((request) => (new URL(request.url).pathname === ANUBIS_CHECK_PATH
  ? new Response(body, { status, headers: { "Content-Type": "text/html" } })
  : new Response("anubis says hi", { status: 200, headers: { "Set-Cookie": "techaro.lol-anubis-auth=abc; Path=/" } })));
const envWith = (fake: ReturnType<typeof fakeAnubis>, extra: Record<string, unknown> = {}) => makeEnv({ CAPTCHA: "anubis", ANUBIS: fake.binding, ...extra });
const page = (path: string, headers: Record<string, string> = {}) => new Request(ORIGIN + path, {
  headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0", "CF-Connecting-IP": "198.51.100.7", ...headers },
});

test("a page whose check says 200 is served; Anubis is asked with nginx's forwarding headers", async () => {
  const fake = checkAnswers(200);
  const response = await worker.fetch(page("/c/general?page=2", { "X-Real-IP": "10.0.0.1", "X-Forwarded-For": "10.0.0.1", Cookie: "a=b" }), envWith(fake), ctx);
  assert.equal(response.status, 200);
  assert.equal(fake.seen.length, 1);
  const asked = (fake.seen[0] as Request);
  assert.equal(new URL(asked.url).pathname, ANUBIS_CHECK_PATH);
  assert.equal(asked.method, "GET");
  assert.equal(asked.headers.get("X-Real-IP"), null, "the visitor's own X-Real-IP is dropped");
  assert.equal(asked.headers.get("X-Forwarded-For"), null);
  assert.ok(asked.url.endsWith("?anubis-client-address=198.51.100.7"), "the address rides on the URL to the Durable Object");
  const [url, pairs] = anubisRequestParts(asked);
  assert.equal(url, "http://wempos-forum.com" + ANUBIS_CHECK_PATH, "and Anubis never sees it there");
  assert.deepEqual(pairs.filter(([name]) => /^x-(real-ip|forwarded-for)$/i.test(name)), [["X-Real-IP", "198.51.100.7"], ["X-Forwarded-For", "198.51.100.7"]]);
  assert.equal(asked.headers.get("X-Forwarded-Proto"), "https");
  assert.equal(asked.headers.get("X-Forwarded-Host"), "wempos-forum.com");
  assert.equal(asked.headers.get("X-Original-Uri"), "/c/general?page=2");
  assert.equal(asked.headers.get("Cookie"), "a=b", "Anubis reads its own cookie; the Worker does not");
  assert.equal(asked.headers.get("User-Agent"), "Mozilla/5.0");
});

test("a visitor cannot plant an address in the query or in X-Forwarded-For", async () => {
  const fake = checkAnswers(200);
  const request = new Request(ORIGIN + "/.within.website/?redir=x&anubis-client-address=10.9.9.9", { headers: { "CF-Connecting-IP": "2001:db8::7", "X-Forwarded-For": "10.0.0.1" } });
  await worker.fetch(request, envWith(fake), ctx);
  const [url, pairs] = anubisRequestParts((fake.seen[0] as Request));
  assert.equal(url, "http://wempos-forum.com/.within.website/?redir=x&anubis-client-address=10.9.9.9");
  assert.deepEqual(pairs.find(([name]) => name === "X-Real-IP"), ["X-Real-IP", "2001:db8::7"]);
  const bare = checkAnswers(200);
  await worker.fetch(new Request(ORIGIN + "/.within.website/?anubis-client-address=10.9.9.9", { headers: { "X-Forwarded-For": "10.0.0.1" } }), envWith(bare), ctx);
  assert.deepEqual(anubisRequestParts((bare.seen[0] as Request))[1].find(([name]) => name === "X-Real-IP"), ["X-Real-IP", "192.0.2.1"], "no address from Cloudflare: the documentation address, never the visitor's claim");
});

test("a 401 from the check sends a page to Anubis's own challenge with a 307, as upstream's recipe does", async () => {
  const response = await worker.fetch(page("/t/12?a=b"), envWith(checkAnswers(401)), ctx);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("Location"), "/.within.website/?redir=" + encodeURIComponent(ORIGIN + "/t/12?a=b"));
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("an agent bounced to the challenge finds the discovery Link header and its markdown, without skipping the check", async () => {
  const fake = checkAnswers(401);
  const env = envWith(fake);
  const challenge = "/.within.website/?redir=" + encodeURIComponent(ORIGIN + "/");
  const htmlHop = await worker.fetch(new Request(ORIGIN + challenge, { headers: { Accept: "text/html" } }), env, ctx);
  assert.equal(htmlHop.status, 200, "the challenge page itself is Anubis's");
  assert.match(htmlHop.headers.get("Link") || "", /rel="api-catalog"/, "and points agents at the discovery documents");
  for (const method of ["GET", "HEAD"]) {
    const mdHop = await worker.fetch(new Request(ORIGIN + challenge, { method, headers: { Accept: "text/markdown" } }), env, ctx);
    assert.equal(mdHop.status, 303, method + ": markdown asked of the challenge goes to the page's markdown");
    assert.equal(mdHop.headers.get("Location"), "/");
  }
  for (const redir of ["https://evil.example/", ORIGIN + "/settings", "//evil.example/", "javascript:alert(1)", ""]) {
    const hop = await worker.fetch(new Request(ORIGIN + "/.within.website/?redir=" + encodeURIComponent(redir), { headers: { Accept: "text/markdown" } }), env, ctx);
    assert.notEqual(hop.status, 303, "no redirect for " + JSON.stringify(redir));
  }
  const home = await worker.fetch(page("/"), env, ctx);
  assert.equal(home.status, 307, "/ as HTML is still checked, whatever the client sends");
});

test("a 403 from the check is Anubis's deny, passed on untouched", async () => {
  const response = await worker.fetch(page("/t/12"), envWith(checkAnswers(403, "<title>Oh noes!</title>")), ctx);
  assert.equal(response.status, 403);
  assert.equal(await response.text(), "<title>Oh noes!</title>");
});

test("/.within.website/ goes to Anubis untouched, body and Set-Cookie included", async () => {
  const fake = checkAnswers(200);
  const request = new Request(ORIGIN + "/.within.website/x/cmd/anubis/api/pass-challenge?id=1", { method: "POST", body: "answer=42", headers: { "CF-Connecting-IP": "198.51.100.7" } });
  const response = await worker.fetch(request, envWith(fake), ctx);
  assert.equal(await response.text(), "anubis says hi");
  assert.match(response.headers.get("Set-Cookie") ?? "", /^techaro\.lol-anubis-auth=abc/);
  assert.equal((fake.seen[0] as Request).method, "POST");
  assert.equal(anubisRequestParts((fake.seen[0] as Request))[0], "http://wempos-forum.com/.within.website/x/cmd/anubis/api/pass-challenge?id=1");
  assert.equal(await (fake.seen[0] as Request).text(), "answer=42");
});

test("/api: a signed-out caller is checked (JSON 401 / 403), a signed-in member is not asked", async () => {
  const fake = checkAnswers(401);
  const env = envWith(fake);
  const refused = await worker.fetch(makeRequest("/api/posts"), env, ctx);
  assert.equal(refused.status, 401);
  assert.deepEqual(await refused.json(), { error: ANUBIS_API_CHALLENGE_ERROR });
  const member = await seedUser(env.__sqlite, { username: "Passed" });
  const session = forgeSession(env.__sqlite, member);
  const before = fake.seen.length;
  const ok = await worker.fetch(makeRequest("/api/posts", { session }), env, ctx);
  assert.equal(ok.status, 200);
  assert.equal(fake.seen.length, before, "no check for a member");
  const denied = await worker.fetch(makeRequest("/api/posts"), envWith(checkAnswers(403)), ctx);
  assert.equal(denied.status, 403);
  assert.match(denied.headers.get("Content-Type") ?? "", /^application\/json/);
});

test("agent and discovery surfaces are answered without asking Anubis", async () => {
  const fake = checkAnswers(401);
  const env = envWith(fake);
  for (const path of ["/robots.txt", "/llms.txt", "/sitemap.xml", "/.well-known/mcp/server-card.json", "/api/automod/queue", "/api/chat-link/x"]) {
    const response = await worker.fetch(new Request(ORIGIN + path), env, ctx);
    assert.notEqual(response.status, 307, path);
  }
  assert.equal(fake.seen.length, 0);
});

test("fail open: an unreachable or broken Anubis never takes the forum down", async () => {
  const down = fakeAnubis(() => { throw new Error("Anubis is not running"); });
  assert.equal((await worker.fetch(page("/c/general"), envWith(down), ctx)).status, 200);
  assert.equal((await worker.fetch(page("/c/general"), envWith(checkAnswers(500)), ctx)).status, 200);
  const proxied = await worker.fetch(page("/.within.website/"), envWith(down), ctx);
  assert.equal(proxied.status, 503, "its own pages cannot be served without it");
});

test("no ANUBIS binding, or CAPTCHA=off, means no check and no reserved path", async () => {
  const fake = checkAnswers(401);
  assert.equal((await worker.fetch(page("/c/general"), makeEnv({ CAPTCHA: "anubis" }), ctx)).status, 200);
  assert.equal((await worker.fetch(page("/c/general"), makeEnv({ CAPTCHA: "off", ANUBIS: fake.binding }), ctx)).status, 200);
  assert.equal(fake.seen.length, 0);
});

test("the Durable Object class is exported, and the policy is upstream's default with one documented change", () => {
  assert.equal(typeof AnubisRuntime, "function");
  assert.match(read("wrangler.toml"), /^\[\[durable_objects\.bindings\]\]\nname = "ANUBIS"\nclass_name = "AnubisRuntime"$/m);
  assert.match(read("anubis/botPolicies.yaml"), /^ {2}DENY: 403$/m);
  assert.match(read("scripts/build-anubis.ts"), /^const VERSION = "[0-9.]+";\nconst SHA256 = "[0-9a-f]{64}";$/m, "upstream's release, pinned by checksum");
});

// The real thing: upstream's program, compiled by scripts/build-anubis.ts,
// answering through the bridge. Skipped where it has not been built (CI's
// test job has no build step); `node scripts/build-anubis.ts` builds it.
// It runs in a child process because a Go program never lets Node exit.
const WASM = new URL("../anubis/build/anubis.wasm", import.meta.url);
const built = existsSync(WASM) && statSync(WASM).size > 1_000_000;
const REAL_RUN = `
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = new URL("../../", import.meta.url);
await import(new URL("anubis/build/wasm_exec.js", root));
const { startAnubis, anubisResponse, ANUBIS_CHECK_PATH } = await import(new URL("api/core/anubis.ts", root));
const log = console.log;
console.log = () => {};
const send = await startAnubis({
  module: await WebAssembly.compile(readFileSync(new URL("anubis/build/anubis.wasm", root))),
  policy: readFileSync(new URL("anubis/botPolicies.yaml", root), "utf8"),
  env: { ED25519_PRIVATE_KEY_HEX: "11".repeat(32), REDIRECT_DOMAINS: "forum.example.org" },
});
const ask = async (path, agent) => {
  const headers = [["X-Real-IP", "198.51.100.7"], ["X-Forwarded-Proto", "https"], ["X-Forwarded-Host", "forum.example.org"], ["X-Forwarded-Uri", "/t/1"], ["Accept-Encoding", "gzip"]];
  if (agent) headers.push(["User-Agent", agent]);
  const answer = await send("GET", "https://forum.example.org" + path, headers, null);
  return { status: answer.status, text: await anubisResponse(answer).text() };
};
const browser = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
log(JSON.stringify({
  tool: (await ask(ANUBIS_CHECK_PATH, "curl/8.5.0")).status,
  browser: (await ask(ANUBIS_CHECK_PATH, browser)).status,
  scraper: (await ask(ANUBIS_CHECK_PATH, "GPTBot/1.0")).status,
  nameless: (await ask(ANUBIS_CHECK_PATH, "")).status,
  challenge: await ask("/.within.website/?redir=" + encodeURIComponent("https://forum.example.org/t/1"), browser),
}));
process.exit(0);
`;

test("the real upstream program, as WebAssembly, decides the way stock Anubis does", { skip: !built && "anubis/build/anubis.wasm is not built" }, () => {
  const script = fileURLToPath(new URL("../anubis/build/real-run.mjs", import.meta.url) as unknown as string);
  writeFileSync(script, REAL_RUN);
  const out = JSON.parse(execFileSync(process.execPath, [script], { encoding: "utf8", timeout: 60_000 }).trim().split("\n").pop() ?? "");
  assert.equal(out.tool, 200, "a non-browser tool passes upstream's default policy");
  assert.equal(out.browser, 401, "a browser needs a challenge");
  assert.equal(out.scraper, 403, "a known AI scraper is denied");
  assert.equal(out.nameless, 403, "no User-Agent is denied, and the bridge adds none of Go's own");
  assert.equal(out.challenge.status, 200);
  assert.match(out.challenge.text, /Protected by <a href="https:\/\/github\.com\/TecharoHQ\/anubis">Anubis<\/a>/);
  assert.match(out.challenge.text, /Anubis version <code>v[0-9.]+<\/code>/);
});

// ---- the client's side: one reload when /api says a challenge is needed ----

const memoryStorage = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: unknown) => { map.set(k, String(v)); } };
};

// Owner's pick, 2026-12-16: stock Anubis ties a pass to the visitor's
// address by default, so a visitor whose address changes mid-visit (phone
// networks, wifi to mobile data) had their scripts sent back to the
// challenge. The pass is tied to the browser's User-Agent instead.
test("a pass is tied to the browser's User-Agent, not the visitor's address", async () => {
  const env = await anubisEnv({ PASSWORD_PEPPER: "p".repeat(40), SITE_ORIGIN: "https://forum.example.org" });
  assert.equal(env.JWT_RESTRICTION_HEADER, "User-Agent");
  assert.equal(env.REDIRECT_DOMAINS, "forum.example.org");
  assert.match(env.ED25519_PRIVATE_KEY_HEX ?? "", /^[0-9a-f]{64}$/);
  const bare = await anubisEnv({});
  assert.equal(bare.JWT_RESTRICTION_HEADER, "User-Agent", "set even with no secret or origin");
});

// Anubis answers one in 64 challenges with "please ensure your browser is up
// to date" when the request doesn't accept gzip.
test("Anubis always hears that the visitor takes gzip, and its packed answer is unpacked", async () => {
  const heard: (string | null)[] = [];
  const runtime = { fetch: async (request: Request) => { heard.push(request.headers.get("Accept-Encoding")); return new Response("ok"); } };
  for (const accepts of ["br", "identity", null]) {
    await anubisProxy(new Request("https://forum.example.org/.within.website/", { headers: accepts ? { "Accept-Encoding": accepts } : {} }),
      { SITE_ORIGIN: "https://forum.example.org", ANUBIS: { getByName: () => runtime } } as unknown as Env);
  }
  assert.deepEqual(heard, ["gzip", "gzip", "gzip"]);

  const text = "challenge page ".repeat(50);
  const packed = anubisResponse({
    status: 200, body: new Uint8Array(gzipSync(text)),
    headers: [["Content-Encoding", "gzip"], ["Content-Length", "9"], ["Set-Cookie", "a=1"], ["Set-Cookie", "b=2"]],
  });
  assert.equal(await packed.text(), text);
  assert.equal(packed.headers.get("Content-Encoding"), null);
  assert.equal(packed.headers.get("Content-Length"), null);
  assert.deepEqual(packed.headers.getSetCookie(), ["a=1", "b=2"]);
  const plain = anubisResponse({ status: 401, body: new Uint8Array(), headers: [] });
  assert.equal(plain.status, 401);
  assert.equal(await plain.text(), "");
});

test("a forum with no SITE_ORIGIN never lets the bot check send a visitor to another site", async () => {
  const go = async (location: string, env: Record<string, unknown> = {}) => {
    const runtime = { fetch: async () => new Response(null, { status: 302, headers: { Location: location } }) };
    const request = new Request("https://cats.example.workers.dev/.within.website/x/cmd/anubis/api/pass-challenge?redir=x");
    const answer = await anubisProxy(request, { ...env, ANUBIS: { getByName: () => runtime } } as unknown as Env);
    return answer?.status;
  };
  assert.equal(await go("https://cats.example.workers.dev/t/1"), 302);
  assert.equal(await go("/t/1"), 302);
  for (const away of ["https://evil.example/login", "//evil.example", "/\\evil.example", "javascript:alert(1)"]) {
    assert.equal(await go(away), 400, away);
  }
  // With an origin, upstream checks the domains itself, as before.
  assert.equal(await go("https://admin.forum.example.org/", { SITE_ORIGIN: "https://forum.example.org" }), 302);
});

test("client and server agree on the API challenge error string", () => {
  assert.equal(CAPTCHA_REQUIRED_ERROR, ANUBIS_API_CHALLENGE_ERROR);
});

test("only a 401 carrying the exact challenge error asks for a reload", () => {
  const storage = memoryStorage();
  assert.equal(shouldReloadForCAPTCHA(403, { error: ANUBIS_API_CHALLENGE_ERROR }, storage, 1000), false);
  assert.equal(shouldReloadForCAPTCHA(401, { error: "signed out" }, storage, 1000), false);
  assert.equal(shouldReloadForCAPTCHA(401, null, storage, 1000), false);
  assert.equal(shouldReloadForCAPTCHA(401, { error: ANUBIS_API_CHALLENGE_ERROR }, storage, 1000), true);
});

test("never reloads twice within a minute (no loop), even when storage throws", () => {
  const storage = memoryStorage();
  const body = { error: ANUBIS_API_CHALLENGE_ERROR };
  assert.equal(shouldReloadForCAPTCHA(401, body, storage, 10_000), true);
  assert.equal(shouldReloadForCAPTCHA(401, body, storage, 40_000), false);
  assert.equal(shouldReloadForCAPTCHA(401, body, storage, 71_000), true);
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  assert.equal(shouldReloadForCAPTCHA(401, body, broken, 1000), true);
});
