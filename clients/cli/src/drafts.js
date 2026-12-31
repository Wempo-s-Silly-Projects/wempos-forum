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

// What you were writing in your editor when it didn't go up. It's kept on this
// computer, and on the forum too where that's on, for your other devices.
import { recall, remember } from "./keep.js";
import { Oops } from "./oops.js";

const MODULE = "server-drafts";
const PATH = "/api/drafts/{key}";

const local = (cli) => recall(cli.site, cli.forum.me).drafts ?? {};
const isShared = async (cli) => cli.has("PUT", PATH) && Boolean((await cli.siteFacts()).modules?.includes(MODULE));

/** Asks the forum about its copy. Trouble there is fine: there's one here. */
async function there(cli, key, request) {
  if (!(await isShared(cli))) return null;
  try {
    return (await cli.forum.ask({ ...request, path: PATH.replace("{key}", encodeURIComponent(key)) })).body;
  } catch (error) {
    if (error instanceof Oops) return null;
    throw error;
  }
}

/** Keeps `text` under a name like "reply:42", the website's own names. "" throws it away. */
export async function keepDraft(cli, key, text) {
  if (!cli.forum.me) return;
  remember(({ drafts = {} }) => {
    const others = Object.entries(drafts).filter(([name]) => name !== key);
    return { drafts: Object.fromEntries(text ? [...others, [key, text]] : others) };
  }, cli.site, cli.forum.me);
  await there(cli, key, text ? { method: "PUT", json: { body: text } } : { method: "DELETE" });
}

/** The draft with that name, or "". */
export async function takeDraft(cli, key) {
  if (!cli.forum.me) return "";
  const kept = local(cli)[key] ?? (await there(cli, key, { method: "GET" }))?.draft?.body;
  return typeof kept === "string" ? kept : "";
}
