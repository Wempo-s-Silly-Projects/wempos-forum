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

// Auto-translated posts (owner ask 2026-12-15; it replaces read aloud). A
// post card whose body the on-device detector (lang-detect.js) reads as a
// language other than the interface's asks the worker for a translation
// (GET /api/posts/:id/translation, api/post-translations.ts) once the card
// scrolls near the screen, swaps the translated body in, and adds a note:
// "Translated from Spanish · Show original". The button flips between the
// two; both stay in the page, the one not shown carries `hidden`. Posts in
// the reader's language never leave the browser. The card's raw body
// (article.postBody) is never changed, so editing, quoting and "save as
// text" keep the original. Off with the "translate" module.
import { api, fieldOf } from "./api.js";
import { currentLocale, t } from "./i18n.js";
import { detectLanguage } from "./lang-detect.js";
import { siteModuleOn } from "./site-modules.js";
import { modelLanguage } from "./translate-languages.js";

export const TRANSLATE_CONCURRENCY = 2;
export const TRANSLATE_ROOT_MARGIN = "400px";

                              
               
               
             
 

                                                             
                                                              

                                       
                  
                               
                                                    
                                     
 

                     
                      
                                    
                                    
 

// The language's name in the reader's language ("Spanish", "espagnol"),
// falling back to its code.
export function languageName(code        , locale         = currentLocale())         {
  try {
    const names = new Intl.DisplayNames([locale], { type: "language" });
    return names.of(code) || code;
  } catch {
    return code;
  }
}

// A tiny queue, so a long thread asks a couple of posts at a time.
let running = 0;
const waiting              = [];
function enqueue(task               )                   {
  return new Promise         ((resolve, reject) => {
    waiting.push({ task, resolve, reject });
    pump();
  });
}
function pump()       {
  while (running < TRANSLATE_CONCURRENCY && waiting.length) {
    const item = waiting.shift();
    if (!item) break;
    const { task, resolve, reject } = item;
    running += 1;
    Promise.resolve().then(task).then(resolve, reject).finally(() => {
      running -= 1;
      pump();
    });
  }
}

// A short fingerprint of the body (FNV-1a), so an edited post asks again.
function bodyKey(body        )         {
  let hash = 0x811c9dc5;
  for (let index = 0; index < body.length; index += 1) {
    hash = Math.imul(hash ^ body.charCodeAt(index), 0x01000193) >>> 0;
  }
  return body.length + "." + hash.toString(36);
}

// Answers per post, body and language pair, for this page load only.
// Only a reply with all three strings counts as a translation.
function readTranslation(result         )                     {
  const translation = fieldOf(result, "translation");
  const body = fieldOf(translation, "body");
  const from = fieldOf(translation, "from");
  const to = fieldOf(translation, "to");
  if (typeof body !== "string" || typeof from !== "string" || typeof to !== "string") return null;
  return { body, from, to };
}

const answers = new Map                                     ();
export function fetchTranslation(
  postId                 ,
  body        ,
  from        ,
  to        ,
  request                     = api,
)                              {
  const key = postId + ":" + from + ":" + to + ":" + bodyKey(body);
  let answer = answers.get(key);
  if (!answer) {
    const path = "/api/posts/" + Number(postId) + "/translation?from=" + encodeURIComponent(from)
      + "&to=" + encodeURIComponent(to);
    const pending = enqueue(() => request(path)).then(readTranslation, () => null);
    answers.set(key, pending);
    // A failed or empty answer may be retried on the next render.
    void pending.then((translation) => { if (!translation) answers.delete(key); });
    answer = pending;
  }
  return answer;
}

const setShown = (nodes                        , shown         )       => {
  for (const node of nodes) node.hidden = !shown;
};

// The note under a translated body, with its toggle.
function createNote(
  document          ,
  from        ,
  originals                        ,
  translated                        ,
)              {
  const note = document.createElement("p");
  note.className = "post-translation-note";
  const label = document.createElement("span");
  label.className = "post-translation-label";
  label.textContent = t("render.translatedFrom", { language: languageName(from) });
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "button button-quiet post-translation-toggle";
  const show = (original         )       => {
    setShown(originals, original);
    setShown(translated, !original);
    toggle.setAttribute("aria-pressed", String(original));
    toggle.textContent = original ? t("render.showTranslation") : t("render.showOriginal");
  };
  toggle.addEventListener("click", (event) => {
    event.preventDefault();
    show(toggle.getAttribute("aria-pressed") !== "true");
  });
  note.append(label, document.createTextNode(" · "), toggle);
  show(false);
  return note;
}

// Swaps the translated body in after `nodes` (the rendered original blocks,
// in order, all children of one parent). renderInto(target, body) paints
// body blocks into target exactly like the original.
export function applyTranslation(
  document          ,
  nodes                        ,
  translation                                ,
  renderInto            ,
)                     {
  const last = nodes[nodes.length - 1];
  if (!last?.parentNode || !translation?.body) return null;
  const holder = document.createElement("div");
  renderInto(holder, translation.body);
  // renderInto paints HTML blocks only.
  const translated = Array.from(holder.children                                 );
  if (!translated.length) return null;
  for (const node of translated) node.setAttribute("lang", translation.to);
  // Blocks the original render left hidden (a diagram's source) stay hidden.
  const originals = nodes.filter((node) => !node.hidden);
  const note = createNote(document, translation.from, originals, translated);
  last.after(...translated, note);
  return note;
}

function whenNearScreen(element         , run            )       {
  const Observer = globalThis.IntersectionObserver;
  if (typeof Observer !== "function") {
    run();
    return;
  }
  const observer = new Observer((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    run();
  }, { rootMargin: TRANSLATE_ROOT_MARGIN });
  observer.observe(element);
}

// The render hook (render.js createPostCard). Never throws; a post that
// can't be translated simply stays as written.
export function attachAutoTranslate(
  document          ,
  article         ,
  post                                                     ,
  nodes                                           ,
  renderInto            ,
  {
    locale = currentLocale(), request = api, detect = detectLanguage, moduleOn = siteModuleOn,
  }                       = {},
)       {
  try {
    const body = String(post?.body ?? "");
    const to = modelLanguage(locale);
    const postId = Number(post?.id);
    if (!moduleOn("translate") || !to || !body.trim() || !postId || !nodes?.length) return;
    whenNearScreen(article, async () => {
      try {
        const from = modelLanguage(await detect(body));
        if (!from || from === to) return;
        const translation = await fetchTranslation(postId, body, from, to, request);
        if (translation) applyTranslation(document, nodes, translation, renderInto);
      } catch {
        // The post stays as written.
      }
    });
  } catch {
    // The post stays as written.
  }
}
