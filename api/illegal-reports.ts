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

// Illegal-content reports from anyone (EU Digital Services Act, Regulation
// (EU) 2022/2065, Art. 16; UK Online Safety Act 2023, ss. 20-21; migration
// 0250). Not legal advice. Always on: not behind the dsa-reporting module,
// which stays the signed-in member's extra part of the report dialog.
//
// POST /api/illegal-reports: anyone, account or not (guest session + CSRF +
// rate limit, like api/take-it-down.ts). Needs where it is, why it's illegal
// and the good-faith tick. Name and email are always optional, so a report
// about child sexual abuse never needs them (Art. 16(2)(c)). Never the
// material itself, never an age, never the account that filed it.
//
// The answer carries a reference code, shown once; only its SHA-256 is kept.
// POST /api/illegal-reports/status {ref} (never in the address, which request logs keep) shows the decision to whoever holds it;
// a sender who left an email also gets a receipt and the decision by mail
// (api/illegal-report-mail.ts). POST /api/illegal-reports/complaint
// reopens a "no action" decision once.
//
// Staff (admins and the owner): the queue, "action" (hides the named posts
// with hideNoticePostsStatements, the one place this file hides anything) and
// "dismiss". The reason they type is shown to whoever holds the code. Name,
// email and free text go a year after the decision (clearOldIllegalNotices,
// daily cron).
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { requireCsrf, requireStaff } from "./core/auth.ts";
import { nowSeconds, sha256Hex } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { ILLEGAL_PAGE_UPDATED, illegalReportMarkdown } from "./core/illegal-report-notice.ts";
import { postStatements, type StatementInput } from "./core/statements.ts";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.ts";
import { wroteRow } from "./core/write-result.ts";
import { DSA_LABELS } from "./dsa-reports.ts";
import { mailDecision, mailReceipt } from "./illegal-report-mail.ts";
import { LEGAL_CONTACT } from "./legal.ts";
import { notifyStatement } from "./notifications.ts";
import { normalizeEmail } from "./recovery-email.ts";
import { syncSearchPosts } from "./search-index.ts";
import { readStatementReason } from "./statements.ts";

export const NOTICE_RETENTION_SECONDS = 365 * 24 * 60 * 60;
export const MAX_NOTICE_TEXT = 2000;
export const MAX_NOTICE_LAW = 200;
export const MAX_NOTICE_NAME = 200;
export const MAX_DECISION_NOTE = 500;
export const MAX_NOTICE_POSTS = 20;
const MAX_STAFF_NOTIFIED = 20;
const QUEUE_LIMIT = 100;
const DECIDED_LIMIT = 50;
// Label-only notification for staff; the client says it in their language.
export const STAFF_NOTICE_LABEL = "illegal:new";

// The optional pick: the 18 kinds of priority illegal content in Ofcom's risk
// guidance (UK Online Safety Act 2023), in its order, plus "other". The same
// ids, in the same order, are in src/client/illegal-report.ts.
export const ILLEGAL_KINDS = Object.freeze([
  "csea", "terrorism", "hate", "harassment", "coercive-control", "intimate-image", "extreme-porn", "sexual-exploitation",
  "trafficking", "immigration", "fraud", "proceeds-of-crime", "drugs", "weapons", "suicide-self-harm",
  "foreign-interference", "animal-cruelty", "cyberflashing", "other",
] as const);
export type IllegalKind = (typeof ILLEGAL_KINDS)[number];
type Row = Readonly<Record<string, unknown>>;

export interface IllegalNotice {
  readonly locations: string;
  readonly postIds: readonly number[];
  readonly reason: string;
  readonly kind: IllegalKind;
  readonly law: string;
  readonly name: string | null;
  readonly email: string | null;
}

// Keeps line breaks (a list of links) but drops other control characters.
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const keepLines = (raw: unknown): string => (typeof raw === "string" ? raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim() : "");
const oneLine = (raw: unknown): string => keepLines(raw).replace(/\s+/g, " ");

// The forum posts a location text names: links to this host, "/posts/12", and
// lines that are only post numbers ("12", "#12, 13"). At most 20.
export function namedPostIds(text: string, host: string): number[] {
  const ids = text.split("\n").flatMap((line) => {
    const words = line.split(/[\s,]+/).filter(Boolean);
    if (words.every((word) => /^#?[0-9]{1,12}$/.test(word))) return words.map((word) => Number(word.replace("#", "")));
    return words.flatMap((word) => {
      if (!word.startsWith("/") && !/^https?:\/\//i.test(word)) return [];
      const url = URL.parse(word.replace(/[.,;:!?)\]>"']+$/, ""), `https://${host}`);
      const id = url?.host === host ? url.pathname.replace(/\/$/, "").match(/^\/posts\/([0-9]{1,12})$/)?.[1] : undefined;
      // A copied reply link is the parent post plus "#reply-<id>": the reply is what's reported.
      return id ? [Number(url?.hash.match(/^#reply-([0-9]{1,12})$/)?.[1] ?? id)] : [];
    });
  });
  return [...new Set(ids)].filter((id) => id > 0).slice(0, MAX_NOTICE_POSTS);
}

// cleanIllegalNotice(body, host) -> the stored fields, or a coded 400.
export function cleanIllegalNotice(body: Readonly<Record<string, unknown>> | null | undefined, host: string): IllegalNotice {
  const locations = keepLines(body?.locations);
  const reason = keepLines(body?.reason);
  const law = oneLine(body?.law);
  const name = oneLine(body?.name);
  const typedEmail = oneLine(body?.email);
  const email = normalizeEmail(typedEmail);
  if (!locations) throw new HttpError(400, ERROR_CODES.illegal_location);
  if (!reason) throw new HttpError(400, ERROR_CODES.illegal_reason);
  if (body?.goodFaith !== true) throw new HttpError(400, ERROR_CODES.tid_good_faith);
  if (locations.length > MAX_NOTICE_TEXT || reason.length > MAX_NOTICE_TEXT || law.length > MAX_NOTICE_LAW || name.length > MAX_NOTICE_NAME) {
    throw new HttpError(400, ERROR_CODES.tid_too_long);
  }
  if (typedEmail && !email) throw new HttpError(400, ERROR_CODES.email_invalid);
  return {
    locations,
    postIds: namedPostIds(locations, host),
    reason,
    kind: ILLEGAL_KINDS.find((kind) => kind === body.kind) ?? "other",
    law,
    name: name || null,
    email: email || null,
  };
}

// The reference code: 25 random characters (125 bits) of Crockford's base32,
// which has no I, L, O or U to misread, in groups of five.
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function newReferenceCode(): string {
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(25)), (byte) => CODE_ALPHABET.charAt(byte & 31)).join("");
  return (letters.match(/.{5}/g) ?? []).join("-");
}
// What gets hashed: however it was typed, without dashes or spaces.
export const normalizeReference = (raw: unknown): string =>
  (typeof raw === "string" ? raw.slice(0, 100).toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0") : "");

const iso = (seconds: unknown): string | null => (Number(seconds) > 0 ? new Date(Number(seconds) * 1000).toISOString() : null);

// "Someone filed or complained", to every admin and owner account.
async function staffNoticeStatements(db: ForumDb): Promise<ForumStatement[]> {
  const { results = [] } = await db.prepare(`SELECT id FROM users WHERE role IN (?, ?) ORDER BY id LIMIT ${MAX_STAFF_NOTIFIED}`)
    .bind(ROLE_OWNER_DB, ROLE_ADMIN_DB).all<Row>();
  return results.map((staff) => notifyStatement(db, Number(staff.id), STAFF_NOTICE_LABEL));
}

// The page's text, in the same shape as /api/legal/<id>.
const readPage = (): Promise<Response> => Promise.resolve(json(
  { body: illegalReportMarkdown(LEGAL_CONTACT), updated: ILLEGAL_PAGE_UPDATED }, 200, { "Cache-Control": "public, max-age=300" },
));

async function submitNotice(request: Request, env: Env): Promise<Response> {
  // Guests have a CSRF-carrying guest session too, so no account is needed.
  await requireCsrf(request, env);
  await rateLimit(request, env, "report");
  const clean = cleanIllegalNotice(await readJson(request), new URL(request.url).host);
  const ref = newReferenceCode();
  const db = forumDb(env);
  const refHash = await sha256Hex(normalizeReference(ref));
  const notices = await staffNoticeStatements(db);
  await db.batch([
    db.prepare(
      "INSERT INTO illegal_notices (ref_hash, kind, locations, post_ids, reason, law, good_faith, name, email, created_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)",
    ).bind(refHash, clean.kind, clean.locations, JSON.stringify(clean.postIds), clean.reason, clean.law, clean.name, clean.email, nowSeconds()),
    ...notices,
  ]);
  if (clean.email) await mailReceipt(request, env, clean.email);
  return json({ ref, canReply: clean.email !== null }, 201, { "Cache-Control": "no-store" });
}

const PUBLIC_STATUS: Readonly<Record<string, string>> = Object.freeze({ open: "open", actioned: "action_taken", dismissed: "no_action" });
// Only a "no action" decision, once, while the report's text is still there.
const canComplain = (row: Row): boolean => row.status === "dismissed" && row.complained_at === null && row.personal_cleared_at === null;

async function noticeByReference(env: Env, raw: unknown): Promise<Row> {
  const ref = normalizeReference(raw);
  const row = ref
    ? await forumDb(env).prepare(
      "SELECT id, status, created_at, decided_at, decision_note, complained_at, personal_cleared_at FROM illegal_notices WHERE ref_hash = ? LIMIT 1",
    ).bind(await sha256Hex(ref)).first<Row>()
    : null;
  if (!row) throw new HttpError(404, ERROR_CODES.illegal_ref_unknown);
  return row;
}

async function readStatus(request: Request, env: Env): Promise<Response> {
  await requireCsrf(request, env);
  await rateLimit(request, env, "illegal-status");
  const row = await noticeByReference(env, (await readJson(request)).ref);
  const decided = row.status !== "open";
  return json({
    status: PUBLIC_STATUS[String(row.status)] ?? "open",
    submittedAt: iso(row.created_at),
    decidedAt: decided ? iso(row.decided_at) : null,
    reason: decided ? row.decision_note : "",
    complained: row.complained_at !== null,
    canComplain: canComplain(row),
    // Where to go when they disagree: this route, or the page's section 4.
    complaintRoute: "/api/illegal-reports/complaint",
    help: "/report-illegal",
  }, 200, { "Cache-Control": "no-store" });
}

async function submitComplaint(request: Request, env: Env): Promise<Response> {
  await requireCsrf(request, env);
  await rateLimit(request, env, "report");
  const body = await readJson(request);
  const row = await noticeByReference(env, body.ref);
  if (!canComplain(row)) throw new HttpError(409, ERROR_CODES.illegal_complaint_closed);
  const text = keepLines(body.text);
  if (!text) throw new HttpError(400, ERROR_CODES.write_something);
  if (text.length > MAX_NOTICE_TEXT) throw new HttpError(400, ERROR_CODES.tid_too_long);
  const db = forumDb(env);
  // The WHERE is the guard: two complaints at once reopen it once.
  const reopened = await db.prepare(
    "UPDATE illegal_notices SET status = 'open', complaint = ?, complained_at = ?, first_decided_at = decided_at, " +
      "first_decided_by = decided_by, decided_at = NULL, decided_by = NULL " +
      "WHERE id = ? AND status = 'dismissed' AND complained_at IS NULL AND personal_cleared_at IS NULL",
  ).bind(text, nowSeconds(), Number(row.id)).run();
  if (!wroteRow(reopened)) throw new HttpError(409, ERROR_CODES.illegal_complaint_closed);
  const notices = await staffNoticeStatements(db);
  if (notices.length) await db.batch(notices);
  return json({ reopened: true }, 200, { "Cache-Control": "no-store" });
}

// ---- staff -----------------------------------------------------------------

const storedPostIds = (raw: unknown): number[] => {
  try {
    const ids: unknown = JSON.parse(String(raw));
    return Array.isArray(ids) ? ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0) : [];
  } catch {
    return [];
  }
};

const queueItem = (row: Row) => ({
  id: Number(row.id),
  status: row.status,
  kind: row.kind,
  locations: row.locations,
  postIds: storedPostIds(row.post_ids),
  reason: row.reason,
  law: row.law,
  name: row.name ?? null,
  email: row.email ?? null,
  submittedAt: iso(row.created_at),
  decidedAt: iso(row.decided_at),
  decidedBy: row.decider ?? null,
  note: row.decision_note,
  hiddenPosts: Number(row.hidden_posts) || 0,
  complaint: row.complaint,
});

async function listNotices(request: Request, env: Env): Promise<Response> {
  await requireStaff(request, env, false);
  const db = forumDb(env);
  const select = "SELECT n.*, u.username AS decider FROM illegal_notices n LEFT JOIN users u ON u.id = n.decided_by ";
  // Open ones: child sexual abuse and terrorism first, then the oldest. Then
  // the latest decisions, as the log.
  const [open, decided] = await db.batch<Row>([
    db.prepare(select + "WHERE n.status = 'open' ORDER BY (n.kind IN ('csea', 'terrorism')) DESC, " +
      `(n.kind = 'csea') DESC, n.created_at ASC, n.id ASC LIMIT ${QUEUE_LIMIT}`),
    db.prepare(select + `WHERE n.status <> 'open' ORDER BY n.decided_at DESC, n.id DESC LIMIT ${DECIDED_LIMIT}`),
  ]);
  return json({ illegalReports: [...(open?.results ?? []), ...(decided?.results ?? [])].map(queueItem) }, 200, { "Cache-Control": "no-store" });
}

const marks = (count: number): string => Array.from({ length: count }, () => "?").join(", ");
const STILL_OPEN_SQL = "EXISTS (SELECT 1 FROM illegal_notices n WHERE n.id = ? AND n.status = 'open')";

// The ONE place a report from here hides posts: the same writes as an
// ordinary report's hide (api/reports.ts hidePostForOpenReport), so the
// staff hold keeps anything from auto-restoring them. Each author hears that
// their post was hidden and how to appeal, never who reported it or what they
// wrote; a post that was already hidden gets no second notice. The same goes
// for the statement of reasons: `reason` is only what the admin typed for the
// member, never the reporter's own words or law. Does nothing
// once the report is decided, so run it in the batch BEFORE the decision's
// UPDATE. The caller syncs the search index afterwards.
export function hideNoticePostsStatements(
  db: ForumDb, postIds: readonly number[], staffId: number, noticeId: number, now: number,
  reason: Pick<StatementInput, "explanation" | "rule" | "law"> = {},
): ForumStatement[] {
  if (!postIds.length) return [];
  const list = marks(postIds.length);
  return [
    db.prepare(
      "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
        "SELECT p.author_id, NULL, NULL, ?, ? || p.id || ':' FROM posts p " +
        `WHERE p.id IN (${list}) AND p.visibility <> 'hidden' AND p.author_id IS NOT NULL AND ${STILL_OPEN_SQL}`,
    ).bind(now, DSA_LABELS.hidden, ...postIds, noticeId),
    // Before the hide: "public" is how it knows this report is what hides it.
    ...postStatements(db, "illegal_notice", postIds, { ...reason, decidedBy: staffId, now }, "public", { sql: STILL_OPEN_SQL, binds: [noticeId] }),
    db.prepare(`UPDATE posts SET visibility = 'hidden' WHERE id IN (${list}) AND ${STILL_OPEN_SQL}`).bind(...postIds, noticeId),
    db.prepare(
      "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
        "SELECT CASE WHEN p.parent_id IS NULL THEN 'post' ELSE 'reply' END, p.id, NULL, 'staff', ?, ? " +
        `FROM posts p WHERE p.id IN (${list}) AND p.visibility = 'hidden' AND ${STILL_OPEN_SQL}`,
    ).bind(staffId, now, ...postIds, noticeId),
  ];
}

const readPostIds = (raw: unknown): number[] => {
  if (!Array.isArray(raw)) throw new HttpError(400, "give the post numbers as a list.");
  const ids = [...new Set(raw.map(Number))];
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1)) throw new HttpError(400, "post numbers have to be whole numbers.");
  if (ids.length > MAX_NOTICE_POSTS) throw new HttpError(400, `hide up to ${MAX_NOTICE_POSTS} posts at a time.`);
  return ids;
};

const readNote = (raw: unknown): string => {
  const note = keepLines(raw);
  if (note.length > MAX_DECISION_NOTE) throw new HttpError(400, `keep the reason under ${MAX_DECISION_NOTE} characters.`);
  return note;
};

async function requireOpenNotice(db: ForumDb, id: number): Promise<Row> {
  const row = await db.prepare("SELECT id, post_ids, email, complained_at FROM illegal_notices WHERE id = ? AND status = 'open' LIMIT 1").bind(id).first<Row>();
  if (!row) throw new HttpError(404, "couldn't find that open report.");
  return row;
}

const decideStatement = (db: ForumDb, id: number, status: "actioned" | "dismissed", staffId: number, note: string, hidden: number, now: number): ForumStatement =>
  db.prepare(
    "UPDATE illegal_notices SET status = ?, decided_at = ?, decided_by = ?, decision_note = ?, hidden_posts = ? WHERE id = ? AND status = 'open'",
  ).bind(status, now, staffId, note, hidden, id);

async function actOnNotice(request: Request, env: Env, id: number): Promise<Response> {
  const session = await requireStaff(request, env);
  const body = await readJson(request);
  const db = forumDb(env);
  const notice = await requireOpenNotice(db, id);
  const note = readNote(body.reason);
  const forMember = readStatementReason(body, env);
  const wanted = body.postIds === undefined ? storedPostIds(notice.post_ids) : readPostIds(body.postIds);
  // Something that isn't a post (a profile, an image) is handled with its own
  // tool; then the note has to say what was done.
  if (!wanted.length && !note) throw new HttpError(400, "name the posts to hide, or say what you did instead.");
  if (wanted.length) {
    const { results = [] } = await db.prepare(`SELECT id FROM posts WHERE id IN (${marks(wanted.length)}) LIMIT ${MAX_NOTICE_POSTS}`).bind(...wanted).all<Row>();
    const found = results.map((post) => Number(post.id));
    const missing = wanted.filter((postId) => !found.includes(postId));
    if (missing.length) throw new HttpError(404, "couldn't find post " + missing.join(", ") + ".");
  }
  const now = nowSeconds();
  const staffId = Number(session.user.id);
  const results = await db.batch([
    ...hideNoticePostsStatements(db, wanted, staffId, id, now, forMember),
    decideStatement(db, id, "actioned", staffId, note, wanted.length, now),
  ]);
  if (!wroteRow(results[results.length - 1])) throw new HttpError(409, "another admin already resolved this report.");
  if (wanted.length) void syncSearchPosts(env, request, wanted);
  if (notice.email) await mailDecision(request, env, String(notice.email), "actioned", false);
  return json({ ok: true, hidden: wanted.length });
}

async function dismissNotice(request: Request, env: Env, id: number): Promise<Response> {
  const session = await requireStaff(request, env);
  const body = await readJson(request);
  const db = forumDb(env);
  const notice = await requireOpenNotice(db, id);
  const note = readNote(body.reason);
  if (!note) throw new HttpError(400, "write a short reason. the person who reported it can read it.");
  const result = await decideStatement(db, id, "dismissed", Number(session.user.id), note, 0, nowSeconds()).run();
  if (!wroteRow(result)) throw new HttpError(409, "another admin already resolved this report.");
  if (notice.email) await mailDecision(request, env, String(notice.email), "dismissed", notice.complained_at === null);
  return json({ ok: true });
}

// Daily: who reported it and everything they typed go a year after the
// decision; the post numbers, kind, decision and dates stay as the record.
export async function clearOldIllegalNotices(env: Env, now: number = nowSeconds()): Promise<number> {
  const result = await forumDb(env).prepare(
    "UPDATE illegal_notices SET name = NULL, email = NULL, locations = '', reason = '', law = '', complaint = '', decision_note = '', " +
      "personal_cleared_at = ? WHERE personal_cleared_at IS NULL AND status <> 'open' AND decided_at IS NOT NULL AND decided_at < ? RETURNING id",
  ).bind(now, now - NOTICE_RETENTION_SECONDS).all();
  // Count the returned rows, not meta.changes (api/core/write-result.ts).
  return result.results?.length ?? 0;
}

const DECISION_ROUTE = /^\/api\/admin\/illegal-reports\/([0-9]{1,12})\/(action|dismiss)$/;
type Handler = () => Promise<Response>;

export async function handleIllegalReportRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  const only = (allowed: string, answer: Handler): Promise<Response> => {
    if (method !== allowed) throw new HttpError(405, ERROR_CODES.method_not_supported);
    return answer();
  };
  if (path === "/api/illegal-reports") return only("POST", () => submitNotice(request, env));
  if (path === "/api/illegal-reports/page") return only("GET", readPage);
  if (path === "/api/illegal-reports/status") return only("POST", () => readStatus(request, env));
  if (path === "/api/illegal-reports/complaint") return only("POST", () => submitComplaint(request, env));
  if (path === "/api/admin/illegal-reports") return only("GET", () => listNotices(request, env));
  const decision = path.match(DECISION_ROUTE);
  if (!decision) return null;
  const id = Number(decision[1]);
  return only("POST", () => (decision[2] === "action" ? actOnNotice(request, env, id) : dismissNotice(request, env, id)));
}
