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
// handleFediverse (served beside feeds and discovery, ahead of the CAPTCHA,
// because other servers can't solve one): WebFinger, NodeInfo, the actors,
// post objects, collections and every inbox. All of it answers 404 while the
// owner's switch is off or the forum needs a sign-in.
//
// handleFediverseApiRoutes (under /api, normal sessions and CSRF):
//   GET/PUT  /api/admin/fediverse                  settings (switch: owner only)
//   POST     /api/admin/fediverse/sweep            run the sweep now (staff)
//   GET      /api/admin/fediverse/remote-posts     outside posts by status (staff)
//   POST     /api/admin/fediverse/remote-posts/<id>/(approve|hide|restore)
//   GET/POST /api/admin/fediverse/blocks, DELETE /api/admin/fediverse/blocks/<id>
//   GET      /api/admin/fediverse/followers, DELETE /api/admin/fediverse/followers/<id>
//   GET/PUT  /api/me/fediverse                     a member's own opt-out
//   GET      /api/posts/<id>/fediverse-replies     visible outside replies under a thread
//   GET      /api/fediverse/boards/<board>         visible outside threads in a board
//   GET      /api/fediverse/remote-posts/<id>      one visible outside post
import { forumDb } from "../core/forum-db.ts";
import { nowSeconds } from "../core/crypto.ts";
import { readSession, requireAdmin, requireStaff, requireUser } from "../core/auth.ts";
import { HttpError, json, rateLimit, readJson } from "../core/http.ts";
import { canViewPost } from "../core/visibility.ts";
import { readBranding } from "../branding.ts";
import { BOARD_VALUES } from "../boards.ts";
import {
  AP_CONTEXT, apJson, domainOf, federationLive, idOf, originOf, readFediSettings, safeRemoteUrl, wantsActivityJson, writeFediSetting,
  type Json,
} from "./core.ts";
import { handleInbox, remoteActor } from "./inbox.ts";
import { CURSOR_KEY, boardFollowerInboxes, enqueueDelivery, sweepFediverse } from "./outbox.ts";
import {
  activityId, boardActor, boardActorId, createActivity, isFederatedBoard, loadFederatable, loadFederatingMember, loadOneFederatable,
  memberActor, postObject, postObjectId, siteActor, siteActorId, textToHtml, withContext, wrapForGroup,
} from "./objects.ts";

const NO_STORE = { "Cache-Control": "no-store" };
const notFound = (): Response => new Response("not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
const OUTBOX_SIZE = 20;

// --- public fediverse surface -----------------------------------------------------

function webfingerFor(origin: string, subject: string, actorId: string, profile: string, group: boolean): Response {
  return new Response(JSON.stringify({
    subject, aliases: [actorId, profile],
    links: [
      { rel: "self", type: "application/activity+json", href: actorId },
      { rel: "http://webfinger.net/rel/profile-page", type: "text/html", href: profile },
      ...(group ? [] : []),
    ],
  }), { headers: { "Content-Type": "application/jrd+json; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } });
}

async function webfinger(env: Env, origin: string, url: URL): Promise<Response> {
  const resource = (url.searchParams.get("resource") || "").trim();
  const host = new URL(origin).host;
  let name: string;
  const acct = /^acct:([^@\s]+)@([^@\s]+)$/i.exec(resource);
  if (acct) {
    if ((acct[2] ?? "").toLowerCase() !== host.toLowerCase()) return notFound();
    name = (acct[1] ?? "").replace(/^[!@]/, "");
  } else if (resource.startsWith(origin + "/ap/c/")) name = resource.slice((origin + "/ap/c/").length);
  else if (resource === siteActorId(origin) || resource === origin || resource === origin + "/") name = host;
  else return notFound();
  if (name.toLowerCase() === host.toLowerCase()) return webfingerFor(origin, "acct:" + host + "@" + host, siteActorId(origin), origin + "/", false);
  const board = name.toLowerCase();
  if (isFederatedBoard(board)) return webfingerFor(origin, "acct:" + board + "@" + host, boardActorId(origin, board), origin + "/c/" + board, true);
  const member = await loadFederatingMember(env, { username: name });
  if (!member) return notFound();
  return webfingerFor(origin, "acct:" + member.username + "@" + host, origin + "/ap/u/" + member.id, origin + "/users/" + encodeURIComponent(member.username), false);
}

async function nodeinfo(env: Env, origin: string): Promise<Response> {
  const db = forumDb(env);
  const users = await db.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  const posts = await db.prepare("SELECT COUNT(*) AS n FROM posts WHERE parent_id IS NULL AND visibility = 'public'").first<{ n: number }>();
  const branding = await readBranding(env);
  return new Response(JSON.stringify({
    version: "2.1",
    software: { name: "wempos-forum", version: String(env.VERSION || "dev"), repository: "https://github.com/Wempo-s-Silly-Projects/wempos-forum", homepage: origin },
    protocols: ["activitypub"], services: { inbound: [], outbound: [] }, openRegistrations: true,
    usage: { users: { total: Number(users?.n) || 0 }, localPosts: Number(posts?.n) || 0 },
    metadata: { nodeName: String((branding as { name?: unknown }).name || "Wempo's Forum") },
  }), { headers: { "Content-Type": "application/json; profile=\"http://nodeinfo.diaspora.software/ns/schema/2.1#\"", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=1800" } });
}

function collection(id: string, items: unknown[] | null, total: number): Json {
  return items === null
    ? { "@context": AP_CONTEXT, id, type: "OrderedCollection", totalItems: total }
    : { "@context": AP_CONTEXT, id, type: "OrderedCollection", totalItems: total, orderedItems: items };
}

async function boardOutbox(env: Env, origin: string, board: string): Promise<Response> {
  const { results = [] } = await forumDb(env).prepare(
    "SELECT post_id, version FROM fedi_sent WHERE board = ? AND state = 'live' AND post_id = root_id ORDER BY post_id DESC LIMIT ?",
  ).bind(board, OUTBOX_SIZE).all<{ post_id: number; version: number }>();
  const live = await loadFederatable(env, results.map((row) => Number(row.post_id)));
  const items = results.map((row) => live.get(Number(row.post_id))).filter((post) => post !== undefined)
    .map((post) => {
      const inner = createActivity(origin, post, "Create", 0);
      const wrapped = wrapForGroup(origin, board, inner, post.id + "-outbox");
      delete wrapped["@context"];
      return wrapped;
    });
  return apJson(collection(boardActorId(origin, board) + "/outbox", items, items.length));
}

async function postReplies(env: Env, origin: string, postId: number): Promise<Response> {
  const { results = [] } = await forumDb(env).prepare(
    "SELECT id FROM posts WHERE parent_id = ? ORDER BY id LIMIT 100",
  ).bind(postId).all<{ id: number }>();
  const live = await loadFederatable(env, results.map((row) => Number(row.id)));
  const items = results.filter((row) => live.has(Number(row.id))).map((row) => postObjectId(origin, Number(row.id)));
  return apJson(collection(postObjectId(origin, postId) + "/replies", items, items.length));
}

// An activity id we sent out, answered again (only Create/Update of a post
// that may still federate; the rest are 404, which is fine for receivers).
async function activityById(env: Env, origin: string, path: string): Promise<Response> {
  const match = /^\/ap\/a\/(create|update)\/(\d+)-(\d+)$/.exec(path);
  if (!match) return notFound();
  const post = await loadOneFederatable(env, Number(match[2]));
  if (!post) return notFound();
  const verb = match[1] === "create" ? "Create" : "Update";
  return apJson(withContext(createActivity(origin, post, verb, Number(match[3]))));
}

async function objectFor(env: Env, origin: string, postId: number): Promise<Response> {
  const post = await loadOneFederatable(env, postId);
  if (!post) {
    const sent = await forumDb(env).prepare("SELECT state FROM fedi_sent WHERE post_id = ?").bind(postId).first<{ state: string }>();
    return sent && sent.state === "deleted"
      ? apJson({ "@context": AP_CONTEXT, id: postObjectId(origin, postId), type: "Tombstone" }, 410, NO_STORE)
      : notFound();
  }
  return apJson({ "@context": [AP_CONTEXT, { lemmy: "https://join-lemmy.org/ns#", commentsEnabled: "lemmy:commentsEnabled", stickied: "lemmy:stickied" }], ...postObject(origin, post) });
}

export async function handleFediverse(request: Request, env: Env, path: string): Promise<Response | null> {
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const apPath = path.startsWith("/ap/") || path === "/ap";
  const wellKnown = path === "/.well-known/webfinger" || path === "/.well-known/nodeinfo" || path === "/nodeinfo/2.1" || path === "/nodeinfo/2.0";
  const negotiated = method === "GET" && wantsActivityJson(request) &&
    (/^\/posts\/\d+$/.test(path) || /^\/c\/[a-z0-9-]+$/.test(path) || /^\/users\/[^/]+$/.test(path));
  if (!apPath && !wellKnown && !negotiated) return null;
  if (!(await federationLive(env))) return notFound();
  const origin = originOf(env, request);
  if (method === "POST") {
    if (path === "/ap/inbox" || path === "/ap/actor/inbox" || /^\/ap\/c\/[a-z0-9-]+\/inbox$/.test(path) || /^\/ap\/u\/\d+\/inbox$/.test(path)) {
      return handleInbox(request, env);
    }
    return new Response("method not allowed", { status: 405 });
  }
  if (method !== "GET" && method !== "HEAD") return new Response("method not allowed", { status: 405 });
  if (path === "/.well-known/webfinger") return webfinger(env, origin, url);
  if (path === "/.well-known/nodeinfo") {
    return new Response(JSON.stringify({ links: [{ rel: "http://nodeinfo.diaspora.software/ns/schema/2.1", href: origin + "/nodeinfo/2.1" }] }),
      { headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
  }
  if (path === "/nodeinfo/2.1" || path === "/nodeinfo/2.0") return nodeinfo(env, origin);
  if (negotiated) {
    const post = /^\/posts\/(\d+)$/.exec(path);
    if (post) return objectFor(env, origin, Number(post[1]));
    const board = /^\/c\/([a-z0-9-]+)$/.exec(path)?.[1];
    if (board) return isFederatedBoard(board) ? apJson(await boardActor(env, origin, board)) : notFound();
    const username = decodeURIComponent(path.slice("/users/".length));
    const member = await loadFederatingMember(env, { username });
    return member ? apJson(await memberActor(env, origin, member)) : notFound();
  }
  if (path === "/ap/actor") {
    const branding = await readBranding(env);
    return apJson(await siteActor(env, origin, String((branding as { name?: unknown }).name || "Wempo's Forum")));
  }
  if (path === "/ap/actor/outbox") return apJson(collection(siteActorId(origin) + "/outbox", [], 0));
  const boardMatch = /^\/ap\/c\/([a-z0-9-]+)(\/(outbox|followers|featured|moderators))?$/.exec(path);
  if (boardMatch) {
    const board = boardMatch[1] ?? "";
    if (!isFederatedBoard(board)) return notFound();
    const sub = boardMatch[3];
    if (!sub) return apJson(await boardActor(env, origin, board));
    if (sub === "outbox") return boardOutbox(env, origin, board);
    if (sub === "followers") {
      const count = await forumDb(env).prepare("SELECT COUNT(*) AS n FROM fedi_followers WHERE board = ?").bind(board).first<{ n: number }>();
      return apJson(collection(boardActorId(origin, board) + "/followers", null, Number(count?.n) || 0));
    }
    return apJson(collection(boardActorId(origin, board) + "/" + sub, [], 0));
  }
  const memberMatch = /^\/ap\/u\/(\d+)(\/(outbox|followers|following))?$/.exec(path);
  if (memberMatch) {
    const member = await loadFederatingMember(env, { id: Number(memberMatch[1]) });
    if (!member) return notFound();
    if (!memberMatch[3]) return apJson(await memberActor(env, origin, member));
    return apJson(collection(origin + "/ap/u/" + member.id + "/" + memberMatch[3], [], 0));
  }
  const postMatch = /^\/ap\/p\/(\d+)(\/replies)?$/.exec(path);
  if (postMatch) {
    const postId = Number(postMatch[1]);
    if (postMatch[2]) return (await loadOneFederatable(env, postId)) ? postReplies(env, origin, postId) : notFound();
    return objectFor(env, origin, postId);
  }
  if (path.startsWith("/ap/a/")) return activityById(env, origin, path);
  return notFound();
}

// --- forum API --------------------------------------------------------------------------

interface RemotePostRow {
  readonly id: number; readonly ap_id: string; readonly actor_id: string; readonly handle: string | null; readonly name: string | null;
  readonly board: string; readonly root_post_id: number | null; readonly parent_post_id: number | null; readonly parent_remote_id: number | null;
  readonly title: string; readonly text: string; readonly status: string; readonly created_at: number; readonly edited_at: number | null;
  readonly replies?: number;
}

const iso = (seconds: number | null): string | null => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);

function remoteShape(row: RemotePostRow, staff: boolean): Json {
  return {
    id: Number(row.id), apId: row.ap_id,
    actor: { id: row.actor_id, handle: row.handle || domainOf(row.actor_id), name: row.name || row.handle || "" },
    board: row.board, parentPostId: row.parent_post_id, parentRemoteId: row.parent_remote_id, rootPostId: row.root_post_id,
    title: row.title, text: row.text, html: textToHtml(row.text),
    createdAt: iso(row.created_at), editedAt: iso(row.edited_at),
    ...(row.replies !== undefined ? { replies: Number(row.replies) } : {}),
    ...(staff ? { status: row.status } : {}),
  };
}

const REMOTE_SELECT =
  "SELECT r.id, r.ap_id, r.actor_id, a.handle, a.name, r.board, r.root_post_id, r.parent_post_id, r.parent_remote_id, r.title, r.text, r.status, r.created_at, r.edited_at " +
  "FROM fedi_remote_posts r LEFT JOIN fedi_actors a ON a.id = r.actor_id ";

const idFrom = (raw: string | undefined): number => (raw && /^[0-9]{1,12}$/.test(raw) ? Number(raw) : 0);

async function adminSettings(request: Request, env: Env, method: string): Promise<Response> {
  if (method === "GET") {
    await requireStaff(request, env, false);
    const settings = await readFediSettings(env);
    const counts = await forumDb(env).prepare(
      "SELECT (SELECT COUNT(*) FROM fedi_followers) AS followers, (SELECT COUNT(*) FROM fedi_remote_posts WHERE status = 'pending') AS pending, " +
      "(SELECT COUNT(*) FROM fedi_deliveries WHERE status = 'queued') AS queued",
    ).first<{ followers: number; pending: number; queued: number }>();
    return json({ ...settings, followers: Number(counts?.followers) || 0, pending: Number(counts?.pending) || 0, queued: Number(counts?.queued) || 0, live: await federationLive(env) }, 200, NO_STORE);
  }
  const input = (await readJson(request)) as { enabled?: unknown; remoteReplies?: unknown; remoteThreads?: unknown };
  const session = input.enabled !== undefined ? await requireAdmin(request, env) : await requireStaff(request, env);
  void session;
  await rateLimit(request, env, "write");
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== "boolean") throw new HttpError(400, "enabled must be true or false.");
    await writeFediSetting(env, "enabled", input.enabled ? "true" : "false");
    // Turning it on starts from now: older posts are reachable, not pushed.
    if (input.enabled) await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(CURSOR_KEY).run();
  }
  for (const [field, key] of [["remoteReplies", "remote_replies"], ["remoteThreads", "remote_threads"]] as const) {
    const value = input[field];
    if (value === undefined) continue;
    if (value !== "open" && value !== "review") throw new HttpError(400, field + " must be open or review.");
    await writeFediSetting(env, key, value);
  }
  return json(await readFediSettings(env), 200, NO_STORE);
}

async function listRemotePosts(request: Request, env: Env, url: URL): Promise<Response> {
  await requireStaff(request, env, false);
  const status = url.searchParams.get("status") || "pending";
  if (!["pending", "visible", "hidden", "deleted"].includes(status)) throw new HttpError(400, "unknown status.");
  const { results = [] } = await forumDb(env).prepare(REMOTE_SELECT + "WHERE r.status = ? ORDER BY r.id DESC LIMIT 100").bind(status).all<RemotePostRow>();
  return json({ items: results.map((row) => remoteShape(row, true)) }, 200, NO_STORE);
}

async function decideRemotePost(request: Request, env: Env, id: number, action: string): Promise<Response> {
  const session = await requireStaff(request, env);
  await rateLimit(request, env, "write");
  const db = forumDb(env);
  const row = await db.prepare("SELECT id, ap_id, board, status FROM fedi_remote_posts WHERE id = ?").bind(id).first<{ id: number; ap_id: string; board: string; status: string }>();
  if (!row || row.status === "deleted") throw new HttpError(404, "that outside post isn't here anymore.");
  const next = action === "hide" ? "hidden" : "visible";
  await db.prepare("UPDATE fedi_remote_posts SET status = ?, decided_by = ? WHERE id = ?").bind(next, Number(session.user.id), id).run();
  if (next === "visible" && row.status !== "visible" && (await federationLive(env))) {
    // Approved: the board shares it with its followers (by id; they fetch it).
    const origin = originOf(env, request);
    const followers = await boardFollowerInboxes(env, row.board);
    await enqueueDelivery(env, wrapForGroup(origin, row.board, row.ap_id, "approve-" + id + "-" + nowSeconds()), boardActorId(origin, row.board), followers);
  }
  return json({ id, status: next }, 200, NO_STORE);
}

function normalizeBlock(kind: unknown, raw: unknown): { kind: "domain" | "actor"; value: string } {
  if (kind !== "domain" && kind !== "actor") throw new HttpError(400, "kind must be domain or actor.");
  const value = typeof raw === "string" ? raw.trim().replace(/^@/, "") : "";
  if (!value || value.length > 500) throw new HttpError(400, "send what to block.");
  if (kind === "domain") {
    const domain = value.toLowerCase().replace(/^https?:\/\//, "").split("/")[0] ?? "";
    if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(domain)) throw new HttpError(400, "that doesn't look like a server name.");
    return { kind, value: domain };
  }
  if (value.startsWith("https://")) {
    if (!safeRemoteUrl(value)) throw new HttpError(400, "that doesn't look like a fediverse account.");
    return { kind, value };
  }
  if (!/^[^@\s]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(value)) throw new HttpError(400, "use user@server or the account's address.");
  const [user, host] = value.split("@");
  return { kind, value: (user ?? "") + "@" + (host ?? "").toLowerCase() };
}

async function addBlock(request: Request, env: Env): Promise<Response> {
  const session = await requireStaff(request, env);
  await rateLimit(request, env, "write");
  const input = (await readJson(request)) as { kind?: unknown; value?: unknown };
  const block = normalizeBlock(input.kind, input.value);
  const db = forumDb(env);
  await db.prepare("INSERT OR IGNORE INTO fedi_blocks (kind, value, created_by, created_at) VALUES (?, ?, ?, ?)")
    .bind(block.kind, block.value, Number(session.user.id), nowSeconds()).run();
  const origin = originOf(env, request);
  if (block.kind === "domain") {
    await db.prepare("UPDATE fedi_remote_posts SET status = 'hidden' WHERE status IN ('visible', 'pending') AND (domain = ?1 OR domain LIKE '%.' || ?1)").bind(block.value).run();
    await db.prepare("DELETE FROM fedi_followers WHERE actor_id IN (SELECT id FROM fedi_actors WHERE domain = ?1 OR domain LIKE '%.' || ?1) OR inbox LIKE 'https://' || ?1 || '/%'").bind(block.value).run();
    await db.prepare("DELETE FROM fedi_deliveries WHERE status = 'queued' AND inboxes LIKE '%://' || ? || '/%'").bind(block.value).run();
  } else {
    const actor = block.value.startsWith("https://")
      ? await db.prepare("SELECT id, inbox FROM fedi_actors WHERE id = ?").bind(block.value).first<{ id: string; inbox: string }>()
      : await db.prepare("SELECT id, inbox FROM fedi_actors WHERE handle = ?").bind(block.value).first<{ id: string; inbox: string }>();
    const actorId = actor?.id || (block.value.startsWith("https://") ? block.value : "");
    if (actorId) {
      await db.prepare("UPDATE fedi_remote_posts SET status = 'hidden' WHERE actor_id = ? AND status IN ('visible', 'pending')").bind(actorId).run();
      await db.prepare("DELETE FROM fedi_followers WHERE actor_id = ?").bind(actorId).run();
      await db.prepare("DELETE FROM fedi_likes WHERE actor_id = ?").bind(actorId).run();
      const known = actor ?? (await federationLive(env) ? await remoteActor(env, actorId) : null);
      if (known && (await federationLive(env))) {
        // Tell them: Mastodon and Lemmy both drop the follow on a Block.
        for (const board of BOARD_VALUES) {
          await enqueueDelivery(env, withContext({
            id: activityId(origin, "block", board + "-" + nowSeconds() + "-" + Math.random().toString(36).slice(2, 8)),
            type: "Block", actor: boardActorId(origin, board), object: actorId,
          }), boardActorId(origin, board), [known.inbox]);
        }
      }
    }
  }
  return json({ ok: true, ...block }, 201, NO_STORE);
}

async function listBlocks(request: Request, env: Env): Promise<Response> {
  await requireStaff(request, env, false);
  const { results = [] } = await forumDb(env).prepare("SELECT id, kind, value, created_at FROM fedi_blocks ORDER BY id DESC LIMIT 500")
    .all<{ id: number; kind: string; value: string; created_at: number }>();
  return json({ items: results.map((row) => ({ id: Number(row.id), kind: row.kind, value: row.value, createdAt: iso(row.created_at) })) }, 200, NO_STORE);
}

async function listFollowers(request: Request, env: Env, url: URL): Promise<Response> {
  await requireStaff(request, env, false);
  const board = url.searchParams.get("board");
  const stmt = board
    ? forumDb(env).prepare("SELECT id, board, actor_id, inbox, created_at FROM fedi_followers WHERE board = ? ORDER BY id DESC LIMIT 500").bind(board)
    : forumDb(env).prepare("SELECT id, board, actor_id, inbox, created_at FROM fedi_followers ORDER BY id DESC LIMIT 500");
  const { results = [] } = await stmt.all<{ id: number; board: string; actor_id: string; inbox: string; created_at: number }>();
  return json({ items: results.map((row) => ({ id: Number(row.id), board: row.board, actor: row.actor_id, inbox: row.inbox, since: iso(row.created_at) })) }, 200, NO_STORE);
}

async function memberPref(request: Request, env: Env, method: string): Promise<Response> {
  if (method === "GET") {
    const session = await readSession(request, env);
    if (!session?.user) throw new HttpError(401, "sign in to do that!");
    const row = await forumDb(env).prepare("SELECT opt_out FROM fedi_member_prefs WHERE user_id = ?").bind(Number(session.user.id)).first<{ opt_out: number }>();
    return json({ optOut: Number(row?.opt_out) === 1 }, 200, NO_STORE);
  }
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write");
  const input = (await readJson(request)) as { optOut?: unknown };
  if (typeof input.optOut !== "boolean") throw new HttpError(400, "optOut must be true or false.");
  await forumDb(env).prepare(
    "INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET opt_out = excluded.opt_out, updated_at = excluded.updated_at",
  ).bind(Number(session.user.id), input.optOut ? 1 : 0, nowSeconds()).run();
  return json({ optOut: input.optOut }, 200, NO_STORE);
}

async function threadReplies(request: Request, env: Env, postId: number): Promise<Response> {
  await rateLimit(request, env, "read");
  const db = forumDb(env);
  const post = await db.prepare("SELECT id, author_id, visibility, parent_id FROM posts WHERE id = ?").bind(postId).first();
  const session = await readSession(request, env).catch(() => null);
  if (!post || !(await canViewPost(env, post, session?.user ?? null))) throw new HttpError(404, "that post doesn't exist!");
  const rootId = post.parent_id === null ? postId : Number(post.parent_id);
  const { results = [] } = await db.prepare(REMOTE_SELECT + "WHERE r.root_post_id = ? AND r.status = 'visible' ORDER BY r.id LIMIT 200").bind(rootId).all<RemotePostRow>();
  const likes = await db.prepare("SELECT COUNT(*) AS n FROM fedi_likes WHERE post_id = ?").bind(postId).first<{ n: number }>();
  return json({ items: results.map((row) => remoteShape(row, false)), likes: Number(likes?.n) || 0 }, 200, NO_STORE);
}

async function boardRemoteThreads(request: Request, env: Env, board: string): Promise<Response> {
  await rateLimit(request, env, "read");
  if (!isFederatedBoard(board)) throw new HttpError(404, "that board doesn't exist!");
  const { results = [] } = await forumDb(env).prepare(
    "SELECT r.id, r.ap_id, r.actor_id, a.handle, a.name, r.board, r.root_post_id, r.parent_post_id, r.parent_remote_id, r.title, r.text, r.status, r.created_at, r.edited_at, " +
    "(SELECT COUNT(*) FROM fedi_remote_posts c WHERE c.root_remote_id = r.id AND c.status = 'visible') AS replies " +
    "FROM fedi_remote_posts r LEFT JOIN fedi_actors a ON a.id = r.actor_id WHERE r.board = ? AND r.status = 'visible' AND r.root_post_id IS NULL AND r.parent_remote_id IS NULL " +
    "ORDER BY r.id DESC LIMIT 50",
  ).bind(board).all<RemotePostRow>();
  return json({ items: results.map((row) => remoteShape(row, false)) }, 200, NO_STORE);
}

async function oneRemotePost(request: Request, env: Env, id: number): Promise<Response> {
  await rateLimit(request, env, "read");
  const db = forumDb(env);
  const row = await db.prepare(REMOTE_SELECT + "WHERE r.id = ? AND r.status = 'visible'").bind(id).first<RemotePostRow>();
  if (!row) throw new HttpError(404, "that outside post isn't here.");
  const { results = [] } = await db.prepare(REMOTE_SELECT + "WHERE r.root_remote_id = ? AND r.status = 'visible' ORDER BY r.id LIMIT 200").bind(id).all<RemotePostRow>();
  return json({ post: remoteShape(row, false), replies: results.map((reply) => remoteShape(reply, false)) }, 200, NO_STORE);
}

export async function handleFediverseApiRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (!path.startsWith("/api/admin/fediverse") && path !== "/api/me/fediverse" && !path.startsWith("/api/fediverse/") && !/^\/api\/posts\/\d+\/fediverse-replies$/.test(path)) return null;
  if (path === "/api/admin/fediverse" && (method === "GET" || method === "PUT")) return adminSettings(request, env, method);
  if (path === "/api/admin/fediverse/sweep" && method === "POST") {
    await requireStaff(request, env);
    await rateLimit(request, env, "write");
    const result = await sweepFediverse(env, { chunks: 8, request });
    return json(result, 200, NO_STORE);
  }
  if (path === "/api/admin/fediverse/remote-posts" && method === "GET") return listRemotePosts(request, env, url);
  const decide = /^\/api\/admin\/fediverse\/remote-posts\/(\d+)\/(approve|hide|restore)$/.exec(path);
  if (decide && method === "POST") return decideRemotePost(request, env, idFrom(decide[1]), decide[2] ?? "");
  if (path === "/api/admin/fediverse/blocks" && method === "GET") return listBlocks(request, env);
  if (path === "/api/admin/fediverse/blocks" && method === "POST") return addBlock(request, env);
  const unblock = /^\/api\/admin\/fediverse\/blocks\/(\d+)$/.exec(path);
  if (unblock && method === "DELETE") {
    await requireStaff(request, env);
    await forumDb(env).prepare("DELETE FROM fedi_blocks WHERE id = ?").bind(idFrom(unblock[1])).run();
    return json({ ok: true }, 200, NO_STORE);
  }
  if (path === "/api/admin/fediverse/followers" && method === "GET") return listFollowers(request, env, url);
  const unfollow = /^\/api\/admin\/fediverse\/followers\/(\d+)$/.exec(path);
  if (unfollow && method === "DELETE") {
    await requireStaff(request, env);
    await forumDb(env).prepare("DELETE FROM fedi_followers WHERE id = ?").bind(idFrom(unfollow[1])).run();
    return json({ ok: true }, 200, NO_STORE);
  }
  if (path === "/api/me/fediverse" && (method === "GET" || method === "PUT")) return memberPref(request, env, method);
  const replies = /^\/api\/posts\/(\d+)\/fediverse-replies$/.exec(path);
  if (replies && method === "GET") return threadReplies(request, env, idFrom(replies[1]));
  const boardMatch = /^\/api\/fediverse\/boards\/([a-z0-9-]+)$/.exec(path);
  if (boardMatch && method === "GET") return boardRemoteThreads(request, env, boardMatch[1] ?? "");
  const one = /^\/api\/fediverse\/remote-posts\/(\d+)$/.exec(path);
  if (one && method === "GET") return oneRemotePost(request, env, idFrom(one[1]));
  throw new HttpError(405, "that method isn't allowed here.");
}

export { idOf };
