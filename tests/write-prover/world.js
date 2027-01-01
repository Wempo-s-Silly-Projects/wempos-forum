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

// The forum the write prover works on: one member of every kind in one
// database, built once. `trying()` runs one request inside a savepoint, says
// which rows it changed, and puts everything back.
import { pathToFileURL } from "node:url";
import { createECDH, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { contractProblems } from "../helpers/contract.js";
import { TestD1, testEnv } from "../helpers/d1.js";
import { readChanges } from "./changes.js";

// Another build to judge instead of this one (say, a checkout of beta).
export const BUILD = resolve(process.env.WRITE_PROVER_BUILD ?? new URL("../..", import.meta.url).pathname);
const load = async (stem) => {
  try {
    return await import(pathToFileURL(join(BUILD, stem + ".js")).href);
  } catch (error) {
    if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    return import(pathToFileURL(join(BUILD, stem + ".ts")).href);
  }
};
const [{ default: worker }, { hashPassword }, { sha256Hex }, { MODULES }, { requestIpHash }] = await Promise.all(
  ["worker", "api/core/passwords", "api/core/crypto", "api/core/modules", "api/core/auth"].map(load));
// Beta seals a parent's address in another file, under another name.
const { forgetOwnerConfig } = await load("api/core/owner-config");
const sealEmail = await load("api/kids/sealed-email").then((module) => module.sealEmail, () => load("api/core/parent-email-box").then((module) => module.sealParentEmail));

export const DAY = 86400;
export const PASSWORD = "correct horse battery";
const PEPPER = "made-up pepper ".repeat(4);
export const TOTP_SECRET = "JBSWY3DPEHPK3PXP";
export const SECRETS = Object.freeze({ relay: "relay ".repeat(8).trim(), automod: "automod-".repeat(5), setup: createHash("sha256").update("setup").digest("hex"), recovery: createHash("sha256").update("recovery").digest("hex") });
export const ORIGIN = "https://forum.test";

// Every kind of member. "other" is whose things the "theirs" cells reach for;
// "blocked" and "other" have a block between them.
export const PEOPLE = Object.freeze({
  owner: { id: 1, role: "admin", totp: true },
  admin: { id: 2, role: "moderator", totp: true },
  "admin-no-2fa": { id: 3, role: "moderator" },
  member: { id: 4 },
  other: { id: 5 },
  blocked: { id: 6 },
  banned: { id: 7 },
  silenced: { id: 8 },
  warned: { id: 9 },
  kid: { id: 10, kid: "live" },
  "paused-kid": { id: 11, kid: "suspended" },
  bystander: { id: 12 },
  colleague: { id: 13, role: "moderator", totp: true },
  "banned-admin": { id: 14, role: "moderator", totp: true },
});
/** Who asks, in the rulebook's words. The rest of PEOPLE only have things done to them. */
export const VIEWERS = Object.freeze(["guest", "member", "blocked", "banned", "silenced", "warned", "kid", "paused-kid", "admin", "admin-no-2fa", "banned-admin", "owner"]);
export const nameOf = (who) => who.replaceAll("-", "_");

// Modules that would answer for the rule under test: holding every newcomer or
// every post is their own cell, not everybody's.
const OFF = new Set(["must-approve-users", "approve-post-count", "newuser-limits", "captcha"]);

// A later statement in the same transaction must not end the savepoint the
// whole try lives in, so a batch is a savepoint of its own.
class NestedD1 extends TestD1 {
  async batch(statements) {
    this.database.exec("SAVEPOINT batch");
    try {
      const results = statements.map((statement) => statement.runSync());
      this.database.exec("RELEASE batch");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK TO batch; RELEASE batch");
      throw error;
    }
  }
}

// Every try is half a minute after the one before, so no short-lived memory
// inside the Worker can carry an answer over.
const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;
const STEP_MS = 30_000;
export const now = () => Math.floor(clock / 1000);

export function inserter(database) {
  // Replacing a member means knowing every table that hangs on one, and SQLite
  // works that out while it reads the statement. Once per statement is enough.
  const statements = new Map();
  const statementFor = (sql) => {
    if (!statements.has(sql)) statements.set(sql, database.prepare(sql));
    return statements.get(sql);
  };
  return (table, row) => {
    const names = Object.keys(row);
    const info = statementFor(`INSERT OR REPLACE INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...Object.values(row));
    return Number(info.lastInsertRowid);
  };
}

// Password hashing is slow on purpose, which proves nothing here: one round
// instead of 100,000 still takes the right password, salt and settings. The real
// rounds are held in tests/account-security.test.js.
function hashInOneRound(subtle) {
  const { deriveBits } = subtle;
  subtle.deriveBits = (algorithm, key, length) => {
    if (algorithm.name !== "PBKDF2") return deriveBits.call(subtle, algorithm, key, length);
    const salt = Buffer.concat([Buffer.from(algorithm.salt), Buffer.from(` ${algorithm.iterations}`)]);
    return deriveBits.call(subtle, { ...algorithm, salt, iterations: 1 }, key, length);
  };
}
hashInOneRound(crypto.subtle);

const forumDb = new NestedD1();
forumDb.migrate();
const { database } = forumDb;
// Wrangler's own list of what was applied.
database.exec("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY, name TEXT, applied_at TEXT)");
export const add = inserter(database);
export const run = (sql, ...values) => database.prepare(sql).run(...values);
export const get = (sql, ...values) => database.prepare(sql).get(...values);
export const all = (sql, ...values) => database.prepare(sql).all(...values);
export { sha256Hex };

/** The parent's address as it is stored on `row` ("kid-request:CODE" or "user:ID"). */
export const sealedEmail = (row) => sealEmail({ PASSWORD_PEPPER: PEPPER }, row, "parent@example.test");

/** How the forum stores the network of one address. */
export const networkHash = (ip) => requestIpHash(new Request(ORIGIN, { headers: { "CF-Connecting-IP": ip } }), { PASSWORD_PEPPER: PEPPER });

/** What a program that acts for `who` on /mcp sends as its key. */
export const agentToken = (who) => `agent-of-${nameOf(who)}-xxxxxxxx`;
const agentTokens = {};

const token = (who) => ("session" + nameOf(who)).padEnd(44, "x").slice(0, 44);
const csrf = (who) => ("csrf" + nameOf(who)).padEnd(32, "x");

/** The stored name of a browser session. */
export const sessionHash = (who) => sha256Hex(token(who));

async function settle() {
  const at = now() - 90 * DAY;
  const { hash, salt, version = 1 } = await hashPassword(PASSWORD, PEPPER);
  for (const [who, { id, role = "member", totp, kid }] of Object.entries(PEOPLE)) {
    add("users", {
      id, username: nameOf(who), username_key: nameOf(who), password_salt: salt, password_hash: hash, password_version: version, created_at: at, role,
      totp_enabled: totp ? 1 : 0, totp_secret: totp ? TOTP_SECRET : null, account_version: 2, accounts_v2_at: at,
    });
    add("member_facts", { user_id: id, country: kid ? "US" : "CA", region: kid ? "FL" : "", age_bracket: kid ? "9-12" : "18+", updated_at: at });
    agentTokens[await sha256Hex(agentToken(who))] = id;
    if (kid) add("kid_accounts", { user_id: id, parent_email: await sealedEmail(`user:${id}`), status: kid, dms_allowed: 1, created_at: at, updated_at: at });
    add("sessions", { token_hash: await sha256Hex(token(who)), user_id: id, csrf_token: csrf(who), created_at: at, expires_at: now() + 365 * DAY });
  }
  add("sessions", { token_hash: await sha256Hex(token("guest")), user_id: null, csrf_token: csrf("guest"), created_at: at, expires_at: now() + 365 * DAY });
  add("bans", { id: 1, user_id: PEOPLE.banned.id, reason: "x", created_by: 1, created_at: at });
  add("bans", { id: 2, user_id: PEOPLE["banned-admin"].id, reason: "x", created_by: 1, created_at: at });
  add("user_silences", { id: 1, user_id: PEOPLE.silenced.id, reason: "loud", created_by: 1, created_at: at, expires_at: now() + 365 * DAY });
  add("mod_cases", { id: 1, public_id: "ABCDEF0001", user_id: PEOPLE.warned.id, created_by: 1, source: "staff", outcome: "warning", points: 1, status: "active", created_at: at });
  add("blocks", { blocker_id: PEOPLE.other.id, blocked_id: PEOPLE.blocked.id, created_at: at });
  for (const { id } of MODULES) add("instance_modules", { id, enabled: OFF.has(id) ? 0 : 1, updated_at: at });
  for (const key of ["kid_accounts_enabled", "allow_users_to_hide_profile"]) add("site_settings", { key: "setting." + key, value: "true", updated_at: at });
  add("site_settings", { key: "setting.kid_consent_inbox", value: "kids@example.test", updated_at: at });
}
await settle();

// Word search keeps its own database.
const searchDb = new NestedD1();
await searchDb.exec(readFileSync(new URL("../../migrations-search/0001_search_index.sql", import.meta.url), "utf8"));

// Counting and remembering, which any request may do whoever asks.
const NOISE = new Set(["known_ips", "crawler_budget", "page_view_counts", "referrer_counts", "guest_cache_gen", "web_vitals_daily", "client_errors", "signup_refusals"]);
// The first use of a 2FA secret stored the old way seals it in its row.
const isSealing = ({ table, before, after }) => table === "users" && Boolean(before?.includes(TOTP_SECRET)) && after?.filter((value) => value !== undefined).length === 1;

const EXPERIMENTS = [{ id: "running", labelKey: "a", descriptionKey: "b", ready: true }];

// Made up from a word, like the other secrets.
const pushKeys = createECDH("prime256v1");
pushKeys.setPrivateKey(createHash("sha256").update("push").digest());

/** The bindings and secrets of one try. `heard` fills with every limiter asked and every letter or call sent. */
function envFor(heard, limitersRefuse) {
  const limiter = (name) => ({ limit: async () => { heard.limits.push(name.replace("_RATE_LIMITER", "").toLowerCase().replaceAll("_", "-")); return { success: !limitersRefuse }; } });
  const env = testEnv({
    SITE_ORIGIN: ORIGIN, FORUM_DB: forumDb, SEARCH_DB: searchDb, REMOVAL_CLOCK: "on", PASSWORD_PEPPER: PEPPER, RELAY_TOKEN: SECRETS.relay, AUTOMOD_ENABLED: "true", AUTOMOD_KEY: SECRETS.automod,
    ACCOUNTS_ORIGIN: "https://accounts.example.test", RESEND_API_KEY: "made up", MAIL_FROM: "forum@example.test",
    SETUP_SECRET: SECRETS.setup, OWNER_RECOVERY_KEY: SECRETS.recovery, AGENT_TOKENS: JSON.stringify(agentTokens), EXPERIMENTS: "on", __experimentRegistry: EXPERIMENTS,
    VAPID_PUBLIC_KEY: pushKeys.getPublicKey("base64url"), VAPID_PRIVATE_KEY: pushKeys.getPrivateKey("base64url"), VAPID_SUBJECT: "mailto:forum@example.test",
  });
  for (const name of Object.keys(env).filter((key) => key.endsWith("_RATE_LIMITER"))) env[name] = limiter(name);
  return env;
}

/** What the browser of `who` sends along. */
export function browserHeaders(who, { withCsrf = true } = {}) {
  return {
    Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Cookie: `__Host-wempo_session=${token(who)}`,
    ...(withCsrf ? { "X-CSRF-Token": csrf(who) } : {}),
  };
}

async function send({ method, path, body, headers, isGuest }, env) {
  const isRaw = body instanceof FormData || ArrayBuffer.isView(body);
  const background = [];
  const reply = await worker.fetch(new Request(ORIGIN + path, {
    method,
    headers: { ...(isRaw || body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: isRaw || body === undefined ? body : JSON.stringify(body),
  }), env, { waitUntil: (task) => background.push(task) });
  const text = await reply.text();
  await Promise.allSettled(background);
  const type = reply.headers.get("Content-Type") ?? "";
  const unwritten = contractProblems({ method, path, status: reply.status, type, body: type.includes("json") ? JSON.parse(text) : text, isGuest, headers: reply.headers });
  return { status: reply.status, text: text.slice(0, 300), unwritten };
}

const NAMES_SOMEBODY = /(?:^|_)(?:user|member|author|creator|reporter|blocker|blocked|follower|followed|owner|from|to|actor|by)(?:_id)?$|^user_[ab]$|^created_by$/;
const tableFacts = new Map();
function factsOf(table) {
  if (!tableFacts.has(table)) {
    const columns = database.prepare("SELECT name, type, pk FROM pragma_table_info(?) ORDER BY cid").all(table);
    const parents = database.prepare('SELECT "table" AS parent, "from" AS child FROM pragma_foreign_key_list(?)').all(table);
    const isPerson = ({ name, type }) => /INT/i.test(type) && (parents.some(({ parent, child }) => parent === "users" && child === name) || NAMES_SOMEBODY.test(name));
    tableFacts.set(table, { columns, parents, people: columns.filter(isPerson).map(({ name }) => name) });
  }
  return tableFacts.get(table);
}

/** Puts a row in, with a new number or a new code when the old one is taken. Its key, or null when there can only be one. */
function addTwin(table, row) {
  const { columns } = factsOf(table);
  const numbered = columns.filter(({ pk }) => pk);
  const fresh = numbered.length === 1 && /INT/i.test(numbered[0].type) && !factsOf(table).people.includes(numbered[0].name) ? { ...row, [numbered[0].name]: null } : row;
  const recoded = Object.fromEntries(Object.entries(fresh).map(([name, value]) => [name, /(?:hash|code|token|public_id)$|^id$/.test(name) && typeof value === "string" ? `${value.slice(0, -1)}${value.endsWith("0") ? "1" : "0"}` : value]));
  for (const twin of [fresh, recoded]) {
    try {
      const names = Object.keys(twin);
      const added = database.prepare(`INSERT INTO "${table}" (${names.map((name) => `"${name}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")}) RETURNING *`).get(...Object.values(twin));
      return `${table} ${numbered.map(({ name }) => added[name]).join(" ")}`;
    } catch (error) {
      if (error.code !== "ERR_SQLITE_ERROR") throw error;
    }
  }
  return null;
}

const STAND_INS = [PEOPLE.bystander.id, PEOPLE.colleague.id, PEOPLE.other.id];
/**
 * For every row in `changes` that names members: the same row about the same
 * thing, but with somebody else in place of one of them, and with the two of
 * them swapped. Somebody else's vote on the same post, say. { key: the row }.
 */
export function addTwins(changes) {
  const twins = new Map();
  for (const { table, op, after } of changes) {
    if (op !== "added" || table === "users") continue;
    const { columns, people } = factsOf(table);
    const row = Object.fromEntries(columns.map(({ name }, at) => [name, after[at]]));
    const named = people.filter((name) => row[name] !== null);
    const standIn = STAND_INS.find((id) => !named.some((name) => row[name] === id));
    const versions = named.map((name) => ({ ...row, [name]: standIn }));
    if (named.length === 2 && row[named[0]] !== row[named[1]]) versions.push({ ...row, [named[0]]: row[named[1]], [named[1]]: row[named[0]] });
    for (const version of versions) {
      const key = addTwin(table, version);
      if (key) twins.set(key, { table, row: version });
    }
  }
  return twins;
}

/**
 * For every row in `changes` that ties a member to something: the same member
 * and something else. Their other bookmark, say. { key: the row }.
 */
export function addSiblings(changes) {
  const siblings = new Map();
  for (const { table, op, after } of changes) {
    if (op !== "added" || table === "users") continue;
    const { columns, parents, people } = factsOf(table);
    const keys = columns.filter(({ pk }) => pk).map(({ name }) => name);
    const row = Object.fromEntries(columns.map(({ name }, at) => [name, after[at]]));
    if (keys.length < 2 || !keys.some((name) => people.includes(name))) continue;
    for (const name of keys.filter((key) => !people.includes(key))) {
      const parent = parents.find(({ child }) => child === name)?.parent;
      const another = parent === "posts" ? anotherPost() : parent ? anotherOne(parent, row[name]) : typeof row[name] === "string" ? `${row[name]}x` : null;
      if (another === null) continue;
      const key = addTwin(table, { ...row, [name]: another });
      if (key) siblings.set(key, { table, row: { ...row, [name]: another } });
    }
  }
  return siblings;
}
const anotherOne = (table, id) => {
  const key = addTwin(table, { ...database.prepare(`SELECT * FROM "${table}" WHERE rowid = ?`).get(id) });
  return key && Number(key.split(" ").at(-1));
};
const anotherPost = () => add("posts", { author_id: PEOPLE.bystander.id, body: "something else", created_at: now() - DAY, last_activity_at: now() - DAY, board: "general", visibility: "public" });

/** Which columns of a changed row are different now. */
export const changedColumns = ({ table, before, after }) => factsOf(table).columns.filter(({ pk }, at) => !pk && after[at] !== undefined && after[at] !== before[at]).map(({ name }) => name);

/** "added posts", "removed sessions", "changed users role". */
export const effectOf = (change) => `${change.op} ${change.table}${change.op === "changed" ? ` ${changedColumns(change).join(", ")}` : ""}`;

/** The members a row names; a member's own row names them. */
const namedIn = ({ table, before, after }) => {
  const { columns, people } = factsOf(table);
  const row = before ?? after;
  return columns.flatMap(({ name }, at) => ((table === "users" ? name === "id" : people.includes(name)) && row[at] ? [row[at]] : []));
};
export const membersIn = (changes) => new Set(changes.flatMap(namedIn));

/** Rows that were there before and only name members this has nothing to do with. */
export const strangersRows = (changes, involved) => changes.filter((change) => {
  const members = change.op === "added" ? [] : namedIn(change);
  return members.length > 0 && !members.some((id) => involved.has(id));
});

/** The thing it hangs on is gone, so it went along. */
export const wentWithParent = ({ table, row }, changes) => factsOf(table).parents.some(({ parent, child }) =>
  changes.some((change) => change.op === "removed" && change.key === `${parent} ${row[child]}`));

/** Does `work` and says which rows it wrote. If one of them is `taken`, all of it is undone. */
export async function rowsOf(work, taken = []) {
  const session = database.createSession();
  database.exec("SAVEPOINT work");
  try {
    const result = await work();
    const changes = readChanges(session.changeset());
    const rows = changes.map(({ key }) => key);
    if (!rows.some((row) => taken.includes(row))) return { result, rows, changes };
    database.exec("ROLLBACK TO work");
    return { result: undefined, rows: [], changes: [] };
  } catch (error) {
    database.exec("ROLLBACK TO work");
    throw error;
  } finally {
    database.exec("RELEASE work");
    session.close();
  }
}

/** A self-hosted forum looks up first whether another website is on the public internet: this one always is. */
const isLookup = (url) => url.startsWith("https://cloudflare-dns.com/");
const PUBLIC_ADDRESS = { Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] };

/**
 * One try. `prepare(ask)` writes what the request needs, or asks for it with
 * `ask(request)`, and returns the request ({ method, path, body, headers }). `web(url)` is what other
 * websites answer, and `after()` is asked about the forum when it said yes. Gives { status, text, unwritten (what the API's
 * document doesn't say, see helpers/contract.js), changes, limits, sent, leftOver }.
 */
export async function trying(prepare, { limitersRefuse = false, web = () => ({ id: "1" }), after } = {}) {
  clock += STEP_MS;
  // Undoing a try also turns back the counter that says whether the settings
  // changed, which no real database does.
  forgetOwnerConfig();
  const heard = { limits: [], sent: [] };
  const webFetch = globalThis.fetch;
  globalThis.fetch = async (input) => { const url = String(input?.url ?? input); heard.sent.push(url); return Response.json(isLookup(url) ? PUBLIC_ADDRESS : web(url)); };
  database.exec("SAVEPOINT trying");
  try {
    const request = await prepare((earlier) => send(earlier, envFor({ limits: [], sent: [] }, false)));
    const session = database.createSession();
    const reply = await send(request, envFor(heard, limitersRefuse));
    const changes = readChanges(session.changeset()).filter((change) => !NOISE.has(change.table) && !isSealing(change));
    session.close();
    return { ...reply, ...heard, changes, leftOver: reply.status < 300 ? after?.() ?? null : null };
  } finally {
    globalThis.fetch = webFetch;
    database.exec("ROLLBACK TO trying; RELEASE trying");
  }
}
