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

// Fast edit (Discourse-parity A24, Discourse's enable_fast_edit; opt-in
// module "fast-edit"): select a bit of your own post, press Edit, and type
// what it should say instead. Only the selected text changes, and only when
// it appears exactly once in the post's raw text; otherwise the full editor
// opens. Saving goes through the normal author edit (PATCH /api/posts/:id),
// so edit history, edit time limits, the word filter and the length cap
// all still apply. Nothing here renders markup (GHSA-xv43-5gcp-wgw8).
import { t } from "./i18n.js";
import { SPOILER_MASK } from "./markdown.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const FAST_EDIT_MODULE = "fast-edit";
export const fastEditOn = (doc = globalThis.document) => siteModuleOptedIn(FAST_EDIT_MODULE, doc);

// Where the selection sits in the raw body, or null when it can't be found
// exactly once (or holds a masked spoiler we can't map back).
/** Where the picked text sits in the raw body. */
                               
                
              
               
 

export function planFastEdit(rawBody         , selected         )                      {
  const body = String(rawBody ?? "");
  const needle = String(selected ?? "").trim();
  if (!needle || needle.includes(SPOILER_MASK)) return null;
  const start = body.indexOf(needle);
  if (start < 0 || body.indexOf(needle, start + 1) >= 0) return null;
  return { start, end: start + needle.length, text: needle };
}

export const applyFastEdit = (rawBody         , plan              , replacement         )         =>
  String(rawBody).slice(0, plan.start) + String(replacement) + String(rawBody).slice(plan.end);

// The new body, or null when the member cancels or changes nothing.
export function askFastEdit(win                        , rawBody         , plan              )                {
  const answer = win.prompt(t("fastEdit.prompt"), plan.text);
  if (answer === null || answer === plan.text) return null;
  return applyFastEdit(rawBody, plan, answer);
}
