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

// Small helpers for the deep-page2 checks: a page of the staff's desk or of a
// member's settings drawn on its own, with the forum's answers played, so one
// check can look at states that take a real forum weeks to get into.
/* global document */
import { onAPage, switchOn } from "./deep-page1-kit.js";
import { eventually } from "./kit.js";

const readBody = (request) => {
  try {
    return request.postDataJSON();
  } catch {
    return request.postDataBuffer();
  }
};

/**
 * Plays the forum's answers on this page. answer({ method, path, body }) gives
 * the data, or [status, data]; undefined leaves it to the real forum. Gives
 * back a growing list of what the page asked for and got played.
 */
async function playing(page, answer) {
  const asked = [];
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    const call = { method: request.method(), path: pathname + search, body: readBody(request) };
    const said = await answer(call);
    if (said === undefined) return route.fallback();
    asked.push(call);
    const [status, json] = Array.isArray(said) ? said : [200, said];
    return route.fulfill({ status, json });
  });
  return asked;
}

/** What went to the forum to change something, as "METHOD path" and the body. */
export const sentOf = (asked) => asked.filter(({ method }) => method !== "GET").map(({ method, path, body }) => [`${method} ${path}`, body]);
export const lastSent = (asked) => sentOf(asked).at(-1);

const QUIET_MS = 80;

/** Counts this page's questions to the forum, so a check can tell when it's done. */
const countAsks = () => {
  const ask = globalThis.fetch;
  const asks = globalThis.pageAsks = { open: 0, last: 0 };
  const ended = () => {
    asks.open -= 1;
    asks.last = performance.now();
  };
  globalThis.fetch = (...words) => {
    asks.open += 1;
    const answer = ask(...words);
    answer.then(ended, ended);
    return answer;
  };
};

/** Waits until the page is done asking: a page that still draws itself again would wipe out what a check puts there. */
const isQuiet = (page) => eventually("the page is done asking the forum", () => page.evaluate((quiet) => {
  const asks = globalThis.pageAsks;
  return !asks || (asks.open === 0 && performance.now() - asks.last > quiet);
}, QUIET_MS));

/** Puts what a function of a page file makes on the page: file is a path under /js/, words what the function gets. */
export const draw = async (page, file, name, ...words) => {
  await isQuiet(page);
  await page.evaluate(putOnPage, { file, name, words });
};

const putOnPage = async (call) => {
  const part = (await import(`/js/${call.file}.js`))[call.name];
  const made = await (typeof part === "function" ? part : part.build)(...call.words);
  document.querySelector("#main-content").replaceChildren(...[made].flat(Infinity).filter(Boolean));
};

/** Waits until something says exactly this. */
export async function says(locator, words, what = "") {
  let seen;
  await eventually(() => `${what} should say "${words}", says "${seen}"`, async () => {
    seen = (await locator.textContent())?.trim();
    return seen === words;
  });
}

export const textsOf = async (locator) => (await locator.allTextContents()).map((text) => text.trim());

/** Waits until the list of texts is exactly this. */
export async function lists(locator, wanted, what = "") {
  let seen;
  await eventually(() => `${what} should list ${JSON.stringify(wanted)}, lists ${JSON.stringify(seen)}`, async () => {
    seen = await textsOf(locator);
    return JSON.stringify(seen) === JSON.stringify(wanted);
  });
}

/** The line under the header, once it says this. */
export const isSaid = (page, words) => says(page.locator("#status-message"), words, "the line under the header");
export const isRefused = (page, words) => says(page.locator("#error-message"), words, "the error line");

export const press = (within, name) => within.getByRole("button", { name, exact: true }).click();

/** The next question the browser asks, answered: true, false, null or a text. Gives back the question, or fails when none comes. */
export async function answersNext(person, answer) {
  const { page } = person;
  page.removeAllListeners("dialog");
  const dialog = await page.waitForEvent("dialog");
  const asked = { words: dialog.message(), usual: dialog.defaultValue() };
  if (answer === null || answer === false) await dialog.dismiss();
  else await dialog.accept(answer === true ? undefined : answer);
  return asked;
}

/** Makes this page think somebody is signed in, for what only looks at who that is. */
export const pretendUser = (page, user) => page.evaluate(async (who) => {
  (await import("/js/core/state.js")).state.user = who;
}, user);

/** A page of its own with played answers and every optional module off: check(page, asked, person). */
export const onAPlayedPage = (label, answer, check, options) => onAPage(label, async (page, person) => {
  const asked = await playing(page, answer);
  await switchOn(page);
  await page.addInitScript(countAsks);
  await page.evaluate(countAsks);
  await check(page, asked, person);
}, options);


/** Draws a whole page of a page file, the way the router would: context is what the page gets, like { user, route }. */
export async function drawPage(page, file, name, context = {}) {
  await isQuiet(page);
  await page.evaluate(openOnPage, { file, name, context });
}

const openOnPage = async (call) => {
  const { PAGES } = await import(`/js/${call.file}.js`);
  const main = document.querySelector("#main-content");
  main.replaceChildren();
  globalThis.leavesDrawnPage?.abort();
  globalThis.leavesDrawnPage = new AbortController();
  await PAGES[call.name]({ main, signal: globalThis.leavesDrawnPage.signal, user: null, route: {}, ...call.context });
};

/** Changes the forum's own settings for this page only. */
export const useSettings = (page, settings) => page.evaluate((changed) => {
  const meta = document.querySelector('meta[name="site-settings"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "site-settings" }));
  meta.content = JSON.stringify(changed);
}, settings);

/** Fills fields by the end of their id or their name: { "#id": "words" }. */
export async function fills(within, fields) {
  for (const [where, words] of Object.entries(fields)) await within.locator(where).fill(words);
}
