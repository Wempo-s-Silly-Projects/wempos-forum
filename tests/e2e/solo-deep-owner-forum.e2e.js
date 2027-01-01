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

// The owner's switches that change the forum for everybody, closely: the
// banner, the welcome, who waits for a yes, invite codes, maintenance, and a
// forum that needs signing in. Each test puts its switches back.
/* global DOMParser */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, closeBrowser, PASSWORD, Person } from "./browser.js";
import { textOf } from "./deep-read-kit.js";
import { DAY, HOUR, asks, bells, inOrder, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { outside } from "./deep-server2-kit.js";
import { eventually, postAs, replyAs } from "./kit.js";
import { cleanUp, deskPage, ownerAtDesk, switchPanel } from "./owner-kit.js";
import { callAs, turnOnTwoSteps } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const SETTINGS = "/api/admin/settings";
const set = (owner, key, value) => asks(owner, "PUT", SETTINGS, { key, value });
// For a finally block: an owner of their own, whatever became of the test's.
const putBack = (...keys) => cleanUp(async (owner) => {
  for (const key of keys) {
    const { status } = await callAs(owner, "PUT", SETTINGS, { key, reset: true });
    assert.equal(status, 200, `putting ${key} back`);
  }
});
const forms = (username, more = {}) => ({ username, password: PASSWORD, age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true }, ...more });
const ban = (id) => changeRows(["INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'made for a check', ?)", id, now()]);

test("the banner is a public post, without its spoilers, and only for those who may read it", async () => {
  const [admin, me, other] = [await openAdmin(), await newMember("bannerpost"), await newMember("bannerblock")];
  const PATH = "/api/admin/banner";
  const banner = async (person) => (await asks(person, "GET", "/api/banner")).banner;
  try {
    await withPeople("the banner", [admin, me.person, other.person], async () => {
      const id = await postAs(me.person, `come along ||it is a party|| ${"w".repeat(300)}`);
      const reply = await replyAs(me.person, id, "a reply");
      const hidden = await postAs(me.person, "not this one");
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", hidden]);
      await isTold(admin, 400, "only a post can be the banner, not a reply.", "PUT", PATH, { postId: reply });
      await isTold(admin, 400, "that post is hidden, so it can't be the banner.", "PUT", PATH, { postId: hidden });
      await asks(admin, "PUT", PATH, { postId: 999_999_999 }, 404);
      await asks(admin, "PUT", PATH, { postId: id });
      const shown = await banner(other.person);
      assert.deepEqual([shown.postId, shown.author], [id, me.username]);
      assert.ok(shown.excerpt.startsWith("come along") && !shown.excerpt.includes("party") && shown.excerpt.length <= 281, shown.excerpt);
      await changeRows(["INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", me.id, other.id, now()]);
      assert.equal(await banner(other.person), null, "it's there for somebody the writer blocked");
      assert.equal((await banner(me.person)).postId, id);
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", id]);
      await changeRows(["DELETE FROM blocks WHERE blocker_id = ?", me.id]);
      assert.equal(await banner(other.person), null, "a post hidden later is still the banner");
    });
  } finally {
    await cleanUp((owner) => callAs(owner, "DELETE", PATH));
  }
});

test("the welcome is for guests and new members, says what the owner wrote, and each half has its own switch", async () => {
  const [owner, me, guest] = [await openOwner(), await newMember("welcomed"), await Person.open("welcome-guest")];
  const people = [owner, me.person, guest];
  const [line, note] = [unique("hello there"), unique("glad you came")];
  const banner = async (person) => (await asks(person, "GET", "/api/welcome")).banner;
  try {
    await withPeople("the welcome", people, async () => {
      await set(owner, "welcome_banner_text", line);
      await set(owner, "welcome_message_text", note);
      assert.deepEqual([await banner(guest), await banner(me.person)], [{ text: line, name: null }, { text: line, name: me.username }]);
      const joined = (ago) => changeRows(["UPDATE users SET created_at = ? WHERE id = ?", now() - ago, me.id]);
      await joined(7 * DAY - HOUR);
      assert.notEqual(await banner(me.person), null, "just under seven days");
      await joined(7 * DAY + 60);
      assert.equal(await banner(me.person), null, "after seven days a member isn't new");
      const greeted = await newMember("greeted");
      people.push(greeted.person);
      assert.equal(await bells(greeted.id, `welcome:${note}`), 1);
      await greeted.person.goto("/notifications");
      await greeted.person.page.getByText(note).first().waitFor();
      await set(owner, "send_welcome_message", false);
      const quiet = await newMember("ungreeted");
      people.push(quiet.person);
      assert.equal(await bells(quiet.id, "welcome:%"), 0, "switched off, it still says hello");
      await set(owner, "enable_welcome_banner", false);
      assert.deepEqual([await banner(guest), await banner(quiet.person)], [null, null], "switched off, the banner is still there");
    });
  } finally {
    await putBack("welcome_banner_text", "welcome_message_text", "send_welcome_message", "enable_welcome_banner");
  }
});

test("first posts wait in turn until two are let up; staff never wait, and a no can't be said twice", async () => {
  const [owner, admin, me] = [await openOwner(), await openAdmin(), await newMember("firstposts")];
  const LIST = "/api/admin/post-approvals";
  try {
    await withPeople("first posts", [owner, admin, me.person], async () => {
      await set(owner, "approve-post-count", true);
      await set(owner, "approve_post_count", 2);
      const root = await postAs(admin, unique("staff never wait"));
      const wait = async (path, body) => (await asks(me.person, "POST", path, { body, board: "general" }, 202)).id;
      const [one, two, three] = [await wait("/api/posts", "the first ||a secret|| one"), await wait(`/api/posts/${root}/replies`, "a reply that waits"), await wait("/api/posts", "the third")];
      // Oldest first, whatever their numbers say.
      await changeRows(["UPDATE post_approvals SET created_at = created_at - 100 WHERE post_id = ?", two]);
      const listed = async (name) => (await asks(admin, "GET", LIST))[name].filter(({ username }) => username === me.username);
      const pending = await listed("pending");
      assert.deepEqual(pending.map(({ id, isReply }) => [id, isReply]), [[two, true], [one, false], [three, false]]);
      assert.equal(JSON.stringify(pending).includes("secret"), false, "a spoiler is in the queue");
      assert.equal((await asks(admin, "GET", `/api/posts/${root}/replies`)).replies.length, 0, "a waiting reply is up");

      // Approving sends back the version the desk was shown, so edited text never slips out.
      const versionFor = async (id) => {
        const { pending, rejected } = await asks(admin, "GET", LIST);
        return [...pending, ...rejected].find((row) => row.id === id)?.version;
      };
      const decide = async (id, verdict, status = 200) =>
        asks(admin, "POST", `${LIST}/${id}/${verdict}`, verdict === "approve" && status < 400 ? { version: await versionFor(id) } : {}, status);
      await decide(three, "reject");
      await decide(three, "reject", 404);
      // Only what the desk was shown can go up.
      await isTold(admin, 409, "", "POST", `${LIST}/${one}/approve`, {});
      const shown = await versionFor(one);
      await changeRows(["UPDATE posts SET body = body || ' and more' WHERE id = ?", one]);
      await isTold(admin, 409, "", "POST", `${LIST}/${one}/approve`, { version: shown });
      assert.deepEqual((await listed("rejected")).map(({ id }) => id), [three]);
      await decide(two, "approve");
      await decide(two, "approve", 404);
      await decide(two, "reject", 404);
      assert.deepEqual(await look("SELECT target_post_id AS target, reply_id AS reply FROM notifications WHERE user_id = ? AND label = 'approval:post'", me.id),
        [{ target: root, reply: two }], "one bell, that opens the post the reply is under");
      // One is up, two are needed: the next still waits, and the one after the second doesn't.
      const four = await wait("/api/posts", "the fourth");
      await decide(one, "approve");
      await postAs(me.person, unique("nobody has to wait now"));
      await decide(three, "approve");
      assert.equal((await asks(me.person, "GET", `/api/posts/${three}`)).id, three, "a no can become a yes");
      assert.deepEqual((await listed("pending")).map(({ id }) => id), [four]);
    });
  } finally {
    await putBack("approve_post_count", "approve-post-count");
  }
});

test("new members wait in turn, a no signs them out, and only somebody who waits can get one", async () => {
  const [owner, admin, here] = [await openOwner(), await openAdmin(), await newMember("washere")];
  const LIST = "/api/admin/member-approvals";
  const door = await Person.open("approval-door");
  try {
    await withPeople("new members", [owner, admin, here.person, door], async () => {
      await set(owner, "must-approve-users", true);
      const names = [unique("waitone"), unique("waittwo")];
      for (const username of names) await asks(door, "POST", "/api/auth/register", forms(username), 202);
      const ids = await Promise.all(names.map(async (name) => Number((await look("SELECT id FROM users WHERE username = ?", name))[0].id)));
      await changeRows(["UPDATE user_approvals SET created_at = created_at - 100 WHERE user_id = ?", ids[1]],
        ["INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, 'pending', ?)", here.id, now()]);
      const { pending } = await asks(admin, "GET", LIST);
      inOrder(pending.map(({ id }) => id), [ids[1], ids[0]], "who waits longest is first");
      const decide = (id, verdict, status = 200) => asks(admin, "POST", `${LIST}/${id}/${verdict}`, {}, status);
      assert.equal((await asks(here.person, "GET", "/api/session")).user.username, here.username);
      await decide(here.id, "reject");
      assert.equal((await asks(here.person, "GET", "/api/session")).user, null, "somebody turned away is still signed in");
      await decide(here.id, "reject", 404);
      const lists = await asks(admin, "GET", LIST);
      assert.deepEqual([lists.pending, lists.rejected].map((list) => list.map(({ id }) => id).filter((id) => [...ids, here.id].includes(id))), [[ids[1], ids[0]], [here.id]], "a no moves you to the other list");
      await decide(ids[0], "approve");
      await decide(ids[0], "reject", 404);
      await decide(ids[0], "approve", 404);
      await isTold(door, 403, "", "POST", "/api/auth/login", { username: names[1], password: PASSWORD });
    });
  } finally {
    await putBack("must-approve-users");
  }
});

test("invite codes: up to 50 uses, the newest first, and none after they ran out or their maker isn't staff any more", async () => {
  const CODES = "/api/admin/invite-codes";
  const owner = await ownerAtDesk("owner-inviting");
  const [admin, helper, door] = [await openAdmin(), await newMember("inviter"), await Person.open("invite-door")];
  const people = [owner, admin, helper.person, door];
  try {
    await withPeople("invite codes", people, async () => {
      await set(owner, "invite_only", true);
      await turnOnTwoSteps(helper.person);
      await asks(owner, "POST", `/api/admin/users/${helper.id}/promote`);
      await asks(helper.person, "GET", "/api/session");
      const make = (person, uses, days) => asks(person, "POST", CODES, { uses, days }, 201);
      const [old, most, theirs] = [await make(admin, 1, 30), await make(admin, 50, 1), await make(helper.person, 2, 2)];
      assert.ok(Math.abs(Date.parse(old.expiresAt) / 1000 - now() - 30 * DAY) < 120, "30 days from now");
      for (const [body, words] of [[{ uses: 51 }, "pick uses from 1 to 50."], [{ uses: 0 }, "pick uses from 1 to 50."], [{ days: 31 }, "pick days from 1 to 30."]]) {
        await isTold(admin, 400, words, "POST", CODES, body);
      }
      const keys = [old, most, theirs].map(({ code }) => `invite_code.${createHash("sha256").update(code).digest("hex")}`);
      assert.equal((await look("SELECT key FROM site_settings WHERE key IN (?, ?, ?)", ...keys)).length, 3);
      for (const [index, key] of keys.entries()) await changeRows(["UPDATE site_settings SET updated_at = ? WHERE key = ?", now() - 100 + index, key]);
      const listed = async () => (await asks(admin, "GET", CODES)).codes.map(({ id, left, by }) => [keys.indexOf(`invite_code.${id}`), left, by]).filter(([index]) => index >= 0);
      assert.deepEqual(await listed(), [[2, 2, helper.username], [1, 50, "admin_c"], [0, 1, "admin_c"]]);
      const panel = await switchPanel(owner, "invite_only", ".invite-codes");
      await panel.locator(".invite-codes-list > li", { hasText: `@${helper.username}` }).getByText(/^2 uses left, expires /).waitFor();
      await owner.settle();
      await owner.expectClean("the codes on the settings page");

      const join = (code, status) => asks(door, "POST", "/api/auth/register", forms(unique("invited"), { inviteCode: code }), status);
      // The code outlives its day by nothing, and its maker's badge by nothing.
      await changeRows(["UPDATE site_settings SET value = json_set(value, '$.expires', ?) WHERE key = ?", now() - 1, keys[0]]);
      await join(old.code, 403);
      await asks(owner, "POST", `/api/admin/users/${helper.id}/demote`);
      await join(theirs.code, 403);
      assert.deepEqual(await listed(), [[1, 50, "admin_c"]]);
      await join(most.code, 201);
      assert.deepEqual(await listed(), [[1, 49, "admin_c"]]);
      await asks(admin, "DELETE", `${CODES}/not-an-id`, {}, 404);
      for (const key of keys) await asks(admin, "DELETE", `${CODES}/${key.slice("invite_code.".length)}`);
      assert.deepEqual(await listed(), []);
    });
  } finally {
    await putBack("invite_only");
  }
});

test("who runs the place: the owner, then the admins, but not a banned one; and twenty profile questions are the most", async () => {
  const FIELDS = "/api/admin/user-fields";
  const [owner, helper] = [await openOwner(), await newMember("aastaff")];
  const made = [];
  try {
    await withPeople("the staff list", [owner], async () => {
      await asks(owner, "POST", `/api/admin/users/${helper.id}/promote`);
      const staff = async () => (await asks(owner, "GET", "/api/about")).staff.map(({ username, role }) => [username, role]);
      const [first, ...rest] = await staff();
      assert.deepEqual(first, ["wempo_owner", "owner"]);
      assert.ok(rest.some(([name, role]) => name === helper.username && role === "admin"));
      await ban(helper.id);
      assert.equal((await staff()).some(([name]) => name === helper.username), false, "a banned admin is on the about page");

      const { fields, max } = await asks(owner, "GET", FIELDS);
      assert.equal(max, 20);
      for (let count = fields.length; count < 20; count += 1) made.push((await asks(owner, "POST", FIELDS, { label: `question ${count}`, kind: "checkbox" }, 201)).id);
      await isTold(owner, 409, "the most fields there can be (20)", "POST", FIELDS, { label: "one too many", kind: "text" });
    });
  } finally {
    await helper.person.close();
    await cleanUp(async (person) => {
      for (const id of made) await callAs(person, "DELETE", `${FIELDS}/${id}`);
      await callAs(person, "POST", `/api/admin/users/${helper.id}/demote`);
    });
  }
});

test("maintenance: everybody but the owner is out, feeds included, and only the owner can sign in", async () => {
  const PATH = "/api/admin/maintenance";
  const [owner, admin, me, guest, back] = [await openOwner(), await openAdmin(), await newMember("lockedout"), await Person.open("upkeep-guest"), await Person.open("upkeep-owner")];
  for (const person of [admin, me.person, guest, back]) await person.goto("/about");
  const lookAt = (person, path) => person.page.evaluate(async (address) => {
    const answer = await fetch(address, { cache: "no-store" });
    return [answer.status, answer.headers.get("retry-after"), (await answer.json().catch(() => ({}))).code];
  }, path);
  const signIn = (person, username) => callAs(person, "POST", "/api/auth/login", { username, password: PASSWORD });
  try {
    await asks(owner, "PUT", PATH, { enabled: true, also: 1 }, 400);
    await asks(owner, "PUT", PATH, { enabled: "yes" }, 400);
    assert.equal((await asks(owner, "GET", PATH)).enabled, false);
    await asks(owner, "PUT", PATH, { enabled: true });
    const closed = [503, "60", "maintenance_mode"];
    for (const person of [admin, me.person, guest]) {
      for (const path of ["/api/posts", "/api/site", "/feed.xml", "/llms.txt"]) assert.deepEqual(await lookAt(person, path), closed, `${path} for ${person.name}`);
      assert.equal((await lookAt(person, "/api/version"))[0], 200);
    }
    // An agent that asks for the problem format is told the same, and when to come back.
    assert.deepEqual(await guest.page.evaluate(async () => {
      const answer = await fetch("/api/posts", { cache: "no-store", headers: { Accept: "application/problem+json" } });
      const { status, code, retryable, retry_after: wait } = await answer.json();
      return [answer.headers.get("content-type").split(";")[0], status, code, retryable, wait];
    }), ["application/problem+json", 503, "maintenance_mode", true, 60]);
    assert.deepEqual([(await lookAt(guest, "/api/session"))[0], (await lookAt(me.person, "/api/session"))[0]], [200, 200]);
    assert.equal((await asks(owner, "GET", "/api/posts")).posts.length > 0, true, "the owner looks around");
    for (const name of [me.username, "admin_c"]) {
      const no = await signIn(guest, name);
      assert.deepEqual([no.status, no.data.error], [503, "the forum is in maintenance mode. only the owner can sign in right now."], name);
    }
    // The owner has two-step sign-in: the password alone gets as far as the code.
    const yes = await signIn(back, "wempo_owner");
    assert.ok(yes.status < 300, `the owner's own sign-in: ${JSON.stringify(yes)}`);
    await owner.expectClean("the owner during maintenance");
    await asks(owner, "PUT", PATH, { enabled: false });
    for (const person of [admin, me.person, guest]) assert.equal((await lookAt(person, "/api/posts"))[0], 200, `open again for ${person.name}`);
  } finally {
    for (const person of [owner, admin, me.person, guest, back]) await person.close();
    await cleanUp((person) => callAs(person, "PUT", PATH, { enabled: false }));
  }
});

test("maintenance: the owner still finds the sign-in form, and everybody can read the legal pages and ask for a takedown", async () => {
  const PATH = "/api/admin/maintenance";
  const [owner, me, guest] = [await openOwner(), await newMember("closedreader"), await Person.open("closed-guest")];
  try {
    await asks(owner, "PUT", PATH, { enabled: true });
    await guest.page.goto(`${BASE_URL}/signin`, { waitUntil: "domcontentloaded" });
    await guest.page.locator('form[data-form="signin"] #signin-password').waitFor();
    for (const person of [guest, me.person]) {
      for (const page of ["terms", "privacy", "copyright", "take-it-down"]) {
        // Not goto(): a closed forum's refusals keep the network "busy", so that would wait its full ten seconds every time.
        await person.page.goto(`${BASE_URL}/${page}`, { waitUntil: "domcontentloaded" });
        await eventually(`${page} for ${person.name}`, async () => (await person.page.locator("main").innerText()).length > 500);
      }
      const form = person.page.locator('form[data-form="take-it-down"]');
      await form.locator('[name="locations"]').fill("a picture on the front page");
      await form.locator('[name="actingFor"][value="self"]').check();
      await form.locator('[name="goodFaith"]').check();
      await form.locator('[name="signature"]').fill("Somebody");
      await form.locator('[name="contact"]').fill("somebody@example.com");
      await form.locator('button[type="submit"]').click();
      await person.page.locator(".take-it-down-receipt").waitFor();
    }
  } finally {
    for (const person of [owner, me.person, guest]) await person.close();
    await cleanUp((person) => callAs(person, "PUT", PATH, { enabled: false }));
  }
});

test("a forum that needs signing in tells a guest nothing it wrote, not even its notice", async () => {
  const [owner, me, guest] = [await openOwner(), await newMember("insider"), await Person.open("outsider")];
  try {
    await withPeople("signing in first", [owner, me.person], async () => {
      const notice = unique("members meet at noon");
      await changeRows(["UPDATE users SET approved_css = '.profile-card { color: red; }' WHERE id = ?", me.id]);
      await guest.goto("/about");
      await set(owner, "global_notice", notice);
      await set(owner, "min_username_length", 4);
      await set(owner, "privacy_policy_url", "https://example.org/privacy");
      const old = `/old/${unique("place").replaceAll("_", "-")}`;
      await asks(owner, "POST", "/api/admin/permalinks", { from: old, path: "/c/help" }, 201);
      const leadsTo = async () => (await outside(old)).header("location");
      assert.equal(await leadsTo(), "/c/help");
      await set(owner, "login_required", true);
      assert.equal(await leadsTo(), null, "an old address says nothing about where it goes");
      const settings = async (person) => (await callAs(person, "GET", "/api/site")).data;
      assert.equal((await settings(me.person)).settings.global_notice, notice);
      const forGuest = await guest.page.evaluate(async () => {
        const answers = {};
        for (const path of ["/feed.xml", "/llms.txt", "/sitemap.xml", "/api/site", "/api/posts", "/api/branding"]) {
          const answer = await fetch(path, { cache: "no-store" });
          answers[path] = { status: answer.status, text: await answer.text(), cache: answer.headers.get("cache-control") };
        }
        return answers;
      });
      assert.deepEqual(Object.values(forGuest).map(({ status }) => status), [403, 403, 403, 403, 403, 200]);
      assert.equal(JSON.stringify(forGuest).includes(notice), false);
      // Whoever is in a picture may ask for it to be gone without an account.
      const asked = await callAs(guest, "POST", "/api/take-it-down", {});
      assert.ok(asked.status === 400 && asked.data.code !== "sign_in_required", JSON.stringify(asked));
      // The page itself carries the settings a guest needs to sign up, and no more.
      const shell = (await textOf(guest, "/signin")).text;
      const carried = await guest.page.evaluate((html) =>
        JSON.parse(new DOMParser().parseFromString(html, "text/html").querySelector('meta[name="site-settings"]').content), shell);
      assert.ok("login_required" in carried && "min_username_length" in carried, "what the sign-up form needs");
      assert.equal(carried.min_username_length, 4, "the number the owner picked");
      assert.equal(carried.privacy_policy_url, "https://example.org/privacy", "what somebody agrees to when they join");
      assert.equal(shell.includes(notice), false, "the notice is in the page a guest gets");
      // What may be kept for everybody on an open forum is only this member's now.
      const kept = await me.person.page.evaluate(async (id) => {
        const answer = await fetch(`/api/users/${id}/profile.css`, { cache: "no-store" });
        await answer.arrayBuffer(); // see statusAt in kit.js
        const { status, headers } = answer;
        return [status, headers.get("cache-control"), /cookie/i.test(headers.get("vary") ?? "")];
      }, me.id);
      assert.deepEqual(kept, [200, "private, max-age=60", true]);
      await me.person.goto("/rules");
      await me.person.page.getByText(notice).first().waitFor();
    });
  } finally {
    await guest.close();
    await putBack("global_notice", "min_username_length", "login_required", "privacy_policy_url");
  }
});

test("a saved setting keeps the keyboard in its box, and one that's too long or not on the list is refused", async () => {
  const owner = await ownerAtDesk("owner-typing-settings");
  try {
    await owner.run("typing-settings", async () => {
      const { page } = owner;
      await deskPage(owner, "settings", "site settings");
      await page.locator('.desk-settings-search input[type="search"]').fill("max_drafts_per_user");
      const row = page.locator('.desk-setting[data-key="max_drafts_per_user"]');
      assert.equal(await row.locator(".desk-setting-meta span").innerText(), say("siteSettings.default", { value: "100" }));
      await row.locator("input").fill("99");
      const saved = await owner.write("PUT", /^\/api\/admin\/settings$/, () => row.locator(".desk-setting-edit button").click());
      assert.equal(saved.status, 200, saved.text);
      await page.locator('.desk-setting.is-changed[data-key="max_drafts_per_user"]').waitFor();
      assert.equal(await row.locator("input").evaluate((box) => box.matches(":focus")), true, "the keyboard is back in the box");
      for (const [key, value, words] of [["global_notice", "n".repeat(301), "300 characters or fewer"], ["global_notice", "a\nb", "one line of plain text"],
        ["max_drafts_per_user", 0, "pick a number from 1 to 1000."], ["max_drafts_per_user", 1001, "pick a number from 1 to 1000."],
        ["default_text_size", "huge", "pick one of the listed choices."], ["login_required", "yes", "send true or false"]]) {
        await isTold(owner, 400, words, "PUT", SETTINGS, { key, value });
      }
      await owner.expectClean("refused settings");
    });
  } finally {
    await putBack("max_drafts_per_user");
  }
});
