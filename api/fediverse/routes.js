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

// Fediverse routes.
//
// handleFediverse (ahead of the browser check, because other servers can't
// pass one): WebFinger, NodeInfo, the actors, post objects, collections and
// every inbox. While the module is off or the forum needs a sign-in, they're
// addresses like any other that doesn't exist.
//
// handleFediverseApiRoutes (under /api, normal sessions and CSRF; 404 while the
// module is off):
//   GET      /api/admin/fediverse/status           what waits, who follows (staff)
//   POST     /api/admin/fediverse/sweep            run the sweep now (staff)
//   POST     /api/admin/fediverse/recall           stop for good: a Delete for every post, then off (owner)
//   GET      /api/admin/fediverse/remote-posts     outside posts by status (staff)
//   POST     /api/admin/fediverse/remote-posts/<id>/(approve|hide|restore)
//   GET/POST /api/admin/fediverse/blocks, DELETE /api/admin/fediverse/blocks/<id>
//   GET      /api/admin/fediverse/followers, DELETE /api/admin/fediverse/followers/<id>
//   GET/PUT  /api/me/fediverse                     a member's own choice (out until they say yes)
//   GET      /api/posts/<id>/fediverse-replies     visible outside replies under a thread
//   GET      /api/fediverse/boards/<board>         visible outside threads in a board
//   GET      /api/fediverse/remote-posts/<id>      one visible outside thread
import { siteName } from "../branding.js";
import { readSession, requireAdmin, requireSignedInRead, requireStaff } from "../core/auth.js";
import { BOARDS } from "../core/boards.js";
import { db, isoTime, nowSeconds, rows } from "../core/db.js";
import { HttpError, json, rateLimit, readJson } from "../core/http.js";
import { assertNotKidAccount, isKidAccount } from "../core/kid-limits.js";
import { requireViewablePost } from "../core/post-access.js";
import { routesFrom } from "../core/routes.js";
import { getSetting } from "../core/settings.js";
import { DEFAULT_SOURCE_REPO } from "../core/site.js";
import { publicChainSql } from "../core/visibility.js";
import { startMemberWrite, startStaffWrite, startWith } from "../core/writers.js";
import { applyWordFilter } from "../filter.js";
import { filterWords } from "../filterstore.js";
import { AP_CONTEXT, apJson, domainOf, federationLive, isRecalling, originOf, safeRemoteUrl, wantsActivityJson } from "./core.js";
import { handleInbox, remoteActor } from "./inbox.js";
import {
  activityId, boardActor, boardActorId, createActivity, isFederatedBoard, loadFederatable, loadFederatingMember, loadOneFederatable,
  memberActor, memberOldEnoughSql, postObject, postObjectId, siteActor, siteActorId, withContext, wrapForGroup,
} from "./objects.js";
import { boardFollowerInboxes, enqueueDelivery, recallEverything, sweepFediverse } from "./outbox.js";

const OUTBOX_SIZE = 20;
const LIST_SIZE = 200;
const NODEINFO_SCHEMA = "http://nodeinfo.diaspora.software/ns/schema/2.1";

const plain = (status, text) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
const notFound = () => plain(404, "not found");

// --- what other servers ask for ---------------------------------------------------

function openJson(type, seconds, data) {
  const answer = apJson(data, 200, { "Cache-Control": `public, max-age=${seconds}` });
  answer.headers.set("Content-Type", type);
  return answer;
}

const finger = (name, host, actorId, page) => openJson("application/jrd+json; charset=utf-8", 300, {
  subject: `acct:${name}@${host}`, aliases: [actorId, page],
  links: [
    { rel: "self", type: "application/activity+json", href: actorId },
    { rel: "http://webfinger.net/rel/profile-page", type: "text/html", href: page },
  ],
});

// The name in acct:name@this-forum, or in one of our own addresses.
function askedName(origin, host, resource) {
  const acct = /^acct:[!@]?([^@\s]+)@([^@\s]+)$/i.exec(resource);
  if (acct) return acct[2].toLowerCase() === host ? acct[1] : null;
  if (resource.startsWith(boardActorId(origin, ""))) return resource.slice(boardActorId(origin, "").length);
  return [siteActorId(origin), origin, origin + "/"].includes(resource) ? host : null;
}

async function webfinger(env, origin, url) {
  const { host } = new URL(origin);
  const name = askedName(origin, host, (url.searchParams.get("resource") ?? "").trim());
  if (!name) return notFound();
  if (name.toLowerCase() === host) return finger(host, host, siteActorId(origin), origin + "/");
  const board = name.toLowerCase();
  if (isFederatedBoard(board)) return finger(board, host, boardActorId(origin, board), origin + "/c/" + board);
  const member = await loadFederatingMember(env, { username: name });
  return member ? finger(member.username, host, `${origin}/ap/u/${member.id}`, `${origin}/users/${encodeURIComponent(member.username)}`) : notFound();
}

// No member or post counts: the schema doesn't need them, and counting reads
// every row for every robot that asks.
const nodeinfo = async (env, origin) => openJson(`application/json; profile="${NODEINFO_SCHEMA}#"`, 1800, {
  version: "2.1",
  software: { name: "wempos-forum", version: String(env.VERSION || "dev").toLowerCase(), repository: DEFAULT_SOURCE_REPO, homepage: origin },
  protocols: ["activitypub"], services: { inbound: [], outbound: [] },
  openRegistrations: !(await getSetting(env, "invite_only")),
  usage: { users: {} }, metadata: { nodeName: await siteName(env) },
});

const collection = (id, total, items) => apJson({
  "@context": AP_CONTEXT, id, type: "OrderedCollection", totalItems: total, ...(items ? { orderedItems: items } : {}),
});

async function boardOutbox(env, origin, board) {
  const sent = await rows(db(env).prepare(
    "SELECT post_id FROM fedi_ledger WHERE board = ? AND state = 'live' AND post_id = root_id ORDER BY post_id DESC LIMIT ?",
  ).bind(board, OUTBOX_SIZE));
  const live = await loadFederatable(env, sent.map((row) => Number(row.post_id)));
  const items = sent.flatMap((row) => live.get(Number(row.post_id)) ?? []).map((post) => {
    const item = wrapForGroup(origin, board, createActivity(origin, post, "Create", 0), post.id + "-outbox");
    delete item["@context"];
    return item;
  });
  return collection(boardActorId(origin, board) + "/outbox", items.length, items);
}

async function boardPage(env, origin, board, part) {
  if (!isFederatedBoard(board)) return notFound();
  const id = boardActorId(origin, board);
  if (!part) return apJson(await boardActor(env, origin, board));
  if (part === "outbox") return boardOutbox(env, origin, board);
  if (part !== "followers") return collection(`${id}/${part}`, 0, []);
  const count = await db(env).prepare("SELECT COUNT(*) AS n FROM fedi_followers WHERE board = ?").bind(board).first();
  return collection(id + "/followers", Number(count.n));
}

async function memberPage(env, origin, by, part) {
  const member = await loadFederatingMember(env, by);
  if (!member) return notFound();
  return part ? collection(`${origin}/ap/u/${member.id}/${part}`, 0, []) : apJson(await memberActor(env, origin, member));
}

async function postPage(env, origin, postId) {
  const post = await loadOneFederatable(env, postId);
  if (post) {
    const words = { lemmy: "https://join-lemmy.org/ns#", commentsEnabled: "lemmy:commentsEnabled", stickied: "lemmy:stickied" };
    return apJson({ "@context": [AP_CONTEXT, words], ...postObject(origin, post) });
  }
  const sent = await db(env).prepare("SELECT state FROM fedi_ledger WHERE post_id = ?").bind(postId).first();
  if (sent?.state !== "deleted") return notFound();
  return apJson({ "@context": AP_CONTEXT, id: postObjectId(origin, postId), type: "Tombstone" }, 410, { "Cache-Control": "no-store" });
}

async function postReplies(env, origin, postId) {
  if (!(await loadOneFederatable(env, postId))) return notFound();
  const replies = await rows(db(env).prepare("SELECT id FROM posts WHERE parent_id = ? ORDER BY id LIMIT 100").bind(postId));
  const live = await loadFederatable(env, replies.map((row) => Number(row.id)));
  const items = [...live.keys()].sort((a, b) => a - b).map((id) => postObjectId(origin, id));
  return collection(postObjectId(origin, postId) + "/replies", items.length, items);
}

// An activity we sent, asked for again: only a Create or Update of a post that
// may still federate.
async function sentActivity(env, origin, verb, postId, version) {
  const post = await loadOneFederatable(env, postId);
  return post ? apJson(withContext(createActivity(origin, post, verb === "create" ? "Create" : "Update", version))) : notFound();
}

const INBOX = /^\/ap\/(?:inbox|actor\/inbox|c\/[a-z0-9-]+\/inbox|u\/\d+\/inbox)$/;
const ID = "([1-9][0-9]{0,14})";

const PAGES = [
  [/^\/\.well-known\/webfinger$/, webfinger],
  [/^\/\.well-known\/nodeinfo$/, (env, origin) => openJson("application/json", 1800, { links: [{ rel: NODEINFO_SCHEMA, href: origin + "/nodeinfo/2.1" }] })],
  [/^\/nodeinfo\/2\.1$/, nodeinfo],
  [/^\/ap\/actor$/, async (env, origin) => apJson(await siteActor(env, origin, await siteName(env)))],
  [/^\/ap\/actor\/outbox$/, (env, origin) => collection(siteActorId(origin) + "/outbox", 0, [])],
  [/^\/ap\/c\/([a-z0-9-]+)(?:\/(outbox|followers|featured|moderators))?$/, (env, origin, url, board, part) => boardPage(env, origin, board, part)],
  [new RegExp(`^/ap/u/${ID}(?:/(outbox|followers|following))?$`), (env, origin, url, id, part) => memberPage(env, origin, { id: Number(id) }, part)],
  [new RegExp(`^/ap/p/${ID}$`), (env, origin, url, id) => postPage(env, origin, Number(id))],
  [new RegExp(`^/ap/p/${ID}/replies$`), (env, origin, url, id) => postReplies(env, origin, Number(id))],
  [new RegExp(`^/ap/a/(create|update)/${ID}-(\\d{1,9})$`), (env, origin, url, verb, id, version) => sentActivity(env, origin, verb, Number(id), Number(version))],
];
// The forum's own pages, when a server asks for them as ActivityPub.
const NEGOTIATED = [
  [new RegExp(`^/posts/${ID}$`), (env, origin, url, id) => postPage(env, origin, Number(id))],
  [/^\/c\/([a-z0-9-]+)$/, (env, origin, url, board) => boardPage(env, origin, board)],
  [/^\/users\/([^/]+)$/, (env, origin, url, name) => memberPage(env, origin, { username: decodedName(name) })],
];

function decodedName(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
}

const isOurs = (path) => path.startsWith("/ap/") || path.startsWith("/nodeinfo/") || path === "/.well-known/webfinger" || path === "/.well-known/nodeinfo";

export async function handleFediverse(request, env, url) {
  const { pathname } = url;
  const reading = request.method === "GET" || request.method === "HEAD";
  const ours = isOurs(pathname);
  const pages = ours ? PAGES : reading && wantsActivityJson(request) ? NEGOTIATED : [];
  const [match, answer] = pages.map(([shape, page]) => [shape.exec(pathname), page]).find(([found]) => found) ?? [];
  if (!ours && !match) return null;
  if (!(await federationLive(env))) return null;
  if (request.method === "POST" && INBOX.test(pathname)) return handleInbox(request, env);
  if (!match) return notFound();
  if (!reading) return plain(405, "method not allowed");
  await rateLimit(request, env, "read");
  return answer(env, originOf(env), url, ...match.slice(1));
}

// --- forum API --------------------------------------------------------------------------

const REMOTE_COLUMNS =
  "r.id, r.ap_id, r.actor_id, a.handle, a.name, r.board, r.root_post_id, r.parent_post_id, r.parent_remote_id, r.title, r.text, r.status, r.created_at, r.edited_at";
const FROM_REMOTE = "FROM fedi_remote_posts r LEFT JOIN fedi_actors a ON a.id = r.actor_id ";
const REMOTE_SELECT = `SELECT ${REMOTE_COLUMNS} ${FROM_REMOTE}`;

// Plain text only: whoever shows it must never treat it as HTML.
const remoteShape = (env, row, staff = false) => ({
  id: Number(row.id), apId: row.ap_id,
  actor: {
    id: row.actor_id,
    handle: applyWordFilter(row.handle || domainOf(row.actor_id), filterWords(env)),
    name: applyWordFilter(row.name || row.handle || "", filterWords(env)),
  },
  board: row.board, parentPostId: row.parent_post_id, parentRemoteId: row.parent_remote_id, rootPostId: row.root_post_id,
  title: row.title, text: row.text, createdAt: isoTime(row.created_at), editedAt: isoTime(row.edited_at),
  ...(row.replies === undefined ? {} : { replies: Number(row.replies) }),
  ...(staff ? { status: row.status } : {}),
});

async function startStaffRead(request, env) {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
}

async function status(request, env) {
  await startStaffRead(request, env);
  const counts = await db(env).prepare(
    "SELECT (SELECT COUNT(*) FROM fedi_followers) AS followers, (SELECT COUNT(*) FROM fedi_remote_posts WHERE status = 'pending') AS pending, " +
    "(SELECT COUNT(*) FROM fedi_deliveries WHERE status = 'queued') AS queued, (SELECT COUNT(*) FROM fedi_ledger WHERE state = 'live') AS out",
  ).first();
  return json({ live: await federationLive(env), recalling: await isRecalling(env), ...counts });
}

async function sweepNow(request, env) {
  await startStaffWrite(request, env, "fediverse:");
  return json(await sweepFediverse(env, 4));
}

const startOwnerWrite = startWith(requireAdmin);

async function recall(request, env) {
  await startOwnerWrite(request, env, "fediverse:");
  if (!(await federationLive(env))) throw new HttpError(409, "the fediverse switch has to be on, and guests have to be able to read the forum. turn it on again first, then take the posts back.");
  await recallEverything(env);
  return json({ ok: true }, 202);
}

async function listRemotePosts(request, env) {
  await startStaffRead(request, env);
  const wanted = new URL(request.url).searchParams.get("status") ?? "pending";
  if (!["pending", "visible", "hidden"].includes(wanted)) throw new HttpError(400, "status can be pending, visible or hidden.");
  const found = await rows(db(env).prepare(REMOTE_SELECT + "WHERE r.status = ? ORDER BY r.id DESC LIMIT ?").bind(wanted, LIST_SIZE));
  return json({ items: found.map((row) => remoteShape(env, row, true)) });
}

async function decideRemotePost(request, env, ctx, id, action) {
  const user = await startStaffWrite(request, env, "fediverse:");
  const next = action === "hide" ? "hidden" : "visible";
  // Only a real change counts, so approving twice shares it once.
  const changed = await db(env).prepare(
    "UPDATE fedi_remote_posts SET status = ?1, decided_by = ?2 WHERE id = ?3 AND status NOT IN (?1, 'deleted') RETURNING ap_id, board",
  ).bind(next, user.id, Number(id)).first();
  if (!changed) {
    const there = await db(env).prepare("SELECT 1 AS yes FROM fedi_remote_posts WHERE id = ? AND status <> 'deleted'").bind(Number(id)).first();
    if (!there) throw new HttpError(404, "that outside post isn't here anymore.");
  } else if (next === "visible" && await federationLive(env)) {
    // The board shares it with its followers (by id; they fetch it).
    const announce = wrapForGroup(originOf(env), changed.board, changed.ap_id, `approve-${id}-${nowSeconds()}`);
    await enqueueDelivery(env, announce, announce.actor, await boardFollowerInboxes(env, changed.board));
  }
  return json({ id: Number(id), status: next });
}

const SERVER = /^(?=.{4,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

/** What to block: { kind, value }, or a 400. */
function blockFrom({ kind, value }) {
  const text = typeof value === "string" ? value.trim().replace(/^@/, "") : "";
  if (kind === "domain") {
    const domain = text.toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
    if (!SERVER.test(domain)) throw new HttpError(400, "that doesn't look like a server name.");
    return { kind, value: domain };
  }
  if (kind !== "actor") throw new HttpError(400, "kind can be domain or actor.");
  if (safeRemoteUrl(text) && text.length <= 500) return { kind, value: text };
  const [user, host, ...more] = text.split("@");
  if (!user || /\s/.test(user) || user.length > 200 || more.length || !SERVER.test((host ?? "").toLowerCase())) {
    throw new HttpError(400, "use name@server or the account's address.");
  }
  return { kind, value: user + "@" + host.toLowerCase() };
}

// The accounts a block covers, as SQL over an actor id column. ?1 is the value.
// No LIKE: D1 refuses a pattern over 50 bytes.
const COVERED = Object.freeze({
  domain: "IN (SELECT id FROM fedi_actors WHERE domain = ?1 OR substr(domain, -length(?1) - 1) = '.' || ?1)",
  actor: "IN (SELECT ?1 UNION SELECT id FROM fedi_actors WHERE handle = ?1 COLLATE NOCASE)",
});

async function addBlock(request, env) {
  const user = await startStaffWrite(request, env, "fediverse:");
  const block = blockFrom(await readJson(request));
  const [database, covered] = [db(env), COVERED[block.kind]];
  await database.batch([
    database.prepare("INSERT OR IGNORE INTO fedi_blocks (kind, value, created_by, created_at) VALUES (?, ?, ?, ?)").bind(block.kind, block.value, user.id, nowSeconds()),
    database.prepare(`UPDATE fedi_remote_posts SET status = 'hidden' WHERE status IN ('visible', 'pending') AND actor_id ${covered}`).bind(block.value),
    database.prepare(`DELETE FROM fedi_followers WHERE actor_id ${covered}`).bind(block.value),
    database.prepare(`DELETE FROM fedi_likes WHERE actor_id ${covered}`).bind(block.value),
  ]);
  if (block.kind === "actor" && await federationLive(env)) await tellBlocked(env, block.value);
  return json({ ok: true, ...block }, 201);
}

// Mastodon and Lemmy both drop the follow when they get a Block.
async function tellBlocked(env, value) {
  const known = await db(env).prepare("SELECT id, inbox FROM fedi_actors WHERE id = ?1 OR handle = ?1 COLLATE NOCASE LIMIT 1").bind(value).first()
    ?? (value.startsWith("https://") ? await remoteActor(env, value) : null);
  if (!known) return;
  const origin = originOf(env);
  for (const board of Object.keys(BOARDS)) {
    const actor = boardActorId(origin, board);
    await enqueueDelivery(env, withContext({ id: activityId(origin, "block", board + "-" + crypto.randomUUID()), type: "Block", actor, object: known.id }), actor, [known.inbox]);
  }
}

async function listBlocks(request, env) {
  await startStaffRead(request, env);
  const found = await rows(db(env).prepare("SELECT id, kind, value, created_at FROM fedi_blocks ORDER BY id DESC LIMIT ?").bind(LIST_SIZE));
  return json({ items: found.map((row) => ({ id: row.id, kind: row.kind, value: row.value, createdAt: isoTime(row.created_at) })) });
}

async function listFollowers(request, env) {
  await startStaffRead(request, env);
  const found = await rows(db(env).prepare(
    "SELECT id, board, actor_id, inbox, created_at FROM fedi_followers WHERE ?1 IS NULL OR board = ?1 ORDER BY id DESC LIMIT ?2",
  ).bind(new URL(request.url).searchParams.get("board"), LIST_SIZE));
  return json({ items: found.map((row) => ({ id: row.id, board: row.board, actor: row.actor_id, inbox: row.inbox, since: isoTime(row.created_at) })) });
}

const removeFrom = (table) => async (request, env, ctx, id) => {
  await startStaffWrite(request, env, "fediverse:");
  await db(env).prepare(`DELETE FROM ${table} WHERE id = ?`).bind(Number(id)).run();
  return json({ ok: true });
};

// `allowed`: is it up to them at all? (memberOldEnoughSql)
async function readChoice(env, userId) {
  const row = await db(env).prepare(
    "SELECT EXISTS (SELECT 1 FROM fedi_member_prefs WHERE user_id = ?1 AND opt_out = 0) AS said_yes, " + memberOldEnoughSql("?1") + " AS allowed",
  ).bind(userId).first();
  return { optOut: !row.said_yes, allowed: Boolean(row.allowed) };
}

async function readOwnChoice(request, env) {
  const { user } = await requireSignedInRead(request, env);
  return json(await readChoice(env, user.id));
}

async function saveOwnChoice(request, env) {
  const user = await startMemberWrite(request, env, "fediverse:");
  const { optOut } = await readJson(request);
  if (typeof optOut !== "boolean") throw new HttpError(400, "send optOut as true or false.");
  await assertNotKidAccount(env, user.id);
  if (!optOut && !(await readChoice(env, user.id)).allowed) throw new HttpError(403, "your account can't send posts to other servers.");
  // Saying the same again keeps the time: posts count from the first yes.
  await db(env).prepare(
    "INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET opt_out = excluded.opt_out, updated_at = excluded.updated_at " +
      "WHERE fedi_member_prefs.opt_out <> excluded.opt_out",
  ).bind(user.id, optOut ? 1 : 0, nowSeconds()).run();
  return json({ optOut });
}

// Kid accounts don't get to see what strangers on other servers write.
async function outsideReader(request, env) {
  await rateLimit(request, env, "read");
  const user = (await readSession(request, env))?.user ?? null;
  return { user, isKid: user !== null && await isKidAccount(db(env), user.id) };
}

async function threadReplies(request, env, ctx, id) {
  const { user, isKid } = await outsideReader(request, env);
  const post = await requireViewablePost(env, id, user);
  if (isKid) return json({ items: [], likes: 0 });
  const [replies, likes] = await db(env).batch([
    // An answer to a reply that's hidden now goes with it.
    db(env).prepare(
      `${REMOTE_SELECT}WHERE r.root_post_id = COALESCE((SELECT COALESCE(p.parent_id, p.id) FROM posts p WHERE p.id = ?1), ?2) AND r.status = 'visible' ` +
      `AND (r.parent_post_id IS NULL OR EXISTS (SELECT 1 FROM posts pp WHERE pp.id = r.parent_post_id AND ${publicChainSql("pp")})) ORDER BY r.id LIMIT ?3`,
    ).bind(post.parent_id, post.id, LIST_SIZE),
    db(env).prepare("SELECT COUNT(*) AS n FROM fedi_likes WHERE post_id = ?").bind(post.id),
  ]);
  return json({ items: replies.results.map((row) => remoteShape(env, row)), likes: Number(likes.results[0].n) });
}

const IS_THREAD = "r.root_post_id IS NULL AND r.parent_remote_id IS NULL AND r.status = 'visible' ";

async function boardRemoteThreads(request, env, ctx, board) {
  const { isKid } = await outsideReader(request, env);
  if (!isFederatedBoard(board)) throw new HttpError(404, "that board doesn't exist!");
  if (isKid) return json({ items: [] });
  const found = await rows(db(env).prepare(
    `SELECT ${REMOTE_COLUMNS}, (SELECT COUNT(*) FROM fedi_remote_posts c WHERE c.root_remote_id = r.id AND c.status = 'visible') AS replies ` +
    `${FROM_REMOTE}WHERE r.board = ? AND ${IS_THREAD}ORDER BY r.id DESC LIMIT 50`,
  ).bind(board));
  return json({ items: found.map((row) => remoteShape(env, row)) });
}

async function oneRemoteThread(request, env, ctx, id) {
  if ((await outsideReader(request, env)).isKid) throw new HttpError(404, "that outside post isn't here.");
  const [thread, replies] = await db(env).batch([
    db(env).prepare(`${REMOTE_SELECT}WHERE r.id = ? AND ${IS_THREAD}`).bind(Number(id)),
    db(env).prepare(REMOTE_SELECT + "WHERE r.root_remote_id = ? AND r.status = 'visible' ORDER BY r.id LIMIT ?").bind(Number(id), LIST_SIZE),
  ]);
  if (!thread.results.length) throw new HttpError(404, "that outside post isn't here.");
  return json({ post: remoteShape(env, thread.results[0]), replies: replies.results.map((row) => remoteShape(env, row)) });
}

export const handleFediverseApiRoutes = routesFrom([
  { path: /^\/api\/admin\/fediverse\/status$/, GET: status, strict: true },
  { path: /^\/api\/admin\/fediverse\/sweep$/, POST: sweepNow, strict: true },
  { path: /^\/api\/admin\/fediverse\/recall$/, POST: recall, strict: true },
  { path: /^\/api\/admin\/fediverse\/remote-posts$/, GET: listRemotePosts, strict: true },
  { path: /^\/api\/admin\/fediverse\/remote-posts\/([1-9][0-9]{0,14})\/(approve|hide|restore)$/, POST: decideRemotePost, strict: true },
  { path: /^\/api\/admin\/fediverse\/blocks$/, GET: listBlocks, POST: addBlock, strict: true },
  { path: /^\/api\/admin\/fediverse\/blocks\/([1-9][0-9]{0,14})$/, DELETE: removeFrom("fedi_blocks"), strict: true },
  { path: /^\/api\/admin\/fediverse\/followers$/, GET: listFollowers, strict: true },
  { path: /^\/api\/admin\/fediverse\/followers\/([1-9][0-9]{0,14})$/, DELETE: removeFrom("fedi_followers"), strict: true },
  { path: /^\/api\/me\/fediverse$/, GET: readOwnChoice, PUT: saveOwnChoice, strict: true },
  { path: /^\/api\/posts\/([1-9][0-9]{0,14})\/fediverse-replies$/, GET: threadReplies, strict: true },
  { path: /^\/api\/fediverse\/boards\/([a-z0-9-]+)$/, GET: boardRemoteThreads, strict: true },
  { path: /^\/api\/fediverse\/remote-posts\/([1-9][0-9]{0,14})$/, GET: oneRemoteThread, strict: true },
]);
