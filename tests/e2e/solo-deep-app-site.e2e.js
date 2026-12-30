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

// What the owner picks for every page, so these run alone and put it back:
// the banner, the chips over the feed, the links in the footer, a board's
// starting text, and translations made in the browser.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser, Person } from "./browser.js";
import { guest } from "./deep-app-kit.js";
import { DAY, asks, newMember, putPosts, saysNo } from "./deep-read-kit.js";
import { answering, card, eventually, unique } from "./kit.js";
import { cleanUp } from "./owner-kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";
import { withSettings } from "./visitor-kit.js";

after(closeBrowser);

test("the banner: no reply or hidden post, no spoilers in it, closing one doesn't close the next, and hiding the post takes it down", async () => {
  const { person: me, id } = await newMember("bannered");
  const { person: foe, id: foeId } = await newMember("bannerno");
  const admin = await Person.open("admin_c", "admin_c");
  try {
    await me.run("deep-app-banner", async () => {
      const words = unique("big news");
      const [first, second, hidden] = await putPosts([
        { by: id, body: `${words} the killer is ||the butler|| ok`, age: DAY }, { by: id, body: `${words} ${"long ".repeat(80)}`, age: DAY },
        { by: id, body: unique("taken away"), age: DAY, hidden: true },
      ]);
      const [reply] = await putPosts([{ by: id, under: first, body: unique("an answer") }]);
      for (const person of [me, foe, admin]) await person.goto("/tags");
      const path = "/api/admin/banner";
      await saysNo(admin, "PUT", path, { postId: reply }, 400, /^only a post can be the banner, not a reply\.$/);
      await saysNo(admin, "PUT", path, { postId: hidden }, 400, /^that post is hidden, so it can't be the banner\.$/);
      await saysNo(admin, "PUT", path, { postId: String(first) }, 400, /^send the post's id as a number\.$/);
      await asks(admin, "PUT", path, { postId: first });
      const { banner } = await asks(me, "GET", "/api/banner");
      assert.equal(banner.postId, first);
      assert.ok(banner.excerpt.startsWith(`${words} the killer is `) && banner.excerpt.endsWith(" ok") && !banner.excerpt.includes("butler"), banner.excerpt);

      const bar = me.page.locator(".site-banner");
      await me.goto("/tags");
      await bar.waitFor();
      assert.deepEqual([await bar.getAttribute("aria-label"), await bar.locator(".site-banner-text").textContent(), await bar.locator("a").getAttribute("href")],
        [say("banner.label"), banner.excerpt, `/posts/${first}`]);
      await bar.getByRole("button", { name: say("banner.dismiss") }).click();
      await bar.waitFor({ state: "detached" });
      const reload = async () => {
        const answered = me.page.waitForResponse((answer) => new URL(answer.url()).pathname === "/api/banner");
        await me.goto("/tags");
        await answered;
        await me.settle();
      };
      await reload();
      assert.equal(await bar.count(), 0, "it stays closed");
      await asks(admin, "PUT", path, { postId: second });
      await me.goto("/tags");
      await bar.waitFor();
      const long = await bar.locator(".site-banner-text").textContent();
      assert.ok(long.length <= 281 && long.length > 200, `another banner shows, cut short: ${long.length}`);

      await asks(foe, "POST", `/api/users/${id}/block`);
      assert.equal((await asks(foe, "GET", "/api/banner")).banner, null, "not from somebody you blocked");
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", second]);
      assert.equal((await asks(foe, "GET", "/api/banner")).banner, null);
      await reload();
      assert.equal(await bar.count(), 0, "a hidden post is no banner");
      await me.expectClean("banners");
      assert.ok(foeId > 0);
    });
  } finally {
    await foe.close();
    await admin.close();
    await cleanUp((owner) => callAs(owner, "DELETE", "/api/admin/banner"));
  }
});

test("the owner's own chips over the feed: in their order, member pages for members only, and the feed they start on", async () => {
  const chipsOf = async (person, path = "/") => {
    await person.goto(path);
    await person.page.locator(".feed-views .feed-view").first().waitFor();
    return person.page.locator(".feed-views .feed-view").evaluateAll((all) => all.map((chip) => [chip.textContent, chip.getAttribute("href"), chip.getAttribute("aria-current")]));
  };
  const [active, newest, saved, own] = ["feed.viewActive", "feed.viewNewest", "nav.savedPosts", "feed.myPosts"].map((key) => say(key));
  const { person: me } = await newMember("chips");
  const visitor = await guest("chips-guest");
  try {
    await me.run("deep-app-chips", async () => {
      await withSettings({ top_menu: "posted|new|categories|bookmarks|latest", default_homepage: "" }, async () => {
        assert.deepEqual(await chipsOf(me), [[own, "/mine", null], [newest, "/?view=new", "page"], [saved, "/bookmarks", null], [active, "/?view=latest", null]]);
        assert.deepEqual(await chipsOf(visitor), [[newest, "/?view=new", "page"], [active, "/?view=latest", null]], "a guest has no pages of their own");
        assert.deepEqual((await chipsOf(me, "/?view=latest")).map(([, , current]) => current), [null, null, null, "page"]);
        assert.deepEqual(await chipsOf(me, "/c/general"), [[newest, "/c/general?view=new", null], [active, "/c/general", "page"]], "a board starts with the active ones");
      });
      await withSettings({ top_menu: "bookmarks|new|latest", default_homepage: "latest" }, async () => {
        assert.deepEqual(await chipsOf(me), [[saved, "/bookmarks", null], [newest, "/?view=new", null], [active, "/", "page"]], "the start page wins over the first chip");
      });
      await withSettings({ top_menu: "bookmarks|posted", default_homepage: "" }, async () => {
        assert.deepEqual((await chipsOf(visitor)).map(([label]) => label), [active, newest], "never without a feed");
        assert.deepEqual((await chipsOf(me)).map(([label]) => label), [active, newest, saved, own]);
      });
      await me.expectClean("chips");
    });
  } finally {
    await visitor.close();
  }
});

test("the owner's terms, privacy and faq links: https or a page here, and nothing that carries a login", async () => {
  const { person: me } = await newMember("footer");
  const owner = await Person.open("legal-owner", "owner");
  try {
    await me.run("deep-app-legal", async () => {
      const links = async () => {
        await me.goto("/tags");
        await me.page.locator(".legal-links a").first().waitFor();
        return me.page.locator(".legal-links a").evaluateAll((all) => all.map((link) => [link.textContent, link.getAttribute("href"), link.rel]));
      };
      const always = [[say("shell.copyright"), "/copyright", ""], [say("shell.takeItDown"), "/take-it-down", ""]];
      await owner.goto("/tags");
      for (const value of ["http://example.org/terms", "https://me:pw@example.org/", "https://me@example.org/", "//example.org/", "javascript:alert(1)", "/\\example.org"]) {
        await asks(owner, "PUT", "/api/admin/settings", { key: "tos_url", value }, 400);
      }
      assert.deepEqual(await links(), [[say("shell.terms"), "/terms", ""], [say("shell.privacy"), "/privacy", ""], ...always]);
      await withSettings({ tos_url: "https://example.org/terms", privacy_policy_url: "", faq_url: "/rules" }, async () => {
        assert.deepEqual(await links(), [[say("shell.terms"), "https://example.org/terms", "noopener noreferrer"], [say("shell.faq"), "/rules", ""], ...always]);
      });
      await me.expectClean("the footer");
    });
  } finally {
    await owner.close();
  }
});

test("a board's starting text goes into an empty box, changes with the board, and never replaces your own words without asking", async () => {
  const { person: me } = await newMember("templated");
  const admin = await Person.open("admin_c", "admin_c");
  const path = "/api/admin/board-templates?board=";
  const boards = { general: "what's up:\n", help: "what did you try?\n" };
  try {
    await admin.goto("/tags");
    for (const [board, template] of Object.entries(boards)) await asks(admin, "PUT", path + board, { template: template.trim() });
    await me.run("deep-app-templates", async () => {
      const page = me.page;
      const field = page.locator("#post-create-new-body");
      const holds = (what, text) => eventually(what, async () => (await field.inputValue()) === text);
      const pick = (board) => page.locator("form:has(#post-create-new-body)").locator('select[name="board"]').selectOption(board);
      await me.goto("/");
      await holds("the general text", boards.general.trim());
      assert.equal(await page.locator(".board-template-status").textContent(), say("boardTemplates.added"));
      await pick("help");
      await holds("the help text", boards.help.trim());
      assert.equal(await page.locator(".board-template-status").textContent(), say("boardTemplates.swapped"));
      await field.fill("my own words");
      await pick("general");
      assert.equal(await field.inputValue(), "my own words", "yours stay");
      const reset = page.locator(".board-template-reset");
      const answer = async (yes) => {
        const words = await answering(me, [yes], async () => {
          const asked = page.waitForEvent("dialog");
          await reset.click();
          return (await asked).message();
        });
        assert.equal(words, say("boardTemplates.resetConfirm"));
      };
      await answer(false);
      assert.equal(await field.inputValue(), "my own words", "no means no");
      await answer(true);
      await holds("the general text again", boards.general.trim());
      await me.expectClean("starting texts");
    });
  } finally {
    await admin.close();
    await cleanUp(async (owner) => {
      for (const board of Object.keys(boards)) await callAs(owner, "DELETE", path + board);
    });
  }
});

test("a translation made in the browser only hands over the prose: code, addresses, names and spoilers stay as they are", async () => {
  const { person: me, id } = await newMember("ondevice");
  await me.run("deep-app-on-device", async () => {
    const page = me.page;
    const file = (name) => ({ name, hash: "0".repeat(64) });
    await page.route(/\/api\/translate-models\/index$/, (route) => route.fulfill({ json: { engine: file("engine.wasm"), pairs: { "es-en": { src: "es", trg: "en", files: { model: file("model.bin") } } } } }));
    // Stands in for the translator: says everything it is given in capitals.
    await page.route(/\/api\/translate-models\/worker\.js$/, (route) => route.fulfill({
      contentType: "text/javascript",
      body: "onmessage = ({ data }) => postMessage({ id: data.id, kind: 'done', texts: data.texts.map((text) => text.toUpperCase()) });",
    }));
    await withSettings({ translation_on_device: true }, async () => {
      const body = "buenos días a todos, ¿cómo están ustedes hoy? espero que tengan una semana muy bonita\n```\nlet codigo = 1;\nel gato\n```\n" +
        "mira `esto aqui` y [la página](https://example.org/casa) con @alguien pero ||el secreto|| no\n- una lista";
      const [post] = await putPosts([{ by: id, body }]);
      const sent = [];
      page.on("request", (request) => { if (request.url().includes("/translation?")) sent.push(request.url()); });
      await me.goto(`/posts/${post}`);
      const own = card(me, post);
      await own.locator(".post-translation-toggle").waitFor();
      assert.equal(await own.locator(".post-translation-label").textContent(), say("autoTranslate.translatedOnDevice", { language: "Spanish" }));
      const shown = (await own.locator(".post-body:visible, pre:visible, .post-list-item:visible, li:visible").allTextContents()).join("\n");
      for (const words of ["BUENOS DÍAS A TODOS", "let codigo = 1;", "el gato", "MIRA", "esto aqui", "LA PÁGINA", "@alguien", "UNA LISTA"]) assert.ok(shown.includes(words), `"${words}" in: ${shown}`);
      assert.ok(!/EL SECRETO|ESTO AQUI|EL GATO|CODIGO/.test(shown), shown);
      assert.equal(await own.locator('a[href="https://example.org/casa"]:visible, .plain-link:visible').count(), 1, "the address is the same");
      assert.deepEqual(sent, [], "the post went nowhere");
      await me.expectClean("a translation on the device");
    });
  });
});
