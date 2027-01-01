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

// Settings files that only fail quietly when somebody loosens them: the
// package rules, the banned commands, the edge's headers, the vendored Prism
// build and the list of files to translate. If one of these fails, put the
// setting back, or change the rule on purpose here in the same commit.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { documentSecurityHeaders, securityHeaders } from "../api/core/http.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const workspace = read("pnpm-workspace.yaml");

const scalar = (key) => new RegExp(`^${key}:\\s*([^#\\n]+?)\\s*(?:#.*)?$`, "m").exec(workspace)?.[1];
function block(key) {
  const [, found] = new RegExp(`^${key}:\\n((?:  .*\\n?)+)`, "m").exec(workspace) ?? [];
  assert.ok(found, `${key} is missing from pnpm-workspace.yaml`);
  return found.trimEnd().split("\n").map((line) => line.trim());
}

test("pnpm is pinned, new versions wait 7 days, and an unknown publish time fails the install", () => {
  assert.match(JSON.parse(read("package.json")).packageManager, /^pnpm@\d+\.\d+\.\d+$/);
  assert.ok(Number(scalar("minimumReleaseAge")) >= 10_080);
  assert.deepEqual(["minimumReleaseAgeIgnoreMissingTime", "strictDepBuilds", "trustPolicy"].map(scalar), ["false", "true", "no-downgrade"]);
});

test("every install checks the lockfile, and only our own pnpmfile is loaded", () => {
  assert.equal(scalar("trustLockfile"), "false");
  assert.deepEqual(block("pnpmfile"), ["- .pnpmfile.mjs"]);
});

test("npm is turned away before it installs anything, and both pnpm pins agree", () => {
  const { devEngines, packageManager } = JSON.parse(read("package.json"));
  assert.deepEqual(devEngines?.packageManager, { name: "pnpm", version: packageManager.replace(/^pnpm@/, ""), onFail: "download" });
});

test("exceptions to the wait are few and name one exact version", () => {
  const entries = block("minimumReleaseAgeExclude").map((line) => line.replace(/^-\s*/, "").replace(/\s*#.*$/, "").replaceAll("'", ""));
  assert.ok(entries.length <= 10, `${entries.length} exceptions: prune some`);
  for (const entry of entries) assert.match(entry, /^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+([-+][\w.]+)?$/);
});

test("every package that may run build scripts says why", () => {
  for (const line of block("allowBuilds")) assert.match(line, /^[@\w./-]+:\s*true\s+#\s*\S.{5,}/);
});

test("the forum itself is listed as a workspace project, or `cf` refuses to run in this folder", () => {
  assert.ok(block("packages").some((line) => /^- "\."/.test(line)));
});

function banned(rule) {
  const text = read(`.claude/hookify.${rule}.local.md`);
  assert.match(text, /^action: block$/m, `${rule} must block`);
  return [...text.matchAll(/^\s*(?:-\s*)?pattern:\s*(.+)$/gm)].map(([, pattern]) => pattern.trim());
}

test("the banned commands are blocked and their allowed neighbours aren't", () => {
  const isNpm = new RegExp(banned("block-npm-npx")[0]);
  for (const command of ["npm install", "npx wrangler deploy", "cd x && npm ci", "(npx eslint .)"]) assert.ok(isNpm.test(command), command);
  for (const command of ["pnpm install", "pnpx eslint .", "pnpm dlx wrangler", "cat .npmrc"]) assert.ok(!isNpm.test(command), command);
  const [deploy, dryRun] = banned("block-bare-wrangler-deploy");
  const isBareDeploy = (command) => new RegExp(deploy).test(command) && !command.includes(dryRun);
  assert.deepEqual(["pnpx wrangler deploy", "wrangler  deploy --env beta", "wrangler deploy --dry-run", "pnpm run deploy"].map(isBareDeploy), [true, true, false, false]);
  const skipsPermissions = new RegExp(banned("block-skip-permissions")[0]);
  assert.deepEqual(["claude --dangerously-skip-permissions", "claude --permission-mode bypassPermissions", "claude --permission-mode auto"]
    .map((command) => skipsPermissions.test(command)), [true, true, false]);
});

function edgeRules() {
  const rules = new Map();
  let current;
  for (const line of read("public/_headers").split("\n").filter((text) => text.trim() && !text.trimStart().startsWith("#"))) {
    if (/^\S/.test(line)) {
      current = new Map();
      rules.set(line.trim(), current);
    } else current.set(line.slice(0, line.indexOf(":")).trim().toLowerCase(), line.slice(line.indexOf(":") + 1).trim());
  }
  return rules;
}

test("files served at the edge carry the Worker's security headers", () => {
  const all = edgeRules().get("/*");
  for (const [name, value] of securityHeaders()) if (name !== "content-security-policy") assert.equal(all.get(name), value, name);
  assert.equal(all.has("content-security-policy"), false, "the CSP is the Worker's own");
});

test("the service worker may only talk to the forum and the library host", () => {
  const own = new Map(documentSecurityHeaders()).get("content-security-policy");
  const [, sources] = /connect-src ([^;]+)/.exec(edgeRules().get("/sw.js").get("content-security-policy"));
  for (const source of sources.split(" ")) assert.ok(own.includes(source), source);
});

test("only files that don't belong to one deploy may skip the check for a newer copy", () => {
  const rules = edgeRules();
  for (const path of ["/fonts/*", "/icons/*", "/img/*"]) assert.match(rules.get(path)?.get("cache-control") ?? "", /max-age=86400, stale-while-revalidate=/, path);
  for (const [path, headers] of rules) if (/^\/(?:js|locales|\*|.*\.css)/.test(path)) assert.equal(headers.has("cache-control"), false, path);
});

test("static bundles stay off the Worker, on the live site and on beta", () => {
  const lists = [...read("wrangler.toml").matchAll(/^run_worker_first = \[([^\]]+)\]/gm)].map(([, list]) => list);
  // The third one is the community copies': no fun.css or pictures of ours.
  for (const list of lists.slice(0, 2)) {
    for (const path of ["/js/*", "/locales/*", "/icons/*", "/img/*", "/fonts/*", "/styles.css", "/fun.css", "/responsive.css", "/sw.js"]) assert.ok(list.includes(`"!${path}"`), path);
  }
});

test("the Prism build is the one we downloaded", () => {
  assert.equal(createHash("sha256").update(readFileSync(new URL("public/js/vendor/prism.js", root))).digest("hex"), "918b44fb3f752ac35614f73a0f219569f4b162034614eb265191cec747baa945");
});

test("every file translator.yml lists exists and has a label, English first", () => {
  const entries = read("translator.yml").split(/^\s*-\s+(?=source_path)/m).slice(1).map((entry) =>
    Object.fromEntries([...entry.matchAll(/^\s*(source_path|destination_path|label):\s*(\S.*)$/gm)].map(([, key, value]) => [key, value.trim()])));
  assert.equal(entries[0].source_path, "public/locales/en.json");
  for (const entry of entries) {
    assert.ok(existsSync(new URL(entry.source_path, root)), entry.source_path);
    assert.ok(entry.destination_path && entry.label, entry.source_path);
  }
});

test("GitHub always runs the full check, by name", () => {
  assert.match(read(".github/workflows/check.yml"), /run: bash scripts\/check\.sh --full$/m);
});
