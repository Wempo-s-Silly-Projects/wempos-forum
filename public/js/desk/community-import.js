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

// "bring your community in" (owner only): the desk page. With no import
// yet it shows the setup steps (community-import-setup.ts); after that it
// follows the job: scanning, the plain estimate + go, the progress bar,
// paused (paste a new token), and the end report with the missing list.
// Polls /api/admin/import/status every 10 s while the page is visible.
import { api } from "../api.js";
import { t } from "../i18n.js";
import { button, createImportSetup, el,                    } from "./community-import-setup.js";
import { createClaimSection } from "./community-import-claim.js";
import { createNodebbSetup, createUploadSetup, FORUM_SOURCES,                  } from "./community-import-upload.js";

export const IMPORT_STATUS_PATH = "/api/admin/import/status";
const POLL_MS = 10_000;
const MB = 1024 * 1024;

                                                                                      
                                                                                                                  
                            
             
                 
                  
                     
                      
                         
                            
                                                                                       
                                                           
                             
                                                                         
                                           
                             
                            
                         
                    
 
                                                       

const num = (value         )         => (Number(value) || 0).toLocaleString();
/** Missing-item reasons, grouped for the page (the CSV keeps each one). */
const LOST_GROUPS                                                    = [
  ["import.lost.pictures", ["image_too_big", "image_fetch_failed", "over_size_budget"]],
  ["import.lost.files", ["file_not_image"]],
  ["import.lost.extras", ["sticker", "custom_emoji_reaction", "embed", "poll"]],
  ["import.lost.system", ["system_message", "empty_message"]],
  ["import.lost.optedOut", ["opted_out"]],
  ["import.lost.places", ["private_place", "voice_or_call"]],
];

function estimateLines(document          , job           )                {
  const scan = job.scan;
  const estimate = job.estimate;
  if (!scan || !estimate) return [];
  const mb = Math.round(scan.imageBytes / MB);
  const lines = [
    // NodeBB only tells us about pictures and members as the posts come in.
    el(document, "p", job.source === "nodebb" ? t("import.nodebb.found", { posts: num(scan.posts) }) : t("import.estimate.found", { posts: num(scan.posts), members: num(scan.members), mb: num(mb) })),
    el(document, "p", estimate.days <= 1 ? t("import.estimate.oneDay") : t("import.estimate.days", { days: num(estimate.days) })),
  ];
  if (!estimate.fits) lines.push(el(document, "p", t("import.estimate.tooBig", { mb: num(estimate.leftOutMb) }), "notice"));
  return lines;
}

function errorKey(code                           )         {
  if (code === "forum_refused") return "import.problem.forumRefused";
  if (code === "bad_token" || code === "token_missing") return "import.problem.token";
  if (code === "missing_permission" || code === "not_found") return "import.problem.permission";
  if (code === "rate_limited" || code === "discord_down") return "import.problem.slow";
  return "import.problem.stopped";
}

function reportList(document          , report        )              {
  const list = el(document, "div", undefined, "import-report");
  list.append(el(document, "p", t("import.report.counts", { posts: num(report.posts), members: num(report.members), missing: num(report.missingTotal) })));
  const reasons = el(document, "ul", undefined, "import-report-reasons");
  const byReason = report.missingByReason ?? {};
  let grouped = 0;
  const line = (key        , count        )       => { if (count > 0) reasons.append(el(document, "li", t(key) + " · " + num(count))); };
  for (const [key, codes] of LOST_GROUPS) {
    const count = codes.reduce((sum, code) => sum + (Number(byReason[code]) || 0), 0);
    grouped += count;
    line(key, count);
  }
  line("import.lost.other", (Number(report.missingTotal) || 0) - grouped);
  list.append(reasons);
  return list;
}

function downloadLink(document          )                    {
  const link = el(document, "a", t("import.report.download"));
  link.href = "/api/admin/import/missing.csv";
  link.setAttribute("download", "");
  return link;
}

                                                                                                                                                      

const isForum = (source         )                        => FORUM_SOURCES.includes(source               );

function actionButton(view      , text        , path        , body                                = () => ({}), className = "button")                    {
  const b = button(view.document, text, className);
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await view.request(path, { method: "POST", body: body() });
    } catch (error) {
      b.title = error instanceof Error ? error.message : "";
    }
    await view.refresh();
  });
  return b;
}

const pause = (view      ) => actionButton(view, t("import.pause"), "/api/admin/import/pause", undefined, "button-link");
const cancel = (view      ) => actionButton(view, t("common.cancel"), "/api/admin/import/cancel", undefined, "button-link");

function progressBar(document          , done        , total        )                      {
  const bar = el(document, "progress");
  bar.max = Math.max(1, total);
  bar.value = Math.min(done, bar.max);
  return bar;
}

function jobView(view      , job           )                {
  const { document } = view;
  const title = el(document, "h3", job.communityName || t("admin.section.import"));
  switch (job.status) {
    case "uploading": {
      // Cut off part way (page closed): the same file again carries on.
      const again = isForum(job.source)
        ? [createUploadSetup(document, { source: job.source, request: view.request, onStarted: () => void view.refresh(), jobId: job.id, communityName: job.communityName ?? "", fileBytes: job.fileBytes ?? 0, oldSiteUrl: job.oldSiteUrl ?? "" })]
        : [];
      return [title, el(document, "p", t("import.uploading"), "notice"), ...again, cancel(view)];
    }
    case "scanning":
      return [title, el(document, "p", t(job.source === "nodebb" ? "import.nodebb.scanning" : "import.scanning", { done: num(job.scanProgress?.counted), total: num(job.scanProgress?.units) })),
        progressBar(document, job.scanProgress?.counted ?? 0, job.scanProgress?.units ?? 1), pause(view), cancel(view)];
    case "scanned":
      return [title, ...estimateLines(document, job),
        actionButton(view, t("import.go"), "/api/admin/import/go"), cancel(view)];
    case "importing": {
      const total = job.progress?.totalPosts ?? 0;
      const done = (job.report?.posts ?? 0) + (job.report?.missingTotal ?? 0);
      const parts = [title, el(document, "p", t("import.importing", { done: num(job.report?.posts), total: num(total) })),
        progressBar(document, done, total),
        el(document, "p", t("import.budget", { used: num(job.budget?.used), limit: num(job.budget?.limit) }), "muted")];
      if (job.waitingForBudget) parts.push(el(document, "p", t("import.waiting"), "notice"));
      return [...parts, pause(view), cancel(view)];
    }
    case "paused": {
      const token = el(document, "input");
      token.type = "password";
      token.autocomplete = "off";
      const label = el(document, "label", undefined, "import-field");
      label.append(el(document, "span", t("import.token.label")), token);
      // A backup import has no bot: nothing to paste to carry on.
      const noBot = isForum(job.source) || job.source === "nodebb";
      const problem = noBot && (!job.lastError || job.lastError === "forum_slow") ? [] : [el(document, "p", t(errorKey(job.lastError)), "notice")];
      return [title, ...problem, ...(noBot ? [] : [label]),
        actionButton(view, t("import.resume"), "/api/admin/import/resume", () => (token.value ? { token: token.value } : {})), cancel(view)];
    }
    case "done": {
      const forum = el(document, "a", job.forumUrl || "/");
      forum.href = "/";
      const again = button(document, t("import.again"), "button-link");
      again.addEventListener("click", view.showSetup);
      return [title, el(document, "p", t("import.doneText")), ...(job.report ? [reportList(document, job.report)] : []), downloadLink(document), createClaimSection(document, view.request), forum, again];
    }
    default: {
      const again = button(document, t("import.again"), "button-link");
      again.addEventListener("click", view.showSetup);
      const said = job.status === "failed" ? t(errorKey(job.lastError)) : t("import.cancelled");
      return [title, el(document, "p", said, "notice"), ...(job.report ? [reportList(document, job.report), downloadLink(document)] : []), again];
    }
  }
}

export function createImportPanel(data                                 , document          , request                = api)              {
  const panel = el(document, "div", undefined, "community-import");
  const body = el(document, "div");
  panel.append(el(document, "p", t("import.intro"), "muted"), body);
  const forumUrl = globalThis.location?.origin ?? "";
  let setupOpen = false;
  const started = ()       => { setupOpen = false; void view.refresh(); };
  const forumSteps = (source        )              => (source === "nodebb"
    ? createNodebbSetup(document, request, started)
    : createUploadSetup(document, { source: isForum(source) ? source : "phpbb", request, onStarted: started }));
  const paint = (job                  )       => {
    if (setupOpen && (!job || ["done", "cancelled", "failed"].includes(job.status))) return;
    setupOpen = false;
    body.replaceChildren(...(job ? jobView(view, job) : [createImportSetup(document, request, forumUrl, () => { setupOpen = false; void view.refresh(); }, forumSteps)]));
  };
  const view       = {
    document,
    request,
    refresh: async () => {
      try {
        paint((await request              (IMPORT_STATUS_PATH))?.job ?? null);
      } catch {
        // A missed poll is fine: the next one tries again.
      }
    },
    showSetup: () => {
      setupOpen = true;
      body.replaceChildren(createImportSetup(document, request, forumUrl, () => { setupOpen = false; void view.refresh(); }, forumSteps));
    },
  };
  paint(data?.job ?? null);
  const timer = setInterval(() => {
    if (!panel.isConnected) { clearInterval(timer); return; }
    if (document.visibilityState === "visible" && !setupOpen && body.querySelector(".import-setup, .import-upload, .import-claim") === null) void view.refresh();
  }, POLL_MS);
  return panel;
}
