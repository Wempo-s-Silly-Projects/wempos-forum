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

// "bring your community in" from an old forum (phpBB, XenForo, Discourse,
// MyBB, Flarum):
// pick the backup file, give the old address, tick the two agreements,
// start. The reader runs right here in the page
// (public/js/import-readers/, built from api/import/forums/), so the dump
// never leaves the owner's computer: only the converted posts go up, in
// pieces, with live counts. Once it says done the page can close and the
// forum's cron writes everything in, day by day.
import { api } from "../api.js";
import { copyText } from "../copy-code.js";
import { t } from "../i18n.js";
import { button, el,                    } from "./community-import-setup.js";

                                                                                
export const FORUM_SOURCES                         = ["phpbb", "xenforo", "discourse", "mybb", "flarum"];
/** What to type, not prose: the same in every language. */
const COMMAND = ["pnpm", "import:run", "backup.sql"];
// Resolved against this module's own URL (public/js/desk/).
const UPLOAD_RUN_URL = "../import-readers/upload-run.js";

                    
                                                                                                                                       
 
                                                                                        
                    
                                                                      
                                                         
 
                       
                                                                  
                                                                           
 
                                                                                                                                             
                                                     

const defaultLoad                = async () => {
  const module                          = await import(UPLOAD_RUN_URL);
  if (typeof module.runUpload !== "function") throw new TypeError("runUpload");
  return module.runUpload             ;
};

/** The page's way of talking to the server: api() for JSON, and api()
 *  with a Blob for the gzip pieces (sent as they are). */
export function uploadIo(request               )           {
  return {
    json: (path, body) => request(path, { method: "POST", body }),
    put: (path, bytes) => request(path, { method: "PUT", body: new Blob([bytes            ], { type: "application/gzip" }), idempotent: true }),
  };
}

export function progressText(p          )         {
  const percent = p.totalBytes > 0 ? Math.min(100, Math.floor((p.bytesRead / p.totalBytes) * 100)) : 0;
  return t("import.upload.progress", {
    pass: p.pass, passes: p.passes, percent, posts: p.posts.toLocaleString(), members: p.members.toLocaleString(),
    missing: p.missing.toLocaleString(), pieces: p.pieces.toLocaleString(),
  });
}

function labelled(document          , text        , control             )                   {
  const label = el(document, "label", undefined, "import-field");
  label.append(el(document, "span", text), control);
  return label;
}

function tick(document          , name        , text        )                                                                   {
  const box = el(document, "input");
  box.type = "checkbox";
  box.name = name;
  const label = el(document, "label", undefined, "import-consent");
  label.append(box, el(document, "span", text));
  return { name, box, label };
}

                                     
                               
                                   
                                 
                                             
                          
                                  
                                                       
                              
                                                                        
                               
                                
 

/** api() errors come translated; a reader failure and anything else get our
 *  own words, never the thrown (English, technical) message. */
export function failureText(error         )         {
  const e = (error && typeof error === "object" ? error : {})                                                           ;
  if (e.code === "backup_unreadable") return t("import.upload.badFile");
  const why = Number(e.status) > 0 && typeof e.message === "string" && e.message ? e.message : t("import.error.generic");
  return t("import.upload.failed", { why });
}

/** "use one command instead": makes the job and its one-time key, then shows
 *  the command and the key once (api/import/upload-key.ts). */
function commandBox(document          , request               , startBody                               , onMade            )              {
  const box = el(document, "details", undefined, "import-command");
  const make = button(document, t("import.command.make"), "button-link");
  const said = el(document, "p", undefined, "import-status");
  said.setAttribute("role", "status");
  make.addEventListener("click", async () => {
    make.disabled = true;
    said.textContent = "";
    try {
      const made = await request                   ("/api/admin/import/upload/start", { method: "POST", body: { ...startBody(), command: true } });
      if (typeof made?.key !== "string") throw new TypeError("key");
      onMade();
      const key = el(document, "input");
      key.readOnly = true;
      key.value = made.key;
      const copy = button(document, t("import.command.copy"), "button-link");
      copy.addEventListener("click", async () => {
        said.textContent = (await copyText(globalThis.navigator?.clipboard, key.value)) ? t("import.notice.copied") : t("import.error.generic");
      });
      const command = el(document, "code", [...COMMAND, globalThis.location?.origin ?? ""].join(" "), "import-command-line");
      make.replaceWith(command, labelled(document, t("import.command.key"), key), copy);
    } catch (error) {
      said.textContent = failureText(error);
      make.disabled = false;
    }
  });
  box.append(el(document, "summary", t("import.command.title")), el(document, "p", t("import.command.help"), "muted"), make, said);
  return box;
}

/** The old-forum steps: file, address, agreements, start + live counts. */
export function createUploadSetup(document          , options                    )              {
  const { source, onStarted } = options;
  const request = options.request ?? api;
  const section = el(document, "section", undefined, "import-step import-upload");
  section.append(el(document, "h3", t("import.upload.title")), el(document, "p", t("import.upload.help"), "muted"));
  const file = el(document, "input");
  file.type = "file";
  file.accept = ".sql,.gz,.tgz,.tar";
  const name = el(document, "input");
  name.maxLength = 200;
  name.value = options.communityName ?? "";
  const oldSite = el(document, "input");
  oldSite.type = "url";
  oldSite.placeholder = "https://";
  oldSite.value = options.oldSiteUrl ?? "";
  const ticks = [tick(document, "ownerOfForum", t("import.upload.ownerOfForum")), tick(document, "membersTold", t("import.consent.membersTold"))];
  const consentBox = el(document, "fieldset", undefined, "import-consents");
  consentBox.append(el(document, "legend", t("import.upload.consent")), ...ticks.map((item) => item.label));
  const start = button(document, t("import.upload.start"));
  const bar = el(document, "progress");
  bar.hidden = true;
  const status = el(document, "p", undefined, "import-status");
  status.setAttribute("role", "status");
  let jobId = options.jobId;
  let fileBytes = options.fileBytes ?? 0;
  const consent = () => ({ ownerOfForum: ticks[0]?.box.checked === true, membersTold: ticks[1]?.box.checked === true });
  start.addEventListener("click", async () => {
    const picked = file.files?.[0];
    if (!picked) { status.textContent = t("import.upload.file"); return; }
    if (jobId && fileBytes > 0 && picked.size !== fileBytes) { status.textContent = t("import.upload.otherFile"); return; }
    start.disabled = true;
    bar.hidden = false;
    status.textContent = t("import.uploading");
    try {
      const run = await (options.load ?? defaultLoad)();
      const io = uploadIo(request);
      // Remember the job as soon as the server made it, so a second press carries on.
      const startOnce           = jobId ? io : {
        ...io,
        json: async (path, body) => {
          const out = await io.json(path, body);
          const id = Number((out                              )?.jobId);
          if (path.endsWith("/start") && id > 0) { jobId = id; fileBytes = picked.size; }
          return out;
        },
      };
      await run(picked, {
        source, communityName: name.value.trim(), oldSiteUrl: oldSite.value.trim(), consent: consent(), ...(jobId ? { jobId } : {}),
      }, startOnce, (p) => {
        bar.max = Math.max(1, p.totalBytes * p.passes);
        bar.value = Math.min(bar.max, p.totalBytes * (p.pass - 1) + p.bytesRead);
        status.textContent = progressText(p);
      });
      onStarted();
    } catch (error) {
      status.textContent = failureText(error);
      start.disabled = false;
    }
  });
  const fields = [labelled(document, t("import.upload.file"), file), labelled(document, t("import.upload.name"), name)];
  if (source !== "discourse") fields.push(labelled(document, t("import.upload.oldSite"), oldSite));
  section.append(...fields, consentBox, start, bar, status);
  if (!options.jobId) {
    section.append(commandBox(document, request, () => ({
      source, communityName: name.value.trim(), oldSiteUrl: oldSite.value.trim(), consent: consent(),
    }), () => { start.disabled = true; }));
  }
  return section;
}
