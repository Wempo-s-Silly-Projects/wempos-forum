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

/* global Buffer */
// Hand-written requests for the things the old suite's specimens never get to
// succeed at in the seeded world: signing in, passwords, two-factor codes,
// uploads, appeals, case decisions, kid accounts, mail, linked services. Each
// one names who really does it; a few outsiders then try the same request.
import { createHmac } from "node:crypto";
import { NOW, PASSWORD, TOTP_SECRET } from "./world.js";
import { BACKUP_CODE, LINK_TOKENS } from "./fullness.js";
import { FIRST_NEW_POST, uuid } from "./outcasts.js";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const OUTSIDERS = ["guest", "guest-session", "member", "admin"];
const NEW_PASSWORD = "a brand new long passphrase 42";
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const GIF_1X1 = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

// RFC 6238 with the forum's settings (SHA-1, 30 s, 6 digits).
export function totpCode(secret = TOTP_SECRET, time = NOW) {
  let bits = "";
  for (const letter of secret) bits += BASE32.indexOf(letter).toString(2).padStart(5, "0");
  const key = Uint8Array.from(bits.match(/.{8}/g), (byte) => parseInt(byte, 2));
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, BigInt(Math.floor(time / 30)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1e6).padStart(6, "0");
}

const upload = (field, base64, type, filename, fields = {}) => ({ upload: { field, base64, type, filename, fields } });

export function scriptedRequests() {
  const out = [];
  const ask = (viewers, method, path, body = null, extra = {}) => {
    for (const viewer of new Set([].concat(viewers).concat(extra.only ? [] : OUTSIDERS))) {
      out.push({ viewer, method, path, body: body === null || typeof body === "string" ? body : JSON.stringify(body), world: "default", ...extra, only: undefined });
    }
  };
  const code = totpCode();
  const only = { only: true };
  const connected = { world: "connected" };

  // Signing in: every kind of account, right and wrong.
  for (const username of ["alice", "ALICE", "wempo", "moddy", "banned", "outlaw", "pending", "twofa", "newmod", "unbanned", "rejected", "freshie", "nobody"]) {
    for (const password of [PASSWORD, "wrong password here"]) ask("guest-session", "POST", "/api/auth/login", { username, password }, only);
  }
  for (const world of ["maintenance", "login-required", "rate-limited", "connected"]) {
    for (const username of ["alice", "wempo"]) ask("guest-session", "POST", "/api/auth/login", { username, password: PASSWORD }, { ...only, world });
  }
  for (const answer of [code, "000000", BACKUP_CODE, totpCode(TOTP_SECRET, NOW - 30), totpCode(TOTP_SECRET, NOW - 90), totpCode(TOTP_SECRET, NOW + 30)]) {
    ask("guest-session", "POST", "/api/auth/totp", { challenge: LINK_TOKENS.challenge, code: answer }, only);
    ask("guest-session", "POST", "/api/auth/totp", { challenge: LINK_TOKENS.challengeEnded, code: answer }, only);
  }
  const age = { birthYear: 1990, birthMonth: 1 };
  const newcomer = { username: "newcomer", password: NEW_PASSWORD, consent: { agree: true, country: "US" }, age, region: "FL", country: "US" };
  for (const change of [{}, { username: "alice" }, { username: "ab" }, { password: "short" }, { password: "x".repeat(12) }, { age: { birthYear: 2015, birthMonth: 1 } }, { age: { birthYear: 2013, birthMonth: 12 } }, { age: { birthYear: 2013, birthMonth: 11 } }, { consent: { agree: false, country: "US" } }, { username: "wempoo" }]) {
    ask("guest-session", "POST", "/api/auth/register", { ...newcomer, ...change }, { ...only, headers: { "CF-IPCountry": "US" } });
    ask("guest-session", "POST", "/api/auth/register", { ...newcomer, ...change }, { ...connected, ...only, headers: { "CF-IPCountry": "US" } });
    ask("guest-session", "POST", "/api/auth/register", { ...newcomer, ...change }, { world: "settings-flipped", ...only, headers: { "CF-IPCountry": "US" } });
  }
  for (const username of ["root", "Root", "roots", "moderatorr", "mo", "xbot", "bott", "snacks", "sneaky_ck_s", "snack", "wemposclaude", "WempoGP7", "alicee", "a_b", "9lives", "with space", "é-name", "x".repeat(20), "x".repeat(21), "x".repeat(40), "zorkblocked"]) {
    for (const world of ["default", "settings-flipped"]) {
      ask("guest-session", "POST", "/api/auth/register", { ...newcomer, username }, { ...only, world, headers: { "CF-IPCountry": "US" } });
    }
  }
  ask("guest", "GET", "/api/setup", null, { ...only, world: "empty" });
  ask("guest", "GET", "/api/session", null, { ...only, world: "empty" });
  ask("guest-session", "POST", "/api/setup", { username: "founder", password: NEW_PASSWORD, setupKey: LINK_TOKENS.setup, age, consent: { agree: true, country: "US" } }, { ...only, world: "empty" });
  ask("guest-session", "POST", "/api/setup", { username: "founder", password: NEW_PASSWORD, setupKey: "wrong" }, { ...only, world: "empty" });

  // Your own account.
  for (const viewer of ["member", "owner", "admin", "admin-without-2fa", "2fa", "ban-just-ended"]) {
    ask(viewer, "PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, code }, only);
    ask(viewer, "PATCH", "/api/me/password", { currentPassword: "wrong password here", newPassword: NEW_PASSWORD, code }, only);
    ask(viewer, "PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: PASSWORD, code }, only);
    ask(viewer, "POST", "/api/me/accounts-v2/upgrade", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, code }, only);
    ask(viewer, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD }, only);
    ask(viewer, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD, algorithm: "SHA256" }, only);
    ask(viewer, "POST", "/api/me/totp/confirm", { code }, { ...only, before: [{ method: "POST", path: "/api/me/totp/setup", body: JSON.stringify({ currentPassword: PASSWORD }) }] });
    for (const answer of [code, "000000"]) {
      ask(viewer, "POST", "/api/me/totp/disable", { code: answer, currentPassword: PASSWORD }, only);
      ask(viewer, "POST", "/api/me/totp/backups/generate", { currentPassword: PASSWORD, code: answer }, only);
      ask(viewer, "POST", "/api/me/passkeys/options", { currentPassword: PASSWORD, code: answer }, only);
    }
    ask(viewer, "DELETE", "/api/me", { currentPassword: PASSWORD, password: PASSWORD, code, confirm: true }, only);
    ask(viewer, "POST", "/api/auth/logout", {}, only);
    ask(viewer, "GET", "/api/me/export", null, only);
    ask(viewer, "POST", "/api/me/email", { currentPassword: PASSWORD, code, email: "new@example.test", consent: true }, { ...connected, ...only });
    ask(viewer, "DELETE", "/api/me/email", { currentPassword: PASSWORD, code }, { ...connected, ...only });
  }
  for (const identity of ["alice", "alice@example.test", "nobody"]) ask("guest-session", "POST", "/api/auth/password/forgot", { identity }, { ...connected, ...only });
  for (const token of [LINK_TOKENS.reset, LINK_TOKENS.resetEnded, LINK_TOKENS.verify]) {
    ask("guest-session", "POST", "/api/auth/password/reset", { token, password: NEW_PASSWORD }, { ...connected, ...only });
    ask(["guest-session", "member"], "POST", "/api/auth/email/verify", { token }, { ...connected, ...only });
  }

  // hidey is halfway through setting up two-factor.
  for (const answer of [code, "000000", totpCode(TOTP_SECRET, NOW - 30), totpCode(TOTP_SECRET, NOW - 90)]) ask("hidden-profile", "POST", "/api/me/totp/confirm", { code: answer }, only);

  // Kid accounts, with the owner's switch on.
  const us = { headers: { "CF-IPCountry": "US" } };
  ask("guest-session", "POST", "/api/auth/kid-request", { age: { birthYear: 2015, birthMonth: 1 }, country: "US", region: "FL", parentEmail: "parent@example.test" }, { ...connected, ...us, ...only });
  ask("guest-session", "POST", "/api/auth/kid-request", { age: { birthYear: 2018, birthMonth: 1 }, country: "US", region: "FL", parentEmail: "parent@example.test" }, { ...connected, ...us, ...only });
  ask("guest-session", "GET", `/api/kids/consent?token=${LINK_TOKENS.kidConsent}`, null, { ...connected, ...only });
  ask("guest-session", "GET", `/api/kids/consent?token=${LINK_TOKENS.kidConsentEnded}`, null, { ...connected, ...only });
  for (const dms of [true, false]) ask("guest-session", "POST", "/api/kids/consent", { token: LINK_TOKENS.kidConsent, agree: true, publicPosts: true, dms }, { ...connected, ...only });
  ask("guest-session", "GET", `/api/kids/parent?token=${LINK_TOKENS.kidParent}`, null, only);
  for (const action of ["suspend", "resume", "delete", "allow-dms", "stop-dms", "graduate", "nonsense"]) ask("guest-session", "POST", "/api/kids/parent", { token: LINK_TOKENS.kidParent, action, confirm: true }, only);
  ask("guest-session", "POST", "/api/auth/kid-setup", { token: LINK_TOKENS.kidSetup, username: "littleone", password: NEW_PASSWORD }, { ...connected, ...us, ...only });
  ask("guest-session", "POST", "/api/kids/parent/link", { username: "kiddo" }, { ...connected, ...only });
  for (const decision of ["approve", "refuse"]) {
    ask("owner", "POST", `/api/admin/kid-requests/2/${decision}`, { code: "KIDCODE2" }, connected);
    ask("owner", "POST", `/api/admin/kid-requests/2/${decision}`, { code: "WRONG" }, { ...connected, ...only });
  }

  // Uploads.
  const png = (field, fields) => upload(field, PNG_1X1, "image/png", "a.png", fields);
  const members = ["member", "kid", "banned", "silenced", "owner"];
  for (const world of ["default", "modules-on"]) {
    ask(members, "POST", "/api/me/avatar", null, { world, ...png("avatar") });
    ask(members, "POST", "/api/gifs", null, { world, ...upload("gif", GIF_1X1, "image/gif", "a.gif") });
    ask(members, "POST", "/api/emoji", null, { world, ...png("image", { name: "partyblob" }) });
    ask(members, "POST", "/api/posts/1/attachments", null, { world, ...png("images") });
    ask(members, "POST", "/api/dm/threads/1/images", null, { world, ...png("image") });
    ask("member", "POST", "/api/me/avatar", null, { world, ...only, ...upload("avatar", Buffer.from("not an image").toString("base64"), "image/png", "a.png") });
  }
  ask([], "GET", "/api/avatars/3?v=avatarv1");
  ask([], "GET", "/api/avatars/4?v=pendingv1");
  for (const id of [1, 2]) {
    ask("owner", "GET", `/api/gifs/${uuid(id)}?v=gifv${id}`);
    ask("owner", "GET", `/api/attachments/${uuid(id)}?v=attachv${id}`);
    ask("owner", "GET", `/api/emoji/${id}?v=emojiv${id}`);
  }
  ask(["member-2", "blocked"], "GET", `/api/dm/images/${uuid(1)}`);

  // Appeals and cases.
  for (const username of ["banned", "outlaw", "alice", "nobody"]) ask("guest-session", "POST", "/api/appeals", { username, password: PASSWORD, body: "please let me back in" }, only);
  for (const caseId of ["ABCDEF0123", "00000000AA", "0000000001"]) {
    ask(["owner", "member-2", "banned"], "GET", `/api/me/cases/${caseId}`);
    ask("owner", "GET", `/api/admin/cases/${caseId}`);
    ask(["member-2", "blocked", "banned"], "POST", `/api/me/cases/${caseId}/appeal`, { body: "it was a joke" });
    for (const verb of ["acknowledge", "seen"]) ask(["member-2", "blocked", "banned"], "POST", `/api/me/cases/${caseId}/${verb}`, {});
    ask("owner", "POST", `/api/admin/cases/${caseId}/amend`, { outcome: "ban", hours: 24, reason: "worse than it looked" });
    ask("owner", "POST", `/api/admin/cases/${caseId}/amend`, { moderatorNote: "softer words", reason: "tone" });
    ask("owner", "POST", `/api/admin/cases/${caseId}/overturn`, { reason: "false positive" });
    ask("owner", "POST", `/api/admin/cases/${caseId}/confirm`, { reason: "confirmed" });
  }
  for (const id of [3, 4, 8, 11]) {
    for (const outcome of ["warning", "removal", "ban", "permanent_ban"]) {
      ask("owner", "POST", "/api/admin/cases", { userId: id, outcome, ...(outcome === "ban" ? { hours: 24 } : {}), removeContent: true, infractions: [{ reason: "spam", severity: "moderate", contentKind: "post", contentId: 2 }], moderatorNote: "note", staffNote: "secret note" });
    }
  }
  for (const decision of ["approve", "deny"]) for (const id of [1, 2]) ask("owner", "POST", `/api/admin/appeals/${id}/${decision}`, { reason: "checked" });

  // Staff acting on members and desks.
  for (const id of [2, 3, 4, 8, 16]) {
    ask("owner", "POST", `/api/admin/users/${id}/promote`, { reason: "helpful" });
    ask("owner", "POST", `/api/admin/users/${id}/demote`, { reason: "stepping down" });
    ask("owner", "POST", `/api/admin/users/${id}/bans`, { reason: "spam", expiresAt: NOW + 3600 });
    ask("owner", "POST", `/api/admin/users/${id}/bans`, { reason: "spam", ipBan: true });
    ask("owner", "DELETE", `/api/admin/users/${id}/bans`, { reason: "false positive" });
    ask("owner", "POST", `/api/admin/users/${id}/age-hold`, { ageGroup: "16-17" });
    ask("owner", "GET", `/api/admin/users/${id}`);
    ask("owner", "GET", `/api/admin/members/${id}/notes`);
    ask("owner", "POST", `/api/admin/members/${id}/notes`, { body: "a note" });
  }
  ask("owner", "POST", "/api/admin/users/4/erase", { confirm: "bob" });
  ask("owner", "DELETE", "/api/admin/members/4/notes/1");
  ask("owner", "POST", "/api/admin/silence", { username: "bob", hours: 1, reason: "loud" });
  ask("owner", "DELETE", "/api/admin/silence", { username: "silenced" });
  ask("owner", "GET", "/api/admin/moderation/member?username=bob");
  ask("owner", "POST", "/api/admin/posts/unhide", { ids: [4, 12], reason: "agreed" });
  ask("owner", "POST", "/api/admin/bulk-hide", { ids: [1, 2, 13], reason: "spam wave" });
  ask("owner", "POST", "/api/admin/filter/entries", { entries: "zorkword\nother*" });
  ask("owner", "PUT", "/api/admin/filter", { words: "zorkword" });
  for (const decision of ["approve", "reject"]) {
    ask("owner", "POST", `/api/admin/avatars/4/${decision}`, { pendingVersion: "pendingv1", reason: "no" });
    ask("owner", "POST", `/api/admin/css/4/${decision}`, { pendingVersion: "pendingcss1", version: "pendingcss1", reason: "no" });
    ask("owner", "POST", `/api/admin/gifs/${uuid(2)}/${decision}`, { reason: "no" });
    ask("owner", "POST", `/api/admin/emoji/2/${decision}`, { reason: "no" });
    ask("owner", "POST", `/api/admin/attachments/${uuid(2)}/${decision}`, { reason: "no" });
    for (const world of ["default", "modules-on"]) {
      ask("owner", "POST", `/api/admin/post-approvals/15/${decision}`, { reason: "no" }, { world });
      ask("owner", "POST", `/api/admin/member-approvals/10/${decision}`, { reason: "no" }, { world });
    }
  }
  for (const action of ["dismiss", "hide_post"]) for (const id of [1, 2]) ask("owner", "POST", `/api/admin/reports/${id}/resolve`, { action });
  ask("owner", "POST", "/api/admin/profile-reports/1/resolve", { action: "dismiss" });
  ask("owner", "POST", "/api/admin/dm-reports/1/resolve", { action: "dismiss" });
  for (const enabled of [true, false]) ask("owner", "PUT", "/api/admin/maintenance", { enabled });
  ask("owner", "DELETE", "/api/admin/threads/10/lock");
  ask("owner", "PUT", "/api/admin/threads/1/lock", { reason: "done" });
  ask("owner", "DELETE", "/api/admin/threads/9/slowmode");
  ask("owner", "PUT", "/api/admin/threads/1/slowmode", { seconds: 60 });
  ask("owner", "POST", "/api/admin/threads/3/unpin", {});
  ask("owner", "POST", "/api/admin/threads/1/pin", {});

  // Posts: the edges of what each viewer may write.
  const writers = ["member-2", "hidden-profile", "blocked", "owner", "kid", "banned", "silenced", "2fa", "ban-just-ended", "silence-just-ended", "pending-approval", "approval-rejected", "member-without-facts"];
  for (const world of ["default", "modules-on", "settings-flipped"]) {
    ask(writers, "POST", "/api/posts", { body: "a fresh post @alice https://example.com/ :blobwave:", board: "general" }, { world });
    ask(writers, "POST", "/api/posts", { body: "a reply", parentId: 1 }, { world });
    for (const parentId of [2, 4, 5, 6, 9, 10]) ask(writers, "POST", "/api/posts", { body: "a reply elsewhere", parentId }, { world });
    for (const id of [1, 2, 4]) {
      ask(["member-2", "owner"], "PATCH", `/api/posts/${id}`, { body: "edited words" }, { world });
      ask(["member-2", "owner"], "DELETE", `/api/posts/${id}`, null, { world });
    }
  }
  for (const body of ["a zorkblocked word", "z0rkblocked", "ZORK blocked", "unzorkblockedish"]) {
    ask(["member", "owner"], "POST", "/api/posts", { body, board: "general" }, only);
    ask("member", "POST", "/api/dm/threads/1/messages", { body }, only);
    ask("member", "PATCH", "/api/me/profile", { bio: body }, only);
  }
  ask("hidden-profile", "GET", "/api/me/cases", null, only);
  for (const action of ["acknowledge", "seen", "appeal"]) {
    ask(["hidden-profile", "member"], "POST", `/api/me/cases/00000000BB/${action}`, { body: "i didn't mean it" }, only);
    ask("member-2", "POST", `/api/me/cases/ABCDEF0123/${action}`, { body: "it was a joke" }, only);
  }
  for (const length of [1, 2000, 5000, 9999, 10000, 10001, 20001, 50001]) {
    ask(["member", "owner"], "POST", "/api/posts", { body: "x".repeat(length), board: "general" }, only);
    ask("member", "POST", "/api/dm/threads/1/messages", { body: "x".repeat(length) }, only);
    ask("member", "POST", "/api/chat/messages", { body: "x".repeat(length) }, only);
    ask("member", "PATCH", "/api/me/profile", { bio: "x".repeat(length) }, only);
  }
  // Retried posts: the first one deleted since, a key that isn't valid, and
  // the same key for something else. 
  const key = { "Idempotency-Key": "referee-retry-key-0002" };
  for (const path of ["/api/posts", "/api/posts/1/replies"]) {
    const body = JSON.stringify({ body: "sent twice", board: "general" });
    const first = { viewer: "member", method: "POST", path, body, headers: key };
    ask("member", "POST", path, body, { ...only, headers: key, before: [first, { viewer: "member", method: "DELETE", path: `/api/posts/${FIRST_NEW_POST}`, body: null, headers: {} }] });
    ask("member", "POST", path, { body: "something else", board: "general" }, { ...only, headers: key, before: [first] });
    ask("member-2", "POST", path, body, { ...only, headers: key, before: [first] });
    ask("member", "POST", path, body, { ...only, headers: { "Idempotency-Key": "short" } });
  }
  // Search by every kind of match: name, bio only, post text, author, order.
  for (const world of ["default", "settings-flipped", "busy"]) {
    for (const query of ["q=hidey", "q=i'm+hidey", "q=hi,+i'm", "q=alice", "q=thread", "q=a&in=replies", "q=thread&by=hidey", "q=thread&by=nobody", "q=thread&since=week", "q=thread&since=month&sort=new"]) {
      ask(["member", "hidden-profile", "owner"], "GET", `/api/search?${query}`, null, { world });
    }
  }
  // Fresh posts: edit windows, undo windows, a first post by a newcomer.
  for (const world of ["default", "modules-on", "settings-flipped"]) {
    for (const id of [19, 20, 21, 22]) {
      ask(["member-2", "new-member", "owner"], "GET", `/api/posts/${id}`, null, { world });
      ask(["member-2", "new-member", "owner"], "PATCH", `/api/posts/${id}`, { body: "edited quickly" }, { world });
      ask(["member-2", "new-member", "owner"], "DELETE", `/api/posts/${id}`, null, { world });
    }
    ask(["new-member", "member-one-week"], "POST", "/api/me/invite", { ref: "alice" }, { world });
  }
  for (const length of [279, 280, 281]) ask("member", "POST", "/api/users/bob/wall", { body: "x".repeat(length) }, only);
  for (const length of [500, 501]) ask("member", "POST", "/api/posts/2/reports", { reason: "x".repeat(length) }, only);
  ask("member-2", "PUT", "/api/posts/14/poll", { optionId: 1 });
  ask(["member-2", "owner"], "PATCH", "/api/posts/14/poll", { closed: true });
  ask(["member-2", "owner"], "DELETE", "/api/posts/14/poll");
  ask("member", "POST", "/api/posts/1/poll", { question: "tea or coffee?", options: ["tea", "coffee"], closesIn: 3600 });
  for (const status of ["resolved", "declined", "open"]) ask("owner", "POST", "/api/posts/10/suggestion-status", { status });
  ask("member", "DELETE", "/api/me/bookmark-folders/1/items/3", null, only);
  ask("member", "DELETE", "/api/me/bookmark-folders/1", null, only);
  ask("member", "PATCH", "/api/me/bookmark-folders/1", { name: "dinners" }, only);
  for (const id of [4, 8, 11, 12]) ask("member", "POST", `/api/users/${id}/reports`, { reason: "rude bio" }, only);
  ask("member", "GET", "/api/tags/snacks/posts");
  ask("member", "GET", "/api/tags/news/posts");

  // Module features, switched on.
  const on = { world: "modules-on" };
  for (const path of ["policy?post=3", "post-timers?post=1", "published-pages?post=1", "solved?post=1", "wiki-posts?posts=1,2,3", "post-reactions?posts=1,2", "post-reactions?post=1", "post-votes?posts=1,10", "whispers?root=1", "composer-messages?postId=1", "bookmark-reminders?posts=3", "admin/post-timers?post=1"]) {
    ask(["owner", "member-2"], "GET", `/api/${path}`, null, on);
  }
  const draft = { method: "POST", path: "/api/shared-drafts", body: JSON.stringify({ body: "first draft", board: "general" }) };
  ask("owner", "GET", "/api/shared-drafts", null, { ...on, before: [draft] });
  ask("owner", "PUT", "/api/shared-drafts/1", { body: "second draft", board: "general" }, { ...on, before: [draft] });
  ask("owner", "POST", "/api/shared-drafts/1/claim", {}, { ...on, before: [draft] });
  ask("owner", "DELETE", "/api/shared-drafts/1", null, { ...on, before: [draft] });
  ask("owner", "DELETE", "/api/me/bookmark-folders/1/items/3", null, on);
  for (const term of ["snack", "chips", "private"]) {
    ask(["member-2", "blocked"], "GET", `/api/dm/threads/1/search?q=${term}`, null, on);
    ask(["member-2", "blocked"], "GET", `/api/dm/groups/1/search?q=${term}`, null, on);
  }

  // Linked services: the relay, Wempo Accounts, Wempo Chat.
  ask("relay", "POST", "/api/relay/password-verify", { username: "alice", password: PASSWORD });
  ask("relay", "POST", "/api/relay/password-verify", { username: "alice", password: "wrong password here" }, only);
  ask("relay", "POST", "/api/relay/password-verify", { username: "banned", password: PASSWORD }, only);
  ask("relay", "POST", "/api/relay/password-set", { username: "alice", password: NEW_PASSWORD });
  ask("relay", "POST", "/api/relay/session-revoke-all", { userId: 3 });
  for (const answer of [code, "000000", BACKUP_CODE]) ask("relay", "POST", "/api/relay/totp-verify", { userId: 13, code: answer });
  ask("guest-session", "POST", "/api/auth/sso/redeem", { wt: "a".repeat(64) }, { ...connected, ...only });
  ask("member", "GET", "/api/chat-link/start?state=state-state-state-state-0001", null, connected);
  for (const token of [LINK_TOKENS.chat, "wrong"]) {
    ask("guest", "POST", "/api/chat-link/redeem", { code: LINK_TOKENS.chatCode, state: LINK_TOKENS.chatState }, { ...connected, ...only, headers: { "X-Chat-Link-Token": token } });
  }
  for (const path of ["accounts", "lobby", "reports"]) ask("owner", "GET", `/api/admin/wempo-chat/${path}`, null, connected);
  ask("owner", "POST", "/api/admin/wempo-chat/accounts", { username: "x", disabled: true }, connected);
  for (const id of ["test-ready", "twemoji"]) ask("owner", "PUT", `/api/admin/experiments/${id}`, { on: true }, connected);
  // Leaving after a wiki edit of somebody else's post: the edit history still
  // names the leaver, and nothing in the database clears that by itself.
  for (const viewer of ["member-2", "new-member", "kid", "admin", "owner"]) {
    for (const id of [201, 206]) {
      const edit = { viewer, method: "PATCH", path: `/api/posts/${id}`, body: JSON.stringify({ body: "a wiki edit by somebody else" }) };
      ask(viewer, "POST", "/api/me/delete", null, { world: "laden", before: [edit] });
    }
  }
  return out;
}
