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

// Reads a commit's check runs from GitHub's REST API. Everything that isn't a
// clear green answer is a "no".
import type { RequiredCheck } from "./apps.ts";
import { isTable, type Table } from "./toml.ts";

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface GitHubOptions {
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  readonly repo: string;
  readonly token: string | undefined;
  // How long to wait for checks that haven't finished; 0 asks once.
  readonly waitMs: number;
}

export interface CheckVerdict {
  readonly name: string;
  readonly state: "green" | "pending" | "no";
  readonly detail: string;
}

const API = "https://api.github.com";
const PER_PAGE = 100;
const MAX_PAGES = 10;
const REQUEST_TIMEOUT_MS = 20_000;
const RETRY_DELAYS_MS = [1_000, 5_000];
// Without a token GitHub allows 60 requests an hour, and a look costs two.
const POLL_MS = { withToken: 30_000, without: 150_000 };
const ACTIONS_APP_ID = 15368;
// A pull_request run tests the merge with the base branch, not this commit.
const TRUSTED_EVENTS = ["push", "workflow_dispatch"];

class RateLimited extends Error {
  readonly resetAt: number;
  constructor(resetAt: number) {
    super(`GitHub's rate limit is used up until ${new Date(resetAt).toISOString()}; set GITHUB_TOKEN or wait`);
    this.resetAt = resetAt;
  }
}

function rateLimit(response: Response, now: number): RateLimited | null {
  if (response.status !== 403 && response.status !== 429) return null;
  const after = Number(response.headers.get("retry-after"));
  if (after > 0) return new RateLimited(now + after * 1000);
  const reset = Number(response.headers.get("x-ratelimit-reset"));
  const usedUp = response.headers.get("x-ratelimit-remaining") === "0" || response.status === 429;
  return usedUp ? new RateLimited(reset > 0 ? reset * 1000 : now + 60_000) : null;
}

async function request(options: GitHubOptions, path: string): Promise<Table> {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "release-gate",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
  };
  const response = await options.fetch(`${API}/repos/${options.repo}/${path}`, {
    headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const limited = rateLimit(response, options.clock.now());
  if (limited) throw limited;
  if (response.status === 404 || response.status === 422) throw new Refused("GitHub doesn't have this commit; push it to a release/ branch first");
  if (response.status >= 400 && response.status < 500) throw new Refused(`GitHub answered ${response.status}`);
  if (response.status !== 200) throw new Error(`GitHub answered ${response.status}`);
  const body: unknown = await response.json();
  if (!isTable(body)) throw new Error("GitHub's answer isn't what we asked for");
  return body;
}

// An answer that asking again won't change.
class Refused extends Error {}

async function get(options: GitHubOptions, path: string): Promise<Table> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await request(options, path);
    } catch (error) {
      if (error instanceof RateLimited || error instanceof Refused) throw error;
      await options.clock.sleep(delay);
    }
  }
  return request(options, path);
}

async function getAll(options: GitHubOptions, path: string, key: string): Promise<readonly Table[]> {
  const found: Table[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await get(options, `${path}&per_page=${PER_PAGE}&page=${page}`);
    const items = body[key];
    if (!Array.isArray(items) || typeof body.total_count !== "number") throw new Error(`GitHub's answer has no ${key}`);
    found.push(...items.filter(isTable));
    if (found.length >= body.total_count) return found;
    if (items.length === 0) break;
  }
  throw new Error(`GitHub didn't list all ${key}`);
}

function suiteId(value: unknown): unknown {
  return isTable(value) ? value.id : undefined;
}

// The runs of one check that count: made by GitHub Actions, from the right
// workflow file, in this repo, for this commit itself.
function countingRuns(check: RequiredCheck, sha: string, repo: string, checkRuns: readonly Table[], workflowRuns: readonly Table[]) {
  const suites = workflowRuns.filter((run) => run.head_sha === sha
    && String(run.path).split("@")[0] === check.workflow
    && TRUSTED_EVENTS.includes(String(run.event))
    && isTable(run.head_repository)
    && String(run.head_repository.full_name).toLowerCase() === repo.toLowerCase())
    .map((run) => run.check_suite_id).filter((id) => typeof id === "number");
  return checkRuns.filter((run) => run.name === check.name && run.head_sha === sha
    && isTable(run.app) && run.app.id === ACTIONS_APP_ID
    && suites.includes(suiteId(run.check_suite) as number));
}

export function judge(
  check: RequiredCheck, sha: string, repo: string, checkRuns: readonly Table[], workflowRuns: readonly Table[],
): CheckVerdict {
  const { name } = check;
  const runs = countingRuns(check, sha, repo, checkRuns, workflowRuns);
  if (!runs.length) {
    const lookalikes = checkRuns.filter((run) => run.name === name).length;
    const extra = lookalikes ? `; ${lookalikes} with that name came from somewhere else or from a pull request` : "";
    return { name, state: "pending", detail: `no run from ${check.workflow} on this commit${extra}` };
  }
  // Two real runs of one check that disagree are not a green check.
  const red = runs.find((run) => run.status === "completed" && run.conclusion !== "success");
  if (red) return { name, state: "no", detail: `${String(red.conclusion)}: ${String(red.html_url)}` };
  // Moving `production` to a commit that is already green starts every check
  // again. One full success is an answer; the second run needn't finish.
  const done = runs.filter((run) => run.status === "completed");
  const open = runs.find((run) => run.status !== "completed");
  if (open && done.length === 0) return { name, state: "pending", detail: `still ${String(open.status)}: ${String(open.html_url)}` };
  return { name, state: "green", detail: `success: ${done.map((run) => String(run.html_url)).join(" ")}` };
}

async function look(options: GitHubOptions, sha: string, required: readonly RequiredCheck[]): Promise<readonly CheckVerdict[]> {
  const checkRuns = await getAll(options, `commits/${sha}/check-runs?filter=latest`, "check_runs");
  const workflowRuns = await getAll(options, `actions/runs?head_sha=${sha}`, "workflow_runs");
  return required.map((check) => judge(check, sha, options.repo, checkRuns, workflowRuns));
}

// Asks until every required check has an answer or the wait is over.
export async function requiredChecks(
  options: GitHubOptions, sha: string, required: readonly RequiredCheck[],
): Promise<readonly CheckVerdict[]> {
  if (!required.length) throw new Error("no required checks are configured");
  const { clock } = options;
  const deadline = clock.now() + options.waitMs;
  const pause = options.token ? POLL_MS.withToken : POLL_MS.without;
  for (;;) {
    let next = clock.now() + pause;
    try {
      const verdicts = await look(options, sha, required);
      const undecided = verdicts.some(({ state }) => state === "pending") && verdicts.every(({ state }) => state !== "no");
      if (!undecided || clock.now() >= deadline) return verdicts;
      next = Math.min(next, deadline);
    } catch (error) {
      if (!(error instanceof RateLimited) || error.resetAt > deadline) throw error;
      next = Math.max(error.resetAt, clock.now() + 1_000);
    }
    await clock.sleep(next - clock.now());
  }
}
