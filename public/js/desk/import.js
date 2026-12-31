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

// "Bring your community in": copies the public history of a Discord server or
// an old forum into this one, a bit every day. The server does the work; this page shows how far.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { claimSection } from "./import-claim.js";
import { importSetup, tokenField } from "./import-setup.js";
import { BACKUPS, FORUMS, uploadSetup } from "./import-upload.js";
import { button, count, errorText, labelled, muted, statusLine } from "./parts.js";

const BASE = "/api/admin/import";
const STATUS = `${BASE}/status`;
const POLL_MS = 10_000;
const MB = 1024 * 1024;
const OVER = ["done", "cancelled", "failed"];

// What couldn't come, in groups people understand (the CSV has every one).
const LOST = Object.freeze({
  pictures: ["image_too_big", "image_fetch_failed", "over_size_budget"],
  files: ["file_not_image"],
  extras: ["sticker", "custom_emoji_reaction", "embed", "poll"],
  system: ["system_message", "empty_message"],
  optedOut: ["opted_out"],
  places: ["private_place", "voice_or_call"],
});
const ACT_ICONS = Object.freeze({ go: "play", resume: "play", pause: "pause", cancel: "x" });
const PROBLEMS = Object.freeze({
  forum_refused: "forumRefused", bad_token: "token", token_missing: "token", missing_permission: "permission", not_found: "permission", rate_limited: "slow", discord_down: "slow",
});

/** [[group, how many], ...] without the empty ones; what no group knows is "other". */
export function lostGroups({ missingTotal, missingByReason = {} }) {
  const groups = Object.entries(LOST).map(([group, reasons]) => [group, reasons.reduce((sum, reason) => sum + (Number(missingByReason[reason]) || 0), 0)]);
  const known = groups.reduce((sum, [, lost]) => sum + lost, 0);
  return [...groups, ["other", (Number(missingTotal) || 0) - known]].filter(([, lost]) => lost > 0);
}

const line = (key, values) => el("p", { text: t(key, values) });
const notice = (text) => el("p", { class: "notice", text });
const problem = (code) => notice(t(`import.problem.${PROBLEMS[code] ?? "stopped"}`));
const bar = (done, total) => {
  const most = Math.max(1, total);
  return el("progress", { max: most, value: Math.min(done, most) });
};

const reportParts = (report) => el("div", { class: "import-report" },
  line("import.report.counts", { posts: count(report.posts), members: count(report.members), missing: count(report.missingTotal) }),
  el("ul", { class: "import-report-reasons" }, lostGroups(report).map(([group, lost]) => el("li", { text: `${t(`import.lost.${group}`)} · ${count(lost)}` }))));
const download = () => el("a", { href: `${BASE}/missing.csv`, download: true, text: t("import.report.download") });

function estimate({ source, scan, estimate: guess }) {
  if (!scan || !guess) return [];
  return [
    // NodeBB only tells about people and pictures as the posts come in.
    source === "nodebb" ? line("import.nodebb.found", { posts: count(scan.posts) })
      : line("import.estimate.found", { posts: count(scan.posts), members: count(scan.members), mb: count(Math.round(scan.imageBytes / MB)) }),
    guess.days <= 1 ? line("import.estimate.oneDay") : line("import.estimate.days", { days: count(guess.days) }),
    !guess.fits && notice(t("import.estimate.tooBig", { mb: count(guess.leftOutMb) })),
  ];
}

const STATES = {
  // Cut off part way (the page was closed): the same file carries on.
  uploading: (job, { started, cancel }) => [notice(t("import.uploading")), job.source in BACKUPS && uploadSetup(job.source, started, job), cancel()],
  scanning: ({ source, scanProgress }, { pause, cancel }) => {
    const { counted = 0, units = 0 } = scanProgress ?? {};
    return [line(source === "nodebb" ? "import.nodebb.scanning" : "import.scanning", { done: count(counted), total: count(units) }), bar(counted, units), pause(), cancel()];
  },
  scanned: (job, { act, cancel }) => [...estimate(job), act("import.go", "go"), cancel()],
  importing: ({ report, progress, budget, waitingForBudget, waitingForScanner }, { pause, cancel }) => {
    const total = progress?.totalPosts ?? 0;
    return [
      line("import.importing", { done: count(report?.posts), total: count(total) }),
      bar((report?.posts ?? 0) + (report?.missingTotal ?? 0), total),
      muted(t("import.budget", { used: count(budget?.used), limit: count(budget?.limit) })),
      waitingForBudget && notice(t("import.waiting")), waitingForScanner && notice(t("import.scannerDown")), pause(), cancel(),
    ];
  },
  paused: ({ source, lastError }, { act, cancel }) => {
    // An old forum has no bot, so there is nothing to paste.
    if (source in FORUMS) return [lastError && lastError !== "forum_slow" && problem(lastError), act("import.resume", "resume"), cancel()];
    const token = tokenField();
    return [problem(lastError), labelled("import-field", t("import.token.label"), token),
      act("import.resume", "resume", () => (token.value ? { token: token.value } : {})), cancel()];
  },
  done: ({ report, forumUrl }, { again }) => [line("import.doneText"), report && reportParts(report), download(), claimSection(), el("a", { href: "/", text: forumUrl || "/" }), again()],
  failed: ({ lastError, report }, { again }) => [problem(lastError), ...(report ? [reportParts(report), download()] : []), again()],
  cancelled: ({ report }, { again }) => [notice(t("import.cancelled")), ...(report ? [reportParts(report), download()] : []), again()],
};

function importPage(first) {
  const body = el("div");
  const status = statusLine("import-status");
  let settingUp = false;

  const started = () => {
    settingUp = false;
    return refresh();
  };
  const showSetup = () => {
    settingUp = true;
    body.replaceChildren(importSetup(started));
  };
  const act = (words, path, details = () => ({}), look = undefined) => button(t(words), ACT_ICONS[path], async ({ currentTarget }) => {
    currentTarget.disabled = true;
    status.textContent = "";
    try {
      await api(`${BASE}/${path}`, { method: "POST", body: details() });
    } catch (error) {
      status.textContent = errorText(error, "import.error.generic");
    }
    await refresh();
    currentTarget.disabled = false;
  }, look);
  const controls = {
    act,
    started,
    pause: () => act("import.pause", "pause", undefined, "button-link"),
    cancel: () => act("common.cancel", "cancel", undefined, "button-link"),
    again: () => button(t("import.again"), "refresh-cw", showSetup, "button-link"),
  };
  const paint = (job) => {
    if (settingUp && (!job || OVER.includes(job.status))) return;
    if (!job) return showSetup();
    settingUp = false;
    const parts = (STATES[job.status] ?? STATES.cancelled)(job, controls);
    body.replaceChildren(el("h3", { text: job.communityName || t("admin.section.import") }), ...parts.filter(Boolean));
  };
  async function refresh() {
    try {
      paint((await api(STATUS)).job);
    } catch {
      // The page keeps what it showed; the next turn asks again.
    }
  }

  paint(first.job);
  const page = el("div", { class: "community-import" }, muted(t("import.intro")), notice(t("import.untried")), body, status);
  const timer = setInterval(() => {
    if (!page.isConnected) return clearInterval(timer);
    // A refresh would lose the token, the file or the name somebody is busy with.
    const busy = settingUp || body.querySelector(".import-upload, .import-claim") || body.contains(document.activeElement);
    if (!document.hidden && !busy) refresh();
  }, POLL_MS);
  return page;
}

export const communityImport = { load: (ask) => ask(STATUS), build: importPage };
