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

// Composer nudges (Discourse-parity A25, opt-in module "composer-messages"):
// on the first keystroke in a post's reply box, ask the server once whether
// a gentle hint fits (api/composer-messages.ts) and show it above the box.
// The answer is an id plus at most a username; everything is textContent.
import { api } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const COMPOSER_MESSAGES_MODULE = "composer-messages";
export const composerMessagesOn = (doc = globalThis.document) => siteModuleOptedIn(COMPOSER_MESSAGES_MODULE, doc);
export const composerMessagesPath = (postId         )         => "/api/composer-messages?postId=" + Number(postId);

// messageText(message) -> the hint's text, or "" for anything unknown.
                                                                     

export function messageText(message                                    )         {
  if (message?.id === "dont_feed_the_trolls") return t("composerMessages.dontFeedTheTrolls");
  if (message?.id === "dominating_topic") return t("composerMessages.dominatingTopic");
  if (message?.id === "get_a_room" && typeof message.username === "string" && message.username) {
    return t("composerMessages.getARoom", { name: message.username });
  }
  return "";
}

// createComposerMessage(doc, message) -> the notice element, or null.
export function createComposerMessage(doc          , message                                    )                        {
  const text = messageText(message);
  if (!text) return null;
  const box = doc.createElement("div");
  box.className = "composer-message" + (message?.id === "dont_feed_the_trolls" ? " composer-message-urgent" : "");
  box.setAttribute("role", "status");
  const body = doc.createElement("p");
  body.textContent = text;
  const dismiss = doc.createElement("button");
  dismiss.type = "button";
  dismiss.className = "button-link";
  dismiss.textContent = t("composerMessages.dismiss");
  dismiss.addEventListener("click", () => box.remove());
  box.append(body, dismiss);
  return box;
}

// attachComposerMessages({ panel, postId }) -> a promise for tests; the
// read starts on the first "input" in the panel's textarea and runs once.
                         
                                       
                  
                 
                                               
 

export function attachComposerMessages({ panel, postId, doc = globalThis.document, fetcher = api }               )                       {
  const field = panel?.querySelector("textarea");
  if (!field) return null;
  let asked = false;
  let settle             = () => undefined;
  const done = new Promise      ((resolve) => { settle = resolve; });
  field.addEventListener("input", async () => {
    if (asked) return;
    asked = true;
    try {
      const answer = (await fetcher(composerMessagesPath(postId)))                                               ;
      const notice = createComposerMessage(doc, answer?.message);
      const form = panel?.querySelector("form");
      if (notice && form) form.before(notice);
    } catch {
      // A failed read just means no hint.
    } finally {
      settle();
    }
  });
  return done;
}
