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

// Getting past Anubis like a visitor (scripts/release/anubis-pass.ts), against
// a fake that checks answers the way upstream v1.29.0 does
// (lib/challenge/proofofwork and metarefresh, lib/anubis.go PassChallenge).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { passAnubis, proofOfWork, readChallenge } from "../../scripts/release/anubis-pass.ts";
import { createClient, SMOKE_USER_AGENT, SmokeFailure } from "../../scripts/release/smoke/http.ts";

const ID = "0199-challenge";
const RANDOM = "ab".repeat(64);
const PASS = "/.within.website/x/cmd/anubis/api/pass-challenge";

interface FakeOptions { algorithm?: string; difficulty?: number; html?: string; denyPages?: number; hangPass?: boolean; extensions?: string[] }
const servers = new Set<ReturnType<typeof createServer>>();
after(() => { for (const server of servers) { server.closeAllConnections(); server.close(); } });

const challengeHtml = ({ algorithm = "fast", difficulty = 2, extensions }: FakeOptions) =>
  `<!doctype html><script id="anubis_version" type="application/json">"v1.29.0"</script><script id="anubis_challenge" type="application/json">${
    JSON.stringify({ rules: { algorithm, difficulty }, challenge: { id: ID, randomData: RANDOM, extensions } })}</script>`;

function accepted(query: URLSearchParams, { algorithm = "fast", difficulty = 2 }: FakeOptions, issuedAt: number): boolean {
  if (query.get("id") !== ID || query.get("redir") !== "/") return false;
  if (algorithm === "metarefresh") return query.get("challenge") === RANDOM && Date.now() - issuedAt >= difficulty * 800;
  const hash = createHash("sha256").update(RANDOM + query.get("nonce")).digest("hex");
  return query.get("response") === hash && hash.startsWith("0".repeat(difficulty)) && /^\d+$/.test(query.get("elapsedTime") ?? "");
}

async function gatedSite(options: FakeOptions = {}) {
  const seen: { path: string; override: string | undefined }[] = [];
  let denials = options.denyPages ?? 0;
  let issuedAt = 0;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://fake");
    const cookies = request.headers.cookie ?? "";
    seen.push({ path: url.pathname, override: request.headers["x-override"] as string | undefined });
    const send = (status: number, headers: Record<string, string>, body = "") => void response.writeHead(status, headers).end(body);
    if (url.pathname === "/.within.website/") {
      if (denials-- > 0) return send(403, { "Content-Type": "text/html" }, "no");
      issuedAt = Date.now();
      return send(200, { "Content-Type": "text/html", "Set-Cookie": `verification=${ID}; Path=/; Max-Age=1800` }, options.html ?? challengeHtml(options));
    }
    if (url.pathname === PASS) {
      if (options.hangPass) return;
      if (!cookies.includes(`verification=${ID}`) || !accepted(url.searchParams, options, issuedAt)) return send(500, { "Content-Type": "text/html" }, "refused");
      return send(302, { Location: "/", "Set-Cookie": `auth=${encodeURIComponent(request.headers["user-agent"] ?? "")}; Path=/` });
    }
    // The pass is tied to the User-Agent it was made with.
    if (cookies.includes(`auth=${encodeURIComponent(request.headers["user-agent"] ?? "-")}`)) return send(200, { "Content-Type": "application/json" }, "{}");
    return url.pathname.startsWith("/api/")
      ? send(401, { "Content-Type": "application/json" }, '{"error":"captcha required"}')
      : send(307, { Location: "/.within.website/?redir=x" });
  });
  servers.add(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { seen, client: createClient({ origin, headers: { "X-Override": "v2" }, totalMs: 20_000, requestMs: 500 }) };
}

test("solves the proof of work, keeps the pass, and sends the override header all the way", async () => {
  for (const [path, status] of [["/api/version", 401], ["/", 307]] as const) {
    const { client, seen } = await gatedSite();
    const first = await client.ask(path);
    assert.equal(first.status, status);
    assert.equal((await passAnubis(client, first)).challenged, true);
    assert.equal((await client.ask(path)).status, 200);
    assert.ok(seen.every((request) => request.override === "v2"));
    assert.equal(client.requests(), 4);
  }
});

test("waits out a metarefresh challenge", async () => {
  const { client } = await gatedSite({ algorithm: "metarefresh", difficulty: 1 });
  const pass = await passAnubis(client, await client.ask("/"));
  assert.equal(pass.challenged, true);
  assert.equal((await client.ask("/")).status, 200);
});

test("does nothing when there is no challenge", async () => {
  const { client } = await gatedSite();
  const reply = { label: "x", status: 200, type: "application/json", location: "", text: "{}" };
  assert.equal((await passAnubis(client, reply)).challenged, false);
  assert.equal(client.requests(), 0);
});

test("one refused challenge page can be bad luck; three in a row is a no", async () => {
  const lucky = await gatedSite({ denyPages: 2 });
  assert.equal((await passAnubis(lucky.client, await lucky.client.ask("/"))).challenged, true);
  const denied = await gatedSite({ denyPages: 3 });
  await assert.rejects(passAnubis(denied.client, await denied.client.ask("/")), SmokeFailure);
});

test("fails closed: no challenge in the page, an unknown kind, too hard, no answer, no time", async () => {
  const cases: readonly FakeOptions[] = [
    { html: "<!doctype html><p>hi</p>" }, { algorithm: "preact" }, { difficulty: 40 }, { hangPass: true }, { extensions: ["css-load"] },
  ];
  for (const options of cases) {
    const { client } = await gatedSite(options);
    await assert.rejects(passAnubis(client, await client.ask("/")), SmokeFailure, JSON.stringify(options));
  }
  const { client } = await gatedSite({ algorithm: "metarefresh", difficulty: 5 });
  const started = Date.now();
  await assert.rejects(passAnubis(client, await client.ask("/"), 300), SmokeFailure);
  assert.ok(Date.now() - started < 2000);
  await assert.rejects(proofOfWork(RANDOM, 7, Date.now() + 50), SmokeFailure);
});

test("the user agent is honest and one that stock Anubis challenges", () => {
  assert.match(SMOKE_USER_AGENT, /wempos-release-smoke/);
  assert.match(SMOKE_USER_AGENT, /Mozilla/, "the policy's generic-browser rule weighs it");
  assert.equal(readChallenge(challengeHtml({ difficulty: 4 })).difficulty, 4);
});
