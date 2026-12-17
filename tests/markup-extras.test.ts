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

// Discourse-parity markup (public/js/markup-extras.js, docs/markup.md): the
// four opt-in modules and the typographer setting, their parsers, the
// rendered DOM, the shell's site-modules-on meta, and the safety rules taken
// from Discourse's advisories (no markup can break a body, no HTML from text).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { asFake, makeFakeDocument, toDom, type FakeDocument, type FakeNode } from "./helpers/fake-dom.ts";
import { MODULES, MODULE_OFF } from "../api/core/modules.ts";
import { SETTINGS } from "../api/core/site-settings.ts";
import { siteModuleOptedIn } from "#client/site-modules.js";
import {
  MARKUP_MODULE_IDS, MAX_DETAILS_DEPTH, checklistMarks, extractFootnoteDefs, markupFlags, parseLocalDate,
  splitDetails, toggleChecklistMark, typographer, validTimeZone, type MarkupSegment,
} from "#client/markup-extras.js";
import { renderBodyBlocks } from "#client/render.js";

const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const en = JSON.parse(read("public/locales/en.json"));
const IDS = Object.values(MARKUP_MODULE_IDS);

async function owner(env: TestEnv) {
  const id = await seedUser(env.__sqlite, { username: "o" + Math.floor(Math.random() * 1e9), role: "admin" });
  return forgeSession(env.__sqlite, id);
}
const put = (env: TestEnv, session: ForgedSession, body: unknown) => call(env, "/api/admin/settings", { method: "PUT", session, body });
const shell = async (env: TestEnv) => (await worker.fetch(new Request("https://wempos-forum.com/"), env, {} as unknown as ExecutionContext)).text();

// A fake document whose shell says which opt-in modules are on, plus settings.
function pageWith(on: readonly string[] | null = IDS, settings: Record<string, unknown> = {}) {
  const metas: Record<string, string | null> = { "site-modules-on": on === null ? null : on.join(","), "site-settings": JSON.stringify(settings) };
  return makeFakeDocument({
    querySelector: (selector: string) => {
      const name = /^meta\[name="([^"]+)"\]$/.exec(selector)?.[1];
      return name && metas[name] != null ? { getAttribute: () => metas[name] ?? null } : null;
    },
  });
}

function render(body: string, doc: FakeDocument = pageWith(), options: object = {}) {
  const article = doc.createElement("article");
  renderBodyBlocks({ body }, doc, toDom(article), options as never);
  return article;
}
const detailsAt = (segments: readonly MarkupSegment[], index: number) => {
  const segment = segments[index];
  return segment?.kind === "details" ? segment : assert.fail("no details segment at " + index);
};
const dateAt = (date: string, attrs: string) => (parseLocalDate(date, attrs) ?? assert.fail("a local date")).at;
const at = <T>(items: readonly T[], index: number): T => items[index] ?? assert.fail("nothing at " + index);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const all = (root: FakeNode, tag: string) => {
  const out: FakeNode[] = [];
  const walk = (node: FakeNode) => {
    for (const child of Array.from(node.childNodes ?? []).map(asFake)) {
      if (String(child.tagName ?? "").toUpperCase() === tag) out.push(child);
      walk(child);
    }
  };
  walk(root);
  return out;
};

// ------------------------------------------------------------------ registry

test("registry: the four markup modules use Discourse's plugin names, start off and are opt-in", () => {
  for (const id of ["discourse-details", "footnote", "discourse-local-dates", "checklist"]) {
    const module = MODULES.find((entry) => entry.id === id);
    assert.ok(module, id);
    assert.equal(module.default, MODULE_OFF, id);
    assert.equal(module.client, true, id);
    assert.equal(module.optIn, true, id);
    assert.equal(module.category, "posting", id);
    assert.equal(typeof en[module.labelKey], "string");
    assert.equal(typeof en[module.descriptionKey], "string");
  }
  const typographerSetting = SETTINGS.find((entry) => entry.key === "enable_markdown_typographer") ?? assert.fail("the typographer setting");
  assert.equal(typographerSetting.default, false);
  assert.equal(typographerSetting.public, true);
  for (const key of ["markup.detailsSummary", "markup.footnoteLabel", "markup.footnotes", "markup.localDateTitle",
    "markup.checkDone", "markup.checkTodo"]) assert.equal(typeof en[key], "string", key);
});

test("shell: no site-modules-on meta until the owner turns one on; opt-in modules never ride the off meta", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const before = await shell(env);
  assert.doesNotMatch(before, /name="site-modules-on"/);
  for (const id of IDS) assert.ok(!/name="site-modules-off" content="[^"]*/.exec(before)?.[0].includes(id), id);
  const session = await owner(env);
  assert.equal((await put(env, session, { key: "discourse-details", value: true })).status, 200);
  assert.equal((await put(env, session, { key: "checklist", value: true })).status, 200);
  assert.match(await shell(env), /<meta name="site-modules-on" content="discourse-details,checklist">/);
});

test("siteModuleOptedIn: missing meta means off; the meta names what is on", () => {
  assert.equal(siteModuleOptedIn("footnote", pageWith(null)), false);
  assert.equal(siteModuleOptedIn("footnote", pageWith(["checklist"])), false);
  assert.equal(siteModuleOptedIn("footnote", pageWith(["checklist", "footnote"])), true);
  assert.deepEqual(markupFlags(pageWith(null)),
    { details: false, footnote: false, localDates: false, checklist: false, typographer: false });
  assert.equal(markupFlags(pageWith(null, { enable_markdown_typographer: true })).typographer, true);
});

// ---------------------------------------------------------------- parsers

test("splitDetails: matched pairs only, nesting, fences, depth limit, summary forms", () => {
  assert.deepEqual(splitDetails("a\n[details=\"Spoilers ahead\"]\nb\n[/details]\nc"), [
    { kind: "text", body: "a" },
    { kind: "details", summary: "Spoilers ahead", open: false, children: [{ kind: "text", body: "b" }] },
    { kind: "text", body: "c" },
  ]);
  assert.equal(detailsAt(splitDetails("[details=plain words open]\nx\n[/details]"), 0).summary, "plain words");
  assert.equal(detailsAt(splitDetails("[details=plain words open]\nx\n[/details]"), 0).open, true);
  assert.equal(detailsAt(splitDetails("[details]\nx\n[/details]"), 0).summary, "");
  assert.deepEqual(splitDetails("[details=\"x\"]\nno close"), [{ kind: "text", body: "[details=\"x\"]\nno close" }]);
  assert.deepEqual(splitDetails("```\n[details=\"x\"]\n```\n[/details]"),
    [{ kind: "text", body: "```\n[details=\"x\"]\n```\n[/details]" }]);
  const nested = splitDetails("[details=\"a\"]\n[details=\"b\"]\nx\n[/details]\n[/details]");
  assert.equal(detailsAt(nested, 0).children[0]?.kind, "details");
  const deep = Array.from({ length: MAX_DETAILS_DEPTH + 2 }, () => "[details]").join("\n") + "\nx\n"
    + Array.from({ length: MAX_DETAILS_DEPTH + 2 }, () => "[/details]").join("\n");
  let level = splitDetails(deep);
  let depth = 0;
  while (level.some((segment) => segment.kind === "details")) {
    level = detailsAt(level, level.findIndex((segment) => segment.kind === "details")).children;
    depth += 1;
  }
  assert.equal(depth, MAX_DETAILS_DEPTH);
});

test("extractFootnoteDefs: definition lines leave the body; fenced ones stay", () => {
  const { body, defs } = extractFootnoteDefs("see[^a]\n[^a]: the note\n```\n[^b]: code\n```");
  assert.equal(body, "see[^a]\n```\n[^b]: code\n```");
  assert.deepEqual([...defs], [["a", "the note"]]);
});

test("parseLocalDate: UTC by default, real zones across DST, everything else stays text", () => {
  assert.equal(new Date(dateAt("2026-12-24", " time=18:00")).toISOString(), "2026-12-24T18:00:00.000Z");
  assert.equal(new Date(dateAt("2026-12-24", ' time=18:00 timezone="Europe/Paris"')).toISOString(),
    "2026-12-24T17:00:00.000Z");
  assert.equal(new Date(dateAt("2026-07-01", " time=12:00:30 timezone=Europe/Paris")).toISOString(),
    "2026-07-01T10:00:30.000Z");
  assert.equal(new Date(dateAt("2026-07-01", ' time=09:00 timezone="America/New_York"')).toISOString(),
    "2026-07-01T13:00:00.000Z");
  assert.equal(parseLocalDate("2026-02-30"), null);
  assert.equal(parseLocalDate("2026-12-24", " time=25:00"), null);
  assert.equal(parseLocalDate("2026-12-24", " time=6pm"), null);
  assert.equal(parseLocalDate("2026-12-24", ' timezone="Mars/Olympus"'), null);
  assert.equal(validTimeZone('"><img src=x onerror=alert(1)>'), false);
  assert.equal(validTimeZone("Europe/Paris"), true);
});

test("typographer: quotes, dashes, ellipsis and symbols", () => {
  assert.equal(typographer('she said "hi" -- it\'s fine --- really... (c) (tm)'),
    "she said \u201chi\u201d \u2013 it\u2019s fine \u2014 really\u2026 \u00a9 \u2122");
});

// ------------------------------------------------------------------ render

test("render: modules off (no meta) leave every tag exactly as typed", () => {
  const body = "[details=\"t\"]\nhidden\n[/details]\nnote^[x] [date=2026-12-24] [ ] \"q\" --";
  const article = render(body, pageWith(null));
  assert.equal(all(article, "DETAILS").length, 0);
  assert.equal(all(article, "TIME").length, 0);
  assert.equal(all(article, "INPUT").length, 0);
  assert.ok(article.textContent.includes("[details=\"t\"]"));
  assert.ok(article.textContent.includes("note^[x] [date=2026-12-24] [ ] \"q\" --"));
});

test("render: details becomes <details>/<summary> with the body inside, summary is text only", () => {
  const article = render("[details=\"<img src=x onerror=alert(1)>\" open]\ninside **bold**\n[/details]");
  const [details] = all(article, "DETAILS");
  assert.ok(details);
  assert.equal(details.open, true);
  const [summary = assert.fail("a summary")] = all(details, "SUMMARY");
  assert.equal(summary.textContent, "<img src=x onerror=alert(1)>");
  assert.equal(all(article, "IMG").length, 0);
  assert.ok(details.textContent.includes("inside"));
  assert.equal(all(render("[details]\nx\n[/details]"), "SUMMARY")[0]?.textContent, "markup.detailsSummary");
});

test("render: footnotes number in order, open in place and list under the post; unknown refs stay text", () => {
  const article = render("one^[first note] two[^n] three[^n] four[^missing]\n\n[^n]: named note");
  const buttons = all(article, "BUTTON").filter((button) => button.className === "footnote-button");
  assert.deepEqual(buttons.map((button) => button.textContent), ["1", "2", "2"]);
  const inline = asFake(at(buttons, 0).parentNode?.childNodes[1]);
  assert.equal(inline.hidden, true);
  at(buttons, 0).dispatch("click");
  assert.equal(inline.hidden, false);
  assert.equal(at(buttons, 0).getAttribute("aria-expanded"), "true");
  const [list = assert.fail("the footnote list")] = all(article, "OL").filter((node) => node.className === "md-footnotes");
  assert.deepEqual(Array.from(list.childNodes).map((item) => asFake(item).textContent), ["first note", "named note"]);
  assert.ok(article.textContent.includes("[^missing]"));
  assert.ok(!article.textContent.includes("[^n]: named note"));
});

test("render: local dates become <time> with an ISO datetime; bad ones stay as typed", () => {
  const article = render('meet [date=2026-12-24 time=18:00 timezone="Europe/Paris"] or [date=2026-13-01]');
  const [time = assert.fail("a time element")] = all(article, "TIME");
  assert.equal(time.getAttribute("datetime"), "2026-12-24T17:00:00.000Z");
  assert.ok(time.textContent.length > 0);
  assert.ok(article.textContent.includes("[date=2026-13-01]"));
});

test("render: checklists become disabled checkboxes; [X] is the permanent kind", () => {
  const article = render("- [ ] milk\n- [x] eggs\n- [X] bread\n- [] jam");
  const boxes = all(article, "INPUT");
  assert.deepEqual(boxes.map((box) => box.checked), [false, true, true, false]);
  assert.ok(boxes.every((box) => box.disabled && box.type === "checkbox"));
  assert.ok(at(boxes, 2).className.includes("is-permanent"));
  assert.equal(at(boxes, 0).getAttribute("aria-label"), "markup.checkTodo");
});

test("checklistMarks: reading-order offsets, skipping code, links, details lines and footnote definitions", () => {
  const body = "- [ ] a\n`[ ]` [x](https://x.test)\n```\n[ ]\n```\n[details=\"[ ]\"]\n[x] b [X]\n[/details]\n[^1]: [ ]";
  const marks = checklistMarks(body);
  assert.deepEqual(marks.map((mark) => mark.mark), ["", "x", "X"]);
  const second = marks[1] ?? assert.fail("a second mark");
  assert.equal(body.slice(second.at, second.at + second.length), "[x]");
});

test("toggleChecklistMark: flips only when the mark still matches; [X] never moves", () => {
  assert.equal(toggleChecklistMark("[ ] a\n[x] b", 0, "", true), "[x] a\n[x] b");
  assert.equal(toggleChecklistMark("[ ] a\n[x] b", 1, "x", false), "[ ] a\n[ ] b");
  assert.equal(toggleChecklistMark("[ ] a", 0, "x", false), null, "stale state");
  assert.equal(toggleChecklistMark("[X] a", 0, "x", false), null, "permanent");
  assert.equal(toggleChecklistMark("[ ] a", 3, "", true), null, "no such mark");
});

test("render: the author can tick; each tick saves the whole body through PATCH /api/posts/:id", async () => {
  const calls: [string, { method: string; body: { body: string } }][] = [];
  const request = async (path: string, options: { method: string; body: { body: string } }) => { calls.push([path, options]); };
  const body = "- [ ] milk\n- [x] eggs\n- [X] bread";
  const boxes = all(render(body, pageWith(), { checklist: { postId: 7, body, request } }), "INPUT");
  assert.deepEqual(boxes.map((box) => box.disabled), [false, false, true]);
  at(boxes, 0).checked = true;
  at(boxes, 0).dispatch("change");
  await tick();
  assert.deepEqual(calls[0], ["/api/posts/7", { method: "PATCH", body: { body: "- [x] milk\n- [x] eggs\n- [X] bread" } }]);
  assert.equal(at(boxes, 0).getAttribute("aria-label"), "markup.checkDone");
  at(boxes, 1).checked = false;
  at(boxes, 1).dispatch("change");
  await tick();
  assert.equal(calls[1]?.[1].body.body, "- [x] milk\n- [ ] eggs\n- [X] bread", "builds on the saved body");
});

test("render: a refused save puts the box back; strangers and odd markup stay read-only", async () => {
  const body = "[ ] one";
  const failing = async () => { throw new Error("403"); };
  const [box = assert.fail("a checkbox")] = all(render(body, pageWith(), { checklist: { postId: 1, body, request: failing } }), "INPUT");
  box.checked = true;
  box.dispatch("change");
  await tick();
  assert.equal(box.checked, false);
  assert.equal(box.disabled, false);
  assert.ok(all(render(body), "INPUT").every((input) => input.disabled), "no checklist option = not the author");
  const odd = "^[ ] and [ ]";
  const flagsNoFootnote = pageWith(["checklist"]);
  const inputs = all(render(odd, flagsNoFootnote, { checklist: { postId: 1, body: odd, request: failing } }), "INPUT");
  assert.ok(inputs.length > 0 && inputs.every((input) => input.disabled), "count mismatch: read-only");
});

test("server: only the author's PATCH can change the body ticking relies on", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const authorId = await seedUser(env.__sqlite, { username: "author" + Date.now() });
  const strangerId = await seedUser(env.__sqlite, { username: "stranger" + Date.now() });
  const postId = await seedPost(env.__sqlite, { authorId, body: "[ ] task" });
  const patch = (userId: number) => call(env, "/api/posts/" + postId, {
    method: "PATCH", session: forgeSession(env.__sqlite, userId), body: { body: "[x] task" },
  });
  assert.ok((await patch(strangerId)).status >= 400);
  assert.equal((env.__sqlite.prepare("SELECT body FROM posts WHERE id = ?").get(postId) as { body: string }).body, "[ ] task");
  assert.equal((await patch(authorId)).status, 200);
  assert.equal((env.__sqlite.prepare("SELECT body FROM posts WHERE id = ?").get(postId) as { body: string }).body, "[x] task");
});

test("render: code, inline code and links are never touched; typographer only when its setting is on", () => {
  const body = "```\n[ ] ^[x] \"q\"\n```\nuse `[ ] \"q\"` and [a link](https://example.com/\"x\") \"q\"";
  const off = render(body);
  assert.ok(off.textContent.includes("\"q\""));
  const article = render(body, pageWith(IDS, { enable_markdown_typographer: true }));
  const [pre = assert.fail("a pre block")] = all(article, "PRE");
  assert.ok(pre.textContent.includes("[ ] ^[x] \"q\""));
  const codes = all(article, "CODE").filter((node) => node.parentNode?.tagName !== "PRE");
  assert.ok(codes.some((code) => code.textContent === "[ ] \"q\""));
  assert.equal(all(article, "INPUT").length, 0);
  assert.ok(article.textContent.includes("\u201cq\u201d"));
});

test("render: hostile or broken markup never throws and never makes HTML", () => {
  for (const body of ["^[", "[^]", "[date=]", "[details=\"\n[/details]", "^[^[^[x]]]", "[date=2026-12-24 time=\"18:00\"]",
    "a^[<script>alert(1)</script>]", "[details]\n[details]\n[/details]", "\u0000[ ]\u0000"]) {
    const article = render(body);
    assert.equal(all(article, "SCRIPT").length, 0, body);
  }
});

test("docs: markup.md lists every module and the advisories it answers", () => {
  const doc = read("docs/markup.md");
  for (const id of IDS) assert.ok(doc.includes("`" + id + "`"), id);
  for (const needle of ["enable_markdown_typographer", "CVE-2021-43827", "GHSA-rw96-2xg7-h54g"]) {
    assert.ok(doc.includes(needle), needle);
  }
});
