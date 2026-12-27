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
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";

export const CONFIG = `name = "wempos-forum"
main = "worker.ts"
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

export interface Repo {
  readonly root: string;
  git(...args: string[]): string;
  // Writes files (null deletes one) and commits. Returns the SHA.
  commit(files: Readonly<Record<string, string | null>>, message?: string): string;
}

export function makeRepo(t: TestContext): Repo {
  const root = mkdtempSync(join(tmpdir(), "release-test-"));
  t.after(() => { rmSync(root, { recursive: true, force: true }); });
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (...args: string[]): string => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "--quiet", "--initial-branch=development");
  appendFileSync(join(root, ".git/config"), "[user]\n\tname = Test\n\temail = test@example.invalid\n");
  const commit = (files: Readonly<Record<string, string | null>>, message = "change"): string => {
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

export interface FakeRun {
  readonly name: string;
  readonly workflow?: string;
  readonly status?: string;
  readonly conclusion?: string | null;
  readonly appId?: number;
  readonly event?: string;
  readonly repo?: string;
  readonly sha?: string;
}

const REPO = "Wempo-s-Silly-Projects/wempos-forum";
export const GREEN: readonly FakeRun[] = [
  { name: "check", workflow: ".github/workflows/check.yml" },
  { name: "Browser check", workflow: ".github/workflows/browser-check.yml" },
];

function checkRun(run: FakeRun, suite: number, sha: string): object {
  const status = run.status ?? "completed";
  const conclusion = status === "completed" ? run.conclusion ?? "success" : null;
  return {
    name: run.name, head_sha: run.sha ?? sha, status, conclusion, html_url: `https://github.test/${suite}`,
    app: { id: run.appId ?? 15368, slug: "github-actions" }, check_suite: { id: suite },
  };
}

function workflowRun(run: FakeRun, suite: number, sha: string): object {
  return {
    path: run.workflow ?? ".github/workflows/other.yml", check_suite_id: suite, head_sha: run.sha ?? sha,
    event: run.event ?? "push", head_repository: { full_name: run.repo ?? REPO },
  };
}

// Answers like the two REST endpoints the gate reads, pages included.
export function fakeGitHub(runs: () => readonly FakeRun[], requests: string[] = []): typeof fetch {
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

export interface FakeClock {
  now(): number;
  sleep(ms: number): Promise<void>;
  readonly slept: number[];
}

export function fakeClock(start = 1_000_000): FakeClock {
  let time = start;
  const slept: number[] = [];
  return { now: () => time, slept, sleep: (ms) => { slept.push(ms); time += ms; return Promise.resolve(); } };
}
