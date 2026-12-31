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

// Things that depend on where the visitor is, on an AI that has run out, and
// on work staff take back: found, like the corners, by asking which of
// development's functions no check ran.
import { FIRST_NEW_POST } from "./outcasts.js";

const DAY = 86400;
const PASSWORD = "a brand new long passphrase 42";
const text = (body) => (body === null || body === undefined ? null : JSON.stringify(body));
const from = (country, region = "") => ({ "CF-IPCountry": country, "CF-Region-Code": region });
const step = (viewer, method, path, body = null, headers) => ({ viewer, method, path, body: text(body), ...(headers ? { headers } : {}) });

// Rules by country: no counts in Australia, no chatty bots in New York, a
// different sign-up form in Korea and China, other ages elsewhere.
function abroad(ask) {
  const tool = (name, args) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  for (const country of ["AU", "CX", "CC", "NF", "HM", "NZ", "GB", "KR", "CN", "DE", "XX", "T1", "au"]) {
    const headers = from(country);
    for (const path of ["/api/posts", "/api/posts/1", "/api/posts/3", "/api/users/alice", "/api/setup/status", "/api/session", "/api/auth/consent", "/", "/?settings", "/posts/1", "/privacy", "/feed.xml", "/api/leaderboard", "/api/chat", "/api/dm/threads/1"]) {
      for (const viewer of ["guest", "member", "owner"]) ask(viewer, "GET", path, null, { world: "modules-on", headers });
    }
    for (const value of ["like", "dislike", null]) ask("member", "PUT", "/api/posts/3/reaction", { value }, { headers });
    for (const name of ["get_post", "recent_posts", "list_board", "search_posts"]) {
      for (const viewer of ["guest", "agent-key"]) ask(viewer, "POST", "/mcp", tool(name, { id: 3, board: "general", query: "snacks" }), { headers });
    }
  }
  const words = ["hey @WempoGPT what's up", "@wemposclaude and @wempogpt", "no bots here"];
  for (const [country, region] of [["US", "NY"], ["US", "ny"], ["US", "NJ"], ["CA", "NY"], ["US", ""]]) {
    for (const viewer of ["member", "kid", "owner"]) for (const body of words) {
      const extra = { world: "modules-on", headers: from(country, region) };
      ask(viewer, "POST", "/api/posts", { body, board: "general" }, extra);
      ask(viewer, "POST", "/api/posts/1/replies", { body }, extra);
      ask(viewer, "POST", "/api/chat", { body }, extra);
      ask(viewer, "POST", "/api/dm/threads/8", { body }, extra);
    }
  }
}

function signUps(ask) {
  const thisYear = 2026;
  const boxes = { agree: true, terms: true, privacy: true, overseas: true };
  for (const country of ["US", "KR", "CN", "DE", "AU", "GB", "IE", "FR", "ZZ", "", undefined]) {
    for (const seen of ["US", "KR", "DE", "AU"]) for (const age of [8, 9, 12, 13, 14, 15, 16, 17, 18]) {
      const body = { username: "newcomer", password: PASSWORD, consent: { ...boxes, country }, country, region: country === "US" ? "FL" : undefined, age: { birthYear: thisYear - age, birthMonth: 12 } };
      ask("guest-session", "POST", "/api/auth/register", body, { headers: from(seen) });
      if (seen !== "US") continue;
      ask("guest-session", "POST", "/api/auth/register", { ...body, consent: { agree: true, country } }, { headers: from(seen) });
      ask("guest-session", "POST", "/api/auth/register", { ...body, age: { birthYear: thisYear - age, birthMonth: 11 } }, { headers: from(seen) });
    }
  }
}

// The free AI allowance runs out, rests, is tried again, and comes back.
// WemposClaude answers posts, WempoGPT answers chat and private messages.
function tiredAi(ask) {
  const on = { world: "modules-on" };
  const places = [["/api/posts", "@wemposclaude", { board: "general" }], ["/api/chat", "@wempogpt", {}], ["/api/dm/threads/1", "@wempogpt", {}]];
  for (const [path, bot, more] of places) for (const trouble of ["the AI is used up", "the AI is too busy"]) {
    const broken = { body: `${bot} ${trouble}`, ...more };
    const before = [step("member", "POST", "/api/posts", { body: `@wemposclaude ${trouble}`, board: "general" })];
    ask("member", "POST", path, broken, on);
    for (const later of [0, 600, 3 * 3600 - 1, 3 * 3600, 3 * 3600 + 60, 12 * 3600, 12 * 3600 + 600, DAY]) {
      ask("member", "POST", path, { body: `${bot} are you back?`, ...more }, { ...on, later, before });
      ask("member", "POST", path, broken, { ...on, later, before });
    }
    ask("member", "GET", "/api/posts/3/translation?from=en&to=de", null, { ...on, before });
    ask("guest", "CRON", "* * * * *", null, { ...on, later: 3 * 3600, before });
  }
}

const caseFor = (username, outcome, extra = {}) => ({ username, outcome, moderatorNote: "please don't", staffNote: "seen before", infractions: [{ reason: "spam", severity: "light" }], ...extra });

// Every kind of thing a case takes away, then the case undone, plainly and
// after something changed in between.
function takenBack(ask) {
  const undo = ["owner", "POST", "/api/admin/cases/%case%/overturn", { reason: "we got it wrong" }];
  const about = [["post", 1, 3], ["post", 3, 3], ["reply", 7, 3], ["post", 10, 4], ["lobby", 1, 3], ["lobby", 2, 4], ["wall", 1, 4], ["wall", 2, 3], ["profile", 3, 3, "bio"], ["profile", 3, 3, "status"], ["profile", 3, 3, "custom_css"], ["profile", 4, 4, "bio"]];
  for (const [contentKind, contentId, userId, field] of about) {
    for (const outcome of ["warning", "removal", "ban"]) for (const removeContent of [true, false]) {
      const body = { userId, ...caseFor(userId === 3 ? "alice" : "bob", outcome, { hours: 24, removeContent, infractions: [{ reason: "spam", severity: "moderate", contentKind, contentId, field }] }) };
      const open = step("owner", "POST", "/api/admin/cases", body);
      ask("owner", "POST", "/api/admin/cases", body);
      if (!removeContent) continue;
      ask(...undo, { before: [open] });
      ask("owner", "GET", "/api/admin/case-events", null, { before: [open, step(...undo)] });
      const touched = field === "bio" ? step("member", "PATCH", "/api/me", { bio: "new words" }) : step("owner", "PATCH", `/api/posts/${contentId}`, { body: "changed since" });
      ask(...undo, { before: [open, touched] });
      ask(...undo, { before: [open, open] });
      ask(...undo, { before: [open, step(...undo)] });
    }
  }
}

function staffLists(ask) {
  for (const query of ["ali", "ALICE", "b", "banned", "outlaw", "%", "_", "\\", "", "nobody-by-that-name", "o"]) {
    for (const viewer of ["owner", "admin", "member"]) ask(viewer, "GET", `/api/admin/users/search?q=${encodeURIComponent(query)}`);
  }
  const move = (postId, board) => step("owner", "POST", "/api/admin/move-board", { postId, board, reason: "fits better" });
  for (const viewer of ["owner", "admin", "member"]) ask(viewer, "GET", "/api/admin/move-board", null, { world: "modules-on", before: [move(1, "help"), move(10, "showcase"), move(1, "general"), move(7, "help")] });

  const link = (url, action) => step("owner", "POST", "/api/admin/screened-urls", { url, action });
  const post = (viewer, body) => step(viewer, "POST", "/api/posts", { body, board: "general" });
  for (const action of ["watch", "flag"]) for (const viewer of ["member", "owner"]) {
    for (const body of ["see https://spam.example/page now", "see https://www.spam.example/page?x=1", "see https://spam.example.org/", "see https://deep.spam.example/other"]) {
      const before = [link("spam.example/page", action), link("spam.example", "watch"), post(viewer, body)];
      ask("owner", "GET", "/api/admin/screened-urls", null, { world: "modules-on", before });
      ask("owner", "GET", "/api/admin/reports", null, { world: "modules-on", before });
    }
  }
}

// Words with a star, a slash or a backslash in the staff's own word list.
function wordLists(ask) {
  for (const words of ["zork*", "*zork", "z*k", "z\\*k", "a*b*c*d*e*f*g*h*i*j", "/zo+rk/i", "/(zork|bork)s?/", "/[broken/", "zork, bork", "+zork_bork", "*", "z.rk", "zork [mild]"]) {
    const set = step("owner", "PUT", "/api/admin/filter", { words });
    for (const body of ["zorkblocked", "a zork here", "megazork", "z*k", "zo.rk zoork", "borks and ZORKS", "abcdefghij", "zork bork"]) ask("member", "POST", "/api/posts", { body, board: "general" }, { before: [set] });
    ask("owner", "GET", "/api/admin/filter", null, { before: [set] });
  }
  for (const entries of ["one\ntwo", "one, two, one", "/a{1,2}/, b*", " ", "zorkblocked"]) ask("owner", "POST", "/api/admin/filter/entries", { entries: entries.replace("\\n", "\n") });
}

const STYLES = [
  "@keyframes glow { from { color: red } 50.5% { color: blue } to { color: red } }\n.profile-card { animation: glow 2s }",
  "@-webkit-keyframes glow { 0%, 100% { opacity: .5 } }", "@keyframes 'quoted' { from { color: red } }", "@keyframes a b { to { color: red } }",
  "@keyframes glow { sideways { color: red } to { background: url(https://evil.example.test/x) } }",
  "@media (max-width: 600px) { .profile-card { color: red } }", "@media print { }", "@media (min-width: 1px) { @media screen { h1 { color: red } } }",
  "@import url(x.css); @font-face { font-family: x } h1 { color: red }", "h1 { position: fixed; color: red !important; width: expression(1) }", "h1, .a > b:hover::before { content: 'x' }",
  "body { color: red } html { color: blue } :root { --x: 1 } * { color: green }", "h1 { color: re\\64 }", "h1 { color: red", "/* c */", "x".repeat(30000),
];

function profileStyles(ask) {
  const on = { world: "modules-on" };
  const sheet = (viewer, css) => ({ viewer, method: "POST", path: "/api/me/css", body: css, headers: { "Content-Type": "text/css" } });
  for (const css of STYLES) {
    for (const viewer of ["owner", "member"]) ask.raw({ ...sheet(viewer, css), ...on });
    ask("owner", "POST", "/api/me/css", css, on); // the old page sends it as JSON text
    for (const path of ["/api/users/1/profile.css", "/api/users/wempo"]) for (const viewer of ["guest", "owner"]) ask(viewer, "GET", path, null, { ...on, before: [sheet("owner", css)] });
    for (const path of ["/api/admin/css", "/api/users/alice", "/api/users/3/profile.css"]) for (const viewer of ["owner", "member"]) ask(viewer, "GET", path, null, { ...on, before: [sheet("member", css)] });
  }
}

// The same creation request again after its post was deleted.
function sentTwice(ask) {
  const key = { "Idempotency-Key": "referee-retry-key-0002" };
  for (const [path, body] of [["/api/posts", { body: "only once please", board: "general" }], ["/api/posts/1/replies", { body: "only once please" }]]) {
    const send = step("member", "POST", path, body, key);
    for (const viewer of ["member", "owner"]) ask("member", "POST", path, body, { headers: key, before: [send, step(viewer, "DELETE", `/api/posts/${FIRST_NEW_POST}`, { reason: "gone" })] });
    ask("member", "POST", path, { ...body, body: "something else" }, { headers: key, before: [send] });
    ask("member", "POST", path, body, { headers: key, before: [send, step("member", "PATCH", `/api/posts/${FIRST_NEW_POST}`, { body: "edited since" })] });
    ask("member-2", "POST", path, body, { headers: key, before: [send] });
  }
}

export function placeRequests() {
  const out = [];
  const ask = (viewer, method, path, body = null, extra = {}) => out.push({ viewer, method, path, body: text(body), world: "default", ...extra });
  ask.raw = (request) => out.push({ world: "default", ...request });
  for (const group of [abroad, signUps, tiredAi, takenBack, staffLists, wordLists, profileStyles, sentTwice]) group(ask);
  return out;
}
