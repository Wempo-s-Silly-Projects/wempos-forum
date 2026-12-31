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

// The commands around the forum itself: the front page, today's card, finding
// names and emoji, your last searches, your language, and reading without a line.
import { DARKEST, emojiGroups, emojiLines, findEmoji, remembered } from "./emoji.js";
import { recall, remember } from "./keep.js";
import { LOCALES } from "./locales.js";
import { TIPS, TOUR, cardLines, cardsOn, helloLines, nextCard, turnCards } from "./newcomer.js";
import { changeOffline, forgetOffline, readOffline } from "./offline.js";
import { Oops } from "./oops.js";
import { hiddenBanners, welcomeText } from "./pages.js";
import { relativeTime } from "./show.js";
import { cleanText } from "./text.js";
import { MEMBER_ONLY_ITEMS, TOP_MENU_MODULE, homepageView, topMenuItems } from "./top-menu.js";
import { matchLocale } from "./words.js";
import { bestNames } from "./writing.js";

const BETA = "https://beta.wempos-forum.com";
const SITE_NAME = "Wempo's Forum";
const MOST_SEARCHES = 8;
const MOST_SEARCH_CHARS = 100;
const REGISTRY = "https://registry.npmjs.org";
const PROGRAM = "wempos-forum-cli";
const WAIT_MS = 10_000;

/** Null instead of trouble: for what's nice to have. */
const orNull = (work) => work.catch((error) => { if (error instanceof Oops) return null; throw error; });

// --- searches

export const searches = (cli) => (cli.forum.me ? recall(cli.site, cli.forum.me).searches ?? [] : []);

/** Keeps the last few of a member, on this computer only. */
export function rememberSearch(cli, typed) {
  const query = String(typed ?? "").trim();
  if (!cli.forum.me || !query || query.length > MOST_SEARCH_CHARS) return;
  const older = searches(cli).filter((one) => one.toLowerCase() !== query.toLowerCase());
  remember({ searches: [query, ...older].slice(0, MOST_SEARCHES) }, cli.site, cli.forum.me);
}

export function searchesCommand(cli, what) {
  if (what === "clear") {
    if (cli.forum.me) remember({ searches: [] }, cli.site, cli.forum.me);
    return cli.say("forgot them.");
  }
  const last = searches(cli);
  return cli.say(last.length ? last.map(cleanText).join("\n") : "you haven't searched for anything here yet.");
}

// --- the front page

/** The lists on the front page, and which one it opens on: the owner's pick, or the usual ones. */
export async function homeViews(cli) {
  const { modules, settings } = await cli.siteFacts();
  if (!modules?.includes(TOP_MENU_MODULE)) return { items: ["latest", "new", "bookmarks", "posted"].filter((item) => cli.forum.me || !MEMBER_ONLY_ITEMS.includes(item)), home: "latest" };
  return { items: topMenuItems(settings.top_menu ?? "latest|new", Boolean(cli.forum.me)), home: homepageView(settings.top_menu, settings.default_homepage) };
}

/** Today's card of who's signed in: { id, lines, away }, or null. */
export async function todaysCard(cli, user) {
  if (!user) return null;
  const { cards: away = {} } = recall(cli.site, user.id);
  const { modules } = await cli.siteFacts();
  const id = nextCard(user, away, Date.now(), !modules || modules.includes("polls"));
  return id ? { id, away, lines: cardLines(id, user, cli.words).map(cleanText) } : null;
}

export async function home(cli) {
  const { user, unreadNotifications: unread = 0 } = await orNull(cli.forum.session()) ?? {};
  const read = (path) => (cli.has("GET", path) ? orNull(cli.get(path)) : null);
  const [branding, banner, welcome, showcase] = await Promise.all(["/api/branding", "/api/banner", "/api/welcome", "/api/traditions/showcase"].map(read));
  const [title, ...hello] = helloLines(cli.words, branding?.name || SITE_NAME);
  const box = (lines) => cli.say(`${[cli.bold(cleanText(lines[0])), ...lines.slice(1).map((line) => `  ${cleanText(line)}`)].join("\n")}\n`);
  box([branding?.tagline ? `${branding.name}: ${branding.tagline}` : title, ...hello]);
  const { settings } = await cli.siteFacts();
  if (cli.site === BETA) box([cli.words.say("app.betaBanner", "This is a beta build! There is no guarantee anything will work")]);
  if (settings.global_notice?.trim()) box([settings.global_notice.trim()]);
  const hidden = hiddenBanners(cli);
  if (welcome?.banner && hidden.welcome !== welcomeText(cli, welcome.banner)) box([welcomeText(cli, welcome.banner), "(put it away: welcome hide)"]);
  if (banner?.banner && hidden.banner !== banner.banner.postId) box([`on top, by ${banner.banner.author} (post ${banner.banner.postId})`, banner.banner.excerpt, "(put it away: banner hide)"]);
  if (!user) box(["come join the conversation!", "have an account? signin", "make one: signup"]);
  if (unread) box([`${unread} new ${unread === 1 ? "notification" : "notifications"}: notifications`]);
  const card = await todaysCard(cli, user);
  if (card) box([...card.lines, "(put it away: tips hide)"]);
  if (showcase?.items?.length) box([`${showcase.items.length} from show & tell: showcase`]);
  await cli.run(["feed"]);
}

export async function tips(cli, what) {
  const { user } = await cli.forum.session();
  if (!user) throw new Oops("sign in first: signin");
  const { cards: away = {} } = recall(cli.site, user.id);
  const keep = (cards) => remember({ cards }, cli.site, user.id);
  if (what === "on" || what === "off") {
    keep(turnCards(away, what === "on"));
    return cli.say(what === "on" ? "welcome tips are on." : "welcome tips are off.");
  }
  const card = await todaysCard(cli, user);
  if (what === "hide") {
    if (card) keep({ ...away, [card.id]: Date.now() });
    return cli.say(cleanText(cli.words.say("newcomer.allSet", "all set. have fun out there!")));
  }
  if (!card) return cli.say(cardsOn(away) ? "no card today." : "welcome tips are off. back on: tips on");
  return cli.say([cli.bold(card.lines[0]), ...card.lines.slice(1), "", card.id === TIPS ? "put it away: tips hide" : "put it away: tips hide. none of these any more: tips off"].join("\n"));
}

export const tour = (cli) => cli.say(TOUR.map((stop, index) => `${index + 1}/${TOUR.length} ${stop}`).join("\n"));

// --- names and emoji

export async function mention(cli, typed) {
  const wanted = typed.replace(/^@/, "");
  const { users } = await cli.get(`/api/search?q=${encodeURIComponent(wanted)}`);
  const names = bestNames(users ?? [], wanted);
  if (!names.length) throw new Oops(`nobody here is called anything like "${wanted}".`);
  cli.say(names.map((name) => `@${cleanText(name)}`).join("\n"));
}

export async function emoji(cli, what, typed) {
  const { tone = 0, recent = [] } = recall();
  if (what === "tone") {
    const picked = Number(typed);
    if (!/^\d$/.test(typed) || picked > DARKEST) throw new Oops(`the skin tone is 0 (none) to ${DARKEST} (darkest).`);
    remember({ tone: picked });
    return cli.say(emojiLines([{ slug: "that's yours now", char: "✋", tones: true }], picked)[0]);
  }
  const theirs = cli.has("GET", "/api/emoji") ? await orNull(cli.get("/api/emoji")) : null;
  const groups = emojiGroups(theirs?.emoji ?? []);
  const all = Object.values(groups).flat();
  if (what === "groups") {
    if (!typed) return cli.say(Object.entries(groups).map(([name, list]) => `${name} (${list.length})`).join("\n"));
    if (!Object.hasOwn(groups, typed)) throw new Oops(`the groups are: ${Object.keys(groups).join(", ")}.`);
    return cli.say(emojiLines(groups[typed], tone).join("\n"));
  }
  if (!typed) {
    const last = recent.map((slug) => all.find((one) => one.slug === slug)).filter(Boolean);
    return cli.say(last.length ? emojiLines(last, tone).join("\n") : "which one? like: emoji find red heart");
  }
  const found = findEmoji(all, typed);
  if (!found.length) throw new Oops(`no emoji is called "${typed}".`);
  // Only a clear pick is one you'll want again.
  const pick = found.length === 1 ? found[0] : found.find(({ slug }) => slug === typed.trim().toLowerCase().replaceAll(" ", "_"));
  if (pick) remember({ recent: remembered(pick.slug, recent) });
  return cli.say(emojiLines(found, tone).join("\n"));
}

// --- your language

export async function language(cli, typed) {
  if (!typed) return cli.say(`${LOCALES.map(({ code, name }) => `${code === cli.words.code ? "*" : " "} ${code}  ${name}`).join("\n")}\n\npick one with: language es (or "auto" for your computer's)`);
  const code = typed === "auto" ? undefined : matchLocale(typed);
  if (code === null) throw new Oops(`the forum isn't in "${typed}". see them all with: language`);
  remember({ language: code });
  await cli.loadWords();
  return cli.say(`${LOCALES.find((one) => one.code === cli.words.code).name}. posts, times and what goes wrong are in it; the commands stay in English.`);
}

// --- without a line

export async function offline(cli, what, typed) {
  const { me } = cli.forum;
  if (!me) throw new Oops("sign in first: only a member's posts are kept.");
  const { posts, waiting } = readOffline(cli.site, me);
  if (what === "clear") {
    forgetOffline(cli.site);
    return cli.say("gone.");
  }
  if (what === "drop") {
    if (!waiting[typed - 1]) throw new Oops("there's no waiting reply with that number. see them with: offline");
    changeOffline(cli.site, me, (all) => ({ ...all, waiting: all.waiting.filter((_, index) => index !== typed - 1) }));
    return cli.say("thrown away.");
  }
  if (what === "send") {
    if (!waiting.length) return cli.say("nothing waits.");
    changeOffline(cli.site, me, (all) => ({ ...all, waiting: all.waiting.map((one) => ({ ...one, trouble: undefined })) }));
    return cli.catchUp();
  }
  const short = (text) => cleanText(text).replace(/\s+/g, " ").trim().slice(0, 80);
  if (waiting.length) {
    cli.say(`replies that wait:\n${waiting.map(({ path, json, trouble }, index) => `  ${index + 1}. to #${/\d+/.exec(path)}: ${short(json.body)}${trouble ? `\n     it didn't go up: ${cleanText(trouble)}` : ""}`).join("\n")}\n`);
  }
  if (!posts.length) return cli.say("no posts are kept here yet. the ones you open are, for two weeks.");
  const now = Math.floor(Date.now() / 1000);
  return cli.say(`you can read these without a line, with: post <number>\n${posts.map(({ savedAt, post }) => `  #${post.id} ${cleanText(post.author?.username ?? "")} · kept ${relativeTime(savedAt / 1000, now)}: ${short(cli.lines({ id: 0, body: post.body ?? "" }).slice(1).join(" "))}`).join("\n")}`);
}

// --- newer versions of this program

const isNewer = (theirs, mine) => {
  const [a, b] = [theirs, mine].map((version) => version.split("-")[0].split(".").map(Number));
  const at = a.findIndex((part, index) => part !== b[index]);
  return at >= 0 && a[at] > b[at];
};

/** Asks npm, and only when you ask. */
export async function update(cli, mine) {
  let reply;
  try {
    reply = await fetch(`${process.env.WEMPOS_FORUM_REGISTRY || REGISTRY}/${PROGRAM}/latest`, { signal: AbortSignal.timeout(WAIT_MS), headers: { "User-Agent": PROGRAM } });
  } catch {
    throw new Oops("couldn't reach npm to ask. try again later.");
  }
  if (reply.status === 404) return cli.say(`this is ${mine}. it isn't on npm yet, so there's nothing newer to get.`);
  const latest = reply.ok ? (await reply.json().catch(() => null))?.version : null;
  if (typeof latest !== "string" || !/^\d+\.\d+\.\d+[\w.-]*$/.test(latest)) throw new Oops("npm gave an answer i can't read. try again later.");
  return cli.say(isNewer(latest, mine) ? `there's a new version: ${latest} (this is ${mine}). get it with: pnpm add -g ${PROGRAM}` : `this is ${mine}, the newest one.`);
}
