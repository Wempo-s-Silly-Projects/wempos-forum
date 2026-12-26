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

// The community import job runner. The every-minute cron calls
// runImportTick(): one job at a time, one bounded step per tick.
//
//   scanning  -> scanned   (reads the server, writes nothing; waits for the
//                           owner's go on the import page)
//   importing -> done      (reads pages, writes them inside the daily row
//                           budget, then fixes Discord message links)
//   (a NodeBB forum goes through jobs-nodebb.ts, an uploaded backup through
//   jobs-staged.ts; neither has a token)
//   paused    : Discord refused the token or a permission; the owner pastes
//               a new token and resumes. Also when the owner pauses.
//   failed    : something kept breaking (5 ticks in a row) or a bug.
//   cancelled : the owner stopped it.
// When today's budget is spent the job stays 'importing' and waits for the
// next UTC day. Rate limits and Discord outages just wait for the next tick.
import { configuredOrigin } from "../core/site.ts";
import { forumDb, type ForumDb } from "../core/forum-db.ts";
import { canSpend, loadBudget, saveBudget, spend } from "./budget.ts";
import { BudgetSpent, DiscordClient, DiscordError, type FetchImpl } from "./discord/client.ts";
import { importStep, type ImportBatch } from "./discord/import.ts";
import { scanStep } from "./discord/scan.ts";
import type { DiscordMessage } from "./discord/types.ts";
import { discordImageFetcher, drain, TICK_SUBREQUESTS, type DrainContext, type Subrequests } from "./jobs-drain.ts";
import { nodebbTick } from "./jobs-nodebb.ts";
import { stagedImageFetcher, stagedTick } from "./jobs-staged.ts";
import {
  countKilledTick, failure, isStagedSource, MAX_FAILURES, loadRunnableJob, openBotToken, saveJob, takeLease,
  type JobRow, type JobSave, type JobStatus, type Pending, type RunnerState,
} from "./jobs-store.ts";
import { fixupLinksPage, rewriteKnownLinks } from "./links.ts";
import { syncSearchPosts } from "../search-index.ts";
import { ROWS, searchIndexOn } from "./batch.ts";
import type { ImportEnv } from "./writer.ts";

/** Don't start a tick's writing with less than this left today. */
export const MIN_TICK_ROWS = 500;
const LINK_PAGES_PER_TICK = 5;
const LINK_ROWS_PER_PAGE = 300;
const LINK_POSTS_PER_PAGE = 100;
/** A body UPDATE: the row plus its index entries. */
const ROWS_PER_LINK_UPDATE = 3;
const FALLBACK_ORIGIN = "https://wempos-forum.com";

export type TickEnv = ImportEnv & Pick<Env, "PASSWORD_PEPPER"> & { readonly SITE_ORIGIN?: unknown };

export interface TickDeps {
  readonly fetchImpl?: FetchImpl;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly subrequestCap?: number;
}

export interface TickOutcome {
  readonly ran: boolean;
  readonly jobId?: number;
  readonly status?: JobStatus;
  readonly note?: string;
}

const realFetch: FetchImpl = (url, init) => fetch(url, init);

/** A Discord client that stops when the tick's subrequests or a stashed
 *  batch say so, and spots opted-out names in message pages. */
class TickClient extends DiscordClient {
  private readonly tick: { stop: boolean; subrequests: Subrequests };
  private readonly optOutNames: ReadonlySet<string>;
  private readonly optOutIds: Set<string>;

  constructor(
    options: ConstructorParameters<typeof DiscordClient>[0],
    tick: { stop: boolean; subrequests: Subrequests },
    optOutNames: ReadonlySet<string>,
    optOutIds: Set<string>,
  ) {
    super(options);
    this.tick = tick;
    this.optOutNames = optOutNames;
    this.optOutIds = optOutIds;
  }

  override async get(path: string, query: Record<string, string> = {}): Promise<unknown> {
    if (this.tick.stop || this.tick.subrequests.used >= this.tick.subrequests.cap) throw new BudgetSpent();
    const body = await super.get(path, query);
    if (this.optOutNames.size > 0 && path.endsWith("/messages") && Array.isArray(body)) {
      for (const message of body as DiscordMessage[]) {
        const names = [message.author?.username, message.author?.global_name].map((name) => String(name ?? "").toLowerCase());
        if (names.some((name) => name !== "" && this.optOutNames.has(name))) this.optOutIds.add(message.author.id);
      }
    }
    return body;
  }
}

interface Tick {
  readonly env: TickEnv;
  readonly db: ForumDb;
  readonly job: JobRow;
  readonly token: string;
  readonly nowMs: number;
  readonly deps: TickDeps;
  readonly control: { stop: boolean; subrequests: Subrequests };
}

function clientFor(tick: Tick, optOutNames: ReadonlySet<string> = new Set(), optOutIds: Set<string> = new Set()): TickClient {
  const fetchImpl = tick.deps.fetchImpl ?? realFetch;
  const counted: FetchImpl = (url, init) => { tick.control.subrequests.used += 1; return fetchImpl(url, init); };
  return new TickClient({
    token: tick.token, fetchImpl: counted, forumUrl: configuredOrigin(tick.env.SITE_ORIGIN) || FALLBACK_ORIGIN,
    requestCap: tick.control.subrequests.cap, ...(tick.deps.sleep ? { sleep: tick.deps.sleep } : {}),
  }, tick.control, optOutNames, optOutIds);
}

/** What a Discord refusal does to the job. */
export function discordErrorEffect(error: DiscordError): Pick<JobSave, "status" | "lastError"> {
  switch (error.code) {
    case "bad_token":
    case "missing_permission":
    case "not_found":
      return { status: "paused", lastError: error.code };
    case "rate_limited":
    case "discord_down":
      return { lastError: error.code };
    case "invalid_request":
      return { status: "failed", lastError: error.code };
  }
}

async function scanTick(tick: Tick): Promise<JobSave> {
  const { job } = tick;
  const result = await scanStep(clientFor(tick), job.state.scan);
  const state: RunnerState = { ...job.state, scan: result.cursor, summary: result.summary, failures: 0 };
  const base = { fromStatus: job.status, state };
  if (result.error) return { ...base, ...discordErrorEffect(result.error) };
  if (!result.done) return { ...base, lastError: null };
  return {
    ...base, state: { ...state, scan: { ...result.cursor, authors: [] } }, status: "scanned", lastError: null,
    communityName: result.summary.communityName,
  };
}

async function linksTick(tick: Tick): Promise<JobSave> {
  const { job, db } = tick;
  let state = job.state;
  const searchRows = (await searchIndexOn(tick.env)) ? ROWS.searchPerPost : 0;
  const pageRows = LINK_ROWS_PER_PAGE + LINK_POSTS_PER_PAGE * searchRows;
  for (let page = 0; page < LINK_PAGES_PER_TICK; page += 1) {
    const budget = await loadBudget(db, job.id, tick.nowMs);
    if (!canSpend(budget, Math.min(pageRows, Math.floor(budget.limit / 10)))) return { fromStatus: job.status, state: { ...state, waitingForBudget: true } };
    const result = await fixupLinksPage(db, job.id, state.linksAfter);
    // They were indexed with the link token still in the text.
    await syncSearchPosts(tick.env as Env, null, result.changedIds);
    const rows = result.posts * (ROWS_PER_LINK_UPDATE + searchRows) + 1;
    await saveBudget(db, spend(budget, rows), rows, { phase: "links", afterId: result.afterId }, Math.floor(tick.nowMs / 1000));
    state = {
      ...state, linksAfter: result.afterId, waitingForBudget: false,
      counts: {
        ...state.counts,
        linksRewritten: state.counts.linksRewritten + result.counts.rewritten,
        linksOriginal: state.counts.linksOriginal + result.counts.original,
      },
    };
    if (result.done) return { fromStatus: job.status, state, status: "done", lastError: null, wipeToken: true };
  }
  return { fromStatus: job.status, state };
}

function drainContext(tick: Omit<Tick, "token">, userNames: Map<string, string>): DrainContext {
  const fetchImpl = tick.deps.fetchImpl ?? realFetch;
  const fetchImage = tick.job.source !== "discord"
    ? stagedImageFetcher(tick.db, tick.job.id, tick.job.settings.oldSiteUrl, fetchImpl, tick.control.subrequests)
    : discordImageFetcher(fetchImpl, tick.control.subrequests);
  return {
    env: tick.env, jobId: tick.job.id, nowMs: tick.nowMs, creatorId: tick.job.settings.createdBy,
    fetchImage, subrequests: tick.control.subrequests,
    userNames, budgetHit: false, requestsHit: false,
  };
}

async function loadUserNames(db: ForumDb, jobId: number): Promise<Map<string, string>> {
  const result = await db.prepare(
    "SELECT m.source_id, u.username FROM import_members m JOIN users u ON u.id = m.user_id WHERE m.job_id = ? LIMIT 20000",
  ).bind(jobId).all<{ source_id: string; username: string }>();
  return new Map((result.results || []).map((row) => [String(row.source_id), String(row.username)]));
}

async function readTick(tick: Tick): Promise<JobSave> {
  const { job, db } = tick;
  const budget = await loadBudget(db, job.id, tick.nowMs);
  // A small custom budget (tests, tiny forums) still gets to start.
  if (!canSpend(budget, Math.min(MIN_TICK_ROWS, Math.floor(budget.limit / 10)))) return { fromStatus: job.status, state: { ...job.state, waitingForBudget: true } };
  const userNames = await loadUserNames(db, job.id);
  const ctx = drainContext(tick, userNames);
  let state: RunnerState = { ...job.state, waitingForBudget: false };
  if (state.pending) {
    const left = await drain(ctx, state.pending);
    state = { ...state, pending: left, waitingForBudget: ctx.budgetHit };
    if (left) return { fromStatus: job.status, state, lastError: null };
  }
  if (state.importCursor.done) return { fromStatus: job.status, state: { ...state, phase: "links" }, lastError: null };
  const plan = state.scan.plan;
  const optOutIds = new Set(job.settings.optOutIds);
  let stash: Pending | null = null;
  let linksRewritten = 0;
  const sink = async (batch: ImportBatch): Promise<void> => {
    const linked = await rewriteKnownLinks(db, job.id, batch.posts);
    linksRewritten += linked.rewritten;
    const left = await drain(ctx, { batch: { ...batch, posts: linked.posts }, stage: "places", index: 0 });
    if (left) { stash = left; tick.control.stop = true; }
  };
  const client = clientFor(tick, new Set(job.settings.optOutNames), optOutIds);
  const result = await importStep(client, plan, state.importCursor, sink, {
    userNames, optOut: optOutIds, optOutPolicy: job.settings.optOutPolicy, gapHours: job.settings.gapHours,
  });
  state = {
    ...state, importCursor: result.cursor, pending: stash, waitingForBudget: ctx.budgetHit,
    counts: { ...state.counts, messages: state.counts.messages + result.messages, linksRewritten: state.counts.linksRewritten + linksRewritten },
  };
  if (result.error instanceof DiscordError) return { fromStatus: job.status, state, ...discordErrorEffect(result.error) };
  if (result.error) {
    console.error("import tick write failed:", result.error.name);
    return failure(state, job.status, "write_failed");
  }
  if (result.done && !stash) state = { ...state, phase: "links" };
  return { fromStatus: job.status, state: { ...state, failures: 0 }, lastError: null };
}

async function work(tick: Tick): Promise<JobSave> {
  if (tick.job.status === "scanning") return scanTick(tick);
  if (tick.job.state.phase === "links") return linksTick(tick);
  return readTick(tick);
}

/** One step of the active import job, if there is one. */
export async function runImportTick(env: TickEnv, nowMs: number = Date.now(), deps: TickDeps = {}): Promise<TickOutcome> {
  const db = forumDb(env);
  const found = await loadRunnableJob(db);
  if (!found) return { ran: false };
  const nowS = Math.floor(nowMs / 1000);
  if (!(await takeLease(db, found.id, nowS))) return { ran: false, jobId: found.id, note: "busy" };
  const job = await countKilledTick(db, found);
  let save: JobSave;
  try {
    const control = { stop: false, subrequests: { used: 0, cap: deps.subrequestCap ?? TICK_SUBREQUESTS } };
    if (job.state.failures >= MAX_FAILURES) {
      save = { fromStatus: job.status, state: job.state, status: "failed", lastError: "tick_failed" };
    } else if (isStagedSource(job.source)) {
      const plain = { env, db, job, nowMs, deps, control };
      save = await stagedTick(db, job, drainContext(plain, await loadUserNames(db, job.id)), nowMs);
    } else if (job.source === "nodebb") {
      save = await nodebbTick({
        db, job, nowMs, control, ctx: drainContext({ env, db, job, nowMs, deps, control }, await loadUserNames(db, job.id)),
        fetchImpl: deps.fetchImpl ?? realFetch, forumUrl: configuredOrigin(env.SITE_ORIGIN) || FALLBACK_ORIGIN,
        ...(deps.sleep ? { sleep: deps.sleep } : {}),
      });
    } else {
      const token = await openBotToken(env, job.id, job.tokenSealed);
      save = token
        ? await work({ env, db, job, token, nowMs, deps, control })
        : { fromStatus: job.status, state: job.state, status: "paused", lastError: "token_missing" };
    }
  } catch (error) {
    console.error("import tick failed:", error instanceof Error ? error.name : "unknown");
    save = failure(job.state, job.status, "tick_failed");
  }
  try {
    await saveJob(db, job.id, save, nowS);
  } catch (error) {
    // Too big for one value, most likely. The old state still fits.
    console.error("import tick save failed:", error instanceof Error ? error.name : "unknown");
    save = failure(job.state, job.status, "tick_failed");
    await saveJob(db, job.id, save, nowS);
  }
  return { ran: true, jobId: job.id, status: save.status ?? job.status };
}
