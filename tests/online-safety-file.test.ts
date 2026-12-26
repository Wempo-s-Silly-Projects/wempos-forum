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

// The public safety list has to match the code: every row's test, symbol,
// route and proof text exists, every API module is classified, and the
// written page is what the templates give.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  apiModules, build, checkRegistry, checkSurfaces, foldersFrom, loadRegistry, stalePages, type Folders, type Registry, type Safeguard,
} from "../scripts/online-safety.ts";

const registry = loadRegistry();
const first = registry.safeguards[0] as Safeguard;
const withFirst = (change: Partial<Safeguard>): Registry =>
  ({ ...registry, safeguards: [{ ...first, ...change }, ...registry.safeguards.slice(1)] });

function folderWith(t: TestContext, files: Readonly<Record<string, string>>): Folders {
  const source = mkdtempSync(join(tmpdir(), "online-safety-test-"));
  t.after(() => rmSync(source, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(source, name), text);
  return { source, out: join(source, "out") };
}

test("the safety list matches the code and the written page is up to date", async () => {
  const { pages, problems } = await build();
  assert.deepEqual(problems, []);
  assert.deepEqual(stalePages(pages), [], "run pnpm run safety:file");
});

test("the written page is the same every time and lists only what is on", async () => {
  const [one, two] = [await build(), await build()];
  assert.deepEqual([...one.pages], [...two.pages]);
  const page = one.pages.get("safeguards.md") ?? "";
  assert.ok(page.startsWith("<!-- Generated"));
  for (const row of registry.safeguards) assert.equal(page.includes(`<a id="${row.id.toLowerCase()}"></a>`), row.status === "live", row.id);
});

test("a changed or leftover page counts as stale", async () => {
  const { pages } = await build();
  assert.equal(stalePages(new Map([...pages].map(([name, text]) => [name, `${text}x`]))).length, pages.size);
  assert.equal(stalePages(new Map()).length, pages.size);
});

test("a new API module has to say what member content it carries", () => {
  assert.deepEqual(checkSurfaces(registry.surfaces), []);
  assert.match(checkSurfaces(registry.surfaces, [...apiModules(), "api/brand-new.ts"]).join(), /api\/brand-new\.ts: not in surfaces\.json/);
  assert.match(checkSurfaces({ ...registry.surfaces, "api/gone.ts": { surfaces: [], content: "x" } }).join(), /not in the code/);
});

test("a row is refused when what it names isn't in the code", () => {
  const cases: readonly (readonly [Partial<Safeguard>, RegExp])[] = [
    [{ test: { ...first.test, name: "no test has this title" } }, /no test titled/],
    [{ code: [{ file: first.code[0]?.file ?? "", symbol: "noSuchThing" }] }, /doesn't declare noSuchThing/],
    [{ routes: ["GET /api/no-such-route"] }, /route not found/],
    [{ proof: { ...first.proof, find: "this text is nowhere" } }, /proof text occurs 0 times/],
    [{ proof: { ...first.proof, find: "const " } }, /proof text occurs \d+ times/],
    [{ kinds: ["made-up"] }, /unknown kind/],
    [{ status: "switch-off", switch: "made-up" }, /not a module or a setting/],
    [{ status: "switch-off", switch: "polls" }, /on by default/],
    [{ id: registry.safeguards[1]?.id ?? "" }, /used twice/],
  ];
  for (const [change, problem] of cases) assert.match(checkRegistry(withFirst(change)).join("\n"), problem);
});

test("a template with an unknown token or row is refused", async (t) => {
  for (const token of ["nope", "safeguards:kind=made-up", "rows:S-made-up", `rows:${first.id},S-made-up`]) {
    const { problems } = await build(folderWith(t, { "page.md": `{{${token}}}` }));
    assert.match(problems.join(), /unknown/, token);
  }
});

test("another folder can add templates, rows and tokens", async (t) => {
  const folders = folderWith(t, {
    "page.md": `{{rows:${first.id},S-extra}} {{hello:you}} {{count:live}}`,
    "safeguards.json": JSON.stringify([{ ...first, id: "S-extra" }]),
    "tokens.ts": "export default () => ({ problems: [], link: () => null, token: (name) => (name === 'hello:you' ? 'hi' : null) });\n",
  });
  const { pages, problems } = await build(folders);
  assert.deepEqual(problems, []);
  const live = registry.safeguards.filter((row) => row.status === "live").length;
  assert.ok(pages.get("page.md")?.endsWith(
    `[${first.id}](safeguards.md#${first.id.toLowerCase()}) (on), [S-extra](safeguards.md#s-extra) (on) hi ${live + 1}\n`,
  ));
  assert.throws(() => foldersFrom({ source: folders.source }), /go together/);
});

test("a row in unreleased.json is labelled, never counted, and has to exist", async (t) => {
  const template = `{{rows:${first.id}}} {{count:live}} {{count:unreleased}}\n\n{{safeguards:all}}`;
  const { pages, problems } = await build(folderWith(t, { "page.md": template, "unreleased.json": JSON.stringify([first.id]) }));
  assert.deepEqual(problems, []);
  const live = registry.safeguards.filter((row) => row.status === "live").length;
  const page = pages.get("page.md") ?? "";
  assert.ok(page.includes(`#${first.id.toLowerCase()}) (not live yet) ${live - 1} 1\n`));
  assert.ok(page.indexOf("not in the version people use yet") < page.indexOf(`<a id="${first.id.toLowerCase()}"></a>`));
  assert.match(checkRegistry({ ...registry, unreleased: ["S-made-up"] }).join(), /S-made-up: in unreleased\.json but not in the list/);
});
