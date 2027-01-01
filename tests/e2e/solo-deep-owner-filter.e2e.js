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

// The word filter, closely: which disguises it sees through, which words it
// leaves alone, where it runs, and what the list keeps. Made-up words only.
// Alone, because there is one list for everybody.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { asks, isTold, newMember, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { postAs } from "./kit.js";
import { cleanUp, deskPage, ownerAtDesk } from "./owner-kit.js";
import { callAs } from "./people.js";

after(closeBrowser);

const FILTER = "/api/admin/filter";
const hashes = (count) => "#".repeat(count);

// Ordinary words that the built-in list would hit by accident, one of them stretched.
const ORDINARY = "a shirt, the annals and some rapping (count+=2)";
// What somebody writes -> what everybody reads, with the list below.
const LIST = ["zorvex", "plimar", "grumb*", "zub\\,tal", "shirt", "vurmo", "vuurmo", "gloopa", "\\b(qy+)+z", "\\bVyrn[ao]x", `\\bj${"abcdefghijklmnopq".split("").join("+")}+z`].join("\n");
const SAMPLES = [
  ["zorvex ZorVex", `${hashes(6)} ${hashes(6)}`],
  ["my_zorvex_thing", `my_${hashes(6)}_thing`],
  ["prezorvexing prezorvex zorvexing", "prezorvexing prezorvex zorvexing"],
  ["zorvex00 11zorvex", "zorvex00 11zorvex"],
  ["vyrnox and VYRNAX", `${hashes(6)} and ${hashes(6)}`],
  ["z0rvex", hashes(6)],
  ["plim\u0430r", hashes(6)],
  ["pl\u00EDmar", hashes(6)],
  ["zor\u200Bvex", hashes(7)],
  ["z.o.r.v.e.x", hashes(11)],
  ["zooorvex", hashes(8)],
  ["zorvqex", hashes(7)],
  ["wonderful zo rv ex", `wonderful ${hashes(8)}`],
  ["wonderful z o r v e x", `wonderful ${hashes(11)}`],
  ["the grumbles", `the ${hashes(8)}`],
  ["zub,tal but not tal", `${hashes(7)} but not tal`],
  ["a horse in a shirt", `a horse in a ${hashes(5)}`],
  ["look \u{1F595}\u{1F3FD} up", "look # up"],
  // Two entries that differ only in how often a letter comes.
  ["vurm0 vuurm0", `${hashes(5)} ${hashes(6)}`],
  ["gl0pa gl0opa", `gl0pa ${hashes(6)}`],
  // "To do" is no swear.
  ["\u5E79\u4EC0\u9EBC", "\u5E79\u4EC0\u9EBC"],
  // These two entries could take ages on a long text, so they're never used.
  ["qyqyz", "qyqyz"],
  ["jabcdefghijklmnopqz", "jabcdefghijklmnopqz"],
];

test("the filter sees through disguises, leaves ordinary words alone, and reaches polls, names and branding", async () => {
  const [owner, me, reader] = [await openOwner(), await newMember("filtered"), await newMember("filterreader")];
  const before = await asks(owner, "GET", FILTER);
  try {
    await withPeople("the filter", [owner, me.person, reader.person], async () => {
      assert.equal(JSON.stringify(before.words).includes("zorvex"), false);
      const plain = await postAs(me.person, ORDINARY);
      assert.equal((await asks(reader.person, "GET", `/api/posts/${plain}`)).body, ORDINARY, "an ordinary word is masked");
      for (const pronouns of ["shirt", "annals", "rapping"]) await asks(me.person, "PUT", "/api/me/pronouns", { pronouns });
      await asks(owner, "PUT", FILTER, { words: LIST });

      const id = await postAs(me.person, SAMPLES.map(([written]) => written).join("\n\nthen\n\n"));
      const read = (await asks(reader.person, "GET", `/api/posts/${id}`)).body.split("\n\nthen\n\n");
      assert.deepEqual(read, SAMPLES.map(([, want]) => want));

      await asks(me.person, "POST", `/api/posts/${id}/poll`, { question: "zorvex or not?", options: ["zorvex", "tea"] }, 201);
      const { poll } = await asks(reader.person, "GET", `/api/posts/${id}`);
      assert.deepEqual([poll.question, poll.options.map(({ label }) => label)], [`${hashes(6)} or not?`, [hashes(6), "tea"]]);
      await isTold(me.person, 400, "can't be used here", "PUT", "/api/me/pronouns", { pronouns: "prezorvexing" });
      await asks(me.person, "PUT", "/api/me/pronouns", { pronouns: "preglopaing" });
      // A name can't be masked, so it's refused, also in the middle of a word.
      const tag = (slug, label) => isTold(owner, 400, "that tag is not allowed.", "POST", "/api/admin/tags", { slug, label });
      await tag("prezorvexing", "fine");
      await tag("fine-enough", "PreZorvexing");

      // Branding and rules go through it too, up to exactly their limits.
      const longName = unique("club").padEnd(60, "v");
      const branding = (fields, status = 200) => asks(owner, "POST", "/api/admin/branding", { name: "", tagline: "", footer: "", ...fields }, status);
      try {
        const saved = await branding({ name: longName, tagline: "come see zorvex", footer: "f".repeat(200) });
        assert.deepEqual([saved.name, saved.tagline, saved.footer.length], [longName, `come see ${hashes(6)}`, 200]);
        for (const [field, words, value] of [["name", "60 characters or fewer", `${longName}v`], ["tagline", "120 characters or fewer", "t".repeat(121)],
          ["footer", "200 characters or fewer", "f".repeat(201)], ["name", "a single line", "one\ntwo"]]) {
          await isTold(owner, 400, words, "POST", "/api/admin/branding", { name: "", tagline: "", footer: "", [field]: value });
        }
        assert.equal((await asks(reader.person, "GET", "/api/branding")).name, longName, "a refused name changes nothing");
        assert.equal((await asks(reader.person, "GET", "/api/about")).name, longName);
      } finally {
        await branding({});
      }
      const { rules } = await asks(owner, "GET", "/api/rules");
      try {
        const saved = await asks(owner, "POST", "/api/rules", { rules: `no zorvex here ${"r".repeat(20 * 1024 - 15)}` });
        assert.equal(saved.rules.length, 20 * 1024, "20 KiB fit");
        await isTold(owner, 413, "20 KiB or smaller", "POST", "/api/rules", { rules: "r".repeat(20 * 1024 + 1) });
        const now = (await asks(reader.person, "GET", "/api/rules")).rules;
        assert.ok(now.startsWith(`no ${hashes(6)} here rr`) && now.length === 20 * 1024, "a refused text changes nothing");
      } finally {
        await asks(owner, "POST", "/api/rules", { rules });
      }
    });
  } finally {
    await cleanUp((person) => callAs(person, "PUT", FILTER, { words: before.words }));
  }
});

test("the list takes no doubles and no more than it can hold, and the desk says how much is in it", async () => {
  const owner = await ownerAtDesk("owner-filter-list");
  const before = await asks(owner, "GET", FILTER);
  const visitor = await Person.open("filter-names");
  try {
    await owner.run("filter-list", async () => {
      await asks(owner, "PUT", FILTER, { words: "zorvex\r\nPlimar  \n\n" });
      const saved = await asks(owner, "GET", FILTER);
      assert.deepEqual([saved.words, saved.source, saved.totalEntries], ["zorvex\nPlimar", "database", 2]);
      assert.ok(Math.abs(Date.parse(saved.updatedAt) - Date.now()) < 120_000);
      // One is new, twice; one is on the list in other letters.
      const added = await asks(owner, "POST", `${FILTER}/entries`, { entries: "quabble, Quabble\nPLIMAR" });
      assert.deepEqual([added.added, added.skipped, added.totalEntries], [1, 2, 3]);
      assert.equal((await asks(owner, "GET", FILTER)).words, "zorvex\nPlimar\nquabble");
      await isTold(owner, 400, "paste at least one entry", "POST", `${FILTER}/entries`, { entries: " ,\n " });
      await isTold(owner, 413, "256 KiB or smaller", "PUT", FILTER, { words: "z".repeat(256 * 1024 + 1) });
      assert.equal((await asks(owner, "GET", FILTER)).totalEntries, 3, "a refused list changes nothing");
      await deskPage(owner, "filter", "word filter");
      await owner.page.getByText("3 entries · last saved").waitFor();
      assert.equal(await owner.page.inputValue("#filter-list"), "zorvex\nPlimar\nquabble");
      await owner.expectClean("the filter list");
      await visitor.goto("/about");
      await isTold(visitor, 400, "that username isn't allowed", "POST", "/api/auth/register", {
        username: "xquabblex", password: "correct horse battery staple 42", age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true },
      });
    });
  } finally {
    await visitor.close();
    await cleanUp((person) => callAs(person, "PUT", FILTER, { words: before.words }));
  }
});
