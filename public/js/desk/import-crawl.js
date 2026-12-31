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

// "Is the old forum still open?": the owner proves it's theirs, then this
// browser copies it page by page, the way a visitor sees it. The pages wait in
// this browser (crawl-store.js), so a closed page carries on another day.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { currentLocale, t, tPlain } from "../core/i18n.js";
import { button, count, errorText, labelled, muted, statusLine, whileBusy } from "./parts.js";

const BASE = "/api/admin/import/crawl";
const ERROR = "import.error.generic";
/** The list of what's left can be long, so it isn't saved after every page. */
const SAVE_EVERY = 10;
const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** 90 -> "2 minutes", 9000 -> "3 hours", in the reader's language. */
export function duration(seconds, locale = currentLocale()) {
  const [unit, size] = seconds > 2 * HOUR ? ["hour", HOUR] : ["minute", MINUTE];
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(Math.max(1, Math.ceil(seconds / size)));
}

/** Copies pages into `store` until there are none left or `signal` says stop. True when it's over. */
export async function copyPages(pages, state, store, signal) {
  let unsaved = 0;
  try {
    for await (const page of pages) {
      await store.keep(page);
      unsaved += 1;
      if (unsaved >= SAVE_EVERY) {
        await store.keepState(state);
        unsaved = 0;
      }
      if (signal.aborted) break;
    }
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    await store.keepState(state);
  }
  return state.isOver;
}

const sleepUntil = (signal) => (ms) => new Promise((resolve, reject) => {
  const stop = () => reject(signal.reason);
  if (signal.aborted) return stop();
  signal.addEventListener("abort", stop, { once: true });
  setTimeout(() => {
    signal.removeEventListener("abort", stop);
    resolve();
  }, ms);
});

const codeLine = (words, code) => labelled("import-field", words, el("input", { readOnly: true, value: code }));

/** The two ways to show that the forum is theirs. */
const proofSteps = ({ file, meta }) => [
  codeLine(t("import.pages.proofFile", { address: file.address }), file.text),
  codeLine(tPlain("import.pages.proofTag"), `<meta name="${meta.name}" content="${meta.content}">`),
];

/**
 * The part of the page that copies a forum. details() answers { address,
 * consent }. store() answers the open store, for whoever reads the pages later.
 */
export function crawlBox(details) {
  const progress = el("p", { class: "import-crawl-progress" });
  const bar = el("progress", { hidden: true });
  const status = statusLine("import-status");
  const proof = el("div", { class: "import-crawl-proof", tabindex: "-1", hidden: true });
  let opening = null;
  let state = null;
  let running = null; // the AbortController of a crawl that is on its way

  const store = () => (opening ??= import("../import-readers/pages/crawl-store.js").then(({ openCrawlStore }) => openCrawlStore()));
  const attempt = (control, run) => whileBusy(control, async () => {
    status.textContent = "";
    await run().catch((error) => { status.textContent = errorText(error, ERROR); });
  });

  const paint = (now) => {
    bar.hidden = !state;
    prove.hidden = Boolean(running || state?.isOver);
    pause.hidden = !running;
    resume.hidden = Boolean(running) || !state || state.isOver;
    forget.hidden = Boolean(running) || !state;
    progress.textContent = "";
    if (!now) return;
    const { pages, pagesLeft, secondsLeft } = now;
    bar.max = Math.max(1, pages + pagesLeft);
    bar.value = pages;
    progress.textContent = t("import.pages.copied", { address: state.base, done: count(pages), left: count(pagesLeft) }) + (pagesLeft ? ` · ${duration(secondsLeft)}` : "");
  };

  const listen = (now) => {
    // Another page of the forum is showing: this one can't be paused anymore.
    if (!node.isConnected) return running?.abort();
    paint(now);
    status.textContent = now.waiting ? t("import.pages.waiting", { time: duration(now.waitMs / 1000) }) : "";
    return undefined;
  };

  async function crawlOn() {
    const [{ crawl, crawlProgress }, { ENGINES }, generic, kept] = await Promise.all([
      import("../import-readers/pages/crawl.js"), import("../import-readers/pages/engines/index.js"), import("../import-readers/pages/engines/generic.js"), store(),
    ]);
    running = new AbortController();
    const { signal } = running;
    const sleep = sleepUntil(signal);
    const io = {
      now: () => Date.now(), sleep,
      pages: async (asked) => (await api(`${BASE}/pages`, { method: "POST", body: asked, as: "blob", signal })).stream(),
    };
    paint(crawlProgress(state));
    pause.focus();
    try {
      while (!signal.aborted) {
        try {
          const isOver = await copyPages(crawl({ state, readers: [...ENGINES, generic], io, onProgress: listen }), state, kept, signal);
          if (isOver) status.textContent = t("import.pages.crawlOver", { missing: count(state.closed.length + state.blocked.length + state.failed.length) });
          break;
        } catch (error) {
          if (error?.code !== "budget") throw error;
          status.textContent = t("import.waiting");
          await sleep(Math.max(error.waitMs, MINUTE * 1000));
        }
      }
    } catch (error) {
      if (!signal.aborted) status.textContent = error?.name === "CrawlStopped" && !error.cause ? t("import.problem.forumRefused") : errorText(error?.cause ?? error, ERROR);
    } finally {
      running = null;
      paint(crawlProgress(state));
    }
  }

  const check = button(t("import.token.check"), "check", () => attempt(check, async () => {
    const [proven, { newCrawl }, kept] = await Promise.all([api(`${BASE}/verify`, { method: "POST" }), import("../import-readers/pages/crawl.js"), store()]);
    if (state?.base === proven.base) Object.assign(state, { robots: proven.robots, gapMs: proven.gapMs });
    else {
      await kept.clear();
      state = newCrawl(proven);
    }
    proof.hidden = true;
    crawlOn();
  }));
  const prove = button(t("common.next"), "arrow-right", () => attempt(prove, async () => {
    proof.replaceChildren(...proofSteps(await api(`${BASE}/start`, { method: "POST", body: details() })), check);
    proof.hidden = false;
    proof.focus();
  }));
  const pause = button(t("import.pause"), "pause", () => running?.abort(), "button-link");
  const resume = button(t("import.resume"), "play", () => attempt(resume, async () => { crawlOn(); }), "button-link");
  const forget = button(t("common.remove"), "trash", () => attempt(forget, async () => {
    await (await store()).clear();
    state = null;
    paint();
  }), "button-link");
  const node = el("details", { class: "import-command import-crawl" }, el("summary", { text: t("import.pages.crawlTitle") }), muted(t("import.pages.crawlHelp")),
    prove, proof, progress, bar, pause, resume, forget, status);

  /** What an earlier visit left here. */
  const found = store().then(async (kept) => {
    state = await kept.state();
    if (!state) return;
    const { crawlProgress } = await import("../import-readers/pages/crawl.js");
    node.open = true;
    paint(crawlProgress(state));
  }).catch(() => undefined); // no room or not allowed: files still work
  paint();
  return { node, store, isRunning: () => running !== null, ready: found };
}
