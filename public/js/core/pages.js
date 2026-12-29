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

// Who draws which page and who answers which button. Every area (read, write,
// members, desk, online, fun) lists its modules and the names in them; a module
// is fetched the first time one of its names is needed.
//
// An area's index.js:
//   export default {
//     modules: [[() => import("./post.js"), { pages: ["post"], actions: ["quote"], forms: ["post-edit"] }]],
//     onStart(),            once, before the first page; nobody waits for it
//     onSession(user),      every time we know who's looking (null for a guest)
//     onSignOut(),          forget what this browser kept for the member
//     onPageFailure({ main, route, error, signal, user }),  true: it drew something instead
//     afterPage(main),      a page was drawn
//     onClick(event),       true: this click is dealt with
//     beforeAction(button)  may answer a function to run after the button's action
//   }
// A module exports PAGES, ACTIONS and FORMS, with exactly the names listed.

const EXPORTS = Object.freeze({ pages: "PAGES", actions: "ACTIONS", forms: "FORMS" });

export function createRegistry(areas, { onHookError }) {
  const owners = { pages: new Map(), actions: new Map(), forms: new Map() };
  for (const [load, names] of areas.flatMap(({ modules = [] }) => modules)) {
    const module = { load, reply: null };
    for (const [kind, list] of Object.entries(names)) {
      for (const name of list) {
        if (owners[kind].has(name)) throw new Error(`two modules list ${kind}: ${name}`);
        owners[kind].set(name, module);
      }
    }
  }

  // A fetch that failed (offline, a release in between) is tried again next time.
  function open(module) {
    module.reply ??= module.load().catch((error) => {
      module.reply = null;
      throw error;
    });
    return module.reply;
  }

  return {
    /** The function behind a name (kind: pages, actions or forms), or null when nobody lists it. */
    async find(kind, name) {
      const module = owners[kind].get(name);
      return module ? (await open(module))[EXPORTS[kind]][name] : null;
    },
    /** Calls a hook of every area. One area's trouble isn't the others'. */
    async tell(hook, ...details) {
      return Promise.all(areas.map(async (area) => {
        try {
          return await area[hook]?.(...details);
        } catch (error) {
          onHookError(hook, error);
          return undefined;
        }
      }));
    },
    /** Like tell, but one after the other, until an area answers something. Not waited for. */
    ask(hook, ...details) {
      for (const area of areas) {
        const answer = area[hook]?.(...details);
        if (answer) return answer;
      }
      return null;
    },
  };
}
