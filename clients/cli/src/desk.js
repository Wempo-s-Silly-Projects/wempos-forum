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

// The desk's lists and counts, and the forum's boards of numbers, the way
// people read them. `--json` still has the raw answer. Every line that needs a
// decision says which command decides it.
import { relativeTime } from "./show.js";
import { cleanText } from "./text.js";

const EXCERPT_CHARS = 160;
const BAR = 24;
const SHORT = { month: "short", day: "numeric", year: "numeric" };

const clean = (value) => cleanText(value ?? "").replace(/\s+/g, " ").trim();
const list = (value) => (Array.isArray(value) ? value : []);
const joined = (...parts) => parts.filter(Boolean).join(" · ");
const many = (count, one, more = `${one}s`) => `${Number(count) || 0} ${Number(count) === 1 ? one : more}`;
const ago = (cli, when) => (when ? relativeTime(when, Math.floor(Date.now() / 1000), cli.words, cli.options.exact) : "");
const until = (when, words) => (when ? `until ${new Intl.DateTimeFormat(words.code, SHORT).format(typeof when === "number" ? when * 1000 : Date.parse(when))}` : "for good");
const excerpt = (cli, body) => { const line = clean(cli.plain(String(body ?? ""))); return line.length > EXCERPT_CHARS ? `${line.slice(0, EXCERPT_CHARS)}…` : line; };
const orEmpty = (lines, otherwise) => (lines.length ? lines : [otherwise]);

/** Rows in columns; numbers stand on the right. */
function columns(cli, rows, heads) {
  if (!rows.length) return [];
  const all = [...(heads ? [heads] : []), ...rows].map((row) => row.map((cell) => (typeof cell === "number" ? String(cell) : clean(cell))));
  const widths = all[0].map((_, column) => Math.max(...all.map((row) => row[column].length)));
  const isNumber = widths.map((_, column) => rows.every((row) => typeof row[column] === "number"));
  const lines = all.map((row) => row.map((cell, column) => (isNumber[column] ? cell.padStart(widths[column]) : cell.padEnd(widths[column]))).join("  ").trimEnd());
  return heads ? [cli.dim(lines[0]), ...lines.slice(1)] : lines;
}

/** One thing that waits: a line about it, what it says, and what to do with it. */
const waiting = (cli, head, says, ...commands) => [head, ...(says ? [`  ${says}`] : []), cli.dim(`  ${commands.filter(Boolean).join(" · ")}`), ""];
const queue = (rows, linesOf) => orEmpty(rows.flatMap(linesOf).slice(0, -1), "nothing's waiting here. nice.");
const decide = (what, id, more = "") => [`desk ${what} approve ${id}${more}`, `desk ${what} reject ${id}${more}`];

const reported = (cli, { reports }) => queue(list(reports), ({ id, reason, createdAt, reporter, post, illegal, claim }) => waiting(cli,
  joined(`#${Number(id)} ${clean(reason)}`, `by ${clean(reporter?.username)}`, ago(cli, createdAt), claim && `${clean(claim.username)} is on it`),
  `post ${Number(post?.id)} by ${clean(post?.author?.username)}${post?.hidden ? " (hidden)" : ""}: ${excerpt(cli, post?.body)}${illegal ? `\n  says it breaks the law: ${clean(illegal.law)}` : ""}`,
  `desk reports solve ${Number(id)} dismiss`, `desk reports solve ${Number(id)} hide_post`, !claim && `desk reports claim ${Number(id)}`));

const reportedProfiles = (cli, { profileReports }) => queue(list(profileReports), ({ id, reason, createdAt, reporter, profileUsername }) => waiting(cli,
  joined(`#${Number(id)} ${clean(profileUsername)}`, `by ${clean(reporter)}`, ago(cli, createdAt)), clean(reason),
  `member ${clean(profileUsername)}`, `desk reports profiles solve ${Number(id)} dismiss`));

const appeals = (cli, { appeals: all }) => queue(list(all), ({ id, status, username, body, createdAt, banReason, banExpiresAt, caseId, caseOutcome }) => waiting(cli,
  joined(`#${Number(id)} ${clean(username)}`, ago(cli, createdAt), clean(status), caseId && `case ${clean(caseId)}`, clean(caseOutcome), banReason && `banned for: ${clean(banReason)}, ${until(banExpiresAt, cli.words)}`),
  excerpt(cli, body), ...(status === "pending" ? [`desk appeals approve ${Number(id)}`, `desk appeals deny ${Number(id)}`] : ["decided"])));

const pictures = (cli, { attachments }) => queue(list(attachments), ({ id, postId, uploader, mime, sizeBytes, createdAt }) => waiting(cli,
  joined(clean(uploader), `on post ${Number(postId)}`, clean(mime), `${Math.ceil((Number(sizeBytes) || 0) / 1024)} KB`, ago(cli, createdAt)), "", `picture ${clean(id)}`, ...decide("pictures", clean(id))));

const avatars = (cli, { avatars: all }) => queue(list(all), ({ userId, username, pendingVersion, uploadedAt }) => waiting(cli,
  joined(clean(username), ago(cli, uploadedAt)), "", `avatar #${Number(userId)}`, ...decide("avatars", clean(username), ` ${clean(pendingVersion)}`)));

const sheets = (cli, { cssSubmissions }) => orEmpty(list(cssSubmissions).flatMap(({ username, css, version }) => [
  cli.bold(clean(username)), ...cleanText(css).split("\n").map((line) => `  ${line}`), cli.dim(`  ${decide("css", clean(username), ` ${clean(version)}`).join(" · ")}`), "",
]).slice(0, -1), "nothing's waiting here. nice.");

const gifs = (cli, { gifs: all }) => queue(list(all), ({ id, uploader, createdAt }) => waiting(cli, joined(clean(uploader), ago(cli, createdAt)), "", `gif ${clean(id)}`, ...decide("gifs", clean(id))));

const newMembers = (cli, answer) => [["pending", "waiting"], ["rejected", "turned down"]].flatMap(([key, label]) => (list(answer[key]).length ? [
  cli.bold(label), ...list(answer[key]).map(({ username, joinedAt, createdAt }) => `  ${joined(clean(username), ago(cli, joinedAt ?? createdAt))}  ${cli.dim(`desk members approve ${clean(username)}${key === "pending" ? ` · desk members reject ${clean(username)}` : ""}`)}`),
] : [])).concat(list(answer.pending).length ? [] : ["nobody's waiting to be let in."]);

const bans = (cli, { bans: all }) => orEmpty(list(all).map(({ user, reason, expiresAt }) => joined(cli.bold(clean(user?.username)), until(expiresAt, cli.words), clean(reason))), "nobody's banned.");
const silences = (cli, { silences: all }) => orEmpty(list(all).map(({ username, reason, by, expiresAt }) => joined(cli.bold(clean(username)), ago(cli, expiresAt), clean(reason), `by ${clean(by)}`)), "nobody's silenced.");
const staffLog = (cli, { actions }) => orEmpty(columns(cli, list(actions).map(({ id, at, actor, method, path }) => [`#${Number(id)}`, ago(cli, at), actor?.username ?? "?", method, path])), "nothing here.");

function record(cli, { user, activePoints, ladder, cases, archive }) {
  const next = list(ladder).findLast(({ min }) => min > activePoints);
  return [
    `${cli.bold(clean(user?.username))} · ${clean(user?.role)} · ${many(activePoints, "point")} against them`,
    next && `at ${Number(next.min)}: ${clean(next.outcome).replaceAll("_", " ")}${next.hours ? ` for ${Number(next.hours)} hours` : ""}`,
    "", cli.bold("cases"), ...orEmpty(list(cases).map((one) => `  ${joined(clean(one.id), clean(one.outcome).replaceAll("_", " "), clean(one.status), ago(cli, one.createdAt), clean(one.reason))}`), "  none"),
    ...(list(archive?.bans).length ? ["", cli.bold("bans from before there were cases"), ...archive.bans.map((ban) => `  ${joined(clean(ban.reason), ago(cli, ban.createdAt), ban.revokedAt ? "lifted" : until(ban.expiresAt, cli.words))}`)] : []),
    ...(list(archive?.automod).length ? ["", cli.bold("AutoMod"), ...archive.automod.map((one) => `  ${joined(clean(one.action), clean(one.reason), ago(cli, one.createdAt))}`)] : []),
    "", cli.dim(["desk member posts", "desk notes", "desk case new", "desk ban", "desk silence"].map((what) => `${what} ${clean(user?.username)}`).join(" · ")),
  ].filter((line) => typeof line === "string");
}

// --- counting

const bars = (cli, rows, name) => {
  const most = Math.max(1, ...rows.map(({ views }) => Number(views) || 0));
  return columns(cli, rows.map((row) => [row[name], Number(row.views) || 0, "█".repeat(Math.round(((Number(row.views) || 0) / most) * BAR))])).map((line) => `  ${line}`);
};
const visits = (cli, { days, enabled, totals, routes, referrers }) => [
  !enabled && "visits aren't counted right now.",
  `${many(list(totals).reduce((sum, { views }) => sum + (Number(views) || 0), 0), "visit")} in ${Number(days)} days`,
  ...[["by day", totals, "day"], ["pages", routes, "route"], ["from", referrers, "host"]].flatMap(([label, rows, name]) => (list(rows).length ? ["", cli.bold(label), ...bars(cli, rows, name)] : [])),
].filter(Boolean);

const measured = (metric, summary) => (summary && Number.isFinite(summary.p75) ? `${metric === "CLS" ? summary.p75.toFixed(3) : `${Math.round(summary.p75)} ms`} (${clean(summary.band)}, ${Number(summary.count)})` : "-");
const health = (cli, { rows, retentionDays }) => (list(rows).length
  ? [...columns(cli, rows.map(({ route, metric, week, month }) => [route, metric, measured(metric, week), measured(metric, month)]), ["page", "what", "this week", "this month"]), "", "three out of four visits were at least this fast. only counted, never who."]
  : [`nothing's been measured in the last ${Number(retentionDays)} days.`]);
const errors = (cli, { rows }) => (list(rows).length ? columns(cli, rows.map(({ day, route, kind, count, fingerprints }) => [day, route, kind, Number(count), Number(fingerprints)]), ["day", "page", "what", "times", "different"]) : ["nothing broke. nice."]);
const pushes = (cli, { configured, membersOn, membersSignedIn, daily }) => [
  !configured && "push messages aren't set up on this forum.", `${Number(membersOn)} of ${many(membersSignedIn, "member")} have them on.`,
  ...(list(daily).length ? ["", ...columns(cli, daily.map(({ day, sent, failed, opened }) => [day, Number(sent), Number(failed), Number(opened)]), ["day", "sent", "failed", "opened"])] : []),
].filter(Boolean);
const quietBoards = (cli, { moves, since, boards }) => [
  ...columns(cli, list(boards).map(({ board, newPosts, authors, replies }) => [board, Number(newPosts), Number(authors), Number(replies)]), [`since ${ago(cli, since)}`, "posts", "people", "replies"]),
  "", cli.bold("moved"), ...orEmpty(list(moves).map((move) => `  ${joined(`post ${Number(move.postId ?? move.id)}`, `${clean(move.from ?? move.fromBoard)} to ${clean(move.to ?? move.toBoard)}`, clean(move.reason), ago(cli, move.createdAt ?? move.at))}`), "  nothing yet"),
];

// --- the forum's own texts

const templates = (cli, { templates: all }) => orEmpty(Object.entries(all ?? {}).flatMap(([board, text]) => [cli.bold(clean(board)), ...cleanText(text).split("\n").map((line) => `  ${line}`)]), "no board has one. make one: desk templates set <board>");
const filter = (cli, { words, totalEntries, updatedAt }) => [...cleanText([words ?? ""].flat().join("\n")).split("\n").filter(Boolean), cli.dim(joined(many(totalEntries, "word"), updatedAt && `last changed ${ago(cli, updatedAt)}`))];
const watched = (cli, { words }) => orEmpty(columns(cli, list(words).map(({ action, word, replacement }) => [action, word, replacement ? `becomes ${replacement}` : ""])), "no words are watched.");
const permalinks = (cli, { permalinks: all }) => orEmpty(columns(cli, list(all).map(({ from, to }) => [from, "goes to", `${to?.kind === "post" ? "post " : ""}${to?.value}`])), "no old addresses yet.");
const ownWords = (cli, { texts }) => orEmpty(columns(cli, list(texts).map(({ locale, key, value }) => [locale, key, value])), "every text is the forum's own.");
const canned = (cli, { replies }) => orEmpty(list(replies).flatMap(({ id, title, body, uses }) => [`${cli.bold(clean(title))} · used ${many(uses, "time")} · canned use ${clean(id)}`, ...cleanText(body).split("\n").map((line) => `  ${line}`), ""]).slice(0, -1), "no canned replies yet.");
const codes = (cli, { codes: all }) => orEmpty(list(all).flatMap(({ id, left, expiresAt, by }) => [joined(`${Number(left)} left`, `ends ${ago(cli, expiresAt)}`, `by ${clean(by)}`), cli.dim(`  desk invites delete ${clean(id)}`)]), "no codes right now. make one: desk invites new");
const switched = (what) => (_cli, { enabled, on }) => [`${what} is ${enabled ?? on ? "on" : "off"}.`];

/** Lines by "METHOD path", for the desk. */
export const DESK_PAGES = {
  "GET /api/admin/reports": reported,
  "GET /api/admin/profile-reports": reportedProfiles,
  "GET /api/admin/appeals": appeals,
  "GET /api/admin/attachments": pictures,
  "GET /api/admin/avatars": avatars,
  "GET /api/admin/css": sheets,
  "GET /api/admin/gifs": gifs,
  "GET /api/admin/member-approvals": newMembers,
  "GET /api/admin/bans": bans,
  "POST /api/admin/users/{member}/bans": (cli, { expiresAt }) => [`banned ${until(expiresAt, cli.words)}.`],
  "GET /api/admin/silence": silences,
  "POST /api/admin/silence": (cli, { expiresAt }) => [`silenced. it's over ${ago(cli, expiresAt)}.`],
  "GET /api/admin/actions": staffLog,
  "GET /api/admin/moderation/member": record,
  "GET /api/admin/users/{member}/moderation": record,
  "GET /api/admin/analytics": visits,
  "GET /api/admin/site-health": health,
  "GET /api/admin/client-errors": errors,
  "GET /api/admin/push-stats": pushes,
  "GET /api/admin/move-board": quietBoards,
  "GET /api/admin/board-templates": templates,
  "GET /api/admin/filter": filter,
  "GET /api/admin/watched-words": watched,
  "GET /api/admin/permalinks": permalinks,
  "GET /api/admin/site-texts": ownWords,
  "GET /api/admin/canned-replies": canned,
  "GET /api/admin/invite-codes": codes,
  "GET /api/admin/maintenance": switched("the read-only mode"),
  "PUT /api/admin/maintenance": switched("the read-only mode"),
};

// --- numbers everybody sees

const board = (cli, { board: one, allTime, period }) => {
  const rows = list((one ?? allTime)?.leaderboard);
  return rows.length ? [cli.bold(period === "all" || !period ? "all time" : `this ${clean(period)}`), ...columns(cli, rows.map((row, index) => [index + 1, row.username, Number(row.score), Number(row.threads), Number(row.replies), Number(row.reactionsReceived)]), ["", "", "points", "posts", "replies", "likes"])] : ["nobody has points yet."];
};
const everybody = (cli, { members, more, page }) => {
  const rows = list(members);
  if (!rows.length) return ["nobody here."];
  return [...columns(cli, rows.map((row) => [row.username, Number(row.posts), Number(row.replies), Number(row.likesReceived), ago(cli, row.joinedAt)]), ["", "posts", "replies", "likes", "joined"]), ...(more ? ["", cli.dim(`there's more: --page ${Number(page) + 1}`)] : [])];
};
const online = (_cli, { online: here }) => (list(here).length ? [`${many(here.length, "member")} online`, ...here.map((one) => `  ${clean(one.username ?? one)}`)] : ["nobody's online right now, or they'd rather not say."]);
const counted = ({ posts, replies, likesReceived, likesGiven, activeDays }) => joined(many(posts, "post"), many(replies, "reply", "replies"), `${many(likesReceived, "like")} received`, `${Number(likesGiven) || 0} given`, activeDays !== undefined && many(activeDays, "active day"));
const best = (cli, label, rows) => (list(rows).length ? ["", cli.bold(label), ...rows.map((row) => `  #${Number(row.id)} ${excerpt(cli, row.excerpt ?? row.body ?? row.preview)}${row.likes ?? row.likeCount ? ` · ${many(row.likes ?? row.likeCount, "like")}` : ""}`)] : []);
const summary = (cli, answer) => (answer.available === false ? ["this profile isn't available to you."] : [
  cli.bold(clean(answer.username)), counted(answer.stats ?? {}), ...best(cli, "best posts", answer.topPosts), ...best(cli, "best replies", answer.topReplies),
  ...(list(answer.topBoards).length ? ["", cli.bold("most on"), ...columns(cli, answer.topBoards.map((row) => [row.board, Number(row.count)])).map((line) => `  ${line}`)] : []),
]);
const rewind = (cli, { year, years, stats, busiestMonth, topBoard, topPost }) => [
  cli.bold(`your ${Number(year)} on the forum`), counted(stats ?? {}),
  busiestMonth && `busiest month: ${new Intl.DateTimeFormat(cli.words.code, { month: "long" }).format(new Date(2026, busiestMonth - 1, 1))}`,
  topBoard && `most on: ${clean(topBoard)}`, ...(topPost ? best(cli, "best post", [topPost]) : []),
  list(years).length > 1 && cli.dim(`other years: ${years.map(Number).join(", ")}`),
].filter((line) => typeof line === "string");

const KINDS = { reply: "replies to you", subscription: "posts you follow", mention: "somebody says your @name", follow_thread: "new posts by people you follow", invite_joined: "somebody you invited joined" };
const kinds = (_cli, { kinds: all, muted }) => [...list(all).map((kind) => `${list(muted).includes(kind) ? "☐" : "☑"} ${clean(kind).padEnd(14)} ${KINDS[kind] ?? ""}`.trimEnd()), "", "turn some off, and the rest on: notifications mute <kinds>"];
const email = (_cli, answer) => [
  answer.email ? `${clean(answer.email)}${answer.verifiedAt ? "" : " (not confirmed yet: open the link in the letter)"}` : "you have no recovery email.",
  answer.pending && `waiting for you to confirm: ${clean(answer.pending.email ?? answer.pending)}`,
  !answer.available && "this forum doesn't send letters right now.", answer.available && "change it: email set <email>",
].filter(Boolean);
const facts = (_cli, { missing, held }) => [list(missing).length ? `the forum still wants to know: ${missing.map(clean).join(", ")}. tell it: facts tell` : "the forum knows what it needs to know.", held && "your account is on hold until that's sorted out."].filter(Boolean);
const keys = (cli, { keys: all, max }) => [...orEmpty(list(all).map(({ id, name, prefix, scopes, createdAt, lastUsedAt }) => joined(`#${Number(id)} ${cli.bold(clean(name))}`, `${clean(prefix)}…`, list(scopes).map(clean).join(", "), `made ${ago(cli, createdAt)}`, lastUsedAt ? `used ${ago(cli, lastUsedAt)}` : "never used")), "no keys yet. make one: keys new <name> --scope whoami"), cli.dim(`${list(all).length} of ${Number(max)}`)];

export const NUMBER_PAGES = {
  "GET /api/leaderboard": board,
  "GET /api/user-directory": everybody,
  "GET /api/presence": online,
  "GET /api/user-summary/{name}": summary,
  "GET /api/me/rewind": rewind,
  "GET /api/me/notification-prefs": kinds,
  "GET /api/me/email": email,
  "GET /api/me/facts": facts,
  "GET /api/api-keys": keys,
  "GET /api/me/auto-translate": switched("translating posts for you"),
  "PUT /api/me/auto-translate": switched("translating posts for you"),
};
