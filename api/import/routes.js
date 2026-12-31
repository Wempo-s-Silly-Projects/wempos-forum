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

// "Bring your community in", for the owner only.
//
//   POST /api/admin/import/discord/check   { token }                 the bot's name and servers
//   POST /api/admin/import/discord/start   { token, guildId, gapHours, optOut, optOutPolicy, consent }
//   POST /api/admin/import/nodebb/start    { address, consent }
//   GET  /api/admin/import/status                                    the newest import
//   POST /api/admin/import/go | pause | resume | cancel              resume may bring a new token
//   GET  /api/admin/import/missing.csv                               what couldn't come
// Backups come in through uploads.js.
//
// The bot's token is sealed before it is stored, and no answer ever holds it.
import { requireAdmin } from "../core/auth.js";
import { db, nowSeconds, wroteRow } from "../core/db.js";
import { fail, json, readJson } from "../core/http.js";
import { routesFrom } from "../core/routes.js";
import { siteOrigin } from "../core/site.js";
import { sealBotToken } from "./bot-token.js";
import { loadBudget } from "./budget.js";
import { discordClient } from "./discord/client.js";
import { estimateHere } from "./estimate.js";
import { hasActiveJob, isUploaded, latestJob, newState, startJob } from "./jobs.js";
import { forumAddress, nodebbClient } from "./nodebb/client.js";
import { newNodebbState } from "./nodebb/tick.js";
import { startOwnerWrite } from "./owner.js";
import { refuse, refuseActive, refuseState } from "./refusals.js";
import { importReport, missingCsv } from "./report.js";
import { listOf, SourceError } from "./source.js";
import { oldSiteHost } from "./staged.js";
import { requireForumConsent } from "./uploads.js";

const SNOWFLAKE = /^\d{15,25}$/;
const TOKEN = /^[A-Za-z0-9_.-]{50,120}$/;
const MAX_OPTED_OUT = 1000;
const MAX_SERVERS = 200;
const MAX_ADDRESS = 500;
const DAY_MS = 86_400_000;

// ---- asking the source once, while the owner waits ----

const DISCORD_SAYS = Object.freeze({
  bad_token: "discord says that token doesn't work. copy it again from the Bot page (Reset Token) and paste it here.",
  missing_permission: "the bot can't see something it needs. check it's in your server with View Channels and Read Message History.",
  rate_limited: "discord asked us to slow down. wait a minute and try again.",
  discord_down: "couldn't reach discord right now. try again in a bit.",
  not_found: "discord couldn't find that. is the bot still in your server?",
  invalid_request: "discord didn't like that request. try again, and tell us if it keeps happening.",
});

const NODEBB_SAYS = Object.freeze({
  bad_address: "that has to be your forum's real web address, starting with https://.",
  not_allowed: "that forum only opens for people who are signed in, so there's nothing public to bring over.",
  not_nodebb: "that doesn't look like a NodeBB forum. use the address of its front page.",
  moved: "that address sends people somewhere else. open it, then copy the address you end up on.",
  forum_down: "couldn't reach that forum right now. check the address, or try again in a bit.",
  rate_limited: "that forum asked us to slow down. wait a minute and try again.",
});

/** The bit of a timer's tick (tick.js) that a client needs. */
const oneOff = (request, env, cap, settings = {}) => ({
  requests: { used: 0, cap }, stopped: false, forumUrl: siteOrigin(env, request), job: { settings },
  fetch: (url, init) => fetch(url, init), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

/** Runs `ask`. The source's own refusal becomes a 400 in our words. */
async function orExplain(ask, prefix, says, fallback) {
  try {
    return await ask();
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    const code = says[error.code] ? error.code : fallback;
    return refuse(400, prefix + code, says[code]);
  }
}

function readToken(value) {
  const token = typeof value === "string" ? value.trim() : "";
  if (!TOKEN.test(token)) refuse(400, "import_token_shape", "that doesn't look like a bot token. copy it from the Bot page in the Discord Developer Portal.");
  return token;
}

async function checkBot(request, env) {
  await startOwnerWrite(request, env);
  const client = discordClient(oneOff(request, env, 3), readToken((await readJson(request)).token));
  const [me, guilds] = await orExplain(async () => [await client.get("/users/@me"), await client.get("/users/@me/guilds")],
    "import_", DISCORD_SAYS, "invalid_request");
  const text = (value) => String(value ?? "");
  const servers = listOf(guilds).slice(0, MAX_SERVERS).map(({ id, name }) => ({ id: text(id), name: text(name).slice(0, 100) }));
  return json({ bot: { name: text(me.username).slice(0, 100), id: text(me.id) }, servers: servers.filter(({ id }) => SNOWFLAKE.test(id)) });
}

// ---- starting ----

const isEmpty = (value) => value === undefined || value === null || value === "";

/** People who don't want to come along: one id or name a line. */
export function parseOptOut(value) {
  if (isEmpty(value)) return { ids: [], names: [] };
  if (typeof value !== "string") refuse(400, "import_opt_out", "the opt-out list has to be text, one person per line.");
  const people = value.split("\n").map((line) => line.trim().replace(/^@/, "")).filter(Boolean);
  if (people.length > MAX_OPTED_OUT) refuse(400, "import_opt_out", "the opt-out list can have 1000 people at most.");
  const isId = (person) => SNOWFLAKE.test(person);
  return {
    ids: [...new Set(people.filter(isId))],
    names: [...new Set(people.filter((person) => !isId(person)).map((name) => name.toLowerCase().slice(0, 64)))],
  };
}

function readGap(value) {
  const hours = isEmpty(value) ? 6 : Number(value);
  return Number.isInteger(hours) && hours >= 1 && hours <= 72 ? hours : refuse(400, "import_gap", "pick a gap from 1 to 72 hours.");
}

function readDiscordStart({ token, guildId, gapHours, optOut, optOutPolicy = "anonymise", consent }) {
  const start = { token: readToken(token), guildId };
  if (typeof guildId !== "string" || !SNOWFLAKE.test(guildId)) refuse(400, "import_guild", "pick the server to bring in.");
  const gap = readGap(gapHours);
  const { ids, names } = parseOptOut(optOut);
  if (!["skip", "anonymise"].includes(optOutPolicy)) refuse(400, "import_opt_out_policy", "pick what happens to people who opted out.");
  if (consent?.ownerOfServer !== true || consent.membersTold !== true || consent.noPrivate !== true) {
    refuse(400, "import_consent_required", "tick all three boxes first. they're what makes this ok to do.");
  }
  return { ...start, settings: { guildId, gapHours: gap, optOutIds: ids, optOutNames: names, optOutPolicy } };
}

const signedBy = (user) => ({ createdBy: Number(user.id), consentAt: nowSeconds() });

async function startDiscord(request, env) {
  const { user } = await startOwnerWrite(request, env);
  const { token, guildId, settings } = readDiscordStart(await readJson(request));
  const database = db(env);
  const jobId = await startJob(database, { source: "discord", settings: { ...settings, ...signedBy(user) }, state: newState(guildId) }) ?? refuseActive();
  // Sealed for this very job, so it needs the job's number first.
  await database.prepare("UPDATE import_jobs SET bot_token_sealed = ? WHERE id = ?").bind(await sealBotToken(env, jobId, token), jobId).run();
  return json({ ok: true, jobId }, 201);
}

/** The forum's address, once it has answered the way a NodeBB forum does. */
async function nodebbAddress(request, env, typed) {
  const address = typeof typed === "string" ? typed.trim() : "";
  const oldSiteUrl = address.length <= MAX_ADDRESS && oldSiteHost(address) && forumAddress(address);
  if (!oldSiteUrl) refuse(400, "import_forum_bad_address", NODEBB_SAYS.bad_address);
  const client = nodebbClient(oneOff(request, env, 2, { oldSiteUrl }), 2);
  const config = await orExplain(() => client.get("/api/config"), "import_forum_", NODEBB_SAYS, "not_nodebb");
  if (typeof config?.siteTitle !== "string") refuse(400, "import_forum_not_nodebb", NODEBB_SAYS.not_nodebb);
  return oldSiteUrl;
}

async function startNodebb(request, env) {
  const { user } = await startOwnerWrite(request, env);
  const { address, consent } = await readJson(request);
  requireForumConsent(consent);
  if (await hasActiveJob(db(env))) refuseActive(); // before bothering the old forum
  const oldSiteUrl = await nodebbAddress(request, env, address);
  const state = { ...newState(""), nodebb: newNodebbState(oldSiteUrl) };
  const jobId = await startJob(db(env), { source: "nodebb", settings: { oldSiteUrl, ...signedBy(user) }, state }) ?? refuseActive();
  return json({ ok: true, jobId }, 201);
}

// ---- how it's going ----

/** When today's rows are spent, the next ones come at midnight UTC. */
const nextMidnight = (ms) => new Date((Math.floor(ms / DAY_MS) + 1) * DAY_MS).toISOString();

function scanProgress({ scan, nodebb }) {
  const at = nodebb?.scan ?? scan;
  const [counted, units] = nodebb ? [at.catIndex, at.queue] : [at.countIndex, at.plan.units];
  return { phase: at.phase, places: at.plan.places.length, counted, units: units.length };
}

async function describe(request, env, job) {
  const { state, status, settings } = job;
  const { summary, counts, waitingForBudget, waitingForScanner } = state;
  const { day, used, limit } = await loadBudget(db(env), job.id);
  const isUpload = isUploaded(job.source);
  const isScanning = status === "scanning";
  return {
    id: job.id, source: job.source, status: isUpload && isScanning ? "uploading" : status,
    communityName: job.communityName || summary?.communityName || "", createdAt: job.createdAt, updatedAt: job.updatedAt, lastError: job.lastError,
    ...(isUpload ? { fileBytes: settings.fileBytes, oldSiteUrl: settings.oldSiteUrl } : {}),
    scan: summary, scanProgress: isScanning && !isUpload ? scanProgress(state) : null,
    estimate: summary && !isScanning ? await estimateHere(env, db(env), summary) : null,
    progress: {
      phase: state.phase, messagesRead: counts.messages, totalPosts: summary?.posts ?? 0,
      linksRewritten: counts.linksRewritten, linksOriginal: counts.linksOriginal,
    },
    budget: { day, used, limit }, waitingForBudget, resumesAt: waitingForBudget ? nextMidnight(Date.now()) : null, waitingForScanner,
    report: isScanning || status === "scanned" ? null : await importReport(db(env), job.id),
    forumUrl: siteOrigin(env, request),
  };
}

async function status(request, env) {
  await requireAdmin(request, env, false);
  const job = await latestJob(db(env));
  return json({ job: job && await describe(request, env, job) });
}

async function missingList(request, env) {
  await requireAdmin(request, env, false);
  const job = await latestJob(db(env)) ?? fail(404, "not_found");
  return new Response(await missingCsv(db(env), job.id), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="missing-${job.id}.csv"`, "Cache-Control": "no-store" },
  });
}

// ---- go, pause, resume, cancel ----

/** Moves the job on, if it is still in one of `from`. `set` = [more SQL, ...its values]. */
async function move(env, job, from, to, [set, ...values] = [""]) {
  if (!job || !from.includes(job.status)) refuseState();
  const moved = await db(env).prepare(`UPDATE import_jobs SET status = ?, updated_at = ?${set} WHERE id = ? AND status = ?`)
    .bind(to, nowSeconds(), ...values, job.id, job.status).run();
  if (!wroteRow(moved)) refuseState();
}

/** Where a paused job carries on. A scan that finished meanwhile still waits for the owner's go. */
function resumesAs({ source, state: { scan, importCursor, nodebb, pending } }) {
  if (isUploaded(source)) return "importing";
  if ((nodebb?.scan ?? scan).phase !== "done") return "scanning";
  const hasStarted = nodebb ? nodebb.piece > 1 || nodebb.importCursor.started : importCursor.started;
  return hasStarted || pending ? "importing" : "scanned";
}

const CLEAR_ERROR = ", last_error = NULL";

async function resumeDiscord(request, env, job) {
  const { token } = await readJson(request);
  if (job?.status !== "paused") refuseState();
  if (isEmpty(token) && !job.tokenSealed) refuse(400, "import_token_needed", "paste the bot token again to carry on.");
  const sealed = isEmpty(token) ? job.tokenSealed : await sealBotToken(env, job.id, readToken(token));
  await move(env, job, ["paused"], resumesAs(job), [`, bot_token_sealed = ?${CLEAR_ERROR}`, sealed]);
}

const ACTIONS = Object.freeze({
  go: (request, env, job) => move(env, job, ["scanned"], "importing"),
  // While a backup is coming in, there is nothing to pause.
  pause: (request, env, job) => move(env, job, isUploaded(job?.source) ? ["importing"] : ["scanning", "importing"], "paused"),
  resume: (request, env, job) => (!job || job.source === "discord" ? resumeDiscord(request, env, job)
    : move(env, job, ["paused"], resumesAs(job), [CLEAR_ERROR])),
  async cancel(request, env, job) {
    await move(env, job, ["scanning", "scanned", "importing", "paused"], "cancelled", [", bot_token_sealed = NULL"]);
    await db(env).prepare("DELETE FROM import_stage WHERE job_id = ?").bind(job.id).run();
  },
});

async function control(request, env, ctx, action) {
  await startOwnerWrite(request, env);
  await ACTIONS[action](request, env, await latestJob(db(env)));
  return json({ ok: true });
}

export const handleImportRoutes = routesFrom([
  { path: /^\/api\/admin\/import\/status$/, GET: status },
  { path: /^\/api\/admin\/import\/missing\.csv$/, GET: missingList },
  { path: /^\/api\/admin\/import\/discord\/check$/, POST: checkBot },
  { path: /^\/api\/admin\/import\/discord\/start$/, POST: startDiscord },
  { path: /^\/api\/admin\/import\/nodebb\/start$/, POST: startNodebb },
  { path: /^\/api\/admin\/import\/(go|pause|resume|cancel)$/, POST: control },
]);
