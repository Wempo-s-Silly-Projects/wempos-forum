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

// Asks one action as one viewer and says what really happened.
import { RECIPES } from "./recipes.js";
import { PEOPLE, addTwins, browserHeaders, membersIn, rowsOf, strangersRows, trying, wentWithParent } from "./world.js";

/** "/api/x/:id/y/:id?post" and { id, second, query } to a real address. */
function address(path, made) {
  const params = { ...made };
  const filled = path.split("?")[0].replace(/:(\w+)/g, (_, name) => {
    const value = params[name];
    if (value === undefined || value === null) throw new Error(`${path}: nothing for :${name}`);
    if (name === "id") params.id = params.second;
    return encodeURIComponent(String(value));
  });
  return made.query ? `${filled}?${new URLSearchParams(made.query)}` : filled;
}

/** The same thing once more, belonging to a member who has nothing to do with it. Of some things there can only be one: then there's none. */
async function bystanderRows(recipe, taken) {
  const { id } = PEOPLE.bystander;
  try {
    return (await rowsOf(() => recipe.make?.({ by: "bystander", me: id, whose: id }), taken)).rows;
  } catch (error) {
    if (error.code === "ERR_SQLITE_ERROR") return [];
    throw error;
  }
}

const valueOf = (part, ...given) => (typeof part === "function" ? part(...given) : part);

/**
 * Does `action` as `by`. `side` is "mine" (the thing is the asker's own) or
 * "theirs" (it's another member's). `headers(all)` may spoil what the browser sends.
 */
export async function attempt(action, by, side = "theirs", { headers = (all) => all, limitersRefuse = false, withBystander = false } = {}) {
  const recipe = RECIPES[action];
  const [method, path] = action.split(" | ")[0].split(" ");
  const me = PEOPLE[by]?.id ?? null;
  const asker = { by, me, whose: side === "mine" ? me : PEOPLE.other.id };
  let uninvolved = new Set();
  let twins = new Map();
  let involved = null;
  let wrote = {};
  const result = await trying(async (ask) => {
    if (recipe.before) {
      const early = await ask({ ...recipe.before, headers: browserHeaders("owner") });
      if (early.status >= 300) throw new Error(`${action}: the step before it said ${early.status} ${early.text}`);
    }
    const { result: made = {}, rows, changes } = await rowsOf(() => recipe.make?.(asker));
    if (withBystander && !recipe.oneTarget) uninvolved = new Set(await bystanderRows(recipe, rows));
    if (withBystander && !recipe.forAll) involved = new Set([me, asker.whose, made.id, made.userId, ...(recipe.about ?? []), ...membersIn(changes)]);
    if (withBystander && !recipe.forAll) twins = addTwins(changes);
    wrote = made;
    const own = valueOf(recipe.headers, asker) ?? {};
    return {
      method, path: address(path, made),
      body: made.body ?? valueOf(recipe.body, { ...made, by }),
      headers: headers({ ...(recipe.noBrowser ? {} : browserHeaders(by)), ...own }),
    };
  }, { limitersRefuse, after: () => recipe.after?.(wrote, asker) });
  const others = result.changes.filter(({ key }) => uninvolved.has(key) || (twins.has(key) && !wentWithParent(twins.get(key), result.changes)));
  return { ...result, touched: involved ? [...others, ...strangersRows(result.changes, involved)] : others };
}

/** A code step that ran out is thrown away when somebody tries it. */
const isSweepingUp = ({ table, op }) => table === "totp_challenges" && op === "removed";

/** Did it do anything a refusal may not do? */
export const didSomething = ({ status, changes, sent }) => (status < 300 ? changes : changes.filter((change) => !isSweepingUp(change))).length > 0 || sent.length > 0 || (status >= 500);
export const wentThrough = ({ status }) => status >= 200 && status < 300;
