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

// The app's page on its way out: honest 404s, the sign-in wall, and what the
// browser needs before its first request, written into the head as metas (the
// build, the forum's name, switched-off features, changed settings).
import { adminOrigin, isAdminHost } from "../admin-host.js";
import { withBootAnswers } from "../boot-island.js";
import { readStoredBranding } from "../branding.js";
import { ensureFilterWords } from "../filterstore.js";
import { firstReads, readerLanguage, siteTextsRead, withFirstScreen } from "../first-screen.js";
import { hasSaturdayFools } from "../saturday-fools.js";
import { MCP_SETUP_PATH, pageAt, pageModule } from "../../public/js/shared/routes.js";
import { withPageHead } from "../seo.js";
import { PLAIN, plainPath } from "../plain/address.js";
import { robotUserAgent } from "./crawler-budget.js";
import { emojiStylesheet } from "./emoji-set.js";
import { escapeAttribute } from "./escape.js";
import { featuresForGuest, GUEST_ROUTES, loginGate, settingsForVisitor } from "./login-required.js";
import { maintenanceEnabled } from "./maintenance-state.js";
import { offClientModuleIds, optInClientModuleIds } from "./modules.js";
import { publicSettings } from "./settings.js";
import { configuredOrigin, sourceUrl } from "./site.js";

// Files of their own that happen to be HTML.
const OWN_PAGES = new Set(["/offline", "/offline.html", "/maintenance", "/maintenance.html"]);
// Nobody opens these in a tab: a miss is a short 404, not the app.
const FILE_FOLDERS = ["/.well-known/", "/locales/"];
const NOINDEX = "noindex, nofollow";
const EMOJI_LINK = '<link rel="stylesheet" href="/emoji.css">';
// default_text_size (Discourse's names) -> what styles.css calls them.
const TEXT_SIZES = new Map([["larger", "large"], ["largest", "larger"]]);

const isHtml = (response) => (response.headers.get("Content-Type") ?? "").toLowerCase().includes("text/html");

/**
 * The assets answer every unknown address with the app and a 200. This puts the
 * truth back: 404 for an address that is no page.
 */
export function honestStatus(file, url) {
  if (file.status !== 200 || !isHtml(file) || OWN_PAGES.has(url.pathname) || url.pathname === MCP_SETUP_PATH) return file;
  if (FILE_FOLDERS.some((folder) => url.pathname.startsWith(folder))) {
    return new Response("not found\n", {
      status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=60" },
    });
  }
  if (pageAt(url.pathname, url.search).name !== "not-found") return file;
  return new Response(file.body, { status: 404, statusText: "not found", headers: file.headers });
}

function pageMetas(env, { branding, off, on, settings, fools, guest }) {
  const admin = adminOrigin(env);
  const metas = {
    "app-build": env.VERSION ? [env.VERSION, env.COMMIT_SHA].filter(Boolean).join("@") : "",
    // Both only while the admin panel has an address of its own.
    "admin-origin": admin,
    "site-origin": admin && configuredOrigin(env.SITE_ORIGIN),
    "site-name": branding.name,
    "site-tagline": branding.tagline,
    "site-footer": branding.footer,
    "source-url": sourceUrl(env),
    "saturday-fools": fools ? "on" : "",
    "site-modules-off": off.join(","),
    "site-modules-on": on.join(","),
    // Tabs open a live connection only where the hub exists; else they poll.
    // A guest at a closed forum would only be turned away.
    "live-connection": env.LIVE_HUB && !guest ? "1" : "",
    "site-settings": Object.keys(settings).length ? JSON.stringify(settings) : "",
  };
  return Object.fromEntries(Object.entries(metas).filter(([, content]) => content));
}

// Each start-up answer needs these two. They start together, so with empty
// caches every one of them would ask the database for itself.
const warmUpAnswers = (env) => Promise.all([maintenanceEnabled(env), ensureFilterWords(env)]);

// The way to the plain version (api/plain/): this page's own twin. A browser
// with scripts off goes there by itself; robots stay on the real address.
const PLAIN_LINK = /href="\/plain(\?late=1)?"/g;
function withPlainTwin(html, request, url) {
  const twin = plainPath(url.pathname, url.search);
  const linked = html.replace(PLAIN_LINK, (_, late) => `href="${escapeAttribute((twin ?? PLAIN) + (late ? `${twin?.includes("?") ? "&" : "?"}late=1` : ""))}"`);
  return twin && !robotUserAgent(request)
    ? linked.replace("</head>", () => `<noscript><meta http-equiv="refresh" content="0;url=${escapeAttribute(twin)}"></noscript></head>`) : linked;
}

const metaTags = (metas) => Object.entries(metas).map(([name, content]) => `<meta name="${name}" content="${escapeAttribute(content)}">`).join("");

function fillPage(html, env, metas, settings) {
  const textSize = TEXT_SIZES.get(settings.default_text_size);
  const emoji = emojiStylesheet(env);
  return html
    .replace("<html", () => (textSize ? `<html data-text-size="${textSize}"` : "<html"))
    // Straight to the font's own file, which costs no Worker request.
    .replace(EMOJI_LINK, () => (emoji ? `<link rel="stylesheet" href="${escapeAttribute(emoji)}">` : ""))
    .replace("</head>", () => metaTags(metas) + "</head>");
}

/** The page with its start-up answers and its first screen, and the cookies they came with. */
async function withContent(html, { env, request, page, metas, answer }) {
  const language = readerLanguage(request, metas);
  const readsOf = (user) => [...firstReads(page, metas, user), siteTextsRead(language, metas)].filter(Boolean);
  const ready = await withBootAnswers(html, request, page, answer, readsOf, () => warmUpAnswers(env));
  return ready.answers ? { ...ready, html: await withFirstScreen(ready.html, page, { env, metas, answers: ready.answers, language, timeZone: request.cf?.timezone, url: new URL(request.url) }) } : ready;
}

/** What the browser (or api/plain/) needs to know about this forum: { settings, off, metas }. */
export async function forumFacts(env, request, { guest, stored = readStoredBranding(env) }) {
  const [branding, off, on, settings, fools] = await Promise.all([
    stored, offClientModuleIds(env, request), optInClientModuleIds(env, request),
    publicSettings(env, request).then((all) => settingsForVisitor(request, env, all)),
    hasSaturdayFools(env),
  ]);
  return { settings, off, metas: pageMetas(env, { branding, off, on: guest ? featuresForGuest(on) : on, settings, fools, guest }) };
}

/**
 * A page (after honestStatus) with this forum's facts in it. Other files pass
 * through. `answer(request)` asks this Worker, for the start-up answers.
 */
export async function stampPage(file, env, request, url, answer) {
  if (!isHtml(file)) return file;
  const page = pageAt(url.pathname, url.search);
  const { name } = page;
  const guest = await loginGate(request, env);
  // The admin panel's own host shows a guest its sign-in button and nothing
  // else. Without it, an owner whose admin session ran out couldn't get back in.
  const isAdminDoor = name === "admin" && isAdminHost(env, url);
  if (guest && file.status === 200 && !isAdminDoor && name !== "not-found" && !GUEST_ROUTES.includes(name)) {
    await file.body?.cancel();
    return new Response(null, { status: 302, headers: { Location: "/signin", "Cache-Control": "no-store", "X-Robots-Tag": NOINDEX } });
  }
  const stored = readStoredBranding(env);
  // A guest behind the sign-in wall never gets another page's head.
  const headUrl = guest ? new URL("/signin", url) : url;
  const [html, { settings, off, metas }] = await Promise.all([
    withPageHead(file.text(), stored, { request, env, url: headUrl }), forumFacts(env, request, { guest, stored }),
  ]);
  const headers = new Headers(file.headers);
  for (const header of ["Content-Length", "ETag", "Last-Modified"]) headers.delete(header);
  headers.set("Cache-Control", "no-store");
  if (guest) headers.set("X-Robots-Tag", NOINDEX);
  // A switched-off feature's page is a 404 that still opens the app.
  const switchedOff = file.status === 200 && off.includes(pageModule(name));
  const filled = withPlainTwin(fillPage(html, env, metas, settings), request, url);
  const ready = file.status === 200 && !switchedOff ? await withContent(filled, { env, request, page, metas, answer }) : { html: filled, cookies: [] };
  for (const cookie of ready.cookies) headers.append("Set-Cookie", cookie);
  return new Response(ready.html, {
    status: switchedOff ? 404 : file.status, statusText: switchedOff ? "not found" : file.statusText, headers,
  });
}
