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

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { parseManifest } from "../scripts/community-rules.js";
import { buildCommunityTree } from "../scripts/community-template.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHA = "a".repeat(40);
const real = (path) => readFileSync(join(ROOT, path), "utf8");
// wrangler.jsonc only uses whole-line comments.
const jsonc = (text) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));

function withTree(run) {
  const base = mkdtempSync(join(tmpdir(), "community-"));
  const root = join(base, "root");
  const tracked = {
    "worker.js": "export default {};\n",
    "scripts/community-deploy.js": real("scripts/community-deploy.js"),
    "scripts/community-rules.js": real("scripts/community-rules.js"),
    "wrangler.toml": "name = \"live\"\n",
    ".claude/settings.json": "{}",
    ".github/workflows/check.yml": "on: push\n",
    "docs/self-hosting.md": "[easy](../deploy/community/README.md)\n",
    "README.md": "about upstream\n",
    "pnpm-workspace.yaml": real("pnpm-workspace.yaml"),
    "package.json": JSON.stringify({ version: "1.2.3", scripts: { deploy: "old", test: "node --test" } }),
    "deploy/community/wrangler.jsonc": real("deploy/community/wrangler.jsonc"),
    "deploy/community/package.patch.json": real("deploy/community/package.patch.json"),
    "deploy/community/dev-vars.example": real("deploy/community/dev-vars.example"),
    "deploy/community/README.md": "steps\n",
  };
  try {
    for (const [path, text] of Object.entries(tracked)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    run(join(base, "out"), root, Object.keys(tracked));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

test("builds a tree with community settings and without our own", () => {
  withTree((out, root, files) => {
    buildCommunityTree({ root, out, files, sha: SHA });
    const read = (path) => readFileSync(join(out, path), "utf8");

    for (const path of ["wrangler.toml", ".claude", ".github", "deploy/community"]) {
      assert.equal(existsSync(join(out, path)), false, path);
    }
    assert.ok(existsSync(join(out, "worker.js")));
    assert.ok(existsSync(join(out, "docs/self-hosting.md")));
    assert.equal(read("README.md"), "steps\n");
    assert.equal(read("docs/self-hosting.md"), "[easy](../README.md)\n");
    // Or a plain install would edit the file and block the next update.
    assert.doesNotMatch(read("pnpm-workspace.yaml"), /Prune: true/);
    assert.match(read("pnpm-workspace.yaml"), /^minimumReleaseAgeExcludePrune: false$/m);

    // The button asks for exactly this one, with nothing filled in.
    const asked = read(".dev.vars.example").split("\n").filter((line) => line && !line.startsWith("#"));
    assert.deepEqual(asked, ['SETUP_SECRET=""']);

    const manifest = JSON.parse(read("package.json"));
    assert.equal(manifest.scripts.deploy, "node scripts/community-deploy.js");
    assert.equal(manifest.scripts.test, "node --test");
    assert.deepEqual(Object.keys(manifest.cloudflare.bindings), ["FORUM_DB", "SETUP_SECRET"]);

    const config = jsonc(read("wrangler.jsonc"));
    assert.equal(config.vars.VERSION, "1.2.3");
    assert.ok(config.vars.SOURCE_URL.endsWith("/tree/" + SHA));
    assert.ok(!Object.hasOwn(config.vars, "ACCOUNTS_ORIGIN"));

    // The manifest lets a later update tell our files from the owner's edits.
    const written = JSON.parse(read("community.json"));
    const community = parseManifest(read("community.json"));
    assert.equal(community.commit, SHA);
    assert.equal(community.branch, "community");
    assert.equal(community.version, "1.2.3");
    assert.deepEqual(community.settings, { "wrangler.jsonc": config, "package.json": manifest });
    assert.deepEqual(Object.keys(community.files), [".dev.vars.example", "README.md", "docs/self-hosting.md", "pnpm-workspace.yaml",
      "scripts/community-deploy.js", "scripts/community-deploy.ts", "scripts/community-rules.js", "worker.js"]);
    // One "<path> <checksum>" line each, so no scanner takes a checksum for a key.
    for (const line of written.files) assert.match(line, /^\S.* [0-9a-f]{64}$/);
  });
});

test("the first copies, which start updates with community-deploy.ts, still can", () => {
  withTree((out, root, files) => {
    const copy = out + "-old";
    buildCommunityTree({ root, out: copy, files, sha: "b".repeat(40) });
    writeFileSync(join(root, "worker.js"), "export default { new: true };\n");
    buildCommunityTree({ root, out, files, sha: SHA });
    symlinkSync(join(ROOT, "node_modules"), join(out, "node_modules"), "dir");

    execFileSync(process.execPath, [join(out, "scripts/community-deploy.ts"), "--update", copy], { stdio: "pipe" });

    assert.match(readFileSync(join(copy, "worker.js"), "utf8"), /new: true/);
    assert.equal(parseManifest(readFileSync(join(copy, "community.json"), "utf8")).commit, SHA);
  });
});

test("packs the compiled bot check when there is one", () => {
  withTree((out, root, files) => {
    mkdirSync(join(root, "anubis/build"), { recursive: true });
    for (const name of ["anubis.wasm", "wasm_exec.js", "stamp", "NOTICES.txt"]) writeFileSync(join(root, "anubis/build", name), name);
    buildCommunityTree({ root, out, files, sha: SHA });
    const packed = join(out, "anubis/prebuilt");
    assert.equal(gunzipSync(readFileSync(join(packed, "anubis.wasm.gz"))).toString(), "anubis.wasm");
    for (const name of ["wasm_exec.js", "stamp", "NOTICES.txt"]) assert.equal(readFileSync(join(packed, name), "utf8"), name);
  });
});

test("refuses to write into a folder that already has files", () => {
  withTree((out, root, files) => {
    mkdirSync(out);
    writeFileSync(join(out, "keep.txt"), "x");
    assert.throws(() => buildCommunityTree({ root, out, files, sha: SHA }), /not empty/);
  });
});

test("community config has no shared-account, paid or live-site bindings", () => {
  const config = jsonc(real("deploy/community/wrangler.jsonc"));
  for (const key of ["services", "r2_buckets", "kv_namespaces", "routes"]) assert.equal(key in config, false, key);
  assert.deepEqual(config.d1_databases.map((db) => db.binding), ["FORUM_DB"]);
  assert.deepEqual(config.triggers.crons, ["17 3 * * *", "* * * * *"]);
  const example = real("wrangler.example.toml");
  assert.deepEqual(config.durable_objects.bindings.map((item) => item.class_name),
    [...example.matchAll(/^class_name = "(\w+)"$/gm)].map((found) => found[1]), "a copy gets every Durable Object");
  assert.deepEqual(config.migrations.map((item) => item.new_sqlite_classes),
    [...example.matchAll(/^new_sqlite_classes = \["(\w+)"\]$/gm)].map((found) => [found[1]]));
  assert.equal(config.ratelimits.length, example.match(/^\[\[ratelimits\]\]$/gm)?.length);
});

// A renamed workflow would quietly stop new versions from reaching the copies.
test("copies only get a version whose tests passed", () => {
  const workflow = real(".github/workflows/community-template.yml");
  const awaited = workflow.match(/^ {2}workflow_run:\n {4}workflows: \[(.+)\]$/m)?.[1];
  assert.ok(awaited);
  assert.match(real(".github/workflows/test.yml"), new RegExp(`^name: ${awaited}$`, "m"));
  assert.match(workflow, /workflow_run\.conclusion == 'success'/);
  assert.doesNotMatch(workflow, /^ {2}push:/m);
});
