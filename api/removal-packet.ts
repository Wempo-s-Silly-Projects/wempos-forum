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

// The prepared report for NCMEC's CyberTipline, for the rare request that
// concerns a minor (18 USC 2258A). Owner only. It gathers what the forum
// already stores into one plain-text page, so the adult who files the report
// doesn't have to look for it under pressure. It sends nothing, changes
// nothing, and doesn't say what a picture shows: that's for a person.
//
// Contents follow 18 USC 2258A(b) (read 2026-12-26 at
// https://www.law.cornell.edu/uscode/text/18/2258A) and the questions on the
// CyberTipline's public form (https://report.cybertip.org/reporting, read
// 2026-12-26). The link, the phone number and the 911 line are from
// https://report.cybertip.org/ and
// https://www.missingkids.org/gethelpnow/cybertipline (both read 2026-12-26).
//
// No picture bytes and no links to a picture file, ever. Private messages:
// only that a picture was in one and who uploaded it.
import { requireAdmin } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { HttpError, json } from "./core/http.ts";
import { siteOrigin } from "./core/site.ts";
import { isHashKey } from "./image-copies.ts";
import { namedPictures, placesOf, type NamedPlaces } from "./removal-clock.ts";

type Row = Readonly<Record<string, unknown>>;
export const CYBERTIPLINE_URL = "https://report.cybertip.org/";
export const CYBERTIPLINE_PHONE = "1-800-843-5678";
const MAX_PLACES = 500;

export interface PacketPost {
  readonly id: number; readonly url: string; readonly authorId: number; readonly username: string; readonly postedAt: string;
  readonly visibility: string; readonly pictures: readonly string[]; readonly hold: "post" | "account" | null;
}
export interface PacketPicture { readonly key: string; readonly sha256: string | null; readonly altered: boolean; readonly exactCopies: number }
export interface PacketPlace {
  readonly key: string; readonly kind: "post" | "gif" | "emoji" | "message" | "avatar"; readonly postId: number | null;
  readonly userId: number | null; readonly username: string | null; readonly uploadedAt: string | null;
}
export interface PacketAccount {
  readonly id: number; readonly username: string; readonly signedUpAt: string; readonly email: string | null;
  readonly country: string | null; readonly region: string | null; readonly signupCountry: string | null; readonly detectedCountry: string | null; readonly held: boolean;
}
export interface PacketTimes {
  readonly received: string; readonly firstAlert: string | null; readonly opened: string | null; readonly acknowledged: string | null;
  readonly hiddenByForum: string | null; readonly decided: string | null;
}
export interface PacketRequester { readonly actingFor: string; readonly name: string | null; readonly contact: string | null; readonly details: string }
export interface PacketFields {
  readonly requestId: number; readonly sent: false; readonly madeAt: string; readonly source: string; readonly status: string; readonly times: PacketTimes;
  readonly posts: readonly PacketPost[]; readonly missingPosts: readonly number[]; readonly pictureLinks: number; readonly copiesDeleted: number;
  readonly pictures: readonly PacketPicture[]; readonly places: readonly PacketPlace[]; readonly placesCut: boolean;
  readonly accounts: readonly PacketAccount[]; readonly requester: PacketRequester | null;
}

const list = (values: readonly unknown[]): string => JSON.stringify([...new Set(values)]);
const LISTED = "(SELECT value FROM json_each(?))";
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
// Seconds since 1970 -> "2026-12-26 18:04:05 UTC".
const utc = (seconds: unknown): string => new Date(Number(seconds) * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");
const utcOrNull = (seconds: unknown): string | null => (Number(seconds) > 0 ? utc(seconds) : null);

// ---- gathering (reads only) ------------------------------------------------

interface Holds { readonly posts: ReadonlySet<number>; readonly users: ReadonlySet<number> }

async function pictureKeys(db: ForumDb, requestId: number, named: readonly string[]): Promise<{ exact: string[]; altered: string[] }> {
  const { results = [] } = await db.prepare(
    "SELECT 0 AS altered, image_key FROM removal_targets WHERE request_id = ?1 " +
      "UNION ALL SELECT 1, image_key FROM removal_suspects WHERE request_id = ?1 AND state <> 'kept' LIMIT 500",
  ).bind(requestId).all<Row>();
  const altered = results.flatMap((row) => (Number(row.altered) === 1 ? [String(row.image_key)] : []));
  const targets = results.map((row) => String(row.image_key));
  return { exact: [...new Set([...named, ...targets])].filter((key) => !altered.includes(key)), altered };
}

async function findPlaces(db: ForumDb, keys: readonly string[]): Promise<PacketPlace[]> {
  if (!keys.length) return [];
  const { results = [] } = await db.prepare(
    "SELECT 'post' AS kind, a.hash AS key, a.post_id, p.author_id AS user_id, u.username, a.created_at FROM attachments a JOIN posts p ON p.id = a.post_id " +
      "LEFT JOIN users u ON u.id = p.author_id WHERE a.hash IN (SELECT value FROM json_each(?1)) " +
      "UNION ALL SELECT 'gif', g.hash, NULL, g.uploader_id, u.username, g.created_at FROM gifs g LEFT JOIN users u ON u.id = g.uploader_id WHERE g.hash IN (SELECT value FROM json_each(?1)) " +
      "UNION ALL SELECT 'emoji', e.hash, NULL, e.uploader_id, u.username, e.created_at FROM community_emoji e LEFT JOIN users u ON u.id = e.uploader_id WHERE e.hash IN (SELECT value FROM json_each(?1)) " +
      "UNION ALL SELECT 'message', i.hash, NULL, i.uploader_id, NULL, NULL FROM dm_images i WHERE i.hash IN (SELECT value FROM json_each(?1)) " +
      "UNION ALL SELECT 'avatar', 'avatar:' || u.id || ':' || u.avatar_version, NULL, u.id, u.username, u.avatar_updated_at FROM users u " +
      `WHERE u.id IN (SELECT value FROM json_each(?2)) AND 'avatar:' || u.id || ':' || u.avatar_version IN (SELECT value FROM json_each(?1)) LIMIT ${MAX_PLACES}`,
  ).bind(list(keys), list(keys.filter((key) => !isHashKey(key)).map((key) => Number(key.split(":")[1])))).all<Row>();
  return results.map((row) => ({
    key: String(row.key), kind: row.kind as PacketPlace["kind"], postId: row.post_id === null ? null : Number(row.post_id),
    userId: row.user_id === null ? null : Number(row.user_id), username: text(row.username), uploadedAt: utcOrNull(row.created_at),
  }));
}

async function findPosts(db: ForumDb, ids: readonly number[]): Promise<readonly Row[]> {
  if (!ids.length) return [];
  return (await db.prepare(
    "SELECT p.id, p.author_id, p.visibility, p.created_at, COALESCE(up.parent_id, p.parent_id, p.id) AS root, u.username FROM posts p " +
      `LEFT JOIN posts up ON up.id = p.parent_id LEFT JOIN users u ON u.id = p.author_id WHERE p.id IN ${LISTED} ORDER BY p.id LIMIT 100`,
  ).bind(list(ids)).all<Row>()).results ?? [];
}

async function findHolds(db: ForumDb, posts: readonly number[], users: readonly number[]): Promise<Holds> {
  const { results = [] } = await db.prepare(
    `SELECT target_kind, target_id FROM legal_holds WHERE (target_kind = 'post' AND target_id IN ${LISTED}) OR (target_kind = 'user' AND target_id IN ${LISTED}) LIMIT 1000`,
  ).bind(list(posts), list(users)).all<Row>();
  const of = (kind: string) => new Set(results.flatMap((row) => (row.target_kind === kind ? [Number(row.target_id)] : [])));
  return { posts: of("post"), users: of("user") };
}

async function findAccounts(db: ForumDb, ids: readonly number[], holds: Holds): Promise<PacketAccount[]> {
  if (!ids.length) return [];
  const { results = [] } = await db.prepare(
    "SELECT u.id, u.username, u.created_at, e.email, f.country, f.region, s.country AS signup_country, s.detected_country FROM users u " +
      "LEFT JOIN account_emails e ON e.user_id = u.id LEFT JOIN member_facts f ON f.user_id = u.id LEFT JOIN signup_consents s ON s.user_id = u.id " +
      `WHERE u.id IN ${LISTED} ORDER BY u.id LIMIT 500`,
  ).bind(list(ids)).all<Row>();
  return results.map((row) => ({
    id: Number(row.id), username: String(row.username), signedUpAt: utc(row.created_at), email: text(row.email),
    country: text(row.country), region: text(row.region), signupCountry: text(row.signup_country), detectedCountry: text(row.detected_country),
    held: holds.users.has(Number(row.id)),
  }));
}

// People paste links into their own words too: those stay in the forum.
const withoutLinks = (words: unknown): string => String(words ?? "").replace(/(?:https?:\/\/|www\.|\/api\/)\S+/gi, "[link left out]");
const requesterOf = (row: Row): PacketRequester => ({
  actingFor: row.acting_for === "behalf" ? "someone they act for" : "themselves", name: text(row.signature), contact: text(row.contact), details: withoutLinks(row.details),
});

const timesOf = (row: Row): PacketTimes => ({
  received: utc(row.created_at), firstAlert: utcOrNull(row.first_alert_at), opened: utcOrNull(row.seen_at),
  acknowledged: utcOrNull(row.acked_at), hiddenByForum: utcOrNull(row.held_at), decided: utcOrNull(row.decided_at),
});

const pictureLinksIn = (places: NamedPlaces): number =>
  places.attachments.length + places.gifs.length + places.messages.length + places.emoji.length + places.avatars.length;

const postUrl = (origin: string, id: number, root: number): string => `${origin}/posts/${root}${root === id ? "" : `#reply-${id}`}`;

async function gather(env: Env, origin: string, row: Row, withRequester: boolean): Promise<PacketFields> {
  const db = forumDb(env);
  const wanted = placesOf(env, row.locations);
  const named = await namedPictures(db, wanted);
  const { exact, altered } = await pictureKeys(db, Number(row.id), named.keys);
  const [places, posts] = await Promise.all([findPlaces(db, [...exact, ...altered]), findPosts(db, named.postIds)]);
  const authors = posts.map((post) => Number(post.author_id));
  const pictured = exact.flatMap((key) => (isHashKey(key) ? [] : [Number(key.split(":")[1])]));
  const users = [...new Set([...authors, ...places.flatMap((place) => place.userId ?? []), ...pictured])];
  const holds = await findHolds(db, named.postIds, users);
  const known = posts.map((post) => Number(post.id));
  const onNamed = (place: PacketPlace): boolean => place.postId !== null && known.includes(place.postId);
  return {
    requestId: Number(row.id), sent: false, madeAt: utc(nowSeconds()), source: String(row.source), status: String(row.status), times: timesOf(row),
    posts: posts.map((post) => {
      const [id, authorId] = [Number(post.id), Number(post.author_id)];
      return {
        id, url: postUrl(origin, id, Number(post.root)), authorId, username: String(post.username ?? ""), postedAt: utc(post.created_at), visibility: String(post.visibility),
        pictures: [...new Set(places.flatMap((place) => (place.postId === id ? [place.key] : [])))],
        hold: holds.posts.has(id) ? "post" : holds.users.has(authorId) ? "account" : null,
      };
    }),
    missingPosts: wanted.posts.filter((id) => !known.includes(id)), pictureLinks: pictureLinksIn(wanted), copiesDeleted: Number(row.removed_copies) || 0,
    pictures: [...exact, ...altered].map((key) => ({
      key, sha256: isHashKey(key) ? key : null, altered: altered.includes(key), exactCopies: places.filter((place) => place.key === key && !onNamed(place)).length,
    })),
    places: places.filter((place) => !onNamed(place)), placesCut: places.length >= MAX_PLACES,
    accounts: await findAccounts(db, users, holds), requester: withRequester ? requesterOf(row) : null,
  };
}

// ---- the page --------------------------------------------------------------

const heading = (title: string): string[] => ["", "", title, "-".repeat(title.length)];
const or = (value: string | null, otherwise: string): string => value ?? otherwise;

const INTRO = [
  "This is a prepared draft for the CyberTipline of the National Center for Missing & Exploited Children (NCMEC).",
  "IT HAS NOT BEEN SENT TO ANYONE. An adult has to read it, decide, and send the report themselves.",
  "",
  "The forum put it together from its own records. It doesn't say what any picture shows, because nobody and nothing has judged that here.",
  "It has no pictures in it and no links that open a picture file. The post links below may still show a picture to staff.",
  "Give this page only to NCMEC, to law enforcement, or where legal process needs it (18 USC 2258A(g)(4)). Not to other staff, a chat or an AI tool.",
  "This is not legal advice.",
];

const STEPS = [
  "1. If a child is in danger right now, call 911 (or your local police) first.",
  "2. Put a legal hold on every post and account in part 4 that doesn't have one, on /take-it-down. Do it BEFORE pressing remove: removing deletes pictures that aren't held.",
  "3. Read parts 2 to 5, then go through the checklist in part 6.",
  `4. Report it at ${CYBERTIPLINE_URL} or call ${CYBERTIPLINE_PHONE} (open 24 hours). If the forum has a provider account with NCMEC, report through that one.`,
  "   The law says a provider reports \"as soon as reasonably possible after obtaining actual knowledge\" (18 USC 2258A(a)(1)(A)(i)). Don't wait for the 48-hour clock.",
  "5. Write down the report number, the date and the time. Keep the holds on for at least 1 year from then.",
  "6. Don't download, copy, forward or screenshot the pictures. If NCMEC or the police want them, ask them how to hand them over.",
];

const CHECKLIST = [
  "[ ] Does this need a report? The forum can't answer that, and this page doesn't try to.",
  "[ ] Is a child in physical danger because of it? (the form asks)",
  "[ ] What happened, in your own words (the form takes up to 3000 characters), and which of the form's categories fits.",
  "[ ] When it happened. All times here are UTC; the form asks for the time zone.",
  "[ ] Where it happened. The form can take the links from part 3 as a list.",
  "[ ] Whether the links were already reported to the company that runs the site. That's us.",
  "[ ] Anything you know about the child or the person who posted it that isn't on this page. Leave out guesses, or say they're guesses.",
  "[ ] Whether to give the requester's contact details. They belong to the person shown or somebody helping them. Ask them first if you safely can.",
  "[ ] Your own name and contact details, and the forum's: a provider gives its mailing address, phone, email and one person to contact (18 USC 2258A(a)(1)(B)(i)).",
  "[ ] The legal holds are on.",
];

function timeLines({ times, source, status, requestId }: PacketFields): string[] {
  return [
    ...heading("2. WHEN THINGS HAPPENED (every time is UTC, offset +00:00)"),
    `Request number: ${requestId} (now: ${status})`,
    `Reached the forum: ${times.received}, ${source === "email" ? "by email" : "through the form at /take-it-down"}`,
    `First alert sent to the people responsible: ${or(times.firstAlert, "none recorded")}`,
    `First opened by one of them: ${or(times.opened, "not yet")}`,
    `Somebody said they're on it: ${or(times.acknowledged, "not yet")}`,
    `Hidden by the forum itself after 24 hours: ${or(times.hiddenByForum, "no")}`,
    `Decided by a person: ${or(times.decided, "not yet")}`,
  ];
}

const pictureName = (key: string): string => (isHashKey(key) ? key : `profile picture of account ${key.split(":")[1] ?? "?"} (no SHA-256 stored)`);

const placeLine = (place: PacketPlace): string => {
  const who = place.userId === null ? "account not known" : `account ${place.userId}`;
  if (place.kind === "message") return `in a private message, uploaded by ${who}`;
  const where = { post: `post ${place.postId ?? "?"}`, gif: "the GIF library", emoji: "the community emoji", avatar: "a profile picture" }[place.kind];
  return `${where}, by ${place.username ?? "unknown"} (${who})${place.uploadedAt ? `, uploaded ${place.uploadedAt}` : ""}`;
};

function postLines({ posts, missingPosts, pictureLinks }: PacketFields): string[] {
  return [
    ...heading("3. THE POSTS AND PICTURES"),
    ...posts.flatMap((post) => [
      `Post ${post.id}: ${post.url}`,
      `  By: ${post.username} (account ${post.authorId})`,
      `  Posted: ${post.postedAt}`,
      `  Visibility now: ${post.visibility}`,
      ...(post.pictures.length ? post.pictures.map((key) => `  Picture, SHA-256: ${pictureName(key)}`) : ["  Pictures stored on it now: none"]),
      "",
    ]),
    ...(posts.length ? [] : ["The request doesn't name a post that's still on the forum."]),
    ...missingPosts.map((id) => `Post ${id} was named but isn't on the forum: deleted, or a wrong number.`),
    ...(pictureLinks ? [`Links straight to a picture file in the request: ${pictureLinks} (left out here on purpose).`] : []),
    "The request's own words may name more places. Read them in the queue on /take-it-down.",
  ];
}

function copyLines({ pictures, places, placesCut, copiesDeleted }: PacketFields): string[] {
  const altered = pictures.filter((picture) => picture.altered);
  const where = (key: string) => places.filter((place) => place.key === key).map((place) => `    ${placeLine(place)}`);
  return [
    "",
    "Pictures the request is about, and where else each one is stored now:",
    ...pictures.filter((picture) => !picture.altered).flatMap((picture) => [`  ${pictureName(picture.key)}: ${picture.exactCopies} exact copies elsewhere`, ...where(picture.key)]),
    `Altered copies the forum's search found (cropped, resized or edited; it can be wrong): ${altered.length}`,
    ...altered.flatMap((picture) => [`  ${pictureName(picture.key)}`, ...where(picture.key)]),
    `Copies already deleted when the request was decided: ${copiesDeleted}`,
    ...(placesCut ? [`Only the first ${MAX_PLACES} places are listed.`] : []),
  ];
}

const noHold = (what: string): string => `!!! NO LEGAL HOLD on ${what}. It can still be deleted.`;

function holdLines({ posts, accounts }: PacketFields): string[] {
  const missing = [...posts.filter((post) => !post.hold).map((post) => `post ${post.id}`), ...accounts.filter((account) => !account.held).map((account) => `account ${account.id} (${account.username})`)];
  return [
    ...heading("4. LEGAL HOLDS"),
    "A finished report counts as a request to \"preserve the contents provided in the report for 1 year after the submission to the CyberTipline\" (18 USC 2258A(h)(1)),",
    "with other files that are reasonably accessible and give context (18 USC 2258A(h)(2)). On this forum a legal hold does that.",
    "",
    ...missing.map(noHold),
    ...(missing.length ? ["!!! PUT THE HOLDS ON NOW, before you remove or report anything.", ""] : []),
    ...posts.filter((post) => post.hold).map((post) => `Held: post ${post.id}${post.hold === "account" ? " (through its author's account)" : ""}`),
    ...accounts.filter((account) => account.held).map((account) => `Held: account ${account.id} (${account.username})`),
  ];
}

function accountLines({ accounts }: PacketFields): string[] {
  const place = (account: PacketAccount): string => [account.country, account.region].filter(Boolean).join(", ") || "not stored";
  return [
    ...heading("5. THE ACCOUNTS"),
    "Being listed only means the account posted or uploaded one of the pictures above.",
    "",
    ...accounts.flatMap((account) => [
      `Account ${account.id}: ${account.username}`,
      `  Signed up: ${account.signedUpAt}`,
      `  Email: ${or(account.email, "not stored")}`,
      `  Country and region they told us: ${place(account)}`,
      `  Country at sign-up: ${or(account.signupCountry, "not stored")} (worked out from the connection: ${or(account.detectedCountry, "not stored")})`,
      "",
    ]),
    "IP addresses: not stored. The forum only keeps a keyed hash (a scrambled code) of them for bans, so there's no address here to give.",
  ];
}

function requesterLines({ requester }: PacketFields): string[] {
  const title = heading("7. WHO ASKED FOR THE REMOVAL");
  if (!requester) return [...title, "Left out. It's the data of the person shown, or of somebody helping them, and giving it to NCMEC is optional.", "Add ?requester=1 to this page's address to include it."];
  return [
    ...title,
    "OPTIONAL. This is the data of the person shown, or of somebody helping them. Take this part out unless you decided to share it.",
    `Asking for: ${requester.actingFor}`,
    `Name they signed with: ${or(requester.name, "not stored")}`,
    `How to reach them: ${or(requester.contact, "not stored")}`,
    `What they added: ${requester.details || "nothing"}`,
  ];
}

export function packetText(fields: PacketFields): string {
  return [
    "DRAFT REPORT FOR THE CYBERTIPLINE. NOT SENT.", `Made ${fields.madeAt}`, "", ...INTRO,
    ...heading("1. WHAT TO DO"), ...STEPS,
    ...timeLines(fields), ...postLines(fields), ...copyLines(fields), ...holdLines(fields), ...accountLines(fields),
    ...heading("6. WHAT ONLY YOU CAN DECIDE OR FILL IN"), ...CHECKLIST,
    ...requesterLines(fields), "",
  ].join("\n");
}

const PACKET_ROUTE = /^\/api\/admin\/take-it-down\/([0-9]{1,15})\/packet$/;

export async function handleRemovalPacketRoute(request: Request, env: Env, path: string, method: string): Promise<Response | null> {
  const match = PACKET_ROUTE.exec(path);
  if (!match) return null;
  if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
  await requireAdmin(request, env, false);
  const row = await forumDb(env).prepare("SELECT * FROM ncii_requests WHERE id = ? LIMIT 1").bind(Number(match[1])).first<Row>();
  if (!row) throw new HttpError(404, "couldn't find a request with that number.");
  const withRequester = new URL(request.url).searchParams.get("requester") === "1";
  const fields = await gather(env, siteOrigin(env, request), row, withRequester);
  return json({ text: packetText(fields), fields });
}
