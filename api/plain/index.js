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

// The plain version of the forum: pages under /plain that work without any
// script, in Lynx, w3m, a browser with scripts off, or when the scripts never
// arrive. Everything on them comes from this Worker's own API, asked for this
// visitor through the front door, and every form goes back in the same way
// (sends.js). So there's no second set of rules here, only pages.
//
//   GET  /plain/...   a page (pages.js)
//   POST /plain/...   a form; what went well answers 303, so reloading the
//                     next page never sends anything again
import { directionOf, t } from "../../public/js/core/i18n.js";
import { el, heading } from "../../public/js/core/dom.js";
import { errorMessage } from "../../public/js/core/api.js";
import { brand, pageModuleOn } from "../../public/js/core/site.js";
import { pageModule } from "../../public/js/shared/routes.js";
import { countPlainForm } from "../analytics.js";
import { isSignedIn } from "../core/agent-auth.js";
import { SESSION_COOKIE, shareSessionLookup } from "../core/auth.js";
import { cookieValue } from "../core/cookies.js";
import { withWaiterBudget } from "../core/crawler-budget.js";
import { emojiStylesheet } from "../core/emoji-set.js";
import { escapeAttribute } from "../core/escape.js";
import { HttpError, documentSecurityHeaders } from "../core/http.js";
import { loginGate } from "../core/login-required.js";
import { maintenanceEnabled } from "../core/maintenance-state.js";
import { forumFacts } from "../core/page-shell.js";
import { onWorkingPaper } from "../core/paper.js";
import { secondsUntilUtcMidnight } from "../core/utc-day.js";
import { ensureFilterWords } from "../filterstore.js";
import { readerLanguage, siteTextsRead, translatorFor } from "../first-screen.js";
import { PLAIN, plainHref, plainPath, withPlainRefresh } from "./address.js";
import { hasToken, isOwnForm, readForm } from "./door.js";
import { press, sendForm, signInHref } from "./draw.js";
import { plainRoute, signInFirst } from "./pages.js";
import { DONE, PlainRefusal, plainForm } from "./sends.js";
import { canWait, hasWaited, wait } from "./wait.js";

// Lynx and w3m answer a 401 by asking for a password of their own.
const pageStatus = (status) => (status === 401 ? 403 : status);
const NOT_PASSED_ON = Object.freeze([
  "Authorization", "Content-Length", "Content-Type", "Idempotency-Key", "If-Match", "If-Modified-Since", "If-None-Match", "If-Unmodified-Since",
  "Origin", "Range", "Referer", "Sec-Fetch-User", "Upgrade-Insecure-Requests", "X-CSRF-Token",
]);
const STYLES = ["/fonts/forum/forum-font.css", "/styles.css", "/responsive.css"];

export const isPlain = (pathname) => pathname === PLAIN || pathname.startsWith(`${PLAIN}/`);

/** Asks the API as this visitor. ask(method, path, body?, token?, once?) answers { status, data, retryAfter }; cookies: what the answers set. */
function asker(request, answer) {
  const { origin } = new URL(request.url);
  const cookies = [];
  const ask = async (method, path, { body, token = null, once = null } = {}) => {
    const headers = new Headers(request.headers);
    for (const name of NOT_PASSED_ON) headers.delete(name);
    const own = { Accept: "application/json", "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty" };
    // Only a form that got past the door (door.js) is sent on, with the token it came with.
    if (method !== "GET") Object.assign(own, { Origin: origin, "X-CSRF-Token": token ?? "" });
    if (body !== undefined) own["Content-Type"] = "application/json";
    if (once !== null) own["Idempotency-Key"] = once;
    for (const [name, value] of Object.entries(own)) headers.set(name, value);
    const read = new Request(new URL(path, origin), { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }), ...(request.cf ? { cf: request.cf } : {}) });
    if (method === "GET" && request.method === "GET") shareSessionLookup(request, read);
    const reply = await answer(read);
    cookies.push(...reply.headers.getSetCookie());
    const isJson = (reply.headers.get("Content-Type") ?? "").includes("json");
    const data = isJson ? await reply.json() : null;
    if (!isJson) await reply.body?.cancel();
    return { status: reply.status, data, retryAfter: reply.headers.get("Retry-After") };
  };
  return { ask, cookies };
}

const orRefused = ({ status, data, retryAfter }) => {
  if (status >= 400) throw new PlainRefusal(status, data, retryAfter);
  return data;
};

// ---- the page around it

const redirect = (to, cookies = [], status = 303) => {
  const headers = new Headers({ Location: to, "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status, headers });
};

function topBar(view) {
  const link = (path, key) => [el("a", { href: PLAIN + path, text: t(key) }), " · "];
  const { user } = view;
  return el("header", { class: "site-header" }, el("nav", { class: "plain-nav", "aria-label": t("shell.accountNav") },
    el("p", {}, link("", "shell.home"), link("/search", "common.search"),
      user ? [link("/new", "composer.startConversation"), link("/notifications", "notificationsPage.title"), link("/mine", "feed.myPosts"), link("/saved", "feed.savedTitle"), link("/settings", "common.settings"),
        el("a", { href: `/users/${encodeURIComponent(user.username)}`, text: user.username })] : el("a", { href: signInHref(view), text: t("common.signIn") })),
    user && sendForm(view, `${PLAIN}/signout`, { class: "plain-row" }, press(t("common.signOut"), { look: "quiet" }))));
}

const TEXTS = Object.freeze({ rules: "app.pageRules", about: "app.pageAbout", tags: "app.pageTags", leaderboard: "app.pageLeaderboard", terms: "shell.terms", privacy: "shell.privacy", copyright: "shell.copyright", "take-it-down": "shell.takeItDown" });
const footer = (normal) => el("footer", { class: "site-footer" }, el("p", {}, t("plain.about"), " ", el("a", { href: normal, rel: "alternate", text: t("plain.openNormal") })),
  el("p", {}, Object.entries(TEXTS).filter(([name]) => pageModuleOn(pageModule(name))).flatMap(([name, key]) => [el("a", { href: `/${name}`, text: t(key) }), " · "]).slice(0, -1)));

/**
 * A form that's shown again keeps its one-time key, so if the first try did get
 * through after all, the second one can't add another post. Only a key that's
 * used up for something else is replaced.
 */
const keptKey = (problem, typed) => (problem?.isUsedUp ? null : typed?.get("once") || null);

/** What was typed on a page that can't be shown again, so it isn't lost. */
const keptText = (typed) => typed?.get("body") && el("section", { class: "panel" }, el("label", { for: "plain-kept", text: t("plain.yourText") }),
  el("textarea", { id: "plain-kept", rows: 8, value: typed.get("body") }));

const PATHS = Object.freeze({ signin: "/signin", new: "/", settings: "/settings", mine: "/mine", saved: "/bookmarks", notifications: "/notifications", search: "/" });
/** The app's page for the same thing. */
const normalPath = ({ pathname, search }) => {
  const path = pathname.slice(PLAIN.length) || "/";
  if (path === "/search") return `/${search}`;
  const first = path.split("/")[1];
  if (Object.hasOwn(PATHS, first)) return PATHS[first];
  return path.replace(/^(\/posts\/\d+)\/.*$/, "$1");
};

function wholePage({ title, body, language, env, settings, normal, head = "" }) {
  const size = { larger: "large", largest: "larger" }[settings.default_text_size];
  const emoji = emojiStylesheet(env);
  const styles = [...STYLES, ...(emoji ? [emoji] : [])].map((href) => `<link rel="stylesheet" href="${escapeAttribute(href)}">`).join("");
  return `<!DOCTYPE html><html lang="${escapeAttribute(language)}" dir="${directionOf(language)}"${size ? ` data-text-size="${size}"` : ""}><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeAttribute(title)}</title><meta name="robots" content="noindex">` +
    `<link rel="canonical" href="${escapeAttribute(normal)}"><link rel="icon" href="/favicon.ico">${styles}${head}</head><body class="plain-page">${body}</body></html>`;
}

// ---- putting a page together

/** Reads what the page needs. Answers { answers } or { refused }: the first thing the API said no to. */
async function readPage({ page, ...route }, ask, inOnePaper) {
  const read = (paths) => Promise.all([paths].flat(2).map((path) => (path ? ask("GET", path) : null)));
  const first = await read(inOnePaper(() => page.reads?.(route) ?? []));
  const refused = first.find((answer) => answer && answer.status >= 400);
  if (refused) return { refused };
  const answers = first.map((answer) => answer?.data);
  // These only add to the page: it can do without.
  const later = page.after ? await read(inOnePaper(() => page.after(answers))) : [];
  const extra = later.map((answer) => (answer?.status === 200 ? answer.data : undefined));
  // Where they go in draw()'s list: after every first read, asked for or not.
  return { answers: [...answers, ...extra] };
}

/** problem: { status, message(), retryAfter } to say on top. typed: what was sent, to fill the form in again. */
async function show(context, url, route, { problem = null, typed = null } = {}) {
  const { request, env, ask, cookies } = context;
  await Promise.all([maintenanceEnabled(env), ensureFilterWords(env)]);
  const guest = await loginGate(request, env);
  const [session, { settings, metas }] = await Promise.all([context.session ?? ask("GET", "/api/session"), forumFacts(env, request, { guest })]);
  if (session.status !== 200) return new Response(t("errors.notFound"), { status: 503, headers: { "Cache-Control": "no-store" } });
  const user = session.data.user ?? null;
  if (guest && !route?.isOpen) return redirect(`${PLAIN}/signin`, cookies);
  const language = readerLanguage(request, metas);
  const textsAt = siteTextsRead(language, metas);
  const own = textsAt ? (await ask("GET", textsAt)).data : null;
  const translator = { ...await translatorFor(language, env, metas, own), timeZone: request.cf?.timezone };
  const address = (href, node) => (node.getAttribute("rel") === "alternate" ? href : plainHref(href, url.origin));
  const inOnePaper = (draw) => onWorkingPaper({ metas, translator, address }, draw);

  const needsMember = Boolean(route?.page.isMembers) && !user;
  const read = route && !needsMember ? await readPage({ ...route, user }, ask, inOnePaper) : {};
  const status = problem?.status ?? read.refused?.status ?? (route ? 200 : 404);
  const here = url.pathname + url.search;
  const code = url.searchParams.get("done") ?? "";
  const done = Object.hasOwn(DONE, code) ? DONE[code] : null;
  const normal = normalPath(url);
  const html = inOnePaper(() => {
    const view = { user, origin: url.origin, token: session.data.csrfToken, here, typed, once: keptKey(problem, typed), isLate: url.searchParams.has("late") };
    const parts = () => {
      if (!route) return [heading(t("errors.notFound"))];
      if (needsMember) return [signInFirst(view, route.page.title(route, []), t("errors.signInRequired"))];
      if (read.refused) return [heading(errorMessage(read.refused.data, read.refused.status)), !user && el("p", {}, el("a", { href: signInHref(view), text: t("common.signIn") }))];
      return route.page.draw(view, route, read.answers);
    };
    const title = !route || read.refused ? t("errors.notFound") : route.page.title(route, read.answers ?? []);
    const said = problem ? el("p", { class: "plain-problem", role: "alert" }, el("strong", { text: problem.message() })) : done && el("p", { class: "plain-done", role: "status" }, el("strong", { text: t(done) }));
    const main = String(el("main", { id: "main-content", class: "main-content" }, said, parts()));
    // Words that have no box on this page any more (signed out, locked, gone) are still shown.
    const lost = main.includes(' name="body"') ? "" : String(keptText(typed) || "");
    const body = [topBar(view), main.replace(/<\/main>$/, () => `${lost}</main>`), footer(normal)].map(String).join("");
    return wholePage({ title: `${title} · ${brand().siteName}`, body, language, env, settings, normal: url.origin + normal });
  });
  const headers = documentSecurityHeaders({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", Vary: "Cookie, Accept-Language" });
  const wait = problem?.retryAfter ?? read.refused?.retryAfter;
  if (wait) headers.set("Retry-After", wait);
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(request.method === "HEAD" ? null : html, { status: pageStatus(status), headers });
}

// ---- a form

/** The page at one of our own addresses. */
const pageOf = (path, origin) => {
  const url = new URL(path, origin);
  return [url, plainRoute(url)];
};

async function receive(context, url) {
  const { request, env, ctx, ask, cookies } = context;
  const form = plainForm(url.pathname);
  if (!form) return show(context, url, null);
  const [home] = pageOf(PLAIN, url.origin);
  // Nothing from another site's form is shown or kept.
  if (!isOwnForm(request)) return show(context, home, { ...plainRoute(home), isOpen: false }, { problem: { status: 403, message: () => t("plain.notOurs") } });
  // The bot check wants a look first. As a new GET, so a password is never sent along.
  const session = await ask("GET", "/api/session");
  if (session.status !== 200) return redirect(form.from(new URLSearchParams(), url.origin), cookies);
  let typed;
  try {
    typed = await readForm(request);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return show(context, home, plainRoute(home), { problem: { status: error.status, message: () => error.message } });
  }
  const [from, route] = pageOf(form.from(typed, url.origin), url.origin);
  const again = (problem) => show(context, from, form.page ?? route, { problem, typed });
  context.session = session;
  const isStale = !hasToken(typed, session.data);
  // Pressed twice: the first press used the guest's cookie up and set the member's.
  // The new guest cookie made just now would sign them out again, so it stays here.
  if (isStale && form.isGuests && !session.data.user && cookieValue(request, SESSION_COOKIE)) return redirect(from.pathname + from.search);
  if (isStale) return again({ status: 403, message: () => t("plain.formStale") });
  if (!session.data.user && !form.isGuests) return again({ status: 403, message: () => t("errors.signInRequired") });

  const token = typed.get("csrf");
  const sendOn = async (method, path, body, once = null) => orRefused(await ask(method, path, { body, token, once }));
  let sent;
  try {
    sent = await form.send({ typed, origin: url.origin, request: sendOn });
  } catch (error) {
    if (!(error instanceof PlainRefusal)) throw error;
    const message = () => (error.answer?.code === "facts_required" ? `${errorMessage(error.answer, error.status)} ${t("plain.needsNormal")}` : errorMessage(error.answer, error.status));
    return again({ status: error.status, message, retryAfter: error.retryAfter, isUsedUp: [409, 410].includes(error.status) && error.answer?.code !== "post_processing" });
  }
  if (sent.show) return show(context, from, sent.show, { typed });
  if (sent.count) countPlainForm(request, env, ctx, sent.count);
  const to = new URL(sent.to, url.origin);
  if (sent.done) to.searchParams.set("done", sent.done);
  return redirect(to.pathname + to.search + to.hash, cookies);
}

// ---- the door

/** Anubis's page needs a script. A browser without one goes on to the plain twin of where it was going, where it waits instead. */
export async function withPlainWayIn(challenge, env, url) {
  const going = url.searchParams.get("redir") ?? "";
  const isPage = challenge.status === 200 && (challenge.headers.get("Content-Type") ?? "").includes("text/html");
  if (!isPage || !canWait(env) || !URL.canParse(going, url.origin)) return challenge;
  const { origin, pathname, search } = new URL(going, url.origin);
  const twin = origin === url.origin ? plainPath(pathname, search) : null;
  if (!twin) return challenge;
  const headers = new Headers(challenge.headers);
  headers.delete("Content-Length");
  return new Response(withPlainRefresh(await challenge.text(), twin), { status: challenge.status, headers });
}

/** A page with only a few words on it, for someone who isn't let in (yet). */
async function wordsOnly(request, env, url, { title, words, status, link = null, wait: seconds = null, headers: more = {}, cookies = [] }) {
  const { settings, metas } = await forumFacts(env, request, { guest: await loginGate(request, env) });
  const language = readerLanguage(request, metas);
  const translator = await translatorFor(language, env, metas, null);
  const html = onWorkingPaper({ metas, translator, address: (href) => href }, () => {
    const body = String(el("main", { id: "main-content", class: "main-content" }, heading(t(title)), el("p", { text: t(words) }), link && el("p", {}, el("a", { href: link, text: t("plain.waitGo") }))));
    const head = seconds === null ? "" : `<meta http-equiv="refresh" content="${seconds};url=${escapeAttribute(link)}">`;
    return wholePage({ title: `${t(title)} · ${brand().siteName}`, body, language, env, settings, normal: url.origin + normalPath(url), head });
  });
  const headers = documentSecurityHeaders({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", Vary: "Cookie, Accept-Language", ...more });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(request.method === "HEAD" ? null : html, { status, headers });
}

async function waitingPage(request, env, url) {
  const { to, again, seconds, needsCookies, cookies } = await wait(request, env, url);
  if (to) return redirect(to, cookies);
  return wordsOnly(request, env, url, needsCookies ? { title: "plain.waitTitle", words: "plain.waitCookies", status: 403, link: again, cookies }
    : { title: "plain.waitTitle", words: "plain.waitText", status: 200, link: again, wait: seconds, cookies });
}

/**
 * The bot check for the plain pages. check(): Anubis's own, null when it lets
 * them in. serve(env, isChecked): the page; isChecked: what it asks the API
 * for is already checked. Anyone who only waited is counted (wait.js).
 */
export async function throughPlainDoor({ request, env, ctx, url }, check, serve) {
  const isForm = request.method === "POST";
  const passed = await hasWaited(request, env);
  // A form is checked with the API request it turns into, like the app's own.
  if (isForm && !passed) return serve(env, false);
  const refused = await check();
  if (!refused) return serve(env, false);
  if (refused.status !== 307 || !canWait(env)) return refused;
  // Someone signed in needs no check at the API either.
  if (await isSignedIn(request, env)) return serve(env, false);
  const refuse = (status, now) => wordsOnly(request, env, url, { title: "plain.waitTitle", words: status === 503 ? "plain.waitFull" : "errors.rateLimited", status,
    headers: { "Retry-After": String(status === 503 ? secondsUntilUtcMidnight(now) : 60) } });
  return withWaiterBudget({ request, env, ctx, refuse, answer: (counted) => (passed ? serve(counted, true) : waitingPage(request, counted, url)) });
}

/** Answers /plain and everything under it. answer(request) asks this Worker. */
export async function handlePlain(request, env, ctx, url, answer) {
  const context = { request, env, ctx, ...asker(request, answer) };
  if (request.method === "POST") return receive(context, url);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } });
  return show(context, url, plainRoute(url));
}
