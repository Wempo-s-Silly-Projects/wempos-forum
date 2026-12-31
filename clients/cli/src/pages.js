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

// Answers that look like the website's page, not like a list of facts: a
// profile, who you are, a board's top, what waits on the desk. Everything else
// is drawn by show.js. With --json you always get the answer as it came.
import { aboutBoard, BOARDS } from "./boards.js";
import { recall, remember } from "./keep.js";
import { DESK_PAGES, NUMBER_PAGES } from "./desk.js";
import { Oops } from "./oops.js";
import { cleanText, highlight } from "./text.js";
import { inYourLanguage, languageName } from "./translate.js";

const MOST_RECENT = 5;
const EXCERPT_CHARS = 120;
const MOST_THREADS = 300;
const SOLVED = "discourse-solved";
const SUGGESTIONS = "suggestions";
const FEDIVERSE = "fediverse";

/** Null instead of trouble: for what's nice to have. */
const orNull = (work) => work.catch((error) => { if (error instanceof Oops) return null; throw error; });
const isOn = async (cli, id) => Boolean((await cli.siteFacts()).modules?.includes(id));

const oneLine = (text) => {
  const line = cleanText(text ?? "").replace(/\s+/g, " ").trim();
  return line.length > EXCERPT_CHARS ? `${line.slice(0, EXCERPT_CHARS)}…` : line;
};
/** What somebody wrote, with its looks and its spoilers covered, moved in a bit. */
const written = (cli, body) => cli.lines({ id: 0, body: String(body ?? "") }).slice(1);
const excerpt = (cli, body) => oneLine(cli.plain(body ?? ""));
const day = (when, words) => new Intl.DateTimeFormat(words.code, { dateStyle: "long" }).format(new Date(when));
const isDate = (when) => !Number.isNaN(new Date(when ?? NaN).getTime());

// --- a profile

// Posts and replies together.
const BADGES = [[0, "New", "new forumer"], [20, "Standard", "standard forumer"], [100, "Big", "big forumer"], [1000, "Mega", "mega forumer"], [10_000, "Famous", "famous forumer"]];
const badgeAt = (total) => BADGES.findLast(([from]) => total >= from);
export const badgeFor = (total) => `profile.badge${badgeAt(total)[1]}`;

const site = (key, name, pattern, before, after = "") => Object.freeze({
  key, name, url: (handle) => (before && pattern.test(handle) ? before + encodeURIComponent(handle) + after : null),
});
/** Where else somebody can be found, like in public/js/members/socials.js. */
export const SOCIALS = Object.freeze([
  site("youtube", "YouTube", /^[A-Za-z0-9._-]{1,60}$/, "https://www.youtube.com/@"),
  site("x", "X", /^[A-Za-z0-9_]{1,15}$/, "https://x.com/"),
  site("reddit", "Reddit", /^[A-Za-z0-9_-]{3,20}$/, "https://www.reddit.com/user/"),
  site("github", "GitHub", /^[A-Za-z0-9-]{1,39}$/, "https://github.com/"),
  site("discord", "Discord", /^[A-Za-z0-9._#-]{2,64}$/),
  site("gitlab", "GitLab", /^[A-Za-z0-9_.]{1,30}$/, "https://gitlab.com/"),
  site("instagram", "Instagram", /^[A-Za-z0-9_.]{1,30}$/, "https://www.instagram.com/"),
  site("tiktok", "TikTok", /^[A-Za-z0-9_.]{1,24}$/, "https://www.tiktok.com/@"),
  site("twitch", "Twitch", /^[A-Za-z0-9_]{1,25}$/, "https://www.twitch.tv/"),
  site("facebook", "Facebook", /^[A-Za-z0-9.]{5,50}$/, "https://www.facebook.com/"),
  site("tumblr", "Tumblr", /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,30}[A-Za-z0-9])?$/, "https://", ".tumblr.com"),
  site("substack", "Substack", /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "https://", ".substack.com"),
  site("soundcloud", "SoundCloud", /^[a-z0-9_-]{3,25}$/, "https://soundcloud.com/"),
  site("spotify", "Spotify", /^[A-Za-z0-9]{22}$/, "https://open.spotify.com/artist/"),
  site("linktree", "Linktree", /^(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}$/, "https://linktr.ee/"),
  site("beacons", "Beacons", /^(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}$/, "https://beacons.ai/"),
  site("cameo", "Cameo", /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,40}$/, "https://www.cameo.com/"),
  site("shopify", "Shopify", /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/, "https://", ".myshopify.com"),
  site("kickstarter", "Kickstarter", /^[A-Za-z0-9_-]{1,40}$/, "https://www.kickstarter.com/profile/"),
  site("indiegogo", "Indiegogo", /^[a-z0-9-]{1,80}$/, "https://www.indiegogo.com/projects/"),
  site("patreon", "Patreon", /^[A-Za-z0-9_-]{1,64}$/, "https://www.patreon.com/"),
  site("kofi", "Ko-fi", /^[A-Za-z0-9_]{1,40}$/, "https://ko-fi.com/"),
  site("buymeacoffee", "Buy Me a Coffee", /^[A-Za-z0-9_]{1,50}$/, "https://buymeacoffee.com/"),
  site("paypal", "PayPal", /^[A-Za-z0-9]{1,20}$/, "https://www.paypal.me/"),
  site("cashapp", "Cash App", /^[A-Za-z][A-Za-z0-9_-]{0,19}$/, "https://cash.app/$"),
  site("venmo", "Venmo", /^[A-Za-z0-9_-]{5,30}$/, "https://venmo.com/u/"),
  site("polytoria", "Polytoria", /^[A-Za-z0-9_]{1,24}$/, "https://polytoria.com/u/"),
]);

function socials({ socials: given, polytoriaUsername }) {
  const handles = { ...given, polytoria: given?.polytoria || polytoriaUsername };
  return SOCIALS.filter(({ key }) => handles[key] && typeof handles[key] === "string").map(({ key, name, url }) => {
    const address = url(handles[key]);
    return `${name}: ${cleanText(handles[key])}${address ? `  ${address}` : ""}`;
  });
}

function nextBadge(total, words) {
  const next = BADGES.find(([from]) => from > total);
  if (!next) return words.say("profile.topBadge", "you have the top badge! :3");
  return words.say("profile.nextBadge", "next badge: {badge} ({done} of {goal})", { badge: words.say(`profile.badge${next[1]}`, next[2]), done: total, goal: next[0] });
}

const ROLES = { owner: "owner", admin: "admin" };

async function profile(cli, who) {
  const { words } = cli;
  if (who.unavailable) return [words.say("profile.unavailableBody", "this profile isn't available to you.")];
  if (who.hidden) return [cli.bold(cleanText(who.username ?? "")), words.say("profile.hiddenBody", "this member keeps their profile private.")];
  const isMine = Number(who.id) === Number(cli.forum.me);
  const [posts, replies] = [Number(who.postsCount) || 0, Number(who.repliesCount) || 0];
  const total = posts + replies;
  const threads = cli.has("GET", "/api/users/{member}/threads") ? (await orNull(cli.get(`/api/users/${Number(who.id)}/threads`)))?.threads ?? [] : [];
  const name = `${who.role === "owner" ? "👑 " : ""}${cleanText(who.username)}${who.pronouns ? ` (${cleanText(who.pronouns)})` : ""}`;
  const chips = [ROLES[who.role], who.earlyV2 === true && "early v2", who.flair && cleanText(who.flair), words.say(badgeFor(total), badgeAt(total)[2])].filter(Boolean);
  const { banned, banExpiresAt, status } = who;
  const links = socials(who);
  const line = ({ id, body, createdAt }) => `  #${Number(id)} ${excerpt(cli, body) || words.say("profile.threadUntitled", "untitled post")}${isDate(createdAt) ? ` · ${day(createdAt, words)}` : ""}`;
  return [
    who.bannerText ? `~ ${cleanText(who.bannerText)} ~` : null,
    `${cli.bold(name)} · ${chips.join(" · ")}`,
    (status?.text || status?.emoji) && [status.emoji, status.text].filter(Boolean).map(cleanText).join(" "),
    banned && `${banExpiresAt ? `this user is banned until ${day(banExpiresAt * 1000, words)}.` : words.say("profile.banned", "this user is banned.")}${who.banReason ? ` ${words.say("profile.banReason", "reason: {reason}", { reason: cleanText(who.banReason) })}` : ""}`,
    [words.many("counts.posts", posts, posts === 1 ? "1 post" : `${posts} posts`), words.many("counts.replies", replies, replies === 1 ? "1 reply" : `${replies} replies`)].join(" · "),
    isDate(who.joinedAt) && words.say("profile.joined", "member since {date}", { date: day(who.joinedAt, words) }),
    isMine && nextBadge(total, words),
    "",
    ...(who.bio ? written(cli, who.bio) : [`  ${words.say("profile.noBio", "this member hasn't written a bio yet.")}`]),
    ...(links.length ? ["", ...links] : []),
    ...(who.pinnedThread ? ["", cli.bold(words.say("profile.pinnedTitle", "pinned")), line(who.pinnedThread)] : []),
    ...(threads.length ? ["", cli.bold(words.say("profile.threadsTitle", "recent posts")), ...threads.slice(0, MOST_RECENT).map(line)] : []),
    "",
    `more: ${["summary", "about", "posts"].map((what) => `member ${what} ${cleanText(who.username)}`).join(" · ")} · wall ${cleanText(who.username)}`,
    isMine && "yours: me edit · me invite · me export",
    !isMine && ["owner", "admin"].includes((await cli.session())?.user?.role) && `staff: ${["desk member", "desk ban", "desk silence", "desk case new"].map((what) => `${what} ${cleanText(who.username)}`).join(" · ")}`,
  ].filter((part) => typeof part === "string");
}

// --- you

const CALLED = { owner: "the owner", admin: "an admin", member: "a member" };

function you(cli, { user, unreadNotifications }) {
  const unread = Number(unreadNotifications) || 0;
  if (!user) return ["you're not signed in here.", "have an account? signin", "make one: signup"];
  const missing = user.facts?.missing ?? [];
  return [
    `${cli.bold(cleanText(user.username))}, ${CALLED[user.role] ?? cleanText(user.role ?? "a member")}`,
    unread ? `${unread} new ${unread === 1 ? "notification" : "notifications"}: notifications` : "nothing new: notifications",
    user.totpEnabled !== undefined && `two-step sign-in is ${user.totpEnabled ? "on" : "off (switch it on: 2fa on)"}`,
    user.avatarStatus === "pending" && cli.words.say("profile.avatarAwaitingReview", "avatar awaiting review"),
    user.accountsV2?.version === 1 && user.accountsV2.deadline && `yours is an old account. move it before ${day(user.accountsV2.deadline * 1000, cli.words)}: upgrade`,
    missing.length > 0 && "the forum still wants to know something about you: facts tell",
    user.scopes && `you're here with an API key. it can: ${user.scopes.map(cleanText).join(", ")}`,
    `your profile: member ${cleanText(user.username)}`,
  ].filter(Boolean);
}

function security(cli, { totpEnabled, backupCodesLeft, otherSessions }) {
  const others = Number(otherSessions) || 0;
  return [
    totpEnabled ? `two-step sign-in is on, with ${Number(backupCodesLeft) || 0} backup codes left (new ones: 2fa codes)` : "two-step sign-in is off. switch it on: 2fa on",
    others ? `${cli.words.say("account.sessionsCount", "other devices or browsers signed in: {count}", { count: others })}. sign them out: signout others`
      : cli.words.say("account.sessionsNone", "no other devices or browsers are signed in."),
    "more: password · email · passkeys · keys",
  ];
}

const STEPS = { bio: "write a short bio", avatar: "add a profile picture", post: "start a post", reply: "reply to someone", bookmark: "bookmark something" };

function gettingStarted({ words }, { steps, done, total }) {
  return [
    words.say("tutorial.progress", "{count} of {total} done", { count: done, total }),
    ...steps.map((step) => `  ${step.done ? "☑" : "☐"} ${words.say(`tutorial.step.${cleanText(step.id)}`, STEPS[step.id] ?? cleanText(step.id))}`),
    ...(done >= total ? [words.say("tutorial.allDone", "that's everything. you're all set!")] : []),
  ];
}

// --- posts

// --- the owner's switches

const shownValue = (value) => (typeof value === "boolean" ? (value ? "on" : "off") : cleanText(String(value)) || "(empty)");

/** The settings or modules that `isWanted`, under their category, with the website's words for them. */
async function settingLines(cli, { settings, modules, categories = [] }, isWanted, isFull = true) {
  // These texts are only for this, so they aren't kept.
  const texts = await orNull(cli.forum.texts(cli.words.code)) ?? {};
  const said = (key, otherwise = "") => cleanText(texts[key] ?? otherwise);
  const all = (settings ?? modules ?? []).map((row) => ({ ...row, key: row.key ?? row.id, value: row.kind || !modules ? row.value : row.enabled, locked: row.locked ?? row.readOnly, about: said(row.descriptionKey), label: said(row.labelKey) }));
  const rows = all.filter(isWanted);
  if (!rows.length) return [said("siteSettings.empty", "nothing matches that.")];
  const width = Math.max(...rows.map(({ key }) => key.length));
  const lineOf = (row) => [
    `${shownValue(row.value).padEnd(4)} ${cleanText(row.key).padEnd(width)}  ${row.label}${row.changed ? " (changed)" : ""}${row.locked ? " (set on the server)" : ""}`,
    ...(isFull ? [row.about, row.changed && `normally: ${shownValue(row.default)}`, row.choices?.length && `one of: ${row.choices.map(cleanText).join(", ")}`, row.deps?.length && `needs: ${row.deps.map(cleanText).join(", ")}`].filter(Boolean).map((line) => `     ${line}`) : []),
  ];
  if (!categories.length || rows.length === 1) return rows.flatMap(lineOf);
  return categories.flatMap(({ id, labelKey }) => {
    const here = rows.filter(({ category }) => category === id);
    return here.length ? ["", cli.bold(said(labelKey, id)), ...here.flatMap(lineOf).map((line) => `  ${line}`)] : [];
  }).slice(1);
}

/** Every switch, or those with all of these words in them. */
export async function switches(cli, what, { find = "", changed }) {
  const answer = await cli.get(`/api/admin/${what}`);
  if (cli.options.json) return cli.show(answer);
  const wanted = find.toLowerCase().split(/\s+/).filter(Boolean);
  const isWanted = (row) => (!changed || row.changed) && wanted.every((word) => `${row.label} ${row.about} ${row.key} ${row.category ?? ""}`.toLowerCase().includes(word));
  return cli.say((await settingLines(cli, answer, isWanted, Boolean(find || changed))).join("\n"));
}

/** After it's up: where it is, or that an admin looks at it first. */
async function created(cli, { id }) {
  const post = await orNull(cli.get(`/api/posts/${Number(id)}`));
  const isWaiting = post?.visibility && post.visibility !== "public";
  return [isWaiting ? `an admin looks at it first. it's post ${Number(id)}, and only you can see it for now.` : `it's up: ${cli.site}/posts/${Number(id)}`];
}

const textPage = (body, about) => (cli, answer) => (body(answer) ? [...written(cli, body(answer)).map((line) => line.slice(2)), ...about(answer, cli)] : ["nothing's written here yet."]);
const updated = (when, words) => (isDate(when) ? ["", `last changed ${day(when, words)}`] : []);

const upgraded = ({ words }, { version, deadline }) => [version === 1 ? `yours is an old account. move it${isDate(deadline * 1000) ? ` before ${day(deadline * 1000, words)}` : ""}: upgrade` : "yours is up to date."];

/** A new invite code, and the link that has it filled in. */
const invited = (cli, { code, uses, expiresAt }) => [
  `your code: ${cleanText(code)}`, `or as a link: ${cli.site}/signin?invite=${encodeURIComponent(code)}`,
  `it works for ${Number(uses)} ${Number(uses) === 1 ? "person" : "people"}${isDate(expiresAt * 1000) ? `, until ${day(expiresAt * 1000, cli.words)}` : ""}. this is the only time you see it.`,
];

const offered = ({ words }, { offer }) => [offer
  ? `${cleanText(offer.from.username)} wants to hand this forum to ${cleanText(offer.to.username)}, until ${day(offer.expiresAt, words)}. take it: owner accept, or call it off: owner cancel`
  : "nobody's handing the forum over right now."];

/** What an answer looks like when it has a page of its own: lines, by "METHOD path". */
const PAGES = {
  ...DESK_PAGES,
  ...NUMBER_PAGES,
  "GET /api/users/{name}": (cli, who) => profile(cli, who),
  "GET /api/session": you,
  "GET /api/me/security": security,
  "GET /api/me/tutorial": (cli, answer) => (Array.isArray(answer.steps) ? gettingStarted(cli, answer) : null),
  "POST /api/posts": (cli, answer) => (answer?.id && !answer.body ? created(cli, answer) : null),
  "GET /api/me/accounts-v2": upgraded,
  "POST /api/admin/invite-codes": invited,
  "GET /api/ownership": offered,
  "GET /api/admin/import/status": (_cli, { job }) => (job ? null : ["nothing's being brought in right now."]),
  "GET /api/posts/{post}/translation": (cli, { translation }) => (translation ? [...written(cli, translation.body).map((line) => line.slice(2)), "", `translated by AI from ${languageName(translation.from, cli.words)}`] : ["there's no translation of that."]),
  "PUT /api/admin/settings": (cli, answer, { key }) => settingLines(cli, answer, ({ key: one }) => one === key),
  "PUT /api/admin/modules": (cli, answer, { id }) => settingLines(cli, answer, ({ key }) => key === id),
  "GET /api/banner": (_cli, answer) => (answer.banner ? null : ["nothing's on top right now."]),
  "GET /api/welcome": (cli, { banner }) => [banner ? welcomeText(cli, banner) : "no welcome banner for you."],
  "GET /api/rules": textPage(({ rules }) => rules, ({ updatedAt }, { words }) => updated(updatedAt, words)),
  "GET /api/legal/terms": textPage(({ body }) => body, ({ updated: when }, { words }) => updated(when, words)),
  "GET /api/legal/privacy": textPage(({ body }) => body, ({ updated: when }, { words }) => updated(when, words)),
  "GET /api/legal/copyright": textPage(({ body }) => body, ({ updated: when }, { words }) => updated(when, words)),
  "GET /api/published-pages/{page}": textPage(({ page }) => page?.body, ({ page }) => ["", `by ${cleanText(page.author?.username ?? "somebody")}. talk about it: post ${Number(page.postId)}`]),
};

/** The lines of an answer with a page of its own, or null. */
export const pageOf = async (cli, command, answer, values = {}) => (answer && typeof answer === "object" ? await PAGES[`${command.method} ${command.path}`]?.(cli, answer, values) : null) ?? null;

/** Lines that go above a list: what the board is for, and its gallery. */
export async function aboveList(cli, command, { board, before }) {
  if (command.path !== "/api/posts" || !Object.hasOwn(BOARDS, board ?? "") || before) return [];
  const [label, blurb] = aboutBoard(board, cli.words).map(cleanText);
  const gallery = board === "showcase" && cli.has("GET", "/api/traditions/showcase") ? await orNull(cli.get("/api/traditions/showcase")) : null;
  const outside = cli.has("GET", "/api/fediverse/boards/{board}") && await isOn(cli, FEDIVERSE) ? await orNull(cli.get(`/api/fediverse/boards/${board}`)) : null;
  return [cli.bold(label), `  ${blurb}`, ...(Array.isArray(gallery?.items) && gallery.items.length ? [`  ${gallery.items.length} in the gallery: showcase`] : []),
    ...(outside?.items?.length ? [`  ${outside.items.length} from other servers: outside board ${board}`] : []), ""];
}

/** The posts of a list, with their place among the ideas and whether they have an answer. */
async function listed(cli, posts, values) {
  const isRanked = values.board === SUGGESTIONS && !values.new && !values.before;
  const ids = posts.map(({ id }) => id).filter(Number.isSafeInteger);
  const isAsked = ids.length > 0 && cli.has("GET", "/api/solved") && await isOn(cli, SOLVED);
  const { solved = [] } = (isAsked && await orNull(cli.get(`/api/solved?posts=${ids.join(",")}`))) || {};
  return (await inYourLanguage(cli, posts)).map((post, index) => ({ ...post, ...(isRanked && { rank: index + 1 }), ...(solved.includes(post.id) && { solved: true }) }));
}

/** An open post with its tags and its answer, and a mark at what's new since you last had it open here. */
async function opened(cli, post) {
  const at = `/api/posts/${Number(post.id)}`;
  const [tags, solved, outside] = post.parent ? [] : await Promise.all([
    cli.has("GET", "/api/posts/{post}/tags") ? orNull(cli.get(`${at}/tags`)) : null,
    cli.has("GET", "/api/solved") && await isOn(cli, SOLVED) ? orNull(cli.get(`/api/solved?post=${Number(post.id)}`)) : null,
    cli.has("GET", "/api/posts/{post}/fediverse-replies") && await isOn(cli, FEDIVERSE) ? orNull(cli.get(`${at}/fediverse-replies`)) : null,
  ]);
  const who = cli.forum.me ?? "guest";
  const { seen = {} } = recall(cli.site, who);
  const last = seen[post.id]?.id;
  const replies = Array.isArray(post.replies) ? post.replies : [];
  const newest = Math.max(last ?? 0, ...replies.map(({ id }) => id));
  const kept = Object.entries({ ...seen, [post.id]: { id: newest, at: Date.now() } }).sort(([, a], [, b]) => b.at - a.at).slice(0, MOST_THREADS);
  remember({ seen: Object.fromEntries(kept) }, cli.site, who);
  const firstNew = last === undefined ? undefined : replies.find(({ id }) => id > last)?.id;
  const [own, ...others] = await inYourLanguage(cli, [post, ...replies]);
  return {
    ...own, ...(tags?.tags?.length && { tags: tags.tags }), ...(solved?.solved && { solved: true }), ...(Array.isArray(outside?.items) && { outside }),
    replies: others.map((reply) => ({ ...reply, ...(reply.id === solved?.answerId && { isAnswer: true }), ...(reply.id === firstNew && { isFirstNew: true }) })),
  };
}

/** An answer with what the website asks for on the side. */
export async function fuller(cli, command, values, answer) {
  if (command.method !== "GET" || !answer) return answer;
  if (command.path === "/api/posts/{post}" && answer.id) return opened(cli, answer);
  if (Array.isArray(answer.posts) && answer.posts.length) return { ...answer, posts: await listed(cli, answer.posts, values) };
  return answer;
}

/** Marks what was searched for. */
export const markFound = (command, { q }, lines) => (/^\/api\/search/.test(command.path) && q ? lines.map((line) => highlight(line, command.path.endsWith("/full") ? q.split(/\s+/) : [q])) : lines);

// --- banners

const guestOr = (cli) => cli.forum.me ?? "guest";

export function welcomeText({ words }, { text, name }) {
  if (text?.trim()) return cleanText(text.trim());
  return cleanText(name ? words.say("welcome.bannerMember", "welcome in, {name}! glad you're here. say hi whenever you're ready :3", { name })
    : words.say("welcome.bannerGuest", "hey, welcome! have a look around, and sign up whenever you feel like joining in :3"));
}

/** Which banners you put away: { banner: a post's id, welcome: its text }. A new one shows again. */
export const hiddenBanners = (cli) => recall(cli.site, guestOr(cli)).hidden ?? {};

export async function hideBanner(cli, what) {
  const { banner } = await cli.get(`/api/${what}`);
  if (!banner) return cli.say("there's none to put away.");
  remember({ hidden: { ...hiddenBanners(cli), [what]: what === "banner" ? banner.postId : welcomeText(cli, banner) } }, cli.site, guestOr(cli));
  return cli.say("put away, until there's a new one.");
}

// --- the desk

const QUEUES = [
  ["reports", "reports", "reported posts", "desk reports"], ["profile-reports", "profileReports", "reported profiles", "desk reports profiles"],
  ["appeals", "appeals", "appeals", "desk appeals"], ["attachments", "attachments", "pictures", "desk pictures"], ["avatars", "avatars", "profile pictures", "desk avatars"],
  ["gifs", "gifs", "GIFs", "desk gifs"], ["emoji", "emoji", "emoji", "desk emoji"], ["css", "cssSubmissions", "profile CSS", "desk css"], ["hidden", "hidden", "hidden posts", "desk hidden"],
];
const isWaiting = ({ status }) => status === undefined || status === "pending";

/** How much is waiting where. */
export async function desk(cli) {
  const here = QUEUES.filter(([path]) => cli.has("GET", `/api/admin/${path}`));
  const answers = await Promise.all(here.map(([path]) => cli.get(`/api/admin/${path}`)));
  const counts = answers.map((answer, index) => (answer?.[here[index][1]] ?? []).filter(isWaiting).length);
  const width = Math.max(...here.map(([, , label]) => label.length));
  cli.say([
    counts.some(Boolean) ? "what's waiting:" : "nothing's waiting. nice.",
    ...here.map(([, , label, command], index) => `${String(counts[index]).padStart(4)}  ${label.padEnd(width)}  ${command}`),
    "", "everything else on the desk: help desk",
  ].join("\n"));
}

export const boards = (cli) => cli.say(Object.keys(BOARDS).map((slug) => {
  const [label, blurb] = aboutBoard(slug, cli.words).map(cleanText);
  return `${cli.bold(slug.padEnd(18))} ${label}\n                   ${blurb}`;
}).join("\n"));
