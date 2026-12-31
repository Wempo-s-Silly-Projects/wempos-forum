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

// A throwaway git repository shaped like the forum's, and a pretend GitHub.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";

export const CONFIG = `name = "wempos-forum"
main = "worker.js"
routes = [
  { pattern = "wempos-forum.com", custom_domain = true },
]

[vars]
SITE_ORIGIN = "https://wempos-forum.com"
VERSION = "6.0 Alpha 3"

[[d1_databases]]
binding = "FORUM_DB"
database_name = "forum"
database_id = "prod-id"
migrations_dir = "migrations"

[env.beta]
name = "wempos-forum-beta"
routes = [{ pattern = "beta.wempos-forum.com", custom_domain = true }]

[env.beta.vars]
VERSION = "6.0 Alpha 3"

[[env.beta.d1_databases]]
binding = "FORUM_DB"
database_name = "forum-beta"
database_id = "beta-id"
migrations_dir = "migrations"
`;

function repoAt(root) {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commit = (files, message = "change") => {
    for (const [path, text] of Object.entries(files)) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      if (text === null) rmSync(file);
      else writeFileSync(file, text);
    }
    git("add", "--all");
    git("commit", "--quiet", "--no-verify", "--allow-empty", "-m", message);
    return git("rev-parse", "HEAD");
  };
  return { root, git, commit };
}

function emptyRepo(root) {
  const repo = repoAt(root);
  repo.git("init", "--quiet", "--initial-branch=development");
  appendFileSync(join(root, ".git/config"), "[user]\n\tname = Test\n\temail = test@example.invalid\n");
}

// Starting git takes a while, so a starting point is built once per test file
// and every test gets its own copy. `fill` puts the first commits in; what it
// returns is the copy's `start`.
const ready = new Map();
after(() => { for (const { root } of ready.values()) rmSync(root, { recursive: true, force: true }); });

function startingPoint(fill) {
  const known = ready.get(fill);
  if (known) return known;
  const root = mkdtempSync(join(tmpdir(), "release-start-"));
  emptyRepo(root);
  const made = { root, start: fill?.(repoAt(root)) };
  ready.set(fill, made);
  return made;
}

export function makeRepo(t, fill) {
  const from = startingPoint(fill);
  const root = mkdtempSync(join(tmpdir(), "release-test-"));
  t.after(() => { rmSync(root, { recursive: true, force: true }); });
  cpSync(from.root, root, { recursive: true, preserveTimestamps: true });
  return { ...repoAt(root), start: from.start };
}

const REPO = "Wempo-s-Silly-Projects/wempos-forum";
export const GREEN = [
  { name: "check", workflow: ".github/workflows/check.yml" },
  { name: "Browser check", workflow: ".github/workflows/browser-check.yml" },
];

function checkRun(run, suite, sha) {
  const status = run.status ?? "completed";
  const conclusion = status === "completed" ? run.conclusion ?? "success" : null;
  return {
    name: run.name, head_sha: run.sha ?? sha, status, conclusion, html_url: `https://github.test/${suite}`,
    app: { id: run.appId ?? 15368, slug: "github-actions" }, check_suite: { id: suite },
  };
}

function workflowRun(run, suite, sha) {
  return {
    path: run.workflow ?? ".github/workflows/other.yml", check_suite_id: suite, head_sha: run.sha ?? sha,
    event: run.event ?? "push", head_repository: { full_name: run.repo ?? REPO },
  };
}

// Answers like the two REST endpoints the gate reads, pages included.
export function fakeGitHub(runs, requests = []) {
  return (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url.href);
    const [size, page] = [Number(url.searchParams.get("per_page")), Number(url.searchParams.get("page"))];
    const checks = /\/commits\/([0-9a-f]{40})\/check-runs$/.exec(url.pathname)?.[1];
    const sha = checks ?? url.searchParams.get("head_sha") ?? "";
    const all = runs().map((run, at) => (checks ? checkRun : workflowRun)(run, at + 1, sha));
    const items = all.slice((page - 1) * size, page * size);
    return Promise.resolve(Response.json({ total_count: all.length, [checks ? "check_runs" : "workflow_runs"]: items }));
  };
}

export function fakeClock(start = 1_000_000) {
  let time = start;
  const slept = [];
  return { now: () => time, slept, sleep: (ms) => { slept.push(ms); time += ms; return Promise.resolve(); } };
}
