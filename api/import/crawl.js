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


// A guest-only crawl of the owner's old forum, while it is still open. The
// owner's browser does the work (public/js/import-readers/pages/crawl.js) and
// asks for a few pages at a time; this only fetches them and passes them on.
// Nothing is parsed, stored or logged, and no cookie or login is ever sent.
//
//   POST /api/admin/import/crawl/start   { address, consent: { ownerOfForum, membersTold } }
//        a code to show on the old forum, which proves it is theirs
//   POST /api/admin/import/crawl/verify  looks for the code, the way a guest sees the forum
//   POST /api/admin/import/crawl/pages   { urls: [1 to 6], engine }   a stream of frames (crawl-rules.js)
//
// The permit is one site_settings row: { code, base, by, ..., robots, day, used,
// nextAt }. The code is looked for again every hour: taking it down ends the crawl.
import { CRAWL_ENGINES, CRAWLER_NAME, MAX_PAGES_PER_CALL, frameHead, isSameHost, readAddress, readRobots, robotsAllow } from "../../public/js/import-readers/pages/crawl-rules.js";
import { parseHtml } from "../../public/js/import-readers/pages/html-tree.js";
import { randomToken } from "../core/crypto.js";
import { db, nowSeconds, parsedRow, saveSettingRow, scalar, wroteRow } from "../core/db.js";
import { HttpError, json, readJson, securityHeaders } from "../core/http.js";
import { routesFrom } from "../core/routes.js";
import { configuredOrigin } from "../core/site.js";
import { secondsUntilUtcMidnight, utcDay } from "../core/utc-day.js";
import { fetchOutside } from "../link-preview.js";
import { readCapped } from "./drain.js";
import { startOwnerWrite } from "./owner.js";
import { refuse } from "./refusals.js";
import { oldSiteHost } from "./staged.js";
import { requireForumConsent } from "./uploads.js";

const PERMIT_KEY = "import.crawl";
const PERMIT_SECONDS = 30 * 86_400;
const PROOF_SECONDS = 3600;
/** Requests to this Worker, of the 100,000 a day the whole forum shares. */
const DAILY_REQUESTS = 20_000;
const MAX_ADDRESS = 500;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_ROBOTS_BYTES = 512 * 1024;
const PAGE_TIMEOUT_MS = 15_000;
const PROOF_TIMEOUT_MS = 8000;
const MAX_MOVES = 3;
const LANES = 2;
const USUAL_GAP_MS = 1000;
/** How long one call may go on starting pages, and wait for its first. */
const CALL_MS = 25_000;
const MAX_WAIT_SECONDS = 86_400;
const MS = 1000;
const MOVED = new Set([301, 302, 303, 307, 308]);
const PAGE_TYPE = /^(?:text\/html|application\/xhtml\+xml|image\/(?:avif|bmp|gif|jpeg|png|webp|x-ms-bmp))$/;
/** A "no" that says something about the page: the browser reads why. */
const READABLE = new Set([200, 401, 403]);
const HEADERS = Object.freeze({
  Accept: "text/html,application/xhtml+xml,image/*;q=0.8",
  "User-Agent": `${CRAWLER_NAME}/1 (+https://github.com/Wempo-s-Silly-Projects/wempos-forum; saves a forum with its owner's yes)`,
});

const SAYS = Object.freeze({
  address: "that has to be your forum's real web address, starting with https:// or http://.",
  none: "start over with your forum's address first.",
  unproven: "we haven't seen your code on the old forum yet.",
  gone: "your code isn't on the old forum anymore, so the crawl stopped. put it back and check again to go on.",
  notFound: "couldn't find your code there. put the file or the tag up (a post with the code doesn't count), open the forum in a private window to see that guests can see it, then check again.",
  moved: "that address sends people somewhere else. open it, then copy the address you end up on.",
  down: "couldn't reach that forum right now. check the address, or try again in a bit.",
  robots: "that forum's robots.txt asks programs to stay away from its front page. change it, then check again.",
  robotsTooLong: "that forum's robots.txt has too many rules to follow. make it shorter, then check again.",
  pages: "that's not a list of pages a guest crawl may open.",
  busy: "another tab is crawling already. close one of them.",
  budget: "that's all for today: the rest of the free requests is for your forum. it goes on after midnight UTC.",
  wait: "the old forum needs a break first.",
});

// ---- the permit ----

const storedPermit = (env) => scalar(db(env).prepare("SELECT value FROM site_settings WHERE key = ?").bind(PERMIT_KEY));

async function readPermit(env, user) {
  const stored = await storedPermit(env);
  const permit = parsedRow(stored);
  const isMine = permit.by === Number(user.id) && permit.madeAt > nowSeconds() - PERMIT_SECONDS;
  return isMine ? { permit, stored } : null;
}

/** Saves over what was read, and only over that: two tabs can't both spend the same second. */
async function savePermit(env, stored, permit) {
  const saved = await db(env).prepare("UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ? AND value = ?")
    .bind(JSON.stringify(permit), nowSeconds(), PERMIT_KEY, stored).run();
  if (!wroteRow(saved)) refuse(409, "import_crawl_busy", SAYS.busy);
}

/** The forum's folder: "https://old.example/forum/", or null. */
export function crawlBase(typed) {
  const address = typeof typed === "string" ? typed.trim() : "";
  if (!address || address.length > MAX_ADDRESS || !oldSiteHost(address)) return null;
  const url = new URL(address);
  if (url.hostname.endsWith(".") || /%(?:2f|5c|00)|\/\//i.test(url.pathname)) return null;
  const folder = url.pathname.replace(/[^/]*\.[a-z0-9]{2,5}$/i, "").replace(/\/*$/, "/");
  return url.origin + folder;
}

/** This forum's own hosts, the admin one too: it never crawls itself. */
const isOwnAddress = (address, request, env) => [request.url, configuredOrigin(env.SITE_ORIGIN), configuredOrigin(env.ADMIN_ORIGIN)]
  .some((own) => own && isSameHost(own, address));

const fileName = (code) => `${code}.txt`;

async function start(request, env) {
  const { user } = await startOwnerWrite(request, env, "crawl");
  const { address, consent } = await readJson(request);
  const base = crawlBase(address);
  if (!base || isOwnAddress(base, request, env)) refuse(400, "import_crawl_address", SAYS.address);
  requireForumConsent(consent);
  const had = await readPermit(env, user);
  // Asking again for the same forum keeps the code: it may be up already.
  const code = had?.permit.base === base ? had.permit.code : `wempos-rescue-${randomToken(18).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  // Today's requests stay counted: the budget is the forum's, not the permit's.
  const { day, used } = parsedRow(await storedPermit(env));
  const permit = had?.permit.code === code ? had.permit : { ...(used ? { day, used } : {}), code, base, by: Number(user.id), madeAt: nowSeconds(), consentAt: nowSeconds(), provenAt: 0 };
  await saveSettingRow(db(env), PERMIT_KEY, JSON.stringify(permit)).run();
  return json({ ok: true, code, base, file: { name: fileName(code), address: base + fileName(code), text: code }, meta: { name: CRAWLER_NAME, content: code } }, 201);
}

// ---- asking the old forum ----

class CrawlError extends Error {
  constructor(code, more = {}) {
    super(code);
    this.code = code;
    this.more = more;
  }
}

/** Seconds, from a number or a date. */
function askedWait(response) {
  const asked = response.headers.get("retry-after") ?? "";
  const seconds = /^\d{1,9}$/.test(asked.trim()) ? Number(asked) : (Date.parse(asked) - Date.now()) / MS;
  return seconds > 0 ? Math.min(Math.ceil(seconds), MAX_WAIT_SECONDS) : 0;
}

/**
 * GETs `address` as a guest. Redirects are followed by hand: `next(target)`
 * answers the address to go on with, or throws.
 */
async function visit(env, address, next, { timeoutMs, headers = HEADERS }) {
  const until = Date.now() + timeoutMs;
  let url = address;
  for (let moves = 0; moves <= MAX_MOVES; moves += 1) {
    const response = await fetchOutside(env, url, { method: "GET", headers }, { timeoutMs: Math.max(1, until - Date.now()) })
      .catch(() => { throw new CrawlError("down"); });
    if (!MOVED.has(response.status)) return { url, response };
    await response.body?.cancel();
    const target = URL.parse(response.headers.get("location") ?? "", url);
    const to = target && next(target.href);
    if (!to || to === url) break;
    url = to;
  }
  throw new CrawlError("moved");
}

const bodyOf = (response, cap) => readCapped(response, cap).catch(() => { throw new CrawlError("down"); });

/** On the same host, where a proof or robots.txt may move to. */
const sameHost = (base) => (target) => (isSameHost(target, base) && oldSiteHost(target) ? target : null);

const MAX_STORED_RULES = 40_000;

/** robots.txt, read before anything else. None there means yes; one we can't get means no. */
async function askRobots(env, base) {
  const { response } = await visit(env, new URL("/robots.txt", base).href, sameHost(base), { timeoutMs: PROOF_TIMEOUT_MS });
  if (response.status >= 500 || response.status === 429) throw new CrawlError("down");
  if (!response.ok) {
    await response.body?.cancel();
    return { rules: [], delay: 0 };
  }
  const text = new TextDecoder().decode(await bodyOf(response, MAX_ROBOTS_BYTES));
  const { rules, delay, cut } = /^\s*</.test(text) ? { rules: [], delay: 0 } : readRobots(text);
  if (cut || JSON.stringify(rules).length > MAX_STORED_RULES) throw new CrawlError("robotsTooLong");
  return { rules, delay: Math.min(delay, MAX_WAIT_SECONDS) };
}

/** A page of its own at that address with the code in it and nothing else: an error page that repeats the address isn't one. */
async function hasProofFile(env, { base, code }) {
  try {
    const { response } = await visit(env, base + fileName(code), () => null, { timeoutMs: PROOF_TIMEOUT_MS });
    const text = new TextDecoder().decode(await bodyOf(response, 200));
    return response.status === 200 && text.replace(/^\uFEFF/, "").trim() === code;
  } catch (error) {
    if (error instanceof CrawlError && error.code === "moved") return false;
    throw error;
  }
}

/**
 * Is the code in the tag only the forum's owner can add? Titles, names and
 * shoutboxes put anybody's words on a front page, so words don't count, and
 * neither does another <meta>: some themes repeat a topic's title there.
 */
export function showsCode(html, code) {
  const page = html.toLowerCase();
  const body = page.indexOf("<body");
  const head = body < 0 ? page : page.slice(0, body);
  // Read as tags and not as text: a title in another tag can spell all of ours.
  return head.includes(code) && parseHtml(head).all("meta").some((tag) => tag.attr("name").trim() === CRAWLER_NAME.toLowerCase() && tag.attr("content").trim() === code);
}

/** The front page as a guest sees it: { url, html } */
async function askFront(env, base) {
  const { url, response } = await visit(env, base, sameHost(base), { timeoutMs: PROOF_TIMEOUT_MS });
  if (response.status >= 500 || response.status === 429) throw new CrawlError("down");
  // A folder that sends people somewhere else isn't where the forum is.
  const isHere = new URL(url).pathname.startsWith(new URL(base).pathname);
  if (!isHere || response.status !== 200) await response.body?.cancel();
  if (!isHere) throw new CrawlError("moved");
  if (response.status !== 200) return { url, html: "" };
  return { url, html: new TextDecoder("latin1").decode(await bodyOf(response, MAX_PAGE_BYTES)) };
}

/** Looks for the code. Answers what a proven permit adds, or null when it isn't there. */
async function findProof(env, permit) {
  const robots = await askRobots(env, permit.base);
  if (!robotsAllow(robots.rules, permit.base)) throw new CrawlError("robots");
  const { url, html } = await askFront(env, permit.base);
  // http that moves to https: every page would, so the crawl starts there.
  const base = new URL(url).protocol + permit.base.slice(permit.base.indexOf("//"));
  if (await hasProofFile(env, { ...permit, base })) return { how: "file", base, robots };
  return showsCode(html, permit.code) ? { how: "page", base, robots } : null;
}

const PROOF_REFUSALS = Object.freeze({
  down: [502, "import_crawl_down"], moved: [400, "import_crawl_moved"], robots: [400, "import_crawl_robots"], robotsTooLong: [400, "import_crawl_robots"],
});

async function proofOrRefuse(env, permit) {
  try {
    return await findProof(env, permit);
  } catch (error) {
    if (!(error instanceof CrawlError)) throw error;
    return refuse(...PROOF_REFUSALS[error.code], SAYS[error.code]);
  }
}

const gapOf = ({ robots }) => Math.max(USUAL_GAP_MS, (robots?.delay ?? 0) * MS);

function dailyRequests(env) {
  const wanted = Number(env.RESCUE_DAILY_REQUESTS ?? NaN);
  return Number.isSafeInteger(wanted) && wanted >= 0 ? wanted : DAILY_REQUESTS;
}

async function verify(request, env) {
  const { user } = await startOwnerWrite(request, env, "crawl");
  const { permit, stored } = await readPermit(env, user) ?? refuse(409, "import_crawl_none", SAYS.none);
  const proof = await proofOrRefuse(env, permit);
  if (!proof) {
    await savePermit(env, stored, { ...permit, provenAt: 0 });
    refuse(400, "import_crawl_no_code", SAYS.notFound);
  }
  const { base, robots, how } = proof;
  const proven = { ...permit, base, robots, provenAt: nowSeconds() };
  await savePermit(env, stored, proven);
  return json({ ok: true, how, base, robots, gapMs: gapOf(proven), pagesPerCall: MAX_PAGES_PER_CALL, dailyRequests: dailyRequests(env) });
}

// ---- pages ----

function readAsked({ urls, engine }, { base }) {
  const isList = Array.isArray(urls) && urls.length > 0 && urls.length <= MAX_PAGES_PER_CALL && CRAWL_ENGINES.includes(engine);
  const asked = isList ? urls.map((url) => ({ asked: url, found: readAddress(url, engine, base) })) : [];
  if (!asked.length || asked.some(({ found }) => !found)) refuse(400, "import_crawl_pages", SAYS.pages);
  return asked.map(({ asked: url, found }) => ({ asked: url, url: found.url }));
}

/** The permit, with its code seen on the old forum in the last hour. */
async function stillProven(env, permit, stored) {
  if (permit.provenAt > nowSeconds() - PROOF_SECONDS) return permit;
  const proof = await proofOrRefuse(env, permit);
  if (proof) return { ...permit, robots: proof.robots, provenAt: nowSeconds() };
  await savePermit(env, stored, { ...permit, provenAt: 0 });
  return refuse(403, "import_crawl_code_gone", SAYS.gone);
}

const tooSoon = (code, message, seconds) => {
  throw new HttpError(429, message, { headers: { "Retry-After": String(seconds) }, payload: { error: message, code, waitSeconds: seconds } });
};

/** Takes one request off today's budget, and room on the old forum for as many pages as fit in this call. */
function book(env, permit, pages) {
  const now = Date.now();
  const day = utcDay(now);
  const used = permit.day === day ? permit.used : 0;
  if (used >= dailyRequests(env)) tooSoon("import_crawl_budget", SAYS.budget, secondsUntilUtcMidnight(now));
  const first = Math.max(now, permit.nextAt ?? 0);
  if (first - now > CALL_MS) tooSoon("import_crawl_wait", SAYS.wait, Math.ceil((first - now) / MS));
  const gap = gapOf(permit);
  const count = Math.min(pages, 1 + Math.floor((now + CALL_MS - first) / gap));
  return { count, first, gap, permit: { ...permit, day, used: used + 1, nextAt: first + count * gap } };
}

/** One page: { head, bytes }. Whatever went wrong is a word in the head. */
async function fetchPage(env, { base, robots }, engine, { asked, url }) {
  const at = nowSeconds();
  const refused = (error, more = {}) => ({ head: { asked, url, status: 0, at, size: 0, error, ...more } });
  if (!robotsAllow(robots.rules, url)) return refused("robots");
  const next = (target) => {
    const to = readAddress(target, engine, base)?.url;
    // A guest who may not read a page is sent to the sign-in page.
    if (!to) throw new CrawlError(isSameHost(target, base) ? "closed" : "moved");
    if (!robotsAllow(robots.rules, to)) throw new CrawlError("robots");
    return to;
  };
  try {
    const { url: end, response } = await visit(env, url, next, { timeoutMs: PAGE_TIMEOUT_MS });
    const { status } = response;
    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    const stop = async (error, more) => {
      await response.body?.cancel();
      return refused(error, { url: end, status, ...more });
    };
    if (response.headers.get("cf-mitigated") === "challenge") return await stop("guard");
    if (status === 429 || status === 503) return await stop("slow", { wait: askedWait(response) });
    if (status >= 500) return await stop("down");
    if (!READABLE.has(status)) return await stop("gone");
    if (!PAGE_TYPE.test(type.split(";", 1)[0].trim())) return await stop("type");
    if (Number(response.headers.get("content-length")) > MAX_PAGE_BYTES) return await stop("too_big");
    const bytes = await bodyOf(response, MAX_PAGE_BYTES);
    if (bytes.length > MAX_PAGE_BYTES) return refused("too_big", { url: end, status });
    return { head: { asked, url: end, status, type: type.slice(0, 100), at, size: bytes.length }, bytes };
  } catch (error) {
    if (error instanceof CrawlError) return refused(error.code);
    throw error;
  }
}

const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** The old forum asked for a break: nobody asks it anything until then. */
const holdOff = (env, seconds) => db(env).prepare(
  "UPDATE site_settings SET value = json_set(value, '$.nextAt', MAX(COALESCE(json_extract(value, '$.nextAt'), 0), ?)) WHERE key = ?",
).bind(Date.now() + seconds * MS, PERMIT_KEY).run();

/** Fetches the booked pages, two at a time and `gap` apart, and sends each on as it comes. */
function streamPages(env, { count, first, gap, permit }, engine, pages) {
  let isOver = false;
  let slow = null;
  let turn = 0;
  const lane = async (send) => {
    while (turn < pages.length && !isOver) {
      const mine = turn;
      turn += 1;
      if (mine < count && slow === null) await sleep(Math.max(0, first + mine * gap - Date.now()));
      if (isOver) return;
      if (mine >= count || slow !== null) {
        send({ head: { ...pages[mine], status: 0, at: nowSeconds(), size: 0, error: "later", wait: slow ?? 0 } });
        continue;
      }
      const page = await fetchPage(env, permit, engine, pages[mine]);
      if (page.head.error === "slow" && slow === null) {
        slow = page.head.wait;
        if (slow) await holdOff(env, slow);
      }
      send(page);
    }
  };
  return new ReadableStream({
    async start(controller) {
      const send = ({ head, bytes }) => {
        if (isOver) return;
        controller.enqueue(frameHead(head));
        if (bytes?.length) controller.enqueue(bytes);
      };
      try {
        await Promise.all(Array.from({ length: LANES }, () => lane(send)));
        if (!isOver) controller.close();
      } catch {
        // Never the page or its address: they are other people's words.
        console.error("rescue crawl: a call broke off");
        if (!isOver) controller.error(new Error("the crawl broke off"));
        isOver = true;
      }
    },
    cancel() { isOver = true; },
  });
}

async function pages(request, env) {
  const { user } = await startOwnerWrite(request, env, "crawl");
  const body = await readJson(request);
  const { permit, stored } = await readPermit(env, user) ?? refuse(409, "import_crawl_none", SAYS.none);
  if (!permit.provenAt) refuse(403, "import_crawl_unproven", SAYS.unproven);
  const asked = readAsked(body, permit);
  const booked = book(env, await stillProven(env, permit, stored), asked.length);
  await savePermit(env, stored, booked.permit);
  const headers = securityHeaders({ "Content-Type": "application/octet-stream", "Content-Disposition": "attachment", "Cache-Control": "no-store" });
  return new Response(streamPages(env, booked, body.engine, asked), { headers });
}

export const handleImportCrawlRoutes = routesFrom([
  { path: /^\/api\/admin\/import\/crawl\/start$/, POST: start },
  { path: /^\/api\/admin\/import\/crawl\/verify$/, POST: verify },
  { path: /^\/api\/admin\/import\/crawl\/pages$/, POST: pages },
]);
