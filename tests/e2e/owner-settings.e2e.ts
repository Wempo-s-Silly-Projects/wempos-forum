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

// The owner's Site settings page with settings that touch nobody else while
// this file runs: finding settings (search, categories, "only show what I
// changed"), saving one of every kind and resetting it, seeing the change as
// a visitor, and a clear refusal for every kind of bad value. Settings that
// change the whole forum are in solo-owner-settings.e2e.ts.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { unique } from "./kit.ts";
import {
  clearSettings, deskPage, ownerAtDesk, refuseSetting, resetSetting, saveSetting, settingRow, trySignUp,
} from "./owner-kit.ts";

after(closeBrowser);

test("the settings page: search, categories and only-changed show the right settings", async () => {
  const owner = await ownerAtDesk("owner-settings-find");
  await owner.run("owner-settings-find", async () => {
    const page = owner.page;
    await deskPage(owner, "settings", "site settings");
    const rows = page.locator(".desk-setting");
    const all = await rows.count();
    assert.ok(all > 100, `every switch and setting is listed: ${all}`);
    const search = page.locator('.desk-settings-search input[type="search"]');
    await search.fill("crawler share");
    await search.fill("crawler_share_percent");
    assert.equal(await rows.count(), 1);
    await page.getByText("default: 20").waitFor();
    await search.fill("no such setting anywhere");
    await page.getByText("nothing matches that.").waitFor();
    await search.fill("");
    assert.equal(await rows.count(), all);

    // Each category shows as many rows as its button promises.
    const spam = page.locator('.desk-settings-cat[data-category="spam"]');
    const promised = Number(/\((\d+)\)/.exec(await spam.innerText())?.[1]);
    await spam.click();
    assert.equal(await spam.getAttribute("aria-current"), "true");
    assert.equal(await rows.count(), promised);
    assert.ok(promised > 0 && promised < all, `spam holds some of them: ${promised} of ${all}`);

    // The switches set on the server can't be flipped here.
    await page.locator('.desk-settings-cat[data-category="all"]').click();
    const captcha = await settingRow(owner, "captcha");
    assert.equal(await captcha.locator("input[type=checkbox]").first().isDisabled(), true);
    await captcha.getByText("set on the server").waitFor();
    await owner.expectClean("finding settings");
  });
});

test("one setting of every kind saves, survives a reload, lists under only-changed and resets", async () => {
  const owner = await ownerAtDesk("owner-settings-kinds");
  const kinds = [
    ["default_hide_profile", true, false], ["crawler_share_percent", 35, 20],
    ["topic_post_like_heat_low", 2.5, 0], ["hide_post_sensitivity", "low", "medium"],
    ["kid_consent_inbox", "forms@example.com", "itswempo@wempos-forum.com"],
    ["discourse_reactions_enabled_reactions", "\u{1F600} \u{1F389}", null],
  ] as const;
  try {
    await owner.run("owner-settings-kinds", async () => {
      const page = owner.page;
      await deskPage(owner, "settings", "site settings");
      const reactions = await (await settingRow(owner, "discourse_reactions_enabled_reactions")).locator("input").first().inputValue();
      for (const [key, value] of kinds) await saveSetting(owner, key, value);
      await deskPage(owner, "settings", "site settings");
      await page.getByText("only show what I changed").click();
      const changed = await page.locator(".desk-setting").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-key")));
      for (const [key] of kinds) assert.ok(changed.includes(key), `${key} is listed as changed: ${changed.join(", ")}`);
      assert.ok(!changed.includes("global_notice"), "an untouched setting isn't");
      for (const [key, , back] of kinds) await resetSetting(owner, key, back ?? reactions);
    });
  } finally {
    await clearSettings(...kinds.map(([key]) => key));
  }
});

test("bad values are refused with a clear reason and change nothing", async () => {
  const owner = await ownerAtDesk("owner-settings-bad");
  await owner.run("owner-settings-bad", async () => {
    await deskPage(owner, "settings", "site settings");
    await refuseSetting(owner, "crawler_share_percent", 101, "pick a number from 0 to 100.");
    await refuseSetting(owner, "get_a_room_threshold", 2.5, "send a whole number for that setting.");
    await refuseSetting(owner, "tos_url", "javascript:alert(1)", "that needs to be an https:// link or a path on this site, like /terms.");
    await refuseSetting(owner, "kid_consent_inbox", "not an address", "that needs to be an email address, like someone@example.com.");
    await refuseSetting(owner, "reserved_usernames", "good_name|bad name!", "list names with | between them, using letters, numbers, _ and *.");
    await refuseSetting(owner, "discourse_reactions_enabled_reactions", "hello", "only emoji go in the reaction set, separated by spaces.");
    await refuseSetting(owner, "discourse_reactions_reaction_for_like", "like", "pick one emoji for that.");
  });
});

test("a link setting shows up for a visitor and a reserved name can't sign up", async () => {
  const owner = await ownerAtDesk("owner-settings-effect");
  const visitor = await Person.open("visitor-settings");
  const reserved = unique("rsvd");
  const faq = "https://faq.example.com/owner-settings";
  try {
    await owner.run("owner-settings-effect", async () => {
      await deskPage(owner, "settings", "site settings");
      const link = visitor.page.locator(".site-footer .legal-links a", { hasText: "faq" });
      await visitor.goto("/terms");
      await visitor.page.locator(".site-footer .legal-links a").first().waitFor();
      assert.equal(await link.count(), 0, "no faq link before");
      await saveSetting(owner, "faq_url", faq);
      await saveSetting(owner, "reserved_usernames", reserved);
      await visitor.goto("/terms");
      assert.equal(await link.getAttribute("href"), faq);
      await visitor.expectClean("reading a page with the new footer link");

      visitor.allow({ method: "POST", path: /^\/api\/auth\/register$/, status: 400 });
      const refused = await trySignUp(visitor, reserved);
      assert.equal(refused.status, 400, `signing up with a reserved name: ${refused.text}`);
      assert.equal(await visitor.errorLine(), "that username isn't allowed.");

      await resetSetting(owner, "reserved_usernames", "");
      await resetSetting(owner, "faq_url", "");
      const welcome = await trySignUp(visitor, reserved);
      assert.equal(welcome.status, 201, `the name is free again: ${welcome.text}`);
      await visitor.expectClean("signing up with the name once it's free");
      assert.equal(await link.count(), 0, "the faq link is gone again");
    });
  } finally {
    await visitor.close();
    await clearSettings("faq_url", "reserved_usernames");
  }
});

test("resetting the same setting several times at once is fine every time", async () => {
  // A double click, or the desk open in two tabs: the later resets find
  // nothing left to do, which isn't an error (and nobody is banned).
  const owner = await ownerAtDesk("owner-settings-twice");
  const key = "get_a_room_threshold";
  try {
    await owner.run("owner-settings-twice", async () => {
      // A few rounds: the resets have to overlap on the server to matter.
      for (const value of [7, 8, 9]) {
        await saveSetting(owner, key, value);
        const answers = await owner.page.evaluate(async (settingKey) => {
          const send = fetch as unknown as (url: string, init?: object) => Promise<{ status: number; json(): Promise<unknown> }>;
          const { csrfToken } = await (await send("/api/session")).json() as { csrfToken?: string };
          const reset = async () => {
            const answer = await send("/api/admin/settings", {
              method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": csrfToken ?? "" },
              body: JSON.stringify({ key: settingKey, reset: true }),
            });
            const body = await answer.json() as { error?: string };
            return `${answer.status} ${body.error ?? ""}`.trim();
          };
          return Promise.all(Array.from({ length: 6 }, reset));
        }, key);
        assert.deepEqual([...new Set(answers)], ["200"], "every reset is accepted");
        await deskPage(owner, "settings", "site settings");
        assert.equal(await (await settingRow(owner, key)).getByRole("button", { name: "reset to default" }).count(), 0);
      }
      await owner.expectClean("resetting one setting several times at once");
    });
  } finally {
    await clearSettings(key);
  }
});
