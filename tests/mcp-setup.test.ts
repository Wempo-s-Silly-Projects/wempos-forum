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

// /.well-known/mcp-setup: the human-readable "hook your AI up" page (modelled
// on community.cloudflare.com/.well-known/mcp-setup, 2026-12-17). The page is
// a client route served as the SPA shell; agents asking for text/markdown get
// the English twin from api/discovery.ts. Every other /.well-known/ miss stays
// an honest 404, and the page lists only the guest read tools /mcp really has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker.ts";
import { makeAssets, makeEnv } from "./helpers/d1.ts";
import { ORIGIN, call, forgeSession, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument, type FakeNode } from "./helpers/fake-dom.ts";
import { MCP_SETUP_PATH, routeForPath, routeModuleId } from "#client/router.js";
import { ROUTE_OWNERS } from "#client/route-modules.js";
import { MCP_SETUP_TOOLS, createMcpSetupPage, mcpSetupSnippets } from "#client/mcp-setup.js";

const EN = JSON.parse(readFileSync(new URL("../public/locales/en.json", import.meta.url), "utf8"));
const SOURCE = readFileSync(new URL("../public/js/mcp-setup.js", import.meta.url), "utf8");

const shellAssets = () => makeAssets(async () => new Response(
  "<!doctype html><html><head><title>t</title></head><body>shell</body></html>",
  { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
));

const walk = (node: unknown, out: FakeNode[] = []): FakeNode[] => {
  const fake = asFake(node);
  out.push(fake);
  for (const child of (fake.children as Iterable<unknown> | undefined) ?? []) walk(child, out);
  return out;
};

test("router: /.well-known/mcp-setup is the mcp-setup page, owned by the pages module", () => {
  assert.equal(MCP_SETUP_PATH, "/.well-known/mcp-setup");
  assert.deepEqual(routeForPath(MCP_SETUP_PATH), { name: "mcp-setup" });
  assert.equal(ROUTE_OWNERS["mcp-setup"], "pages");
  assert.equal(routeModuleId("mcp-setup"), null, "always on: no site module gates it");
  assert.notEqual(routeForPath("/.well-known/mcp-setup/x")?.name, "mcp-setup");
});

test("worker: the page is a 200 HTML shell; other /.well-known misses stay plain 404s", async () => {
  const env = makeEnv({ ASSETS: shellAssets(), CAPTCHA: "off" });
  const page = await worker.fetch(new Request(ORIGIN + MCP_SETUP_PATH), env, {} as unknown as ExecutionContext);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("Content-Type") ?? "", /text\/html/);
  assert.match(await page.text(), /shell/);
  for (const path of ["/.well-known/mcp-setup2", "/.well-known/mcp-setup/x", "/.well-known/nope"]) {
    const miss = await worker.fetch(new Request(ORIGIN + path), env, {} as unknown as ExecutionContext);
    assert.equal(miss.status, 404, path);
  }
});

test("markdown twin: agents asking for text/markdown get the setup guide with this origin's /mcp", async () => {
  const env = makeEnv({ ASSETS: shellAssets(), CAPTCHA: "off" });
  const response = await call(env, MCP_SETUP_PATH, { headers: { Accept: "text/markdown" } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type") ?? "", /text\/markdown/);
  const text = await response.text();
  assert.match(text, /claude mcp add --transport http wempos-forum https?:\/\/[^\s]+\/mcp/);
  for (const [name] of MCP_SETUP_TOOLS) assert.ok(text.includes(name), name);
  for (const path of ["/.well-known/mcp/server-card.json", "/.well-known/agent-card.json", "/llms.txt"]) {
    assert.ok(text.includes(path), path);
  }
  for (const heading of ["## What gets shared", "## If it won't connect"]) assert.ok(text.includes(heading), heading);
  assert.ok(text.includes("anything hidden from guests, spoilers included, stays hidden"));
  assert.doesNotMatch(text, /banned/i);
});

test("the page lists exactly the tools a guest gets from tools/list", async () => {
  const env = makeEnv({ ASSETS: shellAssets(), CAPTCHA: "off" });
  const response = await call(env, "/mcp", {
    method: "POST",
    headers: { Accept: "application/json, text/event-stream" },
    body: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  });
  assert.equal(response.status, 200);
  const names = ((await response.json()) as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(MCP_SETUP_TOOLS.map(([name]) => name).sort(), names);
});

test("snippets: Claude Code command, Cursor and VS Code configs all point at the endpoint", () => {
  const endpoint = "https://forum.example/mcp";
  const snippets = mcpSetupSnippets(endpoint);
  assert.equal(snippets.claudeCode, "claude mcp add --transport http wempos-forum " + endpoint);
  assert.deepEqual(JSON.parse(snippets.cursor), { mcpServers: { "wempos-forum": { url: endpoint } } });
  assert.deepEqual(JSON.parse(snippets.vscode), { servers: { "wempos-forum": { type: "http", url: endpoint } } });
});

test("view: built from text nodes, every string is a real en.json key, links use the page origin", () => {
  const origin = "https://forum.example";
  const page = createMcpSetupPage(makeFakeDocument(), origin);
  const nodes = walk(page);
  const codes = nodes.filter((node) => node.tagName === "CODE").map((node) => node.textContent);
  assert.ok(codes.includes(origin + "/mcp"));
  assert.ok(codes.includes(mcpSetupSnippets(origin + "/mcp").claudeCode));
  const hrefs = nodes.filter((node) => node.tagName === "A").map((node) => node.getAttribute("href"));
  assert.deepEqual(hrefs, [
    origin + "/.well-known/mcp/server-card.json",
    origin + "/.well-known/agent-card.json",
    origin + "/.well-known/agent-skills/index.json",
    origin + "/llms.txt",
  ]);
  const keys = [...SOURCE.matchAll(/"((?:mcpSetup|app)\.[A-Za-z0-9.]+)"/g)].map((match) => match[1] ?? "");
  assert.ok(keys.length >= 20);
  for (const key of keys) assert.equal(typeof EN[key], "string", key);
  assert.equal(typeof EN["app.pageMcpSetup"], "string");
  const texts = nodes.map((node) => node.textContent);
  const order = ["mcpSetup.whatIsMcp", "mcpSetup.appsDiffer", "mcpSetup.remove", "mcpSetup.agentTokens",
    "mcpSetup.privacyTitle", "mcpSetup.privacy", "mcpSetup.troubleTitle", "mcpSetup.trouble1", "mcpSetup.trouble2", "mcpSetup.trouble3"]
    .map((key) => texts.indexOf(key));
  assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > (order[i - 1] ?? -1))), String(order));
  assert.equal(nodes.filter((node) => node.tagName === "UL" && node.className.includes("mcp-setup-trouble")).length, 1);
  assert.doesNotMatch(SOURCE, /innerHTML|outerHTML|insertAdjacentHTML/);
});

test("login_required on: guests go to /signin and the markdown twin is refused, like every other page", async () => {
  const env = makeEnv({ ASSETS: shellAssets(), CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "setupowner", role: "admin" });
  const saved = await call(env, "/api/admin/settings",
    { method: "PUT", session: forgeSession(env.__sqlite, ownerId), body: { key: "login_required", value: true } });
  assert.equal(saved.status, 200);
  const fetchPage = (headers: HeadersInit) => worker.fetch(new Request(ORIGIN + MCP_SETUP_PATH, { headers, redirect: "manual" }), env, { waitUntil() {} } as unknown as ExecutionContext);
  const html = await fetchPage({});
  assert.equal(html.status, 302);
  assert.equal(html.headers.get("Location"), "/signin");
  assert.equal((await fetchPage({ Accept: "text/markdown" })).status, 403);
});
