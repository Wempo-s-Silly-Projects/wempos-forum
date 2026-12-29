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

// The corners no list of routes leads to: the scheduled jobs, the AutoMod
// runner, the tools for AI agents, the hop to the admin host, link previews,
// the word index, reports from browsers, and every read as seen from
// Australia. Found by asking which of development's functions no check ran.
import { NOW } from "./world.js";
import { LINK_TOKENS } from "./fullness.js";
import { FIRST_NEW_POST, INVITE_CODES, uuid } from "./outcasts.js";
import { PREVIEW_HOSTS } from "./pretend-web.js";

const MINUTE = 60;
const DAY = 86400;
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const GIF = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
// Both carry a hidden note ("secret place") that must not survive an upload.
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/4QAwRXhpZgAATU0AKgAAAAgAAQEOAAIAAAANAAAAGgAAAABzZWNyZXQgcGxhY2UAAP/+ABJtYWRlIGJ5IGEgcGVyc29u/9sAQwAbEhQXFBEbFxYXHhwbIChCKyglJShROj0wQmBVZWRfVV1baniZgWpxkHNbXYW1hpCeo6utq2eAvMm6pseZqKuk/9sAQwEcHh4oIyhOKytOpG5dbqSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSk/8AAEQgAAQACAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8Ao0UUVznsH//Z";
const WEBP = "UklGRmAAAABXRUJQVlA4WAoAAAAIAAAAAQAAAAAAVlA4TBEAAAAvAQAAAAdQjyLXo/+BiOh/AABFWElGKAAAAE1NACoAAAAIAAEBDgACAAAADQAAABoAAAAAc2VjcmV0IHBsYWNlAAA=";
const PICTURES = [["image/png", PNG], ["image/gif", GIF], ["image/jpeg", JPEG], ["image/webp", WEBP]];

const text = (body) => (body === null || body === undefined ? null : JSON.stringify(body));

function scheduledJobs(ask) {
  const everyMinute = "* * * * *";
  const nightly = "17 3 * * *";
  // Noon is the frozen clock; 03:17 the next night opens the AutoMod sweep.
  const night = 15 * 3600 + 17 * MINUTE;
  for (const world of ["default", "modules-on", "connected", "busy-modules", "settings-flipped", "maintenance", "site-down", "empty"]) {
    for (const later of [0, MINUTE, 15 * MINUTE, night, night - MINUTE, night + 43 * MINUTE, 2 * DAY]) ask("guest", "CRON", everyMinute, null, { world, later });
    for (const later of [0, night, 14 * DAY, 400 * DAY, 1100 * DAY]) ask("guest", "CRON", nightly, null, { world, later });
  }
  const timer = (kind, post, viewer = "owner") => ({ viewer, method: "PUT", path: `/api/admin/post-timers?post=${post}&kind=${kind}`, body: text({ at: NOW + 2 * MINUTE }) });
  const on = { world: "modules-on" };
  for (const kind of ["close", "open"]) for (const post of [1, 10, 101]) {
    ask("guest", "CRON", everyMinute, null, { ...on, later: 2 * MINUTE, before: [timer(kind, post)] });
    ask("guest", "CRON", everyMinute, null, { ...on, later: 2 * MINUTE - 1, before: [timer(kind, post)] });
    ask("guest", "CRON", everyMinute, null, { ...on, later: 3 * MINUTE, before: [timer(kind, post, "admin"), { viewer: "owner", method: "POST", path: "/api/admin/users/2/demote", body: text({ reason: "stepping down" }) }] });
    ask("guest", "CRON", everyMinute, null, { ...on, later: 3 * MINUTE, before: [timer(kind, post), { viewer: "guest", method: "CRON", path: everyMinute, later: 2 * MINUTE }] });
  }
  const post = (body) => ({ viewer: "member-2", method: "POST", path: "/api/posts", body: text({ body, board: "general" }) });
  for (const body of ["a suspicious offer", "a borderline offer", "a nasty remark"]) ask("guest", "CRON", everyMinute, null, { ...on, later: night, before: [post(body)] });
}

function automodRunner(ask) {
  const bearer = (key) => ({ world: "modules-on", headers: { Authorization: `Bearer ${key}` } });
  const runner = bearer("referee-automod-key");
  for (const query of ["", "?limit=1", "?limit=0", "?limit=9999", "?limit=x", "?after=p0.l0.w0.u0.d0&limit=7", "?after=p100.l3.w2.u1.d1", "?after=nonsense"]) {
    ask("guest", "GET", `/api/automod/queue${query}`, null, runner);
    ask("guest", "GET", `/api/automod/queue${query}`, null, { ...runner, world: "default" });
  }
  ask("guest", "GET", "/api/automod/queue", null, bearer("wrong"));
  const targets = [["post", 2], ["post", 3], ["post", 4], ["post", 104], ["reply", 7], ["lobby", 2], ["wall", 1], ["profile", 4], ["profile", 1], ["dm", 1], ["dm", 3], ["post", 9999]];
  for (const [type, id] of targets) {
    for (const action of ["hide", "ban", "warn", "report", "dance"]) {
      const body = { type, id, action, reason: "looks like spam", ...(action === "ban" ? { ban_hours: 24 } : {}) };
      ask("guest", "POST", "/api/automod/action", body, runner);
      ask("guest", "POST", "/api/automod/action", body, { ...runner, before: [{ viewer: "guest", method: "POST", path: "/api/automod/action", body: text(body), headers: runner.headers }] });
    }
  }
  for (const more of [{ ban_hours: 0 }, { ban_hours: 1.9 }, { ban_hours: 9999 }, { ban_hours: "24" }, { ban_hours: 24, category: "spam", severity: "severe", suggested_hours: 720 }, { ban_hours: 24, category: "nonsense" }, { ban_hours: 24, reason: "" }, { ban_hours: 24, reason: "x".repeat(600) }, { ban_hours: 24, reason: "zorkblocked words" }]) {
    ask("guest", "POST", "/api/automod/action", { type: "post", id: 2, action: "ban", reason: "spam", ...more }, runner);
    ask("guest", "POST", "/api/automod/action", { type: "post", id: 2, action: "warn", reason: "spam", ...more }, runner);
  }
}

function agentTools(ask) {
  const call = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const calls = [
    ...[{ body: "hello from an agent @alice" }, { body: "hello", board: "help" }, { body: "hello", board: "nowhere" }, { body: "" }, { body: "zorkblocked" }, { body: "x".repeat(10001) }, {}].map((args) => ["create_post", args]),
    ...[1, 2, 4, 5, 6, 10, 101, 102, 104, 113, 9999].map((id) => ["reply", { post_id: id, body: "an agent's reply @bob" }]),
    ["reply", { post_id: "1", body: "text id" }], ["reply", { post_id: 1, body: " " }],
    ["create_suggestion", { body: "more robots" }], ["create_suggestion", { body: "" }],
    ...[{}, { limit: 1 }, { since_id: 1 }, { since_id: -1 }, { limit: 0 }, { limit: 999 }, { mark_read: true }, { mark_read: "yes" }].map((args) => ["list_mentions", args]),
    ["lobby_post", { body: "beep" }], ["lobby_post", { body: "" }], ["lobby_post", { body: "y".repeat(501) }],
    ...[{}, { limit: 2 }, { after_id: 1 }, { after_id: 1, limit: 1 }, { after_id: -1 }].map((args) => ["lobby_read", args]),
    ...[1, 9999, "x"].map((id) => ["delete_own_post", { post_id: id }]),
    ...[1, 4, 5, 6, 9, 16, 101, 104, 109, 113].map((id) => ["get_post", { id }]),
    ...["snack", "alice", "bob", "unlisted", "%", ""].map((query) => ["search_posts", { query }]),
    ...["general", "help", "suggestions", "showcase", "nowhere"].map((board) => ["list_board", { board, limit: 3 }]),
    ["recent_posts", { limit: 50 }],
  ];
  for (const world of ["default", "modules-on"]) {
    for (const [name, args] of calls) for (const viewer of ["agent-key", "guest"]) ask(viewer, "POST", "/mcp", call(name, args), { world });
    ask("agent-key", "POST", "/mcp", call("delete_own_post", { post_id: FIRST_NEW_POST }), { world, before: [{ viewer: "agent-key", method: "POST", path: "/mcp", body: text(call("create_post", { body: "soon gone" })) }] });
    const mention = { viewer: "member", method: "POST", path: "/api/posts", body: text({ body: "hey @agentbot", board: "general" }) };
    for (const args of [{}, { mark_read: true }]) ask("agent-key", "POST", "/mcp", call("list_mentions", args), { world, before: [mention] });
  }
}

function adminHop(ask) {
  const on = { world: "admin-host", follow: true };
  for (const viewer of ["owner", "admin", "member", "guest", "guest-session"]) {
    for (const next of ["", "?next=/admin/users", "?next=https://evil.example.test/", "?next=//evil"]) ask(viewer, "GET", `/admin-handoff/start${next}`, null, { ...on, host: "admin" });
    ask(viewer, "GET", "/admin-handoff/redeem?t=made.up", null, { ...on, host: "admin" });
    ask(viewer, "GET", "/admin-handoff/issue?state=short", null, on);
    ask(viewer, "GET", `/admin-handoff/issue?state=${"s".repeat(32)}&next=/admin/users`, null, on);
    ask(viewer, "GET", `/admin-handoff/issue?state=${"s".repeat(32)}`, null, { ...on, headers: { "Sec-Fetch-Site": "cross-site" } });
    for (const path of ["/", "/admin", "/admin/users", "/posts/1", "/robots.txt", "/js/app.js", "/api/session"]) for (const host of ["admin", undefined]) ask(viewer, "GET", path, null, { ...on, host });
  }
}

function lookups(ask) {
  for (const host of [...PREVIEW_HOSTS, "93.184.215.14", "10.0.0.1", "[::1]", "localhost"]) {
    const path = `/api/link-preview?url=${encodeURIComponent(`https://${host}/page#part`)}`;
    for (const world of ["default", "modules-on"]) ask("member", "GET", path, null, { world });
    ask("member", "GET", path, null, { before: [{ viewer: "member", method: "GET", path }], later: 8 * DAY });
  }
  for (const url of ["http://news.example.test/", "https://user:pw@news.example.test/", "https://news.example.test:8443/", "ftp://x", "nonsense", ""]) ask("member", "GET", `/api/link-preview?url=${encodeURIComponent(url)}`);
  for (const viewer of ["guest", "banned", "kid"]) ask(viewer, "GET", "/api/link-preview?url=https%3A%2F%2Fnews.example.test%2F");

  for (const world of ["modules-on", "connected", "busy-modules", "settings-flipped"]) {
    for (const query of ["q=snacks", "q=alice", "q=thread&sort=new", "q=thread&sort=relevant", "q=thread&sort=best", "q=hidden", "q=unlisted", "q=banned", "q=CAROL", "q=thr\u00e9ad", "q=%22snacks%22+OR+x*", "q=+", "q=", "q=a+b+c+d+e+f+g+h+i+j+k+l", `q=${"x".repeat(101)}`, `q=${"x".repeat(100)}`, "q=thread&cursor=nonsense", "q=thread&cursor=5&sort=new", "q=thread&cursor=-1.5_20&sort=relevant", "q=spoiler", "q=line"]) {
      for (const viewer of ["guest", "member", "member-2", "blocked", "owner"]) ask(viewer, "GET", `/api/search/full?${query}`, null, { world });
    }
    for (const body of [{}, { after: 0 }, { after: 50 }, { after: 122 }, { after: 99999 }, { after: -1 }, { after: "0" }]) for (const viewer of ["owner", "admin", "member"]) ask(viewer, "POST", "/api/search/backfill", body, { world });
  }
  for (const doc of ["terms", "privacy", "copyright", "take-it-down", "nonsense", "toString"]) {
    ask("guest", "GET", `/api/legal/${doc}`);
    ask("guest", "POST", `/api/legal/${doc}`, {});
  }
}

function browserReports(ask) {
  const routes = ["home", "post", "admin", "take-it-down", "not-found", "made-up"];
  for (const route of routes) {
    for (const kind of ["route-render", "window-error", "unhandled-rejection", "other"]) ask("member", "POST", "/api/client-errors", { build: "referee", kind, route, message: "it\nbroke", stack: "at line 1\tcolumn 2" });
    for (const [metric, values] of [["LCP", [0, 2500, 2501, 4000, 4001, 60000, 60001]], ["CLS", [0, 0.1, 0.11, 0.25, 9, 11]], ["INP", [0, 200, 201, 500, 501]], ["FCP", [1800, 3000, 3001]], ["TTFB", [800, 1800, 1801]]]) {
      for (const value of values) ask("guest-session", "POST", "/api/vitals", { route, metrics: { [metric]: value } });
    }
  }
  ask("guest-session", "POST", "/api/vitals", { route: "home", metrics: { LCP: 1200, CLS: 0.02, INP: 90 } }, { headers: { "Content-Type": "text/plain;charset=UTF-8" } });
  const beacons = [1200, 1300, 9000].map((LCP) => ({ viewer: "guest-session", method: "POST", path: "/api/vitals", body: text({ route: "home", metrics: { LCP } }) }));
  for (const later of [0, 6 * DAY, 7 * DAY, 29 * DAY, 30 * DAY]) ask("owner", "GET", "/api/admin/site-health", null, { before: beacons, later });
  const good = { build: "referee", kind: "window-error", route: "home", message: "oops", stack: "" };
  for (const change of [{ message: "" }, { message: "m".repeat(500) }, { message: "m".repeat(501) }, { stack: "s".repeat(2000) }, { stack: "s".repeat(2001) }, { build: "b".repeat(101) }, { extra: 1 }]) ask("guest-session", "POST", "/api/client-errors", { ...good, ...change });
  ask("guest-session", "POST", "/api/client-errors", good, { before: [{ viewer: "guest-session", method: "POST", path: "/api/client-errors", body: text(good) }] });
}

function experiments(ask) {
  const on = { world: "connected" };
  for (const viewer of ["guest", "member", "member-2", "kid", "banned", "admin", "owner"]) {
    ask(viewer, "GET", "/api/experiments", null, on);
    ask(viewer, "GET", "/api/admin/experiments", null, on);
    for (const id of ["running", "test-ready", "not-ready", "unknown"]) {
      const vote = (choice) => ({ viewer, method: "POST", path: `/api/experiments/${id}/vote`, body: text({ vote: choice }) });
      ask(viewer, "POST", `/api/experiments/${id}/seen`, {}, on);
      for (const choice of ["up", "down", "sideways"]) ask(viewer, "POST", `/api/experiments/${id}/vote`, { vote: choice }, on);
      ask(viewer, "POST", `/api/experiments/${id}/vote`, { vote: "down" }, { ...on, before: [vote("up")] });
      ask(viewer, "PUT", `/api/admin/experiments/${id}`, { on: true }, on);
    }
  }
  for (const body of [{ on: false }, { on: true, share: 30, restart: true }, { share: 30 }, { share: 101, restart: true }, { on: "yes" }, { restart: true }]) for (const id of ["running", "test-ready"]) ask("owner", "PUT", `/api/admin/experiments/${id}`, body, on);
  const votes = ["member", "member-2", "kid", "owner"].flatMap((viewer) => ["seen", "vote"].map((verb) => ({ viewer, method: "POST", path: `/api/experiments/running/${verb}`, body: text({ vote: viewer === "kid" ? "down" : "up" }) })));
  ask("owner", "GET", "/api/admin/experiments", null, { ...on, before: votes });
}

function pictures(ask) {
  const world = "modules-on";
  const send = (base64, type, field = "images", fields = { body: "look at this", board: "general" }) => ({ world, upload: { field, base64, type, filename: "a.bin", fields } });
  for (const viewer of ["member", "owner"]) {
    for (const [type, base64] of [...PICTURES, ["image/png", GIF], ["image/svg+xml", "PHN2Zy8+"], ["image/jpeg", JPEG.slice(0, 400)], ["image/webp", WEBP.slice(0, 80)]]) {
      ask(viewer, "POST", "/api/posts", null, send(base64, type));
      ask(viewer, "POST", "/api/posts/1/replies", null, send(base64, type, "images", { body: "a picture reply" }));
      ask(viewer, "POST", "/api/me/avatar", null, send(base64, type, "avatar", {}));
      ask(viewer, "POST", "/api/gifs", null, send(base64, type, "gif", {}));
      ask(viewer, "POST", "/api/emoji", null, send(base64, type, "image", { name: "newblob" }));
      ask(viewer, "POST", "/api/dm/threads/1/images", null, send(base64, type, "image", {}));
      ask(viewer, "POST", "/api/dm/groups/1/images", null, send(base64, type, "image", {}));
    }
    for (const n of [1, 2, 3, 4, 5]) ask(viewer, "POST", "/api/posts", { body: "a gif", board: "general", gifIds: [uuid(n)] }, { world });
    ask(viewer, "POST", "/api/posts", { body: "gifs", board: "general", gifIds: [uuid(1), uuid(1), uuid(5)] }, { world });
    ask(viewer, "POST", "/api/posts", { body: "too many", board: "general", gifIds: Array(5).fill(uuid(1)) }, { world });
  }
  for (const viewer of ["guest", "member", "member-2", "blocked", "banned", "kid", "admin", "owner"]) {
    for (let n = 1; n <= 11; n += 1) {
      for (const kind of ["attachments", "gifs", "dm/images"]) ask(viewer, "GET", `/api/${kind}/${uuid(n)}`, null, { world });
      ask(viewer, "GET", `/api/attachments/${uuid(n)}?v=attachv${n}`, null, { world });
      for (const query of ["", `?v=emojiv${n}`]) ask(viewer, "GET", `/api/emoji/i/${n}${query}`, null, { world });
    }
  }
  for (const n of [2, 5, 6, 9, 10, 11]) for (const decision of ["approve", "reject"]) for (const kind of ["attachments", "gifs"]) {
    ask("owner", "POST", `/api/admin/${kind}/${uuid(n)}/${decision}`, { reason: "checked" }, { world });
    ask("owner", "POST", `/api/admin/${kind}/${uuid(n)}/${decision}`, { reason: "again" }, { world, before: [{ viewer: "owner", method: "POST", path: `/api/admin/${kind}/${uuid(n)}/${decision === "approve" ? "reject" : "approve"}`, body: text({ reason: "first" }) }] });
  }
}

// Bots answer when they are named, and new words are read by the sorters.
function botTalk(ask) {
  for (const world of ["modules-on", "connected", "busy-modules"]) {
    for (const body of ["hey @WempoGPT what's up", "@wemposclaude help me out", "mail@wempogpt.example isn't a mention", "a suspicious offer for everyone", "a borderline offer for everyone", "a nasty remark about everyone", "> a suspicious quote\n\nlook what someone sent me", "ok"]) {
      for (const viewer of ["member", "member-2", "kid", "owner"]) {
        ask(viewer, "POST", "/api/posts", { body, board: "general" }, { world });
        ask(viewer, "POST", "/api/chat", { body }, { world });
      }
      ask("member", "POST", "/api/posts/1/replies", { body }, { world });
      ask("member", "PATCH", "/api/posts/20", { body }, { world });
      for (const id of [1, 8]) ask("member", "POST", `/api/dm/threads/${id}`, { body }, { world });
      for (const id of [1, 2, 3]) ask("member", "POST", `/api/dm/groups/${id}`, { body }, { world });
    }
  }
}

function inviteOnly(ask) {
  const flip = { viewer: "owner", method: "PUT", path: "/api/admin/settings", body: text({ key: "invite_only", value: true }) };
  const join = { username: "newcomer", password: "a brand new long passphrase 42", consent: { agree: true, country: "US" }, age: { birthYear: 1990, birthMonth: 1 }, region: "FL", country: "US" };
  for (const inviteCode of [...Object.values(INVITE_CODES), "unknown-code-here-x", "", undefined]) {
    for (const username of ["newcomer", "alice"]) ask("guest-session", "POST", "/api/auth/register", { ...join, username, inviteCode }, { before: [flip], headers: { "CF-IPCountry": "US" } });
  }
  for (const viewer of ["owner", "admin", "member"]) {
    ask(viewer, "GET", "/api/admin/invite-codes");
    ask(viewer, "GET", "/api/admin/invite-codes", null, { before: [flip] });
    for (const body of [{}, { uses: 5, days: 7 }, { uses: 0 }, { uses: 51 }, { days: 31 }]) ask(viewer, "POST", "/api/admin/invite-codes", body);
  }
}

// Mail links and codes, once more at the moment they run out.
function runningOut(ask) {
  for (const later of [3599, 3600, 3601]) ask("guest-session", "POST", "/api/auth/password/reset", { token: LINK_TOKENS.reset, password: "a brand new long passphrase 42" }, { world: "connected", later });
  for (const later of [59, 60, 61]) ask("guest", "POST", "/api/chat-link/redeem", { code: LINK_TOKENS.chatCode, state: LINK_TOKENS.chatState }, { world: "connected", later, headers: { "X-Chat-Link-Token": LINK_TOKENS.chat } });
  const NEW_YEAR = 11 * DAY + 12 * 3600;
  for (const later of [NEW_YEAR - 1, NEW_YEAR, DAY, 6 * DAY, 8 * DAY, 29 * DAY]) {
    for (const viewer of ["guest", "member", "owner", "banned", "silenced", "new-member"]) {
      for (const path of ["/api/session", "/api/posts", "/api/posts/1", "/api/posts/109", "/api/me/rewind", "/api/leaderboard", "/api/top-lists", "/api/users/alice", "/api/user-card/alice", "/api/me/notifications", "/api/admin/bans", "/api/admin/analytics", "/api/admin/site-health", "/api/admin/kid-requests"]) {
        ask(viewer, "GET", path, null, { world: "modules-on", later });
      }
      ask(viewer, "POST", "/api/posts", { body: "later on", board: "general" }, { world: "modules-on", later });
    }
  }
}

function robotCheck(ask) {
  const on = { world: "gated" };
  for (const visitor of ["passed", "denied", "confused", "unreachable", "unsolved"]) {
    const extra = { ...on, headers: { "X-Referee-Visitor": visitor } };
    for (const viewer of ["guest", "guest-session", "member", "agent-key", "api-key", "banned"]) {
      for (const path of ["/", "/posts/1?x=1&y=%20z", "/js/app.js", "/api/posts", "/api/session", "/api/chat-link/start?state=x", "/api/automod/queue", "/api/key/session", "/feed.xml", "/robots.txt", "/.within.website/x/cmd/anubis/api/check?q=1", "/.within.website/?redir=https%3A%2F%2Fwempos-forum.com%2F"]) ask(viewer, "GET", path, null, extra);
      ask(viewer, "POST", "/api/posts", { body: "past the gate", board: "general" }, extra);
      ask(viewer, "POST", "/.within.website/x/cmd/anubis/api/pass-challenge", { id: 1 }, extra);
    }
    ask("guest", "GET", "/posts/1", null, { ...on, headers: { ...extra.headers, "CF-Connecting-IP": "", "X-Real-IP": "10.1.1.1", "X-Forwarded-For": "10.1.1.1" } });
    ask("guest", "GET", "/posts/1", null, { ...on, headers: { ...extra.headers, Accept: "text/markdown" } });
  }
}

// What guests are served from the cache after something changed.
function remembered(ask) {
  const reads = ["/", "/c/general", "/posts/1", "/feed.xml", "/c/general/feed.xml", "/sitemap.xml", "/api/posts", "/api/posts?board=general", "/api/posts/1", "/api/posts/1/tail", "/api/leaderboard", "/api/top-lists", "/api/list-filter?q=board%3Ageneral", "/api/user-directory", "/api/user-card/alice"];
  const changesTo = (id) => [
    ["member", "DELETE", `/api/posts/${id}`, null], ["owner", "DELETE", `/api/posts/${id}`, { reason: "gone" }],
    ["owner", "PUT", `/api/admin/threads/${id}/unlist`, { reason: "quiet please" }], ["member", "PATCH", `/api/posts/${id}`, { body: "changed my mind" }],
    ["owner", "POST", "/api/admin/users/3/bans", { reason: "enough", hours: 24 }], ["member-2", "POST", `/api/posts/${id}/replies`, { body: "one more thing" }],
    ["member-2", "POST", "/api/posts", { body: "brand new", board: "general" }], ["owner", "POST", "/api/admin/bulk-hide", { ids: [id, 7] }],
    ["member-2", "PUT", `/api/posts/${id}/reaction`, { value: "like" }], ["owner", "PUT", "/api/admin/settings", { key: "login_required", value: true }],
  ];
  const markdown = { headers: { Accept: "text/markdown" } };
  for (const world of ["default", "modules-on"]) {
    for (const path of reads) {
      const changes = changesTo(path.includes("1") ? 1 : 20); // lists show the newest posts
      const page = /^\/(c\/[a-z]+|posts\/1)?$/.test(path) ? markdown : {};
      const look = (viewer, extra = page) => ({ viewer, method: "GET", path, headers: {}, ...extra });
      for (const viewer of ["guest", "member", "blocked", "owner"]) ask(viewer, "GET", path, null, { world, ...page, before: [look("guest")] });
      for (const viewer of ["member", "owner"]) ask("guest", "GET", path, null, { world, ...page, before: [look(viewer)] });
      ask("guest", "GET", path, null, { world, before: [look("guest", { headers: { "CF-IPCountry": "AU" } })] });
      ask("guest", "GET", path, null, { world, before: [look("guest")], headers: { "CF-IPCountry": "AU" } });
      for (const extra of ["junk=1", "limit=2", "sort=new", "before=10"]) ask("guest", "GET", path + (path.includes("?") ? "&" : "?") + extra, null, { world, ...page, before: [look("guest")] });
      for (const [viewer, method, change, body] of changes) ask("guest", "GET", path, null, { world, ...page, before: [look("guest"), { viewer, method, path: change, body: text(body) }] });
      const [viewer, method, change, body] = changes[5];
      for (const later of [59, 60, 299, 300]) ask("guest", "GET", path, null, { world, later, ...page, before: [look("guest"), { viewer, method, path: change, body: text(body) }] });
    }
    for (const n of [1, 5, 7]) {
      const picture = { viewer: "guest", method: "GET", path: `/api/attachments/${uuid(n)}?v=attachv${n}` };
      ask("guest", "GET", picture.path, null, { world, before: [picture] });
      ask("guest", "GET", picture.path, null, { world, before: [picture, { viewer: "owner", method: "POST", path: `/api/admin/attachments/${uuid(n)}/reject`, body: text({ reason: "no" }) }] });
    }
    for (const path of ["/api/avatars/3", "/api/emoji/i/1"]) ask("guest", "GET", path, null, { world, before: [{ viewer: "guest", method: "GET", path }] });
  }
}

// Editing windows: the quiet fix right after posting, and the last minute.
function edits(ask) {
  const set = (key, value) => ({ viewer: "owner", method: "PUT", path: "/api/admin/settings", body: text({ key, value }) });
  const first = "hello there friend";
  const wrote = { viewer: "member", method: "POST", path: "/api/posts", body: text({ body: first, board: "general" }) };
  const path = `/api/posts/${FIRST_NEW_POST}`;
  const quiet = [set("editing_grace_period", 300), set("editing_grace_period_max_diff", 5), wrote];
  for (const body of ["hello there friends", "Hello there friend", "hello thexx friend", "hello friend", "hello there my dear friend", first, `${first} \u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}`, `${first} 123456`, "hellooooo there friend"]) {
    ask("member", "PATCH", path, { body }, { before: quiet });
  }
  for (const later of [299, 300, 301]) ask("member", "PATCH", path, { body: "hello there friends" }, { before: quiet, later });
  const answered = { viewer: "member-2", method: "POST", path: `${path}/replies`, body: text({ body: "hi" }) };
  const liked = { viewer: "member-2", method: "PUT", path: `${path}/reaction`, body: text({ value: "like" }) };
  for (const step of [answered, liked]) ask("member", "PATCH", path, { body: "hello there friends" }, { before: [...quiet, step] });
  for (const viewer of ["member", "owner", "member-2"]) for (const later of [599, 600, 601]) ask(viewer, "PATCH", path, { body: "much later now" }, { before: [set("post_edit_time_limit", 10), wrote], later });
}

export function cornerRequests() {
  const out = [];
  const ask = (viewer, method, path, body = null, extra = {}) => out.push({ viewer, method, path, body: text(body), world: "default", ...extra });
  for (const corner of [scheduledJobs, automodRunner, agentTools, adminHop, lookups, browserReports, experiments, pictures, botTalk, inviteOnly, runningOut, robotCheck, remembered, edits]) corner(ask);
  return out;
}
