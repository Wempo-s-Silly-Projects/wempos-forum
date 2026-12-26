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

// Owner-only routes for "bring your community in" (Discord first). The
// owner's bot token comes in on check/start/resume, is sealed at rest
// (jobs-store.ts) and is never sent back by any route.
//
//   POST /api/admin/import/discord/check   {token}       bot name + servers
//   POST /api/admin/import/discord/start   {token, guildId, gapHours,
//                                           optOut, optOutPolicy, consent}
//   POST /api/admin/import/nodebb/start    {address, consent}  no token: read
//                                           as a guest over its public API
//   GET  /api/admin/import/status                        the newest job
//   POST /api/admin/import/go | pause | resume {token?} | cancel
//   GET  /api/admin/import/missing.csv                   what couldn't come
//   /api/admin/import/upload/*: old-forum backups (upload-routes.ts)
import { assertNotBanned, requireAdmin } from "../core/auth.ts";
import { forumDb, type ForumDb } from "../core/forum-db.ts";
import { HttpError, json, rateLimit, readJson } from "../core/http.ts";
import { configuredOrigin } from "../core/site.ts";
import { searchIndexOn } from "./batch.ts";
import { databaseBytes, loadBudget } from "./budget.ts";
import { DiscordClient, DiscordError, type FetchImpl } from "./discord/client.ts";
import { estimateImport } from "./jobs-estimate.ts";
import { newNodebbState } from "./jobs-nodebb.ts";
import { oldSiteHost } from "./jobs-staged.ts";
import { NodebbClient, NodebbError, normaliseBaseUrl } from "./nodebb/client.ts";
import { handleUploadRoutes, readForumConsent } from "./upload-routes.ts";
import {
  hasActiveJob, isStagedSource, loadLatestJob, newRunnerState, sealBotToken, type JobRow, type JobStatus, type RunnerState,
} from "./jobs-store.ts";
import { missingCsv, importReport } from "./report.ts";

const NO_STORE = { "Cache-Control": "no-store" };
const TOKEN = /^[A-Za-z0-9_.-]{50,120}$/;
const SNOWFLAKE = /^\d{15,25}$/;
const MAX_OPT_OUT_LINES = 1000;
const NAME_MAX = 64;
const GAP_MIN = 1;
const GAP_MAX = 72;
const GAP_DEFAULT = 6;
const CHECK_REQUESTS = 3;
const MAX_SERVERS = 200;

const fail = (status: number, code: string, message: string): HttpError =>
  new HttpError(status, message, {}, { error: message, code });

const DISCORD_MESSAGES: Readonly<Record<string, string>> = {
  bad_token: "discord says that token doesn't work. copy it again from the Bot page (Reset Token) and paste it here.",
  missing_permission: "the bot can't see something it needs. check it's in your server with View Channels and Read Message History.",
  rate_limited: "discord asked us to slow down. wait a minute and try again.",
  discord_down: "couldn't reach discord right now. try again in a bit.",
  not_found: "discord couldn't find that. is the bot still in your server?",
  invalid_request: "discord didn't like that request. try again, and tell us if it keeps happening.",
};

function discordFail(error: unknown): HttpError {
  if (error instanceof DiscordError) return fail(400, "import_" + error.code, DISCORD_MESSAGES[error.code] ?? DISCORD_MESSAGES.invalid_request as string);
  throw error;
}

function readToken(value: unknown): string {
  const token = typeof value === "string" ? value.trim() : "";
  if (!TOKEN.test(token)) throw fail(400, "import_token_shape", "that doesn't look like a bot token. copy it from the Bot page in the Discord Developer Portal.");
  return token;
}

const realFetch: FetchImpl = (url, init) => fetch(url, init);

function forumOrigin(env: Env, url: URL): string {
  return configuredOrigin((env as { SITE_ORIGIN?: unknown }).SITE_ORIGIN) || url.origin;
}

async function owner(request: Request, env: Env, mutating: boolean): Promise<number> {
  const session = await requireAdmin(request, env, mutating);
  if (mutating) {
    await assertNotBanned(env, session.user.id);
    await rateLimit(request, env, "write", "import:" + session.user.id);
  }
  return Number(session.user.id);
}

async function check(request: Request, env: Env, url: URL): Promise<Response> {
  await owner(request, env, true);
  const body = await readJson(request);
  const token = readToken(body.token);
  const client = new DiscordClient({ token, fetchImpl: realFetch, forumUrl: forumOrigin(env, url), requestCap: CHECK_REQUESTS });
  try {
    const me = await client.get("/users/@me") as { username?: unknown; id?: unknown };
    const guilds = await client.get("/users/@me/guilds");
    const servers = (Array.isArray(guilds) ? guilds : []).slice(0, MAX_SERVERS)
      .map((g: { id?: unknown; name?: unknown }) => ({ id: String(g.id ?? ""), name: String(g.name ?? "").slice(0, 100) }))
      .filter((g) => SNOWFLAKE.test(g.id));
    return json({ bot: { name: String(me.username ?? "").slice(0, 100), id: String(me.id ?? "") }, servers }, 200, NO_STORE);
  } catch (error) {
    throw discordFail(error);
  }
}

export interface OptOut { readonly ids: string[]; readonly names: string[] }

/** One Discord user id or name per line; "@" and blanks are dropped. */
export function parseOptOut(value: unknown): OptOut {
  if (value === undefined || value === null || value === "") return { ids: [], names: [] };
  if (typeof value !== "string") throw fail(400, "import_opt_out", "the opt-out list has to be text, one person per line.");
  const lines = value.split(/\r?\n/).map((line) => line.trim().replace(/^@/, "")).filter((line) => line !== "");
  if (lines.length > MAX_OPT_OUT_LINES) throw fail(400, "import_opt_out", "the opt-out list can have 1000 people at most.");
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const line of lines) {
    if (SNOWFLAKE.test(line)) ids.add(line);
    else names.add(line.toLowerCase().slice(0, NAME_MAX));
  }
  return { ids: [...ids], names: [...names] };
}

function readGap(value: unknown): number {
  if (value === undefined || value === null || value === "") return GAP_DEFAULT;
  const gap = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(gap) || gap < GAP_MIN || gap > GAP_MAX) throw fail(400, "import_gap", "pick a gap from 1 to 72 hours.");
  return gap;
}

function readConsent(value: unknown): void {
  const c = value && typeof value === "object" ? value as Record<string, unknown> : {};
  if (c.ownerOfServer !== true || c.membersTold !== true || c.noPrivate !== true) {
    throw fail(400, "consent_required", "tick all three boxes first. they're what makes this ok to do.");
  }
}

async function start(request: Request, env: Env): Promise<Response> {
  const ownerId = await owner(request, env, true);
  const body = await readJson(request);
  const token = readToken(body.token);
  const guildId = typeof body.guildId === "string" && SNOWFLAKE.test(body.guildId) ? body.guildId : null;
  if (!guildId) throw fail(400, "import_guild", "pick the server to bring in.");
  const gapHours = readGap(body.gapHours);
  const optOut = parseOptOut(body.optOut);
  const optOutPolicy = body.optOutPolicy === "skip" ? "skip" : body.optOutPolicy === undefined || body.optOutPolicy === "anonymise" ? "anonymise" : null;
  if (!optOutPolicy) throw fail(400, "import_opt_out_policy", "pick what happens to people who opted out.");
  readConsent(body.consent);
  const db = forumDb(env);
  if (await hasActiveJob(db)) throw fail(409, "import_active", "an import is already going. finish or cancel it first.");
  const now = Math.floor(Date.now() / 1000);
  const settings = { guildId, gapHours, optOutIds: optOut.ids, optOutNames: optOut.names, optOutPolicy, createdBy: ownerId, consentAt: now };
  const inserted = await db.prepare(
    "INSERT INTO import_jobs (source, status, community_name, settings_json, runner_json, created_at, updated_at) " +
      "VALUES ('discord', 'scanning', '', ?, ?, ?, ?)",
  ).bind(JSON.stringify(settings), JSON.stringify(newRunnerState(guildId)), now, now).run();
  const jobId = Number(inserted.meta.last_row_id);
  await db.prepare("UPDATE import_jobs SET bot_token_sealed = ? WHERE id = ?").bind(await sealBotToken(env, jobId, token), jobId).run();
  return json({ ok: true, jobId }, 201, NO_STORE);
}

const NODEBB_MESSAGES: Readonly<Record<string, string>> = {
  bad_address: "that has to be your forum's real web address, starting with https://.",
  not_allowed: "that forum only opens for people who are signed in, so there's nothing public to bring over.",
  not_nodebb: "that doesn't look like a NodeBB forum. use the address of its front page.",
  moved: "that address sends people somewhere else. open it, then copy the address you end up on.",
  forum_down: "couldn't reach that forum right now. check the address, or try again in a bit.",
  rate_limited: "that forum asked us to slow down. wait a minute and try again.",
};
const ADDRESS_MAX = 500;
const CONFIG_REQUESTS = 2;

function nodebbFail(error: unknown): HttpError {
  if (!(error instanceof NodebbError)) throw error;
  const code = NODEBB_MESSAGES[error.code] ? error.code : "not_nodebb";
  return fail(400, "import_forum_" + code, NODEBB_MESSAGES[code] as string);
}

/** The forum's address, once it has answered like a NodeBB forum does. */
async function checkNodebb(raw: unknown, forumUrl: string): Promise<string> {
  try {
    const address = typeof raw === "string" ? raw.trim() : "";
    if (address.length > ADDRESS_MAX || !oldSiteHost(address)) throw new NodebbError("bad_address", 0, "");
    const baseUrl = normaliseBaseUrl(address);
    const client = new NodebbClient({ baseUrl, fetchImpl: realFetch, forumUrl, requestCap: CONFIG_REQUESTS });
    const config = await client.get("/api/config") as { relative_path?: unknown; siteTitle?: unknown } | null;
    if (!config || typeof config !== "object" || typeof config.siteTitle !== "string") throw new NodebbError("not_nodebb", 200, "/api/config");
    return baseUrl;
  } catch (error) {
    throw nodebbFail(error);
  }
}

async function startNodebb(request: Request, env: Env, url: URL): Promise<Response> {
  const ownerId = await owner(request, env, true);
  const body = await readJson(request);
  readForumConsent(body.consent);
  const db = forumDb(env);
  const busy = () => fail(409, "import_active", "an import is already going. finish or cancel it first.");
  if (await hasActiveJob(db)) throw busy();
  const oldSiteUrl = await checkNodebb(body.address, forumOrigin(env, url));
  if (await hasActiveJob(db)) throw busy();
  const now = Math.floor(Date.now() / 1000);
  const inserted = await db.prepare(
    "INSERT INTO import_jobs (source, status, community_name, settings_json, runner_json, created_at, updated_at) " +
      "VALUES ('nodebb', 'scanning', '', ?, ?, ?, ?)",
  ).bind(
    JSON.stringify({ oldSiteUrl, createdBy: ownerId, consentAt: now }),
    JSON.stringify({ ...newRunnerState(""), nodebb: newNodebbState(oldSiteUrl) }), now, now,
  ).run();
  return json({ ok: true, jobId: Number(inserted.meta.last_row_id) }, 201, NO_STORE);
}

/** Next 00:00 UTC after nowMs, as ISO text. */
export function nextUtcMidnight(nowMs: number): string {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

function scanProgress({ scan, nodebb }: RunnerState): Record<string, unknown> {
  if (nodebb) return { phase: nodebb.scan.phase, places: nodebb.scan.plan.places.length, counted: nodebb.scan.catIndex, units: nodebb.scan.queue.length };
  return { phase: scan.phase, places: scan.plan.places.length, counted: scan.countIndex, units: scan.plan.units.length };
}

async function describe(env: Env, db: ForumDb, job: JobRow, origin: string): Promise<Record<string, unknown>> {
  const { state } = job;
  const summary = state.summary;
  const budget = await loadBudget(db, job.id);
  const estimate = summary && job.status !== "scanning"
    ? estimateImport(summary, { searchOn: await searchIndexOn(env), dbBytes: await databaseBytes(db) })
    : null;
  const report = job.status === "scanning" || job.status === "scanned" ? null : await importReport(db, job.id);
  const staged = isStagedSource(job.source);
  return {
    id: job.id,
    source: job.source,
    // An old-forum upload still coming in is 'scanning' in the table.
    status: staged && job.status === "scanning" ? "uploading" : job.status,
    communityName: job.communityName || summary?.communityName || "",
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    lastError: job.lastError,
    ...(staged ? { fileBytes: job.settings.fileBytes, oldSiteUrl: job.settings.oldSiteUrl } : {}),
    scan: summary,
    scanProgress: job.status === "scanning" && !staged ? scanProgress(state) : null,
    estimate,
    progress: {
      phase: state.phase,
      messagesRead: state.counts.messages,
      totalPosts: summary?.posts ?? 0,
      linksRewritten: state.counts.linksRewritten,
      linksOriginal: state.counts.linksOriginal,
    },
    budget: { day: budget.day, used: budget.used, limit: budget.limit },
    waitingForBudget: state.waitingForBudget,
    resumesAt: state.waitingForBudget ? nextUtcMidnight(Date.now()) : null,
    report,
    forumUrl: origin,
  };
}

async function status(request: Request, env: Env, url: URL): Promise<Response> {
  await owner(request, env, false);
  const db = forumDb(env);
  const job = await loadLatestJob(db);
  return json({ job: job ? await describe(env, db, job, forumOrigin(env, url)) : null }, 200, NO_STORE);
}

/** Moves the newest job from one of `from` to `to`. 409 otherwise. */
async function move(db: ForumDb, from: readonly JobStatus[], to: JobStatus, extraSql = "", binds: unknown[] = []): Promise<JobRow> {
  const job = await loadLatestJob(db);
  if (!job || !from.includes(job.status)) throw fail(409, "import_wrong_state", "the import isn't in a state where that works. reload the page?");
  const now = Math.floor(Date.now() / 1000);
  const result = await db.prepare(
    "UPDATE import_jobs SET status = ?, updated_at = ?" + extraSql + " WHERE id = ? AND status = ?",
  ).bind(to, now, ...binds, job.id, job.status).run();
  if (Number(result.meta?.changes) !== 1) throw fail(409, "import_wrong_state", "the import isn't in a state where that works. reload the page?");
  return job;
}

/** Uploaded backups: pause only while importing, resume needs no token,
 *  and a cancel drops the staged pieces right away. */
async function stagedControl(db: ForumDb, job: JobRow, action: string): Promise<void> {
  if (action === "go") await move(db, ["scanned"], "importing");
  else if (action === "pause") await move(db, ["importing"], "paused");
  else if (action === "resume") await move(db, ["paused"], "importing", ", last_error = NULL");
  else {
    await move(db, ["scanning", "scanned", "importing", "paused"], "cancelled");
    await db.prepare("DELETE FROM import_stage WHERE job_id = ?").bind(job.id).run();
  }
}

/** Where a paused job goes on from. A scan that finished while the owner was
 *  pausing still waits for their go: nothing is written before that. */
function resumeTo({ scan, importCursor, nodebb, pending }: RunnerState): JobStatus {
  if ((nodebb?.scan.phase ?? scan.phase) !== "done") return "scanning";
  const started = nodebb ? nodebb.piece > 1 || nodebb.importCursor.started : importCursor.started;
  return started || pending ? "importing" : "scanned";
}

/** NodeBB: nothing secret to paste, so resume just carries on where it was. */
async function nodebbControl(db: ForumDb, job: JobRow, action: string): Promise<void> {
  if (action === "pause") await move(db, ["scanning", "importing"], "paused");
  else if (action === "resume") await move(db, ["paused"], resumeTo(job.state), ", last_error = NULL");
  else await stagedControl(db, job, action);
}

async function control(request: Request, env: Env, action: string): Promise<Response> {
  await owner(request, env, true);
  const db = forumDb(env);
  const latest = await loadLatestJob(db);
  if (latest && isStagedSource(latest.source)) await stagedControl(db, latest, action);
  else if (latest?.source === "nodebb") await nodebbControl(db, latest, action);
  else if (action === "go") await move(db, ["scanned"], "importing");
  else if (action === "pause") await move(db, ["scanning", "importing"], "paused");
  else if (action === "cancel") await move(db, ["scanning", "scanned", "importing", "paused"], "cancelled", ", bot_token_sealed = NULL");
  else {
    const body = await readJson(request);
    const job = await loadLatestJob(db);
    if (!job || job.status !== "paused") throw fail(409, "import_wrong_state", "the import isn't in a state where that works. reload the page?");
    const back = resumeTo(job.state);
    if (body.token !== undefined && body.token !== "") {
      const sealed = await sealBotToken(env, job.id, readToken(body.token));
      await move(db, ["paused"], back, ", bot_token_sealed = ?, last_error = NULL", [sealed]);
    } else {
      if (!job.tokenSealed) throw fail(400, "import_token_needed", "paste the bot token again to carry on.");
      await move(db, ["paused"], back, ", last_error = NULL");
    }
  }
  return json({ ok: true }, 200, NO_STORE);
}

async function missingList(request: Request, env: Env): Promise<Response> {
  await owner(request, env, false);
  const db = forumDb(env);
  const job = await loadLatestJob(db);
  if (!job) throw fail(404, "not_found", "couldn't find that.");
  return new Response(await missingCsv(db, job.id), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": "attachment; filename=\"missing-" + job.id + ".csv\"",
      ...NO_STORE,
    },
  });
}

const CONTROL = /^\/api\/admin\/import\/(go|pause|resume|cancel)$/;

export async function handleImportRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (!path.startsWith("/api/admin/import/")) return null;
  if (path === "/api/admin/import/status") return method === "GET" ? status(request, env, url) : null;
  if (path === "/api/admin/import/missing.csv") return method === "GET" ? missingList(request, env) : null;
  if (path.startsWith("/api/admin/import/upload/")) return handleUploadRoutes(request, env, url, path, method);
  if (method !== "POST") return null;
  if (path === "/api/admin/import/discord/check") return check(request, env, url);
  if (path === "/api/admin/import/discord/start") return start(request, env);
  if (path === "/api/admin/import/nodebb/start") return startNodebb(request, env, url);
  const action = path.match(CONTROL);
  return action ? control(request, env, action[1] as string) : null;
}
