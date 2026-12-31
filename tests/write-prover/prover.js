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
import { RULES, UNSETTLED } from "./rulebook.js";
import { PEOPLE, VIEWERS, addSiblings, addTwins, browserHeaders, changedColumns, membersIn, rowsOf, strangersRows, trying, wentWithParent } from "./world.js";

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

/** Somebody the rulebook lets through, so that only the gate can say no. */
export function somebodyAllowed(action) {
  if (RULES[action].guessers) return [RULES[action].guessers[0], "theirs"];
  for (const side of ["mine", "theirs"]) {
    const by = VIEWERS.find((name) => RULES[action][side].includes(name) && !UNSETTLED[action]?.includes(name));
    if (by) return [by, side];
  }
  return null;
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
 * "theirs" (it's another member's). `headers(all)` and `spoil(body)` may change what the browser sends.
 */
export async function attempt(action, by, side = "theirs", { headers = (all) => all, spoil = (body) => body, limitersRefuse = false, withBystander = false } = {}) {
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
    if (withBystander && !recipe.forAll) twins = new Map([...addTwins(changes), ...addSiblings(changes)]);
    wrote = made;
    const own = valueOf(recipe.headers, asker) ?? {};
    return {
      isGuest: by === "guest", method, path: address(path, made),
      body: spoil(made.body ?? valueOf(recipe.body, { ...made, by })),
      headers: headers({ ...(recipe.noBrowser ? {} : browserHeaders(by)), ...own }),
    };
  }, { limitersRefuse, web: recipe.web, after: () => recipe.after?.(wrote, asker) });
  const others = result.changes.filter(({ key }) => uninvolved.has(key) || (twins.has(key) && !wentWithParent(twins.get(key), result.changes)));
  return { ...result, touched: involved ? [...others, ...strangersRows(result.changes, involved)] : others };
}

/** What works once is used up when somebody tries it, also when the answer is no. A sign-in key counts how often it was used. */
const isUsedUp = (change) => (["totp_challenges", "webauthn_challenges"].includes(change.table) && change.op === "removed")
  || (change.table === "totp_used_steps" && change.op === "added")
  || (change.table === "passkeys" && change.op === "changed" && changedColumns(change).every((name) => ["counter", "last_used_at"].includes(name)));
const CLOSED = 503;

/** Did it do anything a refusal may not do? */
export const didSomething = ({ status, changes, sent }) => (status < 300 ? changes : changes.filter((change) => !isUsedUp(change))).length > 0 || sent.length > 0 || (status >= 500 && status !== CLOSED);
export const wentThrough = ({ status }) => status >= 200 && status < 300;
