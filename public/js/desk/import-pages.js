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

// "Bring your community in" from pages somebody saved, or from an old forum
// that is still open (import-crawl.js). Everything is read right here in the
// page; the owner answers what the pages can't say before anything goes up.
import { el } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { device } from "../core/storage.js";
import { crawlBox } from "./import-crawl.js";
import { takeOut } from "./import-packed.js";
import { addressField, agreements, approval, failureText, howFar, progressText, question, uploadIo } from "./import-upload.js";
import { button, count, labelled, muted, picker, statusLine, tick, whileBusy } from "./parts.js";

const FILES = ".html,.htm,.mht,.mhtml,.zip,.warc,.gz,.wacz,.tar,.tgz";
const PAINT_MS = 250;
const markKey = (id) => `wempo:rescue:${id}`;

export const namesIn = (text) => text.split("\n").map((name) => name.trim()).filter(Boolean);

/** The browser's own time zone first, then all the others. */
export function timeZones(own = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  return [...new Set([own, "UTC", ...Intl.supportedValuesOf("timeZone")])];
}

/** What stays behind and how much of it: [[key, how many], ...]. `skipped`: files and pages nobody could open. */
export function leftBehind(found, skipped = 0) {
  const known = found.posts + found.closed + found.waiting + found.takenDown + found.asked;
  return [
    ["import.lost.neverSaved", Math.max(found.topicsNeverSaved, found.promised - known)],
    ["import.pages.closed", found.closed],
    ["import.lost.takenDown", found.takenDown],
    ["import.pages.notUsed", found.broken + found.otherSite + found.unread + skipped],
  ].filter(([, lost]) => lost > 0);
}

/** What would come with these boards ticked, and the posts that were taken down if they're ticked too. */
export function coming(found, openBoards, keepTakenDown) {
  const ticked = found.ask.filter(({ id }) => openBoards.includes(id));
  const sum = (what) => ticked.reduce((all, board) => all + board[what], found[what]);
  return { posts: sum("posts") + (keepTakenDown ? found.takenDown : 0), topics: sum("topics") };
}

/** A short mark of the owner's answers, to tell another day whether they're the same. */
export async function markOf({ openBoards, leaveOut, keepTakenDown, zone }) {
  const text = JSON.stringify([openBoards.toSorted(), leaveOut.names.map((name) => name.toLowerCase()).toSorted(), keepTakenDown, zone?.name ?? ""]);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The questions after the first look. The answer is what runRescue() takes, or null. */
function choices(found, skipped) {
  const total = el("p", { role: "status" });
  const boards = found.ask.map(({ id, name, posts }) => ({ id, ...tick("import-consent", `${name} · ${tn("counts.posts", posts)}`, { name: "openBoard" }) }));
  const ask = question("import-consents", "import.pages.askTitle", "import.pages.askHelp");
  ask.append(...boards.map(({ label }) => label));
  ask.hidden = boards.length === 0;
  const takenDown = tick("import-consent", t("import.pages.takenDown", { count: count(found.takenDown) }), { name: "keepTakenDown" });
  const names = el("textarea", { rows: 4 });
  const noZone = Math.max(found.datesNoZone, found.datesHourOff ?? 0);
  const zone = noZone > 0 && picker(timeZones().map((one) => [one, one.replaceAll("_", " ")]));
  const answers = () => ({
    openBoards: boards.filter(({ box }) => box.checked).map(({ id }) => id), keepTakenDown: takenDown.box.checked, leaveOut: { names: namesIn(names.value) },
    zone: zone ? { name: zone.value } : null,
  });

  const node = el("div", { class: "import-choices", tabindex: "-1" });
  const answer = new Promise((resolve) => {
    const next = button(t("common.next"), "arrow-right", () => resolve(answers()), "button button-primary");
    const paint = () => {
      const { openBoards, keepTakenDown } = answers();
      const { posts, topics } = coming(found, openBoards, keepTakenDown);
      total.textContent = t("import.pages.found", { posts: count(posts), topics: count(topics) });
      next.disabled = posts === 0;
    };
    node.addEventListener("change", paint);
    node.append(total, el("ul", { class: "import-report-reasons" }, leftBehind(found, skipped).map(([key, lost]) => el("li", { text: `${t(key)} · ${count(lost)}` }))), ask,
      ...(found.takenDown > 0 ? [takenDown.label] : []), labelled("import-field", t("import.pages.leaveOut"), names),
      ...(zone ? [labelled("import-field", t("import.pages.zone", { count: count(noZone) }), zone)] : []),
      next, button(t("common.cancel"), "x", () => resolve(null), "button-link"));
    paint();
  });
  return { node, answer };
}

/**
 * The steps for saved pages, like uploadSetup(). `begun` is an import that was
 * cut off: the same files and the same answers carry on. finished() is told
 * once it is open.
 */
export function pagesSetup(finished, begun) {
  let packedId = begun?.id;
  let fileBytes = begun?.fileBytes;
  const name = el("input", { maxLength: 200, value: begun?.name ?? "" });
  const oldSite = addressField(begun?.oldSiteUrl);
  const consent = agreements();
  const needed = [name, ...consent.node.querySelectorAll("input")];
  for (const field of needed) field.required = true;
  const file = el("input", { type: "file", multiple: true, accept: FILES });
  const crawled = crawlBox(() => ({ address: oldSite.value.trim(), consent: consent.given() }));
  const bar = el("progress", { hidden: true });
  const status = statusLine("import-status");
  const asking = el("div");

  /** Shows something the owner answers, with the keyboard on it. */
  const show = async ({ node, answer }) => {
    bar.hidden = true;
    status.textContent = "";
    asking.replaceChildren(node);
    node.tabIndex = -1;
    node.focus();
    const said = await answer;
    asking.replaceChildren();
    bar.hidden = false;
    return said;
  };

  let paintedAt = 0;
  let read = 0; // bytes of the files, this time through them
  let skipped = 0;
  const paint = (progress, size) => {
    if (Date.now() - paintedAt < PAINT_MS) return;
    paintedAt = Date.now();
    const { step, pages, total } = progress;
    if (step === "open") return;
    bar.max = 100;
    if (step === "pack") {
      bar.value = howFar(progress).percent;
      status.textContent = progressText(progress);
      return;
    }
    if (total || size) bar.value = Math.min(100, ((total ? pages / total : read / size)) * 100);
    else bar.removeAttribute("value");
    status.textContent = t("import.pages.reading", { pages: count(pages) });
  };

  const send = async (files, store, size) => {
    const [{ mediaOf, runRescue, sizeOf }, { openSaved }] = await Promise.all([import("../import-readers/pages/rescue-run.js"), import("../import-readers/pages/sources.js")]);
    const open = async function* () {
      read = 0;
      skipped = 0;
      if (files.length) yield* openSaved(files, { onBytes: (bytes) => { read += bytes; }, onSkip: () => { skipped += 1; } });
      if (store) yield* store.pages();
    };
    let mark = "";
    const io = uploadIo((id) => {
      packedId = id;
      fileBytes = size;
      device.set(markKey(id), mark);
    });
    const request = {
      communityName: name.value.trim(), oldSiteUrl: oldSite.value.trim(), consent: consent.given(), fileBytes: size, ...(files.length ? { media: mediaOf(files) } : {}),
      async choose(found) {
        const answers = await show(choices(found, skipped));
        if (!answers) return null;
        mark = await markOf(answers);
        // Other answers make other packs: nothing of the first try may stay between them.
        if (packedId && device.get(markKey(packedId)) !== mark) {
          await takeOut(packedId);
          packedId = undefined;
        }
        request.packedId = packedId;
        return answers;
      },
      approve: (summary) => show(approval(summary)),
    };
    const sent = await runRescue(open, request, io, (progress) => paint(progress, sizeOf(files)));
    if (!sent?.isOpen) return false;
    device.remove(markKey(sent.id));
    await store?.clear();
    return true;
  };

  const stopped = (error) => {
    status.textContent = error?.code === "no_forum_pages" ? t("import.pages.noForum") : failureText(error);
  };
  const start = button(t("import.nodebb.start"), "play", () => whileBusy(start, async () => {
    if (crawled.isRunning()) { status.textContent = t("import.pages.crawlHelp"); return; }
    // Reading can take a while, so what the forum would refuse is said first.
    if (!needed.every((field) => field.reportValidity())) return;
    const files = [...file.files];
    const store = await crawled.store().catch(() => null);
    const pages = await store?.count() ?? 0;
    if (!files.length && !pages) { status.textContent = t("import.pages.files"); return; }
    // The copied pages count as one byte each: enough to tell another set.
    const size = files.reduce((sum, one) => sum + one.size, pages);
    if (packedId && fileBytes > 0 && size !== fileBytes) { status.textContent = t("import.upload.otherFile"); return; }
    bar.hidden = false;
    paintedAt = 0;
    paint({ step: "look", pages: 0 }, size);
    try {
      const isOpen = await send(files, pages ? store : null, size);
      if (isOpen) return void await finished();
      status.textContent = "";
    } catch (error) {
      stopped(error);
    } finally {
      asking.replaceChildren();
      bar.hidden = true;
    }
  }));

  return el("section", { class: "import-step import-upload" },
    el("h3", { icon: "archive", text: `2. ${t("import.pages.source")}` }), muted(t("import.pages.help")),
    labelled("import-field", t("import.upload.name"), name), labelled("import-field", t("import.upload.oldSite"), oldSite), consent.node,
    labelled("import-field", t("import.pages.files"), file), crawled.node, start, bar, status, asking);
}
