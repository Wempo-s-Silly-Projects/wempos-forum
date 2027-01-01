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

// The old forums that came in as packs: what's in each, the list of what
// couldn't come, and taking one out again.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { withRetry } from "../import-readers/retry.js";
import { readPackedText } from "../shared/packed-rows.js";
import { missingAsCsv } from "../shared/csv.js";
import { button, count, errorText, muted, statusLine, whileBusy } from "./parts.js";

const BASE = "/api/admin/import/packed";

// What couldn't come, in groups people understand (the CSV has every one).
const LOST = Object.freeze({
  pictures: ["image_too_big", "image_fetch_failed", "over_size_budget"],
  files: ["file_not_image"],
  extras: ["sticker", "custom_emoji_reaction", "embed", "poll"],
  system: ["system_message", "empty_message"],
  neverSaved: ["never_saved"],
  takenDown: ["taken_down"],
  optedOut: ["opted_out"],
  places: ["private_place", "voice_or_call"],
});

/** [[group, how many], ...] without the empty ones; what no group knows is "other". */
export function lostGroups({ missingTotal, missingByReason = {} }) {
  const groups = Object.entries(LOST).map(([group, reasons]) => [group, reasons.reduce((sum, reason) => sum + (Number(missingByReason[reason]) || 0), 0)]);
  const known = groups.reduce((sum, [, lost]) => sum + lost, 0);
  return [...groups, ["other", (Number(missingTotal) || 0) - known]].filter(([, lost]) => lost > 0);
}

/** `words` is a sentence with {posts}, {members} and {missing} in it. */
export const reportParts = (words, report) => el("div", { class: "import-report" },
  el("p", { text: t(words, { posts: count(report.posts), members: count(report.members), missing: count(report.missingTotal) }) }),
  el("ul", { class: "import-report-reasons" }, lostGroups(report).map(([group, lost]) => el("li", { text: `${t(`import.lost.${group}`)} · ${count(lost)}` }))));

export function packedReport(words, { posts, members, missing = {} }) {
  return reportParts(words, { posts, members, missingByReason: missing, missingTotal: Object.values(missing).reduce((sum, lost) => sum + lost, 0) });
}

async function missingItems(id) {
  const items = [];
  for (let after = 0; after !== null;) {
    const { pieces, next } = await api(`${BASE}/missing?id=${id}&after=${after}`);
    for (const piece of pieces) items.push(...(await readPackedText(piece)).split("\n").map((line) => JSON.parse(line)));
    after = next;
  }
  return items;
}

async function downloadMissing({ id }) {
  const link = el("a", { download: `missing-${id}.csv`, href: URL.createObjectURL(new Blob([missingAsCsv(await missingItems(id))], { type: "text/csv" })) });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Takes one out. The server does a bit each time it is asked, and a big one is asked more often than a minute allows. */
export async function takeOut(id) {
  for (;;) if (!(await withRetry({}, () => api(`${BASE}/remove`, { method: "POST", body: { id } }))).left) return;
}

/** How far the pictures are, until they're done. */
const pictureLines = (pictures) => (!pictures || pictures.done ? [] : [
  muted(t("import.packed.pictures", { done: count(pictures.tried), total: count(pictures.total) })),
  ...(pictures.waitingForScanner ? [muted(t("import.scannerDown"))] : []),
]);

/** One old forum that is open, or on its way out. changed() is called when it's gone. */
export function packedForum(forum, changed) {
  const status = statusLine("import-status");
  const attempt = (control, run) => whileBusy(control, run).catch((error) => {
    status.textContent = errorText(error, "import.error.generic");
  });
  const remove = button(t(forum.status === "open" ? "import.packed.remove" : "import.packed.keepRemoving"), "trash", () => {
    if (forum.status === "open" && !window.confirm(t("import.packed.removeConfirm", { name: forum.name }))) return undefined;
    status.textContent = t("import.packed.removing");
    return attempt(remove, () => takeOut(forum.id).then(changed));
  }, "button-link");
  const download = button(t("import.report.download"), "download", () => attempt(download, () => downloadMissing(forum)), "button-link");
  return el("section", { class: "import-packed" }, el("h3", { text: forum.name }),
    ...(forum.status === "open" ? [packedReport("import.report.counts", forum.summary), ...pictureLines(forum.pictures), download] : [muted(t("import.packed.removing"))]), remove, status);
}
