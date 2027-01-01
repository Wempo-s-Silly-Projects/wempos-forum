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

// How to really do every write: for each action, what has to be there first and
// a request that works for somebody who may. A refusal only counts because the
// very same request goes through for someone else.
//
// Key: "METHOD /path" or "METHOD /path | variant". `make({ by, whose, me })`
// writes what's needed and returns the request's parts: `:id` and friends in the
// path are filled from it. `whose` is the id of the member the thing belongs to,
// `by` who asks ("member", "owner", ...), `me` their id (null for a guest).
import { createECDH, createHash, createHmac } from "node:crypto";
import { gzipSync } from "node:zlib";
import { png } from "../helpers/png.js";
import { registration, signIn } from "./passkey.js";
import { AFTER, STATES } from "./states.js";
import { DAY, ORIGIN, PASSWORD, PEOPLE, SECRETS, TOTP_SECRET, add, agentToken, get, nameOf, networkHash, now, run, sealedEmail, sessionHash, sha256Hex } from "./world.js";

const { owner: OWNER, admin: ADMIN, colleague: COLLEAGUE, other: OTHER, bystander: BYSTANDER, kid: KID, banned: BANNED, silenced: SILENCED } =
  Object.fromEntries(Object.entries(PEOPLE).map(([who, { id }]) => [who, id]));
const UUID = "00000000-0000-4000-8000-0000000000aa";
const CSS_VERSION = "0123456789abcdef0123456789abcdef";
const CANNED = "abcdef012345";
const GIF_FILE = new Uint8Array(Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"));
const NETWORK = "203.0.113.9";
const fromBannedNetwork = { "CF-Connecting-IP": NETWORK };
const LINK = "L".repeat(43);
const NEW_PASSWORD = "a brand new long passphrase 42";

// ---- things ----------------------------------------------------------------

const post = (author, more = {}) =>
  add("posts", { author_id: author, body: "a post about snacks", created_at: now() - 60, last_activity_at: now() - 60, board: "general", visibility: "public", ...more });
const reply = (author, root, more = {}) => post(author, { parent_id: root, body: "a reply about snacks", ...more });
const setting = (key, value) => add("site_settings", { key, value: typeof value === "string" ? value : JSON.stringify(value), updated_at: now() });
const poll = (postId, options = {}) => {
  const id = add("polls", { post_id: postId, question: "best snack?", created_at: now() });
  const [first] = ["chips", "cookies"].map((label, position) => add("poll_options", { poll_id: id, label, position }));
  if (options.closes) add("poll_deadlines", { post_id: postId, closes_at: now() + DAY });
  return first;
};
const picture = { mime: "image/png", data: png() };
const attachment = async (author, status = "pending") => {
  const postId = post(author);
  add("attachments", { id: UUID, post_id: postId, created_by: author, created_at: now(), mime: "image/png", version: "v1", status, hash: await sha256Hex(picture.data), source_kind: "upload" });
  add("attachment_chunks", { attachment_id: UUID, kind: status, seq: 0, data: picture.data });
};
const kase = (user, more = {}) => {
  const id = add("mod_cases", { public_id: "ABCDEF0123", user_id: user, created_by: OWNER, source: "staff", outcome: "warning", moderator_note: "be nice", points: 1, status: "active", created_at: now() - 60, ...more });
  add("mod_infractions", { case_id: id, reason: "spam", severity: "light", points: 1 });
  return id;
};
/** One of the owner's settings, as the desk stores it. */
const option = (key, value) => setting(`setting.${key}`, value);
const legalHold = (kind, id) => add("legal_holds", { target_kind: kind, target_id: id, created_by: OWNER, created_at: now() });
const report = (postId, reporter = BYSTANDER) => add("reports", { post_id: postId, reporter_id: reporter, reason: "rude", status: "open", created_at: now() });
const session = async (user, name) => add("sessions", { token_hash: await sha256Hex(name), user_id: user, csrf_token: "c", created_at: now(), expires_at: now() + DAY });
const link = async (purpose, whose) => add("kid_tokens", { token_hash: await sha256Hex(LINK), purpose, created_at: now(), expires_at: now() + DAY, ...whose });

/** A browser that gets notifications, with keys made up from a word. */
const phoneKeys = createECDH("prime256v1");
phoneKeys.setPrivateKey(createHash("sha256").update("phone").digest());
const PHONE = {
  endpoint: "https://fcm.googleapis.com/fcm/send/made-up", label: "Firefox · Android",
  keys: { p256dh: phoneKeys.getPublicKey("base64url"), auth: Buffer.from("sixteen bytes ok").toString("base64url") },
};
const phone = (user) => add("push_subscriptions", {
  user_id: user, session_hash: get("SELECT token_hash FROM sessions WHERE user_id = ?", user).token_hash, endpoint: PHONE.endpoint, ...PHONE.keys, created_at: now(),
});

/** What a name server says about any name: a public address. */
const publicName = () => ({ Status: 0, Answer: [{ type: 1, data: "93.184.215.14" }] });
const STRANGER = "https://rude.example/users/stranger";
const outsidePost = (status) => {
  add("fedi_actors", { id: STRANGER, domain: "rude.example", handle: "stranger@rude.example", inbox: `${STRANGER}/inbox`, fetched_at: now() });
  return add("fedi_remote_posts", { ap_id: `${STRANGER}/1`, actor_id: STRANGER, domain: "rude.example", board: "general", title: "snacks", text: "a post from outside", status, created_at: now() });
};
const outsideFollower = () => add("fedi_followers", { board: "general", actor_id: STRANGER, inbox: `${STRANGER}/inbox`, created_at: now() });
const aWebhook = ({ whose }) => ({ id: add("webhooks", { user_id: whose, url: "https://bot.example/hook", events: "post.created", salt: "salty", created_at: now() }) });

/** An app asking to sign in, and the member "other" who already said yes to it. */
const [APP_VERIFIER, APP_CODE] = ["V".repeat(43), "C".repeat(43)];
const appAsk = { app: "cli", challenge: createHash("sha256").update(APP_VERIFIER).digest("base64url"), state: "S".repeat(22), port: "43210", device: "laptop" };
const anApp = { "X-Wempo-Client": "cli/1.0.0" };
const waitingApp = async () => {
  await session(OTHER, "said yes");
  add("app_signin_codes", {
    challenge: appAsk.challenge, code_hash: await sha256Hex(APP_CODE), session_hash: await sha256Hex("said yes"), user_id: OTHER, app: "cli", device: "laptop", expires_at: now() + 60,
  });
  return {};
};

/** The six digits an authenticator app shows right now. */
export function totpCode() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...TOTP_SECRET].map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now() / 30)));
  const mac = createHmac("sha1", Buffer.from(bits.match(/.{8}/g).map((byte) => Number.parseInt(byte, 2)))).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const proof = () => ({ currentPassword: PASSWORD, code: totpCode() });

function form(fields) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value instanceof Uint8Array ? new Blob([value], { type: "image/png" }) : value, ...(value instanceof Uint8Array ? ["a.png"] : []));
  return data;
}

// ---- the recipes ---------------------------------------------------------------

const REASON = { reason: "checked" };
const onPost = (body, more) => ({ make: ({ whose }) => ({ id: post(whose, more) }), body });
const onQueryPost = (body) => ({ make: ({ whose }) => { const id = post(whose); return { query: { post: id }, body: body?.(id) }; } });
const toMember = (body) => ({ make: ({ whose }) => ({ id: whose, name: "other" }), body });
/** A desk action on a plain member. */
const onBystander = (body) => ({ make: () => ({ id: BYSTANDER }), body });
const onColleague = (body) => ({ make: () => ({ id: COLLEAGUE }), body });
const onOwner = (body) => ({ make: () => ({ id: OWNER }), body });
const plain = (body, make = () => ({}), headers = undefined) => ({ make, body, headers });
/** Somebody halfway through signing in: the password was right, the code is next. */
const withChallenge = async ({ by }) => {
  const challenge = "C".repeat(32);
  const user = { guest: ADMIN, admin: ADMIN, owner: OWNER }[by] ?? PEOPLE[by].id;
  run("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?", TOTP_SECRET, user);
  add("totp_challenges", { token_hash: await sha256Hex(challenge), user_id: user, created_at: now(), expires_at: now() + 240 });
  return { challenge };
};
const oldAccount = ({ me }) => { if (me) run("UPDATE users SET account_version = 1, accounts_v2_at = NULL WHERE id = ?", me); return {}; };
/** For things that are always the same member's, so a second one isn't a bystander's. */
const oneTarget = (recipe) => ({ ...recipe, oneTarget: true });
/** For who a request names in its own body. */
const about = (people, recipe) => ({ ...recipe, about: people });
/** For calls that hold a key instead of a browser session: whoever asks, only the key counts. */
const withKey = (headers, make, body) => ({ make, body, headers, noBrowser: true });

const adult = { birthYear: 1990, birthMonth: 1 };
const newcomer = { username: "newcomer", password: NEW_PASSWORD, consent: { agree: true, country: "CA" }, age: adult, country: "CA", region: "" };
const wrongly = [{ reason: "spam", severity: "moderate" }];
const caseOn = (userId, more = {}) => ({ userId, outcome: "warning", infractions: wrongly, moderatorNote: "be nice", staffNote: "x", ...more });
const automod = { Authorization: `Bearer ${SECRETS.automod}` };
const relay = { "X-Relay-Token": SECRETS.relay };
const rpc = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
const asAgent = ({ by }) => ({ Authorization: `Bearer ${agentToken(by)}` });
const tool = (name, make, args) => ({ make, headers: asAgent, noBrowser: true, body: (made) => rpc(name, args(made)) });
const makeDraft = (id = 1) => add("shared_drafts", { id, author_id: ADMIN, body: "news soon", board: "general", created_at: now(), updated_at: now() });
const kidRequest = async (more = {}) => add("kid_requests", { id: 1, code: "KIDCODE1", parent_email: await sealedEmail("kid-request:KIDCODE1"), region: "FL", status: "waiting", created_at: now(), ...more });
const offer = (to = ADMIN) => add("ownership_offers", { id: 1, from_id: OWNER, to_id: to, created_at: now(), expires_at: now() + DAY });

const parentSays = (action, make = () => {}) => plain({ token: LINK, action, confirm: true }, async () => { make(); await link("parent", { user_id: KID }); return {}; });

// The old-forum importer.
const BOT_TOKEN = "t".repeat(60);
const GUILD = "1".repeat(18);
const importConsent = { ownerOfForum: true, membersTold: true };
const PIECE = gzipSync("{}");
const UPLOADED = { summary: { posts: 0, imageBytes: 0, images: 0, members: 0, places: [] }, pieces: { records: 0, images: 0 } };
const importJob = (status, settings = {}) => add("import_jobs", { id: 1, source: "phpbb", status, community_name: "old place", settings_json: JSON.stringify(settings), runner_json: "{}", created_at: now(), updated_at: now() });
const pieceQuery = { query: { seq: 1, kind: "records" } };
/** An import in `status`, asked from the import page. */
const importing = (status, body = {}) => plain(body, () => { importJob(status); return body === PIECE ? pieceQuery : {}; });
/** The same, asked by the command, with the key `maker` made for it. */
const keyedImport = (status, body = {}, { key = LINK, until = DAY, maker = "owner", session: keySession } = {}) =>
  withKey({ "X-Import-Key": key }, async () => {
    importJob(status, { createdBy: PEOPLE[maker].id, keyHash: await sha256Hex(LINK), keyUntil: now() + until, keySession: keySession ?? await sessionHash(maker) });
    return body === PIECE ? pieceQuery : {};
  }, body);
const CRAWL_CODE = "wempos-rescue-" + "c".repeat(24);
/** A guest-only crawl of an old forum the owner has shown to be theirs. */
const crawling = (body, permit = {}) => plain(body, () => {
  const value = { code: CRAWL_CODE, base: "https://old.example/forum/", by: OWNER, madeAt: now(), consentAt: now(), provenAt: now(), robots: { rules: [], delay: 0 }, ...permit };
  add("site_settings", { key: "import.crawl", value: JSON.stringify(value), updated_at: now() });
  return {};
});
const PACKED_ROWS = Buffer.from(JSON.stringify([[1, 2, gzipSync("{}").toString("hex")]]));
const HAS_IDS = { first_post: 1, last_post: 2, first_member: 1, last_member: 1 };
const packedJob = (body, settings = {}, createdBy = PEOPLE.owner.id) => add("packed_forums", {
  id: 1, source: "phpbb", engine: "phpbb", name: "old place", created_by: createdBy, created_at: now(), key_json: JSON.stringify(settings), ...(body.posts ? {} : HAS_IDS),
});
const PACKED_FILES = Buffer.from("pictures");
const PACKED_QUERIES = new Map([[PACKED_ROWS, { query: { id: 1, table: "threads" } }], [PACKED_FILES, { query: { id: 1, seq: 1 } }]]);
const packedQuery = (body) => PACKED_QUERIES.get(body) ?? {};
/** An old forum that is coming in as packs, from the import page. */
const packing = (body) => plain(body, () => { packedJob(body); return packedQuery(body); });
/** The same from the command, with the key `maker` made for it. */
const keyedPacking = (body, { key = LINK, until = DAY, maker = "owner", session: keySession } = {}) => withKey({ "X-Import-Key": key }, async () => {
  packedJob(body, { keyHash: await sha256Hex(LINK), keyUntil: now() + until, keySession: keySession ?? await sessionHash(maker) }, PEOPLE[maker].id);
  return packedQuery(body);
}, body);
const claimToken = (letter = "L", until = 9_000_000_000) => `1.${Buffer.from("7").toString("base64url")}.${until}.${letter.repeat(43)}`;
/** An old member nobody has claimed yet, with a link that works. */
const imported = (user = {}, token = claimToken()) => async () => {
  importJob("done");
  const id = add("users", { username: "old_friend", username_key: "old_friend", password_salt: "s", password_hash: "!", role: "member", created_at: now(), ...user });
  add("import_members", { job_id: 1, source_id: "7", user_id: id, claim_code_hash: await sha256Hex(token) });
  return {};
};

export const RECIPES = {
  // Getting in and out.
  "POST /api/auth/login": plain(({ by }) => ({ username: by === "guest" ? "member" : nameOf(by), password: PASSWORD })),
  "POST /api/auth/logout": plain(),
  "POST /api/auth/register": plain(newcomer),
  "POST /api/auth/totp": plain(({ challenge }) => ({ challenge, code: totpCode() }), withChallenge),
  "POST /api/auth/passkey/options": plain({}),
  "POST /api/auth/passkey": { make: async ({ by, me }) => ({ body: await signIn({ userId: me ?? PEOPLE.member.id, sessionHash: await sessionHash(by), origin: ORIGIN, add, now: now() }) }) },
  "POST /api/auth/password/forgot": plain({ identity: "other" }, () => { add("account_emails", { user_id: OTHER, email: "other@example.test", consent_version: "1", verified_at: now(), created_at: now() }); return {}; }),
  "POST /api/auth/password/reset": plain({ token: LINK, password: NEW_PASSWORD }, async () => {
    add("email_tokens", { token_hash: await sha256Hex(LINK), user_id: OTHER, purpose: "reset", created_at: now(), expires_at: now() + 900 });
    return {};
  }),
  "POST /api/auth/email/verify": plain({ token: LINK }, async () => {
    add("email_tokens", { token_hash: await sha256Hex(LINK), user_id: OTHER, purpose: "verify", email: "o@example.test", consent_version: "1", created_at: now(), expires_at: now() + 900 });
    return {};
  }),
  "POST /api/auth/owner-recovery": about([OWNER, ADMIN], plain({ key: SECRETS.recovery, username: "admin", password: NEW_PASSWORD })),
  "POST /api/auth/owner-recovery | a wrong key": plain({ key: "wrong ".repeat(9), username: "admin", password: NEW_PASSWORD }),
  "POST /api/setup": plain({ ...newcomer, username: "founder", setupKey: SECRETS.setup }, () => { run("UPDATE users SET role = 'member' WHERE role = 'admin'"); return {}; }),
  "POST /api/setup | the forum has an owner": plain({ ...newcomer, username: "founder", setupKey: SECRETS.setup }),
  "POST /api/setup | a wrong key": plain({ ...newcomer, username: "founder", setupKey: "wrong ".repeat(9) }, () => { run("UPDATE users SET role = 'member' WHERE role = 'admin'"); return {}; }),
  "POST /api/appeals": plain({ username: "banned", password: PASSWORD, body: "please let me back in" }),
  "POST /api/me/invite": plain({ ref: "other" }, ({ me }) => { if (me) run("UPDATE users SET created_at = ? WHERE id = ?", now() - 60, me); return {}; }),

  // Kid accounts.
  "POST /api/auth/kid-request": { headers: { "CF-IPCountry": "US" }, body: { age: { birthYear: new Date().getUTCFullYear() - 11, birthMonth: 1 }, country: "US", region: "FL", parentEmail: "parent@example.test" } },
  "POST /api/auth/kid-setup": { headers: { "CF-IPCountry": "US" }, body: { token: LINK, username: "littleone", password: NEW_PASSWORD }, make: async () => { await kidRequest({ status: "approved", public_posts_ok: 1, ticked_at: now(), approved_at: now(), reviewer_id: OWNER }); await link("setup", { request_id: 1 }); return {}; } },
  "POST /api/kids/consent": plain({ token: LINK, agree: true, publicPosts: true, dms: true }, async () => { await kidRequest(); await link("consent", { request_id: 1 }); return {}; }),
  "POST /api/kids/parent/link": plain({ username: "kid" }),
  "POST /api/kids/parent": plain({ token: LINK, action: "suspend", confirm: true }, async () => { await link("parent", { user_id: KID }); return {}; }),
  "POST /api/kids/parent | end the pause": parentSays("resume", () => run("UPDATE kid_accounts SET status = 'suspended' WHERE user_id = ?", KID)),
  "POST /api/kids/parent | they're 13 now": parentSays("turned_13"),
  "POST /api/kids/parent | delete everything": oneTarget(parentSays("delete", () => post(KID))),
  "POST /api/kids/parent | a link that isn't one": plain({ token: "M".repeat(43), action: "suspend", confirm: true }),
  "POST /api/admin/kid-requests/:id/approve": plain({ code: "KIDCODE1" }, async () => ({ id: await kidRequest({ status: "parent_ticked", public_posts_ok: 1, ticked_at: now() }) })),
  "POST /api/admin/kid-requests/:id/refuse": plain({ code: "KIDCODE1" }, async () => ({ id: await kidRequest({ status: "parent_ticked", public_posts_ok: 1, ticked_at: now() }) })),

  // My account.
  "PATCH /api/me": plain(({ by }) => (by.includes("kid") ? { profileAccent: "#336699" } : { bio: "i like snacks" })),
  "PATCH /api/me | a bio": plain({ bio: "i like snacks" }),
  "POST /api/me/avatar": { make: () => ({ body: form({ avatar: png({ width: 64, height: 64 }) }) }) },
  "PATCH /api/me/password": plain(() => ({ ...proof(), newPassword: NEW_PASSWORD })),
  "POST /api/me/delete": plain({ currentPassword: PASSWORD }),
  "POST /api/me/delete | a wrong password": plain({ currentPassword: "not it at all" }),
  "POST /api/me/sessions/sign-out-others": plain({}, async ({ me }) => { if (me) await session(me, "another one"); return {}; }),
  "POST /api/me/email": plain(() => ({ ...proof(), email: "new@example.test", consent: true })),
  "DELETE /api/me/email": plain(() => proof(), ({ me }) => { if (me) add("account_emails", { user_id: me, email: "me@example.test", consent_version: "1", verified_at: now(), created_at: now() }); return {}; }),
  "POST /api/me/facts": plain({ country: "CA", region: "", age: adult }, ({ me }) => { if (me) run("DELETE FROM member_facts WHERE user_id = ?", me); return {}; }),
  "POST /api/me/accounts-v2/upgrade": plain(() => ({ ...proof(), newPassword: NEW_PASSWORD }), oldAccount),
  "POST /api/me/totp/setup": plain(() => ({ currentPassword: PASSWORD }), ({ me }) => { if (me) run("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?", me); return {}; }),
  "POST /api/me/totp/confirm": plain(() => ({ code: totpCode() }), ({ me }) => { if (me) run("UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_pending_secret = ? WHERE id = ?", TOTP_SECRET, me); return {}; }),
  "POST /api/me/totp/disable": plain(() => proof(), ({ me }) => { if (me) run("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?", TOTP_SECRET, me); return {}; }),
  "POST /api/me/totp/backups/generate": plain(() => proof(), ({ me }) => { if (me) run("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?", TOTP_SECRET, me); return {}; }),
  "POST /api/me/passkeys/options": plain(() => proof()),
  "POST /api/me/passkeys": { make: async ({ by, me }) => ({ body: await registration({ userId: me, sessionHash: await sessionHash(by), origin: ORIGIN, add, now: now() }) }) },
  "DELETE /api/me/passkeys/:id": plain(undefined, ({ whose }) => ({ id: add("passkeys", { user_id: whose, credential_id: "cmVk", public_key: "k", name: "laptop", created_at: now() }) })),
  "POST /api/api-keys": plain({ name: "robot", scopes: ["whoami"] }),
  "DELETE /api/api-keys/:anything": plain(undefined, async ({ whose }) => ({ anything: add("api_keys", { user_id: whose, name: "robot", token_hash: await sha256Hex("k"), token_prefix: "wk_abc", scopes: "whoami", created_at: now() }) })),
  "POST /api/app-signin/approve": plain(appAsk),
  "POST /api/app-signin/approve | with a code to type": plain({ ...appAsk, port: "" }),
  "POST /api/app-signin/approve | with the admin tools": plain(() => ({ ...appAsk, app: "admin", port: "", ...proof() })),
  "POST /api/app-signin/redeem": about([OTHER], withKey(anApp, waitingApp, { verifier: APP_VERIFIER, code: APP_CODE })),
  "POST /api/app-signin/redeem | by an app that never asked": withKey(anApp, waitingApp, { verifier: "X".repeat(43), code: APP_CODE }),
  "DELETE /api/me/apps/:id": plain(undefined, async ({ whose }) => {
    await session(whose, "an app");
    return { id: add("app_sessions", { token_hash: await sha256Hex("an app"), user_id: whose, app: "cli", created_at: now(), last_used_at: now() }) };
  }),
  "POST /api/webhooks": { ...plain({ url: "https://bot.example/hook", events: ["post.created"] }), web: publicName },
  "DELETE /api/webhooks/:id": plain(undefined, aWebhook),
  "POST /api/webhooks/:id/test": { ...plain(undefined, aWebhook), web: publicName },
  "PUT /api/me/fediverse": plain({ optOut: false }),
  "PUT /api/me/auto-translate": plain({ on: false }),
  "PUT /api/me/hide-profile": plain({ hidden: true }),
  "PUT /api/me/notification-prefs": plain({ muted: ["mention"] }),
  "PUT /api/me/push/prefs": plain({ reply: false, mention: true }),
  "POST /api/me/push/subscriptions": plain(PHONE),
  "DELETE /api/me/push/subscriptions/:id": plain(undefined, ({ whose }) => ({ id: phone(whose) })),
  "POST /api/me/push/unsubscribe": plain({ endpoint: PHONE.endpoint }, ({ whose }) => { phone(whose); return {}; }),
  "POST /api/me/push/test": plain({}, ({ me }) => { if (me) phone(me); return {}; }),
  "POST /api/me/push/opened": plain(() => ({ type: "reply", at: now() }), () => { add("push_daily", { day: new Date(now() * 1000).toISOString().slice(0, 10), kind: "reply", sent: 5 }); return {}; }),
  "POST /api/me/notifications/read-all": plain({}, ({ me }) => { if (me) add("notifications", { user_id: me, target_post_id: post(OTHER), created_at: now() }); return {}; }),
  "POST /api/me/notifications/read-thread/:id": plain({}, ({ me }) => { const id = post(BYSTANDER); if (me) add("notifications", { user_id: me, target_post_id: id, created_at: now() }); return { id }; }),
  "POST /api/me/notifications/:id/read": plain({}, ({ whose }) => ({ id: add("notifications", { user_id: whose, target_post_id: post(BYSTANDER), created_at: now() }) })),

  // My profile.
  "PUT /api/me/profile-header": plain({ style: "dots" }),
  "PUT /api/me/profile-header | emptied": plain({ style: "" }, ({ me }) => { if (me) add("profile_header_styles", { user_id: me, header_style: "dots", updated_at: now() }); return {}; }),
  "PUT /api/me/pronouns": plain({ pronouns: "they/them" }),
  "PUT /api/me/pronouns | emptied": plain({ pronouns: "" }, ({ me }) => { if (me) add("profile_pronouns", { user_id: me, pronouns: "they/them", updated_at: now() }); return {}; }),
  "PUT /api/me/status": plain({ text: "baking", emoji: "🍪", expiry: "1h" }),
  "DELETE /api/me/status": plain(undefined, ({ me }) => { if (me) add("user_status", { user_id: me, text: "baking", updated_at: now() }); return {}; }),
  "PUT /api/me/profile-pin": plain(({ id }) => ({ postId: id }), ({ whose }) => ({ id: post(whose) })),
  "DELETE /api/me/profile-pin": plain(undefined, ({ me }) => { if (me) add("profile_pins", { user_id: me, post_id: post(me), pinned_at: now() }); return {}; }),
  "POST /api/me/css": { headers: { "Content-Type": "text/css" }, make: () => ({ body: new TextEncoder().encode(".profile-card { color: teal; }") }) },
  "DELETE /api/me/css": plain(undefined, ({ me }) => { if (me) run("UPDATE users SET approved_css = '.a{}', css_status = 'approved' WHERE id = ?", me); return {}; }),
  "PUT /api/me/user-fields": plain({ values: { 1: "crisps" } }, () => { userField(); return {}; }),
  "PUT /api/me/user-fields | emptied": plain({ values: { 1: "" } }, ({ me }) => { const id = userField(); if (me) add("user_field_values", { user_id: me, field_id: id, value: "crisps", updated_at: now() }); return {}; }),
  "POST /api/users/:id/wall": toMember({ body: "hi" }),
  "POST /api/wall/:id/pin": plain({}, ({ whose }) => ({ id: add("wall_posts", { owner_id: whose, author_id: BYSTANDER, body: "hi", created_at: now() }) })),
  "DELETE /api/wall/:id/pin": plain({}, ({ whose }) => ({ id: add("wall_posts", { owner_id: whose, author_id: BYSTANDER, body: "hi", pinned_at: now(), created_at: now() }) })),

  // Other members.
  "POST /api/users/:name/follow": toMember(),
  "DELETE /api/users/:name/follow": { make: ({ me }) => { if (me) add("user_follows", { follower_id: me, followee_id: OTHER, created_at: now() }); return { name: "other" }; } },
  "POST /api/users/:id/block": { make: () => ({ id: BYSTANDER }) },
  "DELETE /api/users/:id/block": plain({}, ({ me }) => { if (me) add("blocks", { blocker_id: me, blocked_id: BYSTANDER, created_at: now() }); return { id: BYSTANDER }; }),
  "POST /api/users/:id/reports": toMember({ reason: "rude bio" }),

  // Posts.
  "POST /api/posts": plain({ body: "a fresh post", board: "general" }),
  "POST /api/posts | in a staff board": plain({ body: "a fresh post", board: "updates" }),
  "PATCH /api/posts/:id": onPost({ body: "edited text here" }),
  "PATCH /api/posts/:id | a wiki post": plain({ body: "edited text here" }, ({ whose }) => { const id = post(whose); setting(`wiki.${id}`, { author: whose, by: whose, at: now() }); return { id }; }),
  "DELETE /api/posts/:id": onPost(),
  "POST /api/posts/:id/replies": onPost({ body: "same here" }),
  "POST /api/posts/:id/replies | the post is locked": plain({ body: "same here" }, ({ whose }) => { const id = post(whose); add("thread_locks", { post_id: id, locked_by: OWNER, locked_at: now() }); return { id }; }),
  "PUT /api/posts/:id/reaction": onPost({ value: "like" }),
  "DELETE /api/posts/:id/reaction": plain({}, ({ whose, me }) => { const id = post(whose); if (me) add("reactions", { post_id: id, user_id: me, value: "like", created_at: now() }); return { id }; }),
  "PUT /api/post-reactions?post": onQueryPost(() => ({ emoji: "❤️" })),
  "DELETE /api/post-reactions?post": plain(undefined, ({ whose, me }) => { const id = post(whose); if (me) add("post_emoji_reactions", { post_id: id, user_id: me, emoji: "❤️", created_at: now() }); return { query: { post: id } }; }),
  "PUT /api/post-votes?post": plain({ direction: "up" }, ({ whose }) => ({ query: { post: post(whose, { board: "help" }) } })),
  "DELETE /api/post-votes?post": plain(undefined, ({ whose, me }) => { const id = post(whose, { board: "help" }); if (me) add("post_votes", { post_id: id, user_id: me, direction: 1, created_at: now() }); return { query: { post: id } }; }),
  "PUT /api/posts/:id/bookmark": onPost(),
  "DELETE /api/posts/:id/bookmark": { make: ({ whose, me }) => { const id = post(whose); if (me) add("bookmarks", { user_id: me, post_id: id, created_at: now() }); return { id }; } },
  "POST /api/posts/:id/subscribe": onPost(),
  "DELETE /api/posts/:id/subscribe": plain({}, ({ whose, me }) => { const id = post(whose); if (me) add("thread_subscriptions", { user_id: me, post_id: id, created_at: now() }); return { id }; }),
  "PUT /api/posts/:id/mute": onPost(),
  "DELETE /api/posts/:id/mute": { make: ({ whose, me }) => { const id = post(whose); if (me) add("thread_mutes", { user_id: me, post_id: id, created_at: now() }); return { id }; } },
  "POST /api/posts/:id/reports": onPost({ reason: "rude" }),
  "PUT /api/posts/:id/tags": plain({ tagIds: [1] }, ({ whose }) => { add("forum_tags", { id: 1, slug: "snacks", label: "Snacks", created_by: 1, created_at: now() }); return { id: post(whose) }; }),
  "PUT /api/posts/:id/featured-link": onPost({ url: "https://example.com/" }),
  "DELETE /api/posts/:id/featured-link": plain(undefined, ({ whose }) => { const id = post(whose); setting(`featured_link.${id}`, "https://example.com/"); return { id }; }),
  "POST /api/posts/:id/suggestion-status": onPost({ status: "declined" }, { board: "suggestions" }),
  "POST /api/posts/:id/poll": onPost({ question: "tea or coffee?", options: ["tea", "coffee"] }),
  "PUT /api/posts/:id/poll": plain(({ optionId }) => ({ optionId }), ({ whose }) => { const id = post(whose); return { id, optionId: poll(id) }; }),
  "DELETE /api/posts/:id/poll": { make: ({ whose, me }) => { const id = post(whose); const optionId = poll(id); if (me) add("poll_votes", { poll_id: get("SELECT id FROM polls WHERE post_id = ?", id).id, user_id: me, option_id: optionId, voted_at: now() }); return { id }; } },
  "PATCH /api/posts/:id/poll": plain({ closed: true }, ({ whose }) => { const id = post(whose); poll(id); return { id }; }),
  "POST /api/threads/:id/pin-clear": plain(undefined, ({ whose }) => ({ id: post(whose, { pinned_at: now() }) })),
  "PUT /api/solved?post": plain(({ replyId }) => ({ replyId }), ({ whose }) => { const id = post(whose, { board: "help" }); return { query: { post: id }, replyId: reply(BYSTANDER, id) }; }),
  "DELETE /api/solved?post": plain(undefined, ({ whose }) => { const id = post(whose, { board: "help" }); setting(`solved.${id}`, { replyId: reply(BYSTANDER, id), by: whose, at: now() }); return { query: { post: id } }; }),
  "PUT /api/policy": plain(({ id }) => ({ post: id }), () => ({ id: post(OWNER) })),
  "DELETE /api/policy?post": plain(undefined, () => { const id = post(OWNER); add("post_policies", { post_id: id, version: 1, created_by: OWNER, created_at: now(), updated_at: now() }); return { query: { post: id } }; }),
  "POST /api/policy/accept": plain(({ id }) => ({ post: id }), () => { const id = post(OWNER); add("post_policies", { post_id: id, version: 1, created_by: OWNER, created_at: now(), updated_at: now() }); return { id }; }),
  "POST /api/policy/bump": plain(({ id }) => ({ post: id }), () => { const id = post(OWNER); add("post_policies", { post_id: id, version: 1, created_by: OWNER, created_at: now(), updated_at: now() }); return { id }; }),
  "PUT /api/wiki-posts?post": onQueryPost(),
  "DELETE /api/wiki-posts?post": plain(undefined, ({ whose }) => { const id = post(whose); setting(`wiki.${id}`, { author: whose, by: whose, at: now() }); return { query: { post: id } }; }),
  "PUT /api/published-pages?post": onQueryPost(() => ({ slug: "welcome-page" })),
  "DELETE /api/published-pages?post": plain(undefined, ({ whose }) => { const id = post(whose); setting(`published_page.${id}`, { slug: "welcome-page", at: now(), by: whose }); return { query: { post: id } }; }),

  // My lists.
  "PUT /api/board-watch": plain({ board: "help", level: "mute" }),
  "PUT /api/board-watch | back to normal": plain({ board: "help", level: "normal" }, ({ me }) => { if (me) add("board_watches", { user_id: me, board: "help", level: "mute", updated_at: now() }); return {}; }),
  "PUT /api/bookmark-reminders?post": plain(() => ({ at: now() + DAY }), ({ whose, me }) => { const id = post(whose); if (me) add("bookmarks", { user_id: me, post_id: id, created_at: now() }); return { query: { post: id } }; }),
  "DELETE /api/bookmark-reminders?post": plain(undefined, ({ whose, me }) => { const id = post(whose); if (me) { add("bookmarks", { user_id: me, post_id: id, created_at: now() }); add("bookmark_reminders", { user_id: me, post_id: id, remind_at: now() + DAY, set_at: now() }); } return { query: { post: id } }; }),
  "POST /api/me/bookmark-folders": plain({ name: "recipes" }),
  "PATCH /api/me/bookmark-folders/:id": plain({ name: "dinners" }, ({ whose }) => ({ id: add("bookmark_folders", { user_id: whose, name: "recipes", created_at: now() }) })),
  "DELETE /api/me/bookmark-folders/:id": plain(undefined, ({ whose }) => ({ id: add("bookmark_folders", { user_id: whose, name: "recipes", created_at: now() }) })),
  "PUT /api/me/bookmark-folders/:id/items/:id": plain(undefined, ({ whose, me }) => { const postId = post(BYSTANDER); if (me) add("bookmarks", { user_id: me, post_id: postId, created_at: now() }); return { id: add("bookmark_folders", { user_id: whose, name: "recipes", created_at: now() }), second: postId }; }),
  "DELETE /api/me/bookmark-folders/:id/items/:id": plain(undefined, ({ whose }) => { const id = add("bookmark_folders", { user_id: whose, name: "recipes", created_at: now() }); const second = post(BYSTANDER); add("bookmark_folder_items", { folder_id: id, post_id: second, added_at: now() }); return { id, second }; }),
  "PUT /api/drafts/:key": plain({ body: "half a thought" }, () => ({ key: "post:new:general" })),
  "DELETE /api/drafts/:key": plain(undefined, ({ me }) => { if (me) add("user_drafts", { user_id: me, draft_key: "post:new:general", body: "x", updated_at: now() }); return { key: "post:new:general" }; }),
  "POST /api/posts/still-visible": plain({ threads: [] }),
  "POST /api/sidebar-links": plain({ scope: "mine", label: "my link", href: "/bookmarks" }),
  "POST /api/sidebar-links | for everybody": plain({ scope: "community", label: "a link", href: "/bookmarks" }),
  "DELETE /api/sidebar-links/:anything": plain(undefined, ({ whose }) => ({ anything: add("sidebar_links", { user_id: whose, label: "my link", href: "/bookmarks", position: 1, created_at: now() }) })),
  "DELETE /api/sidebar-links/:anything | everybody's": plain(undefined, () => ({ anything: add("sidebar_links", { user_id: null, label: "a link", href: "/bookmarks", position: 1, created_at: now() }) })),
  "POST /api/emoji": { make: () => ({ body: form({ image: png({ width: 32, height: 32 }), name: "blobwave" }) }) },
  "DELETE /api/emoji/:id": plain(undefined, async ({ whose }) => ({ id: add("community_emoji", { name: "blobwave", uploader_id: whose, ...picture, hash: await sha256Hex("e"), status: "pending", version: "v1", created_at: now() }) })),
  "POST /api/gifs": { make: () => ({ body: form({ gif: GIF_FILE }) }) },
  "POST /api/presence": plain({ invisible: true }),
  "POST /api/experiments/:name/seen": plain({}, () => { setting("experiment.running", { on: true, share: 50, started: now() - DAY }); return { name: "running" }; }),
  "POST /api/experiments/:name/vote": plain({ vote: "up" }, ({ me }) => { setting("experiment.running", { on: true, share: 50, started: now() - DAY }); void me; return { name: "running" }; }),
  "POST /api/take-it-down": plain({ locations: "https://forum.test/posts/1", actingFor: "self", goodFaith: true, details: "", signature: "Sam Example", contact: "sam@example.com" }),
  "POST /api/client-errors": plain({ build: "x", kind: "window-error", route: "home", message: "oops", stack: "" }),
  "POST /api/vitals": plain({ route: "home", metrics: { LCP: 300 } }),

  // My cases.
  "POST /api/me/cases/:case/acknowledge": plain({}, ({ whose }) => { run("UPDATE mod_cases SET acknowledged_at = ? WHERE user_id = ?", now(), whose); kase(whose); return { case: "ABCDEF0123" }; }),
  "POST /api/me/cases/:case/seen": plain({}, ({ whose }) => { kase(whose, { outcome: "removal" }); return { case: "ABCDEF0123" }; }),
  "POST /api/me/cases/:case/appeal": plain({ body: "it was a joke" }, ({ whose }) => { kase(whose); return { case: "ABCDEF0123" }; }),

  // The desk: reports, cases, bans.
  "POST /api/admin/reports/:id/resolve": plain({ action: "dismiss" }, () => ({ id: report(post(OTHER)) })),
  "POST /api/admin/reports/:id/claim": plain(undefined, () => ({ id: report(post(OTHER)) })),
  "DELETE /api/admin/reports/:id/claim": plain(undefined, ({ me }) => { const id = report(post(OTHER)); add("report_claims", { report_id: id, staff_id: me ?? COLLEAGUE, claimed_at: now() }); return { id }; }),
  "POST /api/admin/profile-reports/:id/resolve": plain({ action: "dismiss" }, () => ({ id: add("profile_reports", { profile_user_id: OTHER, reporter_id: BYSTANDER, reason: "rude", status: "open", created_at: now() }) })),
  "POST /api/admin/cases": plain(caseOn(BYSTANDER)),
  "POST /api/admin/cases | against an admin": plain(caseOn(COLLEAGUE)),
  "POST /api/admin/cases | against the owner": plain(caseOn(OWNER)),
  "POST /api/admin/cases | about their post": plain(({ id }) => caseOn(BYSTANDER, { outcome: "removal", infractions: [{ ...wrongly[0], contentKind: "post", contentId: id }] }), () => ({ id: post(BYSTANDER) })),
  "POST /api/admin/cases | about somebody else's post": plain(({ id }) => caseOn(BYSTANDER, { outcome: "removal", infractions: [{ ...wrongly[0], contentKind: "post", contentId: id }] }), () => ({ id: post(OTHER) })),
  "POST /api/admin/cases | a ban": about([BYSTANDER], plain(caseOn(BYSTANDER, { outcome: "ban", hours: 24 }))),
  "POST /api/admin/cases | a ban with networks": about([BYSTANDER], plain(caseOn(BYSTANDER, { outcome: "ban", hours: 24, ipBan: true }))),
  "POST /api/admin/cases/:case/amend": plain({ moderatorNote: "softer words", reason: "tone" }, () => { kase(BYSTANDER); return { case: "ABCDEF0123" }; }),
  "POST /api/admin/cases/:case/confirm": plain({ reason: "agreed" }, () => { kase(BYSTANDER, { status: "pending_review", source: "automod", created_by: null }); return { case: "ABCDEF0123" }; }),
  "POST /api/admin/cases/:case/overturn": plain({ reason: "our mistake" }, () => { kase(BYSTANDER); return { case: "ABCDEF0123" }; }),
  "POST /api/admin/cases/:case/overturn | you made it": plain({ reason: "my mistake" }, ({ me }) => { kase(BYSTANDER, { created_by: me ?? OWNER }); return { case: "ABCDEF0123" }; }),
  "POST /api/admin/cases/:case/overturn | it's about you": plain({ reason: "my mistake" }, ({ me }) => { kase(me ?? BYSTANDER); return { case: "ABCDEF0123" }; }),
  "PATCH /api/admin/cases/:case/notes": plain({ staffNote: "third time" }, () => { kase(BYSTANDER); return { case: "ABCDEF0123" }; }),
  "POST /api/admin/appeals/:id/approve": plain(REASON, () => ({ id: add("appeals", { user_id: BANNED, ban_id: 1, kind: "ban", body: "please", status: "pending", created_at: now() }) })),
  "POST /api/admin/appeals/:id/deny": plain(REASON, () => ({ id: add("appeals", { user_id: BANNED, ban_id: 1, kind: "ban", body: "please", status: "pending", created_at: now() }) })),
  "POST /api/admin/appeals/:id/deny | about a case": plain(REASON, () => ({ id: add("appeals", { user_id: BYSTANDER, case_id: kase(BYSTANDER), kind: "case", body: "please", status: "pending", created_at: now() }) })),
  "POST /api/admin/users/:id/bans": onBystander({ reason: "spam" }),
  "POST /api/admin/users/:id/bans | with their networks": onBystander({ reason: "spam", ipBan: true }),
  "POST /api/admin/users/:id/bans | an admin": onColleague({ reason: "spam" }),
  "POST /api/admin/users/:id/bans | the owner": onOwner({ reason: "spam" }),
  "DELETE /api/admin/users/:id/bans": plain({ reason: "served" }, () => ({ id: BANNED })),
  "POST /api/admin/silence": plain({ username: "bystander", hours: 1, reason: "loud" }),
  "POST /api/admin/silence | an admin": plain({ username: "colleague", hours: 1, reason: "loud" }),
  "POST /api/admin/silence | the owner": plain({ username: "owner", hours: 1, reason: "loud" }),
  "DELETE /api/admin/silence/:id": plain(undefined, () => ({ id: SILENCED })),
  "POST /api/admin/users/:id/hide-recent": oneTarget(plain({ count: 1 }, () => { post(BYSTANDER); return { id: BYSTANDER }; })),
  "POST /api/admin/users/:id/hide-recent | an admin's": oneTarget(plain({ count: 1 }, () => { post(COLLEAGUE); return { id: COLLEAGUE }; })),
  "POST /api/admin/users/:id/hide-recent | the owner's": oneTarget(plain({ count: 1 }, () => { post(OWNER); return { id: OWNER }; })),
  "POST /api/admin/users/:id/promote": onBystander({ reason: "helpful" }),
  "POST /api/admin/users/:id/demote": onColleague({ reason: "stepping down" }),
  "POST /api/admin/users/:id/demote | the owner": onOwner({ reason: "coup" }),
  "POST /api/admin/users/:id/erase": onBystander({ confirm: "bystander" }),
  "POST /api/admin/users/:id/erase | the owner": onOwner({ confirm: "owner" }),
  "POST /api/admin/users/:id/age-hold": plain({ ageGroup: "18+" }, () => { run("UPDATE member_facts SET age_bracket = 'under' WHERE user_id = ?", BYSTANDER); return { id: BYSTANDER }; }),
  "POST /api/admin/members/:id/notes": onBystander({ body: "a note" }),
  "DELETE /api/admin/members/:id/notes/:id": plain(undefined, () => ({ id: BYSTANDER, second: add("member_notes", { member_id: BYSTANDER, author_id: COLLEAGUE, body: "a note", created_at: now() }) })),
  "DELETE /api/admin/members/:id/notes/:id | about yourself": plain(undefined, ({ me }) => ({ id: me ?? BYSTANDER, second: add("member_notes", { member_id: me ?? BYSTANDER, author_id: COLLEAGUE, body: "a note", created_at: now() }) })),
  "POST /api/admin/member-approvals/:id/approve": plain(REASON, () => { run("UPDATE instance_modules SET enabled = 1 WHERE id = 'must-approve-users'"); add("user_approvals", { user_id: BYSTANDER, status: "pending", created_at: now() }); return { id: BYSTANDER }; }),
  "POST /api/admin/member-approvals/:id/reject": plain(REASON, () => { run("UPDATE instance_modules SET enabled = 1 WHERE id = 'must-approve-users'"); add("user_approvals", { user_id: BYSTANDER, status: "pending", created_at: now() }); return { id: BYSTANDER }; }),

  // The desk: posts and pictures.
  "POST /api/admin/bulk-hide": plain(({ id }) => ({ ids: [id], reason: "spam wave" }), () => ({ id: post(OTHER) })),
  "POST /api/admin/posts/unhide": plain(({ id }) => ({ ids: [id], reason: "agreed" }), () => ({ id: post(OTHER, { visibility: "hidden" }) })),
  "POST /api/admin/post-approvals/:id/approve": heldPost(),
  "POST /api/admin/post-approvals/:id/reject": heldPost(),
  "POST /api/admin/move-board": plain(({ id }) => ({ postId: id, board: "help", reason: "question" }), () => ({ id: post(OTHER) })),
  "POST /api/admin/move-reply": plain(({ id, second }) => ({ replyId: id, rootId: second, reason: "fits better" }), () => { const root = post(OTHER); return { id: reply(BYSTANDER, root), second: post(OTHER) }; }),
  "PUT /api/admin/threads/:id/lock": onPost({ reason: "done" }),
  "DELETE /api/admin/threads/:id/lock": plain(undefined, ({ whose }) => { const id = post(whose); add("thread_locks", { post_id: id, locked_by: OWNER, locked_at: now() }); return { id }; }),
  "PUT /api/admin/threads/:id/slowmode": onPost({ seconds: 60 }),
  "DELETE /api/admin/threads/:id/slowmode": plain(undefined, ({ whose }) => { const id = post(whose); add("thread_slowmode", { post_id: id, seconds: 60, set_by: OWNER, set_at: now() }); return { id }; }),
  "POST /api/admin/threads/:id/pin": onPost(),
  "POST /api/admin/threads/:id/unpin": onPost(undefined, { pinned_at: 1 }),
  "PUT /api/admin/threads/:id/pin-options": plain(() => ({ until: now() + DAY, global: false }), ({ whose }) => ({ id: post(whose, { pinned_at: now() }) })),
  "PUT /api/admin/threads/:id/unlist": onPost({ reason: "quiet" }),
  "DELETE /api/admin/threads/:id/unlist": plain(undefined, ({ whose }) => { const id = post(whose); setting(`unlisted.${id}`, { at: now(), by: OWNER, reason: "x" }); return { id }; }),
  "PUT /api/admin/post-notices/:id": onPost({ text: "heads up: old post" }),
  "DELETE /api/admin/post-notices/:id": plain(undefined, ({ whose }) => { const id = post(whose); setting(`post_notice.${id}`, { text: "x", by: OWNER, at: now() }); return { id }; }),
  "PUT /api/admin/post-timers?post&kind": plain(() => ({ at: now() + DAY }), ({ whose }) => ({ query: { post: post(whose), kind: "close" } })),
  "DELETE /api/admin/post-timers?post&kind": plain(undefined, ({ whose }) => { const id = post(whose); setting(`post_timer.${id}.close`, { at: now() + DAY, by: OWNER }); return { query: { post: id, kind: "close" } }; }),
  "PUT /api/admin/assignments/post/:id": onPost({ username: "colleague" }),
  "DELETE /api/admin/assignments/post/:id": plain(undefined, ({ whose }) => { const id = post(whose); add("post_assignments", { post_id: id, assignee_id: COLLEAGUE, assigned_by: OWNER, assigned_at: now() }); return { id }; }),
  "PUT /api/admin/banner": plain(({ id }) => ({ postId: id }), () => ({ id: post(OWNER) })),
  "DELETE /api/admin/banner": plain(undefined, () => { setting("banner", { postId: post(OWNER), by: OWNER, at: now() }); return {}; }),
  "POST /api/whispers": plain(({ id }) => ({ rootId: id, body: "keep an eye" }), () => ({ id: post(OTHER) })),
  "DELETE /api/whispers/:id": plain(undefined, ({ whose }) => ({ id: add("whispers", { root_id: post(OTHER), author_id: whose, body: "x", created_at: now() }) })),
  "POST /api/admin/attachments/:id/approve": plain(REASON, async () => { await attachment(OTHER); return { id: UUID }; }),
  "POST /api/admin/attachments/:id/reject": plain(REASON, async () => { await attachment(OTHER); return { id: UUID }; }),
  "POST /api/admin/attachments/:id/reject | one that was approved": plain(REASON, async () => { await attachment(OTHER, "approved"); return { id: UUID }; }),
  "POST /api/admin/gifs/:id/approve": gifWaiting(),
  "POST /api/admin/gifs/:id/reject": gifWaiting(),
  "POST /api/admin/emoji/:id/approve": emojiWaiting(),
  "POST /api/admin/emoji/:id/reject": emojiWaiting(),
  "POST /api/admin/avatars/:id/approve": avatarWaiting(),
  "POST /api/admin/avatars/:id/reject": avatarWaiting(),
  "POST /api/admin/css/:userId/approve": cssWaiting(),
  "POST /api/admin/css/:userId/reject": cssWaiting(),
  "POST /api/admin/take-it-down/:id/remove": plain(({ second }) => ({ postIds: [second] }), () => ({ id: takeDown(), second: post(OTHER) })),
  "POST /api/admin/take-it-down/:id/decline": plain(undefined, () => ({ id: takeDown() })),
  "POST /api/admin/take-it-down/:id/copies": plain(({ key }) => ({ remove: [], keep: [key] }), () => {
    const id = takeDown("removed");
    const key = "c".repeat(64);
    add("removal_suspects", { request_id: id, image_key: key, verdict: "maybe", score: 0.5, created_at: now() });
    return { id, key };
  }),
  "POST /api/admin/take-it-down/:id/ack": plain(undefined, () => ({ id: takeDown() })),
  "POST /api/admin/take-it-down/:id/ack | second responders": plain(undefined, () => { responders(); return { id: takeDown() }; }),
  "POST /api/admin/take-it-down/:id/decline | second responders": plain(undefined, () => { responders(); return { id: takeDown() }; }),
  "POST /api/admin/removal-responders": plain({ username: "owner", email: "alerts@example.test" }),
  "DELETE /api/admin/removal-responders/:userId": plain(undefined, () => { responders(); return { userId: ADMIN }; }),
  "POST /api/admin/removal-responders/test": plain(),
  "POST /api/admin/removal-drills": plain(),
  // The first one makes the forum's key, and keeps it.
  "POST /api/admin/fediverse/sweep": { ...plain(), before: { method: "POST", path: "/api/admin/fediverse/sweep" } },
  "POST /api/admin/fediverse/recall": plain(),
  "POST /api/admin/fediverse/remote-posts/:id/approve": plain(undefined, () => ({ id: outsidePost("pending") })),
  "POST /api/admin/fediverse/remote-posts/:id/hide": plain(undefined, () => ({ id: outsidePost("visible") })),
  "POST /api/admin/fediverse/remote-posts/:id/restore": plain(undefined, () => ({ id: outsidePost("hidden") })),
  "POST /api/admin/fediverse/blocks": plain({ kind: "domain", value: "rude.example" }, () => { outsidePost("visible"); outsideFollower(); }),
  "DELETE /api/admin/fediverse/blocks/:id": plain(undefined, () => ({ id: add("fedi_blocks", { kind: "domain", value: "rude.example", created_by: OWNER, created_at: now() }) })),
  "DELETE /api/admin/fediverse/followers/:id": plain(undefined, () => ({ id: outsideFollower() })),
  "POST /ap/:anything": plain({ id: `${STRANGER}#like`, type: "Like", actor: STRANGER, object: `${ORIGIN}/ap/p/1` }, () => ({ anything: "inbox" })),
  "POST /api/admin/legal-holds": plain(({ id }) => ({ kind: "post", target: id }), () => ({ id: post(OTHER) })),
  "DELETE /api/admin/legal-holds/:id": plain(undefined, () => ({ id: add("legal_holds", { target_kind: "post", target_id: post(OTHER), created_by: OWNER, created_at: now() }) })),

  // The desk: how the forum is set up.
  "POST /api/admin/branding": plain({ name: "Maple Commons", tagline: "pancakes for everyone", footer: "x" }),
  "PUT /api/admin/settings": plain({ key: "login_required", value: true }),
  "PUT /api/admin/settings | back to the default": plain({ key: "login_required", reset: true }, () => { option("login_required", true); return {}; }),
  "PUT /api/admin/modules": plain({ id: "wall", enabled: false }),
  "PUT /api/admin/maintenance": plain({ enabled: true }),
  "PUT /api/admin/site-texts": plain({ locale: "en", key: "nav.home", value: "front porch" }),
  "DELETE /api/admin/site-texts?locale&key": plain(undefined, () => { setting("site_text.en.nav.home", "front porch"); return { query: { locale: "en", key: "nav.home" } }; }),
  "PUT /api/admin/filter": plain({ words: "zorkword" }),
  "POST /api/admin/filter/entries": plain({ entries: "zorkling\nzorkish" }),
  "PUT /api/admin/watched-words": plain({ action: "block", word: "zap" }),
  "DELETE /api/admin/watched-words?action&word": { before: { method: "PUT", path: "/api/admin/watched-words", body: { action: "block", word: "zorkword" } }, make: () => ({ query: { action: "block", word: "zorkword" } }) },
  "POST /api/admin/screened-urls": plain({ url: "spam.example", action: "flag" }),
  "DELETE /api/admin/screened-urls?url": { before: { method: "POST", path: "/api/admin/screened-urls", body: { url: "spam.example", action: "flag" } }, make: () => ({ query: { url: "spam.example" } }) },
  "POST /api/admin/permalinks": plain({ from: "/o/2", path: "/about" }),
  "DELETE /api/admin/permalinks?from": { before: { method: "POST", path: "/api/admin/permalinks", body: { from: "/o/2", path: "/about" } }, make: () => ({ query: { from: "/o/2" } }) },
  "POST /api/admin/canned-replies": plain({ title: "thanks", body: "thanks for the report!" }),
  "PUT /api/admin/canned-replies?id": plain({ title: "x", body: "y" }, () => { canned(); return { query: { id: CANNED } }; }),
  "DELETE /api/admin/canned-replies?id": plain(undefined, () => { canned(); return { query: { id: CANNED } }; }),
  "POST /api/canned-replies/:id/use": plain(undefined, () => { canned(); return { id: CANNED }; }),
  "PUT /api/admin/board-templates?board": plain({ template: "what did you try?" }, () => ({ query: { board: "help" } })),
  "DELETE /api/admin/board-templates?board": { before: { method: "PUT", path: "/api/admin/board-templates?board=help", body: { template: "what did you try?" } }, make: () => ({ query: { board: "help" } }) },
  "POST /api/admin/tags": plain({ slug: "snacks", label: "Snacks" }),
  "DELETE /api/admin/tags/:id": plain(undefined, () => ({ id: add("forum_tags", { slug: "snacks", label: "Snacks", created_by: 1, created_at: now() }) })),
  "POST /api/admin/user-fields": plain({ label: "birth town", kind: "text", editable: true }),
  "PATCH /api/admin/user-fields/:id": plain({ editable: false }, () => ({ id: userField() })),
  "DELETE /api/admin/user-fields/:id": plain(undefined, () => ({ id: userField() })),
  "POST /api/admin/invite-codes": plain({ uses: 5, days: 7 }),
  "DELETE /api/admin/invite-codes/:id": plain(undefined, async () => { const id = await sha256Hex("code"); setting(`invite_code.${id}`, { uses: 5, used: 0, expiresAt: now() + DAY, createdBy: OWNER, createdAt: now() }); return { id }; }),
  "PUT /api/admin/experiments/:name": plain({ on: true, share: 30 }, () => ({ name: "running" })),
  "POST /api/admin/saturday-fools": plain({ forcedOff: true }),
  "POST /api/rules": plain({ text: "be kind" }),
  "POST /api/search/backfill": plain({ after: 0 }),
  "POST /api/shared-drafts": plain({ body: "news soon", board: "general" }),
  "PUT /api/shared-drafts/:anything": plain({ body: "second draft", board: "general" }, () => ({ anything: makeDraft() })),
  "DELETE /api/shared-drafts/:anything": plain(undefined, () => ({ anything: makeDraft() })),
  "POST /api/shared-drafts/:anything/claim": plain({}, () => ({ anything: makeDraft() })),

  // Bringing a community in.
  "POST /api/admin/import/discord/check": { ...plain({ token: BOT_TOKEN }), web: (url) => (url.endsWith("/guilds") ? [{ id: GUILD, name: "snacks" }] : { id: "1", username: "bot" }) },
  "POST /api/admin/import/discord/start": plain({ token: BOT_TOKEN, guildId: GUILD, consent: { ownerOfServer: true, membersTold: true, noPrivate: true } }),
  "POST /api/admin/import/nodebb/start": { ...plain({ address: "https://old.example", consent: importConsent }), web: () => ({ siteTitle: "old place" }) },
  "POST /api/admin/import/crawl/start": plain({ address: "https://old.example/forum/", consent: importConsent }),
  "POST /api/admin/import/crawl/verify": { ...crawling({}, { provenAt: 0 }), web: () => `<meta name=WemposForumRescue content=${CRAWL_CODE}>` },
  "POST /api/admin/import/crawl/pages": { ...crawling({ urls: ["https://old.example/forum/viewtopic.php?t=1"], engine: "phpbb" }), web: () => "a page" },
  "POST /api/admin/import/go": importing("scanned"),
  "POST /api/admin/import/pause": importing("importing"),
  "POST /api/admin/import/resume": importing("paused"),
  "POST /api/admin/import/cancel": importing("scanning"),
  "POST /api/admin/import/claim-link": plain({ jobId: 1, sourceId: "7" }, imported()),
  "POST /api/admin/import/claim-link | for an admin's account": plain({ jobId: 1, sourceId: "7" }, imported({ role: "moderator" })),
  "POST /api/admin/import/upload/start": plain({ source: "phpbb", communityName: "old place", consent: importConsent }),
  "PUT /api/admin/import/upload/chunk?seq&kind": importing("scanning", PIECE),
  "PUT /api/admin/import/upload/chunk?seq&kind | with the import key": keyedImport("scanning", PIECE),
  "PUT /api/admin/import/upload/chunk?seq&kind | with a wrong import key": keyedImport("scanning", PIECE, { key: "W".repeat(43) }),
  "POST /api/admin/import/upload/done": importing("scanning", UPLOADED),
  "POST /api/admin/import/upload/done | with the import key": keyedImport("scanning", UPLOADED),
  "POST /api/admin/import/upload/done | with a wrong import key": keyedImport("scanning", UPLOADED, { key: "W".repeat(43) }),
  "POST /api/admin/import/upload/attach": keyedImport("scanning", { fileBytes: 500 }),
  "POST /api/admin/import/upload/attach | without the key": importing("scanning", { fileBytes: 500 }),
  "POST /api/admin/import/upload/go": keyedImport("scanned"),
  "POST /api/admin/import/upload/go | without the key": importing("scanned"),
  "POST /api/admin/import/upload/go | a key that ran out": keyedImport("scanned", {}, { until: -1 }),
  "POST /api/admin/import/upload/go | the key's maker signed out": keyedImport("scanned", {}, { session: "nobody's" }),
  "POST /api/admin/import/upload/go | the key's maker isn't the owner": keyedImport("scanned", {}, { maker: "admin" }),
  "POST /api/admin/import/packed/start": plain({ source: "phpbb", communityName: "old place", consent: importConsent }),
  "POST /api/admin/import/packed/names": packing({ names: ["ann", "ben"] }),
  "POST /api/admin/import/packed/names | with the import key": keyedPacking({ names: ["ann", "ben"] }),
  "POST /api/admin/import/packed/names | with a wrong import key": keyedPacking({ names: ["ann", "ben"] }, { key: "W".repeat(43) }),
  "POST /api/admin/import/packed/reserve": packing({ id: 1, posts: 2, members: 1, places: [] }),
  "POST /api/admin/import/packed/reserve | with the import key": keyedPacking({ id: 1, posts: 2, members: 1, places: [] }),
  "POST /api/admin/import/packed/reserve | with a wrong import key": keyedPacking({ id: 1, posts: 2, members: 1, places: [] }, { key: "W".repeat(43) }),
  "PUT /api/admin/import/packed/rows?id&table": packing(PACKED_ROWS),
  "PUT /api/admin/import/packed/rows?id&table | with the import key": keyedPacking(PACKED_ROWS),
  "PUT /api/admin/import/packed/rows?id&table | with a wrong import key": keyedPacking(PACKED_ROWS, { key: "W".repeat(43) }),
  "PUT /api/admin/import/packed/files?id&seq": packing(PACKED_FILES),
  "PUT /api/admin/import/packed/files?id&seq | with the import key": keyedPacking(PACKED_FILES),
  "PUT /api/admin/import/packed/files?id&seq | with a wrong import key": keyedPacking(PACKED_FILES, { key: "W".repeat(43) }),
  "POST /api/admin/import/packed/open": packing({ id: 1, summary: { posts: 0, topics: 0, members: 0, places: 0, images: 0 }, pinned: [] }),
  "POST /api/admin/import/packed/open | with the import key": keyedPacking({ id: 1, summary: { posts: 0, topics: 0, members: 0, places: 0, images: 0 }, pinned: [] }),
  "POST /api/admin/import/packed/open | with a wrong import key": keyedPacking({ id: 1, summary: { posts: 0, topics: 0, members: 0, places: 0, images: 0 }, pinned: [] }, { key: "W".repeat(43) }),
  "POST /api/admin/import/packed/attach": keyedPacking({ fileBytes: 500 }),
  "POST /api/admin/import/packed/attach | without the key": packing({ fileBytes: 500 }),
  "POST /api/admin/import/packed/attach | a key that ran out": keyedPacking({ fileBytes: 500 }, { until: -1 }),
  "POST /api/admin/import/packed/attach | the key's maker signed out": keyedPacking({ fileBytes: 500 }, { session: "nobody's" }),
  "POST /api/admin/import/packed/attach | the key's maker isn't the owner": keyedPacking({ fileBytes: 500 }, { maker: "admin" }),
  "POST /api/admin/import/packed/remove": packing({ id: 1 }),
  "POST /api/auth/claim": plain({ token: claimToken(), password: NEW_PASSWORD }, imported()),
  "POST /api/auth/claim | a wrong link": plain({ token: claimToken("W"), password: NEW_PASSWORD }, imported()),
  "POST /api/auth/claim | the link ran out": plain({ token: claimToken("L", 1_000_000_000), password: NEW_PASSWORD }, imported({}, claimToken("L", 1_000_000_000))),
  "POST /api/auth/claim | they have a password already": plain({ token: claimToken(), password: NEW_PASSWORD }, imported({ password_hash: "h" })),
  "POST /api/auth/claim | they're an admin now": plain({ token: claimToken(), password: NEW_PASSWORD }, imported({ role: "moderator" })),

  // Who owns the forum.
  "POST /api/ownership/offer": plain(() => ({ username: "colleague", ...proof() })),
  "POST /api/ownership/accept": plain(() => proof(), () => { offer(); return {}; }),
  "POST /api/ownership/accept | offered to somebody else": plain(() => proof(), () => { add("ownership_offers", { id: 1, from_id: OWNER, to_id: COLLEAGUE, created_at: now(), expires_at: now() + DAY }); return {}; }),
  "POST /api/ownership/cancel": plain({}, () => { offer(); return {}; }),
  "POST /api/ownership/cancel | offered to somebody else": plain({}, () => { offer(COLLEAGUE); return {}; }),

  // Programs: a key counts, a browser session doesn't.
  "POST /api/automod/action": withKey(automod, () => ({ id: post(OTHER) }), ({ id }) => ({ type: "post", id, action: "hide", reason: "spam" })),
  "POST /api/automod/action | without the key": withKey({}, () => ({ id: post(OTHER) }), ({ id }) => ({ type: "post", id, action: "hide", reason: "spam" })),
  "POST /api/automod/action | on an admin's post": withKey(automod, () => ({ id: post(COLLEAGUE) }), ({ id }) => ({ type: "post", id, action: "hide", reason: "spam" })),
  "POST /api/relay/password-verify": withKey(relay, () => ({}), { username: "other", password: PASSWORD }),
  "POST /api/relay/password-set": about([OTHER], withKey(relay, () => ({}), { username: "other", password: NEW_PASSWORD })),
  "POST /api/relay/password-set | without the key": withKey({}, () => ({}), { username: "other", password: NEW_PASSWORD }),
  "POST /api/relay/session-revoke-all": withKey(relay, async () => { await session(OTHER, "one"); return {}; }, { userId: OTHER }),
  "POST /api/relay/session-revoke-all | without the key": withKey({}, async () => { await session(OTHER, "one"); return {}; }, { userId: OTHER }),
  "POST /api/relay/totp-verify": withKey(relay, () => ({}), () => ({ userId: ADMIN, code: totpCode() })),
  "POST /api/relay/totp-verify | without the key": withKey({}, () => ({}), () => ({ userId: ADMIN, code: totpCode() })),
  "POST /mcp | create_post": tool("create_post", () => ({}), () => ({ body: "a post by a program", board: "general" })),
  "POST /mcp | reply": tool("reply", () => ({ id: post(OTHER) }), ({ id }) => ({ post_id: id, body: "a reply by a program" })),
  "POST /mcp | create_suggestion": tool("create_suggestion", () => ({}), () => ({ body: "more snacks please" })),
  "POST /mcp | delete_own_post": tool("delete_own_post", ({ whose }) => ({ id: post(whose) }), ({ id }) => ({ post_id: id })),
  "POST /a2a": withKey({}, () => ({}), { jsonrpc: "2.0", id: 2, method: "GetTask", params: {} }),

  // ---- the same actions where the answer is meant to change ----------------------

  "POST /api/auth/login | from a banned network": plain({ username: "member", password: PASSWORD }, bannedNetwork, fromBannedNetwork),
  "POST /api/auth/register | from a banned network": plain(newcomer, bannedNetwork, fromBannedNetwork),
  "POST /api/auth/register | invite only, no code": plain(newcomer, () => { option("invite_only", true); return {}; }),
  "POST /api/auth/login | a wrong password": plain({ username: "member", password: NEW_PASSWORD }),
  "POST /api/auth/totp | a wrong code": plain(({ challenge }) => ({ challenge, code: "000000" }), withChallenge),
  "POST /api/auth/login | still waiting for approval": plain({ username: "bystander", password: PASSWORD }, waitingMember),
  "POST /api/auth/password/reset | a link that isn't one": plain({ token: "M".repeat(43), password: NEW_PASSWORD }),
  "POST /api/auth/password/reset | 2FA is on, no code": plain({ token: LINK, password: NEW_PASSWORD }, async () => {
    add("email_tokens", { token_hash: await sha256Hex(LINK), user_id: ADMIN, purpose: "reset", created_at: now(), expires_at: now() + 900 });
    return {};
  }),
  "POST /api/auth/email/verify | a link that isn't one": plain({ token: "M".repeat(43) }),
  "POST /api/auth/kid-request | kid accounts are off": { headers: { "CF-IPCountry": "US" }, make: () => { option("kid_accounts_enabled", false); return {}; }, body: { age: { birthYear: new Date().getUTCFullYear() - 11, birthMonth: 1 }, country: "US", region: "FL", parentEmail: "parent@example.test" } },
  "POST /api/auth/kid-setup | a link that isn't one": { headers: { "CF-IPCountry": "US" }, body: { token: "M".repeat(43), username: "littleone", password: NEW_PASSWORD } },
  "POST /api/kids/consent | a link that isn't one": plain({ token: "M".repeat(43), agree: true, publicPosts: true, dms: true }),
  "POST /api/appeals | a wrong password": plain({ username: "banned", password: NEW_PASSWORD, body: "please let me back in" }),

  "PATCH /api/me/password | a wrong password": plain(() => ({ ...proof(), currentPassword: NEW_PASSWORD, newPassword: NEW_PASSWORD })),
  "POST /api/me/delete | on legal hold": plain(() => proof(), ({ me }) => { if (me) legalHold("user", me); return {}; }),
  "POST /api/me/accounts-v2/upgrade | a wrong password": plain(() => ({ ...proof(), currentPassword: NEW_PASSWORD, newPassword: NEW_PASSWORD }), oldAccount),
  "POST /api/me/email | a wrong password": plain(() => ({ ...proof(), currentPassword: NEW_PASSWORD, email: "new@example.test", consent: true })),
  "POST /api/me/totp/setup | a wrong password": plain({ currentPassword: NEW_PASSWORD }, ({ me }) => { if (me) run("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?", me); return {}; }),
  "POST /api/me/totp/disable | a wrong code": plain({ currentPassword: PASSWORD, code: "000000" }, withTotp),
  "POST /api/me/totp/backups/generate | a wrong code": plain({ currentPassword: PASSWORD, code: "000000" }, withTotp),
  "POST /api/me/facts | already said they're too young": plain({ country: "CA", region: "", age: adult }, ({ me }) => { if (me) run("UPDATE member_facts SET age_bracket = 'under' WHERE user_id = ?", me); return {}; }),
  "POST /api/users/:id/block | yourself": plain(undefined, ({ me }) => ({ id: me ?? BYSTANDER })),
  "POST /api/users/:id/block | the owner": onOwner(),
  "POST /api/users/:id/wall | a kid's": plain({ body: "hi" }, () => ({ id: KID })),
  "POST /api/users/:id/wall | a hidden profile's": plain({ body: "hi" }, () => { setting(`hide_profile.${OTHER}`, "1"); return { id: OTHER }; }),

  "POST /api/posts/:id/replies | the post is hidden": onPost({ body: "same here" }, { visibility: "hidden" }),
  "POST /api/posts/:id/replies | its author is banned": plain({ body: "same here" }, () => ({ id: post(BANNED) })),
  "POST /api/posts/:id/replies | in the news": onPost({ body: "same here" }, { board: "updates" }),
  "PUT /api/posts/:id/reaction | the post is hidden": onPost({ value: "like" }, { visibility: "hidden" }),
  "PUT /api/posts/:id/reaction | its author is banned": plain({ value: "like" }, () => ({ id: post(BANNED) })),
  "PUT /api/post-reactions?post | the post is hidden": onHidden({ emoji: "❤️" }),
  "PUT /api/post-votes?post | the post is hidden": onHidden({ direction: "up" }, { board: "help" }),
  "PUT /api/posts/:id/bookmark | the post is hidden": onPost(undefined, { visibility: "hidden" }),
  "POST /api/posts/:id/subscribe | the post is hidden": onPost(undefined, { visibility: "hidden" }),
  "POST /api/posts/:id/reports | the post is hidden": onPost({ reason: "rude" }, { visibility: "hidden" }),
  "PUT /api/posts/:id/poll | the post is hidden": plain(({ optionId }) => ({ optionId }), ({ whose }) => { const id = post(whose, { visibility: "hidden" }); return { id, optionId: poll(id) }; }),
  "PUT /api/posts/:id/poll | the poll is over": plain(({ optionId }) => ({ optionId }), ({ whose }) => { const id = post(whose); const optionId = poll(id); add("poll_deadlines", { post_id: id, closes_at: now() - 60 }); return { id, optionId }; }),
  "PATCH /api/posts/:id | the post is hidden": onPost({ body: "edited text here" }, { visibility: "hidden" }),
  "PATCH /api/posts/:id | too late to edit": plain({ body: "edited text here" }, ({ whose }) => { option("post_edit_time_limit", 5); return { id: post(whose, { created_at: now() - DAY }) }; }),
  "PATCH /api/posts/:id | a wiki post only admins may edit": plain({ body: "edited text here" }, ({ whose }) => { option("edit_wiki_post_allowed_groups", "staff"); const id = post(whose); setting(`wiki.${id}`, { author: whose, by: whose, at: now() }); return { id }; }),
  "DELETE /api/posts/:id | on legal hold": plain(undefined, ({ whose }) => { const id = post(whose); legalHold("post", id); return { id }; }),
  "POST /api/policy/accept | the post is hidden": plain(({ id }) => ({ post: id }), () => { const id = post(OWNER, { visibility: "hidden" }); add("post_policies", { post_id: id, version: 1, created_by: OWNER, created_at: now(), updated_at: now() }); return { id }; }),
  "PUT /api/wiki-posts?post | members may make wikis": plain(undefined, ({ whose }) => { option("self_wiki_allowed_groups", "members"); return { query: { post: post(whose) } }; }),
  "PUT /api/solved?post | not a question": onQueryReply("general"),
  "PUT /api/solved?post | a reply from another post": plain(({ replyId }) => ({ replyId }), ({ whose }) => ({ query: { post: post(whose, { board: "help" }) }, replyId: reply(BYSTANDER, post(BYSTANDER, { board: "help" })) })),
  "PUT /api/me/bookmark-folders/:id/items/:id | the post is hidden": plain(undefined, ({ whose, me }) => { const second = post(BYSTANDER, { visibility: "hidden" }); if (me) add("bookmarks", { user_id: me, post_id: second, created_at: now() }); return { id: add("bookmark_folders", { user_id: whose, name: "recipes", created_at: now() }), second }; }),
  "POST /api/canned-replies/:id/use | members may too": plain(undefined, () => { option("canned_replies_groups", "members"); canned(); return { id: CANNED }; }),


  "POST /api/admin/cases | against yourself": plain(({ id }) => caseOn(id), ({ me }) => ({ id: me ?? BYSTANDER })),
  "POST /api/admin/users/:id/bans | yourself": plain({ reason: "spam" }, ({ me }) => ({ id: me ?? BYSTANDER })),
  "POST /api/admin/silence | yourself": plain(({ by }) => ({ username: nameOf(by), hours: 1, reason: "loud" })),
  "POST /api/admin/users/:id/promote | a kid": plain({ reason: "helpful" }, () => ({ id: KID })),
  "POST /api/admin/users/:id/erase | an admin": onColleague({ confirm: "colleague" }),
  "POST /api/admin/users/:id/erase | on legal hold": plain({ confirm: "bystander" }, () => { legalHold("user", BYSTANDER); return { id: BYSTANDER }; }),
  "POST /api/admin/bulk-hide | the owner's": plain(({ id }) => ({ ids: [id], reason: "spam wave" }), () => ({ id: post(OWNER) })),
  "POST /api/admin/bulk-hide | another admin's": plain(({ id }) => ({ ids: [id], reason: "spam wave" }), () => ({ id: post(COLLEAGUE) })),
  "POST /api/admin/posts/unhide | held by a case": plain(({ id, hold }) => ({ ids: [id], release: [hold], reason: "agreed" }), () => heldBy("case")),
  "POST /api/admin/posts/unhide | held by another admin, not ticked": plain(({ id }) => ({ ids: [id], reason: "agreed" }), () => heldBy("staff")),
  "POST /api/admin/posts/unhide | held by the owner": plain(({ id, hold }) => ({ ids: [id], release: [hold], reason: "agreed" }), () => heldBy("staff", OWNER)),
  "PUT /api/admin/banner | the post is hidden": plain(({ id }) => ({ postId: id }), () => ({ id: post(OWNER, { visibility: "hidden" }) })),
  "PUT /api/published-pages?post | the post is hidden": onHidden({ slug: "welcome-page" }),
  "PUT /api/admin/assignments/post/:id | to a plain member": onPost({ username: "bystander" }),
  "POST /api/admin/reports/:id/claim | claiming is off": plain(undefined, () => { option("reviewable_claiming", "disabled"); return { id: report(post(OTHER)) }; }),
  "POST /api/admin/reports/:id/resolve | claimed by another admin": plain({ action: "dismiss" }, () => { option("reviewable_claiming", "required"); const id = report(post(OTHER)); add("report_claims", { report_id: id, staff_id: COLLEAGUE, claimed_at: now() }); return { id }; }),

  "POST /api/ownership/offer | to a member": plain(() => ({ username: "bystander", ...proof() })),
  "POST /api/ownership/offer | to an admin without 2FA": plain(() => ({ username: "admin_no_2fa", ...proof() })),
  "POST /api/ownership/offer | a wrong password": plain(() => ({ username: "colleague", ...proof(), currentPassword: NEW_PASSWORD })),
  "POST /api/ownership/accept | a wrong password": plain(() => ({ ...proof(), currentPassword: NEW_PASSWORD }), () => { offer(); return {}; }),
  "POST /api/ownership/accept | the offer ran out": plain(() => proof(), () => { offer(); run("UPDATE ownership_offers SET expires_at = ?", now() - 60); return {}; }),
  "POST /api/relay/password-verify | without the key": withKey({}, () => ({}), { username: "other", password: PASSWORD }),
  "POST /mcp | create_post without a key": { noBrowser: false, headers: {}, body: rpc("create_post", { body: "a post by a program", board: "general" }) },
  "POST /mcp | reply to a locked post": tool("reply", () => { const id = post(OTHER); add("thread_locks", { post_id: id, locked_by: OWNER, locked_at: now() }); return { id }; }, ({ id }) => ({ post_id: id, body: "a reply by a program" })),
  "POST /mcp | post in a staff board": tool("create_post", () => ({}), () => ({ body: "a post by a program", board: "updates" })),
  "POST /mcp | reply in slow mode, right after another": tool("reply", ({ me }) => { const id = post(OTHER); add("thread_slowmode", { post_id: id, seconds: 900, set_by: OWNER, set_at: now() }); if (me) reply(me, id); return { id }; }, ({ id }) => ({ post_id: id, body: "a reply by a program" })),
  "POST /mcp | reply to a hidden post": tool("reply", () => ({ id: post(OTHER, { visibility: "hidden" }) }), ({ id }) => ({ post_id: id, body: "a reply by a program" })),
};

/** The action's own recipe, with one thing changed right before it's asked. */
function inState(base, [change, body, whole, headers]) {
  const own = (made) => (typeof base.body === "function" ? base.body(made) : base.body);
  return {
    ...base, oneTarget: true,
    make: async (asker) => {
      const made = await base.make?.(asker) ?? {};
      const more = await change(made, asker);
      return { ...made, ...more, ...(whole ? { body: whole() } : {}) };
    },
    body: body ? (made) => ({ ...own(made), ...body }) : base.body,
    headers: headers ? { ...base.headers, ...headers } : base.headers,
  };
}
for (const [action, state] of Object.entries(STATES)) RECIPES[action] = inState(RECIPES[action.slice(0, action.lastIndexOf(" | "))], state);
// Loose ends belong to whoever they belong to: the plain action already proves it leaves bystanders alone.
for (const action of Object.keys(STATES)) if (action.endsWith("with loose ends")) RECIPES[action].forAll = true;
for (const [action, after] of Object.entries(AFTER)) RECIPES[action] = { ...RECIPES[action], after, forAll: RECIPES[action].forAll || after.forAll };
// The same for owner recovery, which gives back whatever closed the account.
RECIPES["POST /api/auth/owner-recovery | with things left open"].forAll = true;

// ---- longer ones, hoisted so the table above can use them ------------------------

function heldPost() {
  return plain(({ version }) => ({ ...REASON, version }), async () => {
    run("UPDATE instance_modules SET enabled = 1 WHERE id = 'approve-post-count'");
    const id = post(OTHER, { visibility: "hidden" });
    add("post_approvals", { post_id: id, status: "pending", created_at: now() });
    const { body } = get("SELECT body FROM posts WHERE id = ?", id);
    return { id, version: (await sha256Hex(body)).slice(0, 32) };
  });
}

function gifWaiting() {
  return plain(REASON, async () => {
    add("gifs", { id: UUID, hash: await sha256Hex("g"), uploader_id: OTHER, mime: "image/gif", status: "pending", version: "v1", created_at: now() });
    add("gif_chunks", { gif_id: UUID, seq: 0, data: GIF_FILE });
    return { id: UUID };
  });
}

function emojiWaiting() {
  return plain(REASON, async () => ({ id: add("community_emoji", { name: "blobwave", uploader_id: OTHER, ...picture, hash: await sha256Hex("e"), status: "pending", version: "v1", created_at: now() }) }));
}

function avatarWaiting() {
  return plain({ pendingVersion: "v1", reason: "no" }, () => {
    run("UPDATE users SET avatar_status = 'pending', pending_avatar_mime = 'image/png', pending_avatar_data = ?, pending_avatar_updated_at = ?, pending_avatar_version = 'v1' WHERE id = ?", picture.data, now(), OTHER);
    return { id: OTHER };
  });
}

function cssWaiting() {
  return { make: () => {
    run(`UPDATE users SET pending_css = '.profile-card { color: red; }', css_status = 'pending', pending_css_version = '${CSS_VERSION}' WHERE id = ?`, OTHER);
    return { userId: OTHER, query: { version: CSS_VERSION }, body: { pendingVersion: CSS_VERSION, reason: "no" } };
  } };
}

function takeDown(status = "open") {
  return add("ncii_requests", { status, locations: "https://forum.test/posts/1", details: "", acting_for: "self", good_faith: 1, signature: "A Person", contact: "p@example.test", created_at: now(), due_at: now() + DAY });
}

/** Both admins are second responders; the one without 2FA still can't act. */
function responders() {
  for (const id of [ADMIN, PEOPLE["admin-no-2fa"].id]) {
    run("INSERT OR REPLACE INTO member_facts (user_id, age_bracket, updated_at) VALUES (?, '18+', 1)", id);
    add("removal_responders", { user_id: id, added_by: OWNER, created_at: now() });
  }
}

function canned() {
  setting(`canned_reply.${CANNED}`, { title: "hello", body: "hi!", uses: 2, createdAt: now(), updatedAt: now() });
}

function userField() {
  return add("user_fields", { label: "snack", kind: "text", options: "[]", show_on_profile: 1, editable: 1, position: 1, created_at: now() });
}

async function bannedNetwork() {
  add("banned_ips", { ip_hash: await networkHash(NETWORK), ban_id: 1, created_at: now() });
  return {};
}

function waitingMember() {
  run("UPDATE instance_modules SET enabled = 1 WHERE id = 'must-approve-users'");
  add("user_approvals", { user_id: BYSTANDER, status: "pending", created_at: now() });
  return {};
}

function withTotp({ me }) {
  if (me) run("UPDATE users SET totp_enabled = 1, totp_secret = ? WHERE id = ?", TOTP_SECRET, me);
  return {};
}

function onHidden(body, more) {
  return { body, make: ({ whose }) => ({ query: { post: post(whose, { visibility: "hidden", ...more }) } }) };
}

function onQueryReply(board) {
  return plain(({ replyId }) => ({ replyId }), ({ whose }) => { const id = post(whose, { board }); return { query: { post: id }, replyId: reply(BYSTANDER, id) }; });
}

function heldBy(kind, holder = COLLEAGUE) {
  const id = post(OTHER, { visibility: "hidden" });
  const holderId = kind === "case" ? kase(OTHER, { outcome: "removal" }) : holder;
  return { id, hold: add("mod_holds", { target_kind: "post", target_id: id, holder_kind: kind, holder_id: holderId, created_at: now() }) };
}
