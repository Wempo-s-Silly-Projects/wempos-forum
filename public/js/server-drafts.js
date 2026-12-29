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

// Server-side drafts (Discourse-parity A23, module server-drafts, off by
// default): mirrors a composer's draft to /api/drafts/<key> so it follows the
// member to another device. The local IndexedDB draft (drafts.ts) still
// restores first and instantly; the server copy replaces it only when it is
// newer and the member hasn't typed yet. Every request is best-effort: a
// failed sync never touches the composer.
import { api } from "./api.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const SERVER_DRAFTS_MODULE = "server-drafts";
// Longer than the local 400 ms autosave: one request per pause, not per word.
export const SERVER_DRAFT_SAVE_DELAY_MS = 1500;

                                                                                                          

                       
               
                  
 

                       
                  
                
 

                                     
                        
                                
              
                                    
                                        
                         
                 
 

const defaultRequest               = (path, init) => api(path, init);
const mirrors = new WeakMap                              ();

export const serverDraftsOn = (doc          )          => Boolean(siteModuleOptedIn(SERVER_DRAFTS_MODULE, doc));

// The server key is the browser key without its prefix and account scope
// (the session already says whose draft it is).
export const serverDraftKey = (formName        , postId         , board                = null)         =>
  formName + ":" + (postId ?? "new") + (board ? ":" + board : "");

export const serverDraftPath = (key        )         => "/api/drafts/" + encodeURIComponent(key);

function readDraft(answer         )                     {
  const draft = (answer                                                            )?.draft;
  const savedAt = Number(draft?.savedAt);
  if (!draft || typeof draft.body !== "string" || !Number.isFinite(savedAt)) return null;
  return { body: draft.body, savedAt };
}

// Wires one composer. Resolves once the server copy has been checked (tests
// await it; the composer doesn't need to).
export async function attachServerDrafts({
  form, textarea, key, local, onRestore, request = defaultRequest, delay = SERVER_DRAFT_SAVE_DELAY_MS,
}                    )                {
  const path = serverDraftPath(key);
  let timer                                           ;
  let live = true;
  let restoring = false;
  const send = (init                                    )       => {
    request(path, init).catch(() => null);
  };
  const push = ()       => {
    if (!live) return;
    const body = textarea.value;
    // An untouched board template isn't a draft (same rule as drafts.ts).
    if (form.dataset.untouchedText && body === form.dataset.untouchedText) send({ method: "DELETE" });
    else send({ method: "PUT", body: { body } });
  };
  const schedule = ()       => {
    clearTimeout(timer);
    if (live) timer = setTimeout(push, delay);
  };
  textarea.addEventListener("input", () => {
    if (!restoring) schedule();
  });
  mirrors.set(form, {
    discard() {
      clearTimeout(timer);
      send({ method: "DELETE" });
    },
    clear() {
      live = false;
      clearTimeout(timer);
      send({ method: "DELETE" });
    },
  });
  const before = textarea.value;
  let draft                    ;
  try {
    draft = readDraft(await request(path));
  } catch {
    return;
  }
  if (!live) return;
  const localAt = local?.savedAt ?? 0;
  if (draft && draft.savedAt > localAt && textarea.value === before && draft.body !== before) {
    restoring = true;
    textarea.value = draft.body;
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    restoring = false;
    onRestore?.(draft.savedAt);
  } else if (local && textarea.value.trim() && (!draft || draft.savedAt < localAt)) {
    // This device has the newer copy: send it up so the next one sees it.
    schedule();
  }
}

// "discard draft" on the restored-draft notice: the server copy goes, the
// composer keeps syncing whatever the member types next.
export function discardServerDraft(form                                    )       {
  if (form) mirrors.get(form)?.discard();
}

// After a successful send: delete the server copy and stop syncing this form.
export function clearServerDraft(form                                    )       {
  if (!form) return;
  mirrors.get(form)?.clear();
  mirrors.delete(form);
}
