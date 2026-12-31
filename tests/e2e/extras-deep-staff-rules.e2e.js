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

// The optional rules staff set, up close: watched words, screened links,
// reports about the law, reports that hide a post, policies and published
// pages. The pages for them are in extras-owner-*.e2e.js and
// extras-posts-staff.e2e.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { DAY, asks, bells, inOrder, isTold, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { eventually, postAs, replyAs } from "./kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const word = (prefix) => unique(prefix).replace("_", "");
const byAutoMod = async (staff, postId) =>
  (await asks(staff, "GET", "/api/admin/automod")).actions.filter(({ action, targetId }) => action === "report" && targetId === postId);
const reportsOf = async (staff, postId) => (await asks(staff, "GET", "/api/admin/reports")).reports.filter(({ post }) => post.id === postId);

test("watched words: whole words in any case, the longest first, never in code, never for staff", async () => {
  const [member, admin] = [await newMember("wordy"), await openAdmin()];
  const WORDS = "/api/admin/watched-words";
  const [blocked, swapped, linked, flagged] = [word("blocked"), word("swapped"), word("linked"), word("flagged")];
  const list = [
    { action: "block", word: blocked }, { action: "flag", word: flagged }, { action: "replace", word: swapped, replacement: "short" },
    { action: "replace", word: `${swapped} pair`, replacement: "both" }, { action: "link", word: linked, replacement: "https://example.com/there" },
  ];
  const shop = `${word("co")}-op's`;
  list.push({ action: "block", word: shop });
  await withPeople("watched-words", [admin, member.person], async () => {
    for (const replacement of ["http://example.com/", "https://me:you@example.com/", "ftp://example.com/x", ""]) {
      await isTold(admin, 400, "plain https:// address", "PUT", WORDS, { action: "link", word: linked, replacement });
    }
    await isTold(admin, 400, "1 to 50 letters", "PUT", WORDS, { action: "block", word: "a".repeat(51) });
    await isTold(admin, 400, "1 to 50 letters", "PUT", WORDS, { action: "block", word: ".*" });
    await asks(member.person, "PUT", WORDS, list[0], 403);
    try {
      for (const entry of list) await asks(admin, "PUT", WORDS, entry);
      const post = async (person, body) => asks(person, "GET", `/api/posts/${await postAs(person, body)}`);
      await isTold(member.person, 422, blocked, "POST", "/api/posts", { body: `well ${blocked.toUpperCase()}!`, board: "general" });
      await isTold(member.person, 422, shop, "POST", "/api/posts", { body: `the ${shop} door`, board: "general" });
      await isTold(member.person, 422, blocked, "POST", "/api/posts", { body: `well ${blocked.slice(0, 3)}\u200B${blocked.slice(3)}`, board: "general" });
      await post(member.person, `${blocked}s and un${blocked} are other words`);
      await post(admin, `staff may say ${blocked} ${unique("x")}`);
      assert.equal((await post(member.person, `A ${swapped.toUpperCase()} pair, a ${swapped}. \`${swapped}\``)).body, `A both, a short. \`${swapped}\``);
      assert.equal((await post(member.person, `see ${linked} or https://example.com/${linked}`)).body,
        `see [${linked}](https://example.com/there) or https://example.com/${linked}`);
      const [members, staffs] = [await post(member.person, `about ${flagged}`), await post(admin, `about ${flagged}`)];
      await eventually("no report about the flagged word", async () => (await byAutoMod(admin, members.id)).length === 1);
      assert.equal((await byAutoMod(admin, staffs.id)).length, 0, "an admin's own word is reported");
    } finally {
      for (const entry of list) await callAs(admin, "DELETE", `${WORDS}?action=${entry.action}&word=${encodeURIComponent(entry.word)}`);
    }
    await asks(admin, "DELETE", `${WORDS}?action=block&word=${blocked}`, {}, 404);
    await postAs(member.person, `now ${blocked} is fine`);
  });
});

test("screened links: a site covers its subdomains, a page what's under it, and nothing that looks alike", async () => {
  const [member, admin] = [await newMember("linky"), await openAdmin()];
  const LINKS = "/api/admin/screened-urls";
  const [site, other] = [`${word("site")}.example`, `${word("other")}.example`];
  await withPeople("screened-links", [admin, member.person], async () => {
    try {
      assert.equal((await asks(admin, "POST", LINKS, { url: `https://www.${site}/`, action: "flag" }, 201)).entry.url, site);
      await isTold(admin, 409, "already on the list", "POST", LINKS, { url: site });
      await isTold(admin, 400, "watch or flag", "POST", LINKS, { url: other, action: "block" });
      await asks(admin, "POST", LINKS, { url: `${other}/bad` }, 201);
      const entry = async (url) => (await asks(admin, "GET", LINKS)).entries.find((found) => found.url === url);
      const counted = (url, times) => eventually(`${url} was not counted ${times} times`, async () => (await entry(url)).matches === times);
      const sub = await postAs(member.person, `look https://shop.${site}/cheap`);
      await counted(site, 1);
      await postAs(member.person, `look http://www.${site}`);
      await counted(site, 2);
      await postAs(member.person, `look https://${other}/badminton and https://un${site}/x`);
      await postAs(member.person, `look https://${other}/bad/thing.`);
      await counted(`${other}/bad`, 1);
      const bySub = await byAutoMod(admin, sub);
      assert.equal(bySub.length, 1, "a flagged site is reported");
      assert.ok(bySub[0].reason.includes(site));
      const [watched, flagged] = [await entry(`${other}/bad`), await entry(site)];
      assert.equal(flagged.matches, 2, "a look-alike site counts");
      assert.deepEqual([watched.recent[0].link, watched.recent[0].reported], [`${other}/bad/thing`, false]);
      assert.equal(flagged.recent[1].postId, sub, "the newest match first");
    } finally {
      for (const url of [site, `${other}/bad`]) await callAs(admin, "DELETE", `${LINKS}?url=${encodeURIComponent(url)}`);
    }
  });
});

test("a report about the law comes first, needs a promise, and tells the right people", async () => {
  const [author, reporter, admin] = [await newMember("lawauthor"), await newMember("lawreporter"), await openAdmin()];
  await withPeople("dsa", [admin, author.person, reporter.person], async () => {
    const [fine, bad, plain] = [await postAs(author.person, unique("fine")), await postAs(author.person, unique("bad")), await postAs(author.person, unique("plain"))];
    const send = (id, illegal) => ["POST", `/api/posts/${id}/reports`, { reason: unique("law"), ...(illegal && { illegal }) }];
    await isTold(reporter.person, 400, "tick the confirmation", ...send(fine, { law: "a law", goodFaith: false }));
    await isTold(reporter.person, 400, "under 200", ...send(fine, { law: "l".repeat(201), goodFaith: true }));
    await asks(reporter.person, ...send(plain), 201);
    for (const id of [fine, bad]) await asks(reporter.person, ...send(id, { law: "a law", goodFaith: true }), 201);
    assert.equal(await bells(reporter.id, "dsa:received"), 2);
    const { reports } = await asks(admin, "GET", "/api/admin/reports");
    const idOf = (postId) => reports.find(({ post }) => post.id === postId).id;
    await changeRows(["UPDATE reports SET created_at = created_at - 500 WHERE id = ?", idOf(plain)]);
    inOrder((await asks(admin, "GET", "/api/admin/reports")).reports.map(({ post }) => post.id), [bad, plain], "the law comes first");
    const decide = (postId, action) => asks(admin, "POST", `/api/admin/reports/${idOf(postId)}/resolve`, { action });
    await decide(fine, "dismiss");
    assert.deepEqual([await bells(reporter.id, "dsa:dismissed"), await bells(author.id, "dsa:%")], [1, 0], "nobody bothers an author about nothing");
    await decide(bad, "hide_post");
    assert.deepEqual([await bells(reporter.id, "dsa:actioned"), await bells(author.id, `dsa:hidden:${bad}:a law`)], [1, 1]);
    await decide(plain, "dismiss");
    assert.equal(await bells(reporter.id, "dsa:%"), 4, "an ordinary report brings no such letters");
    const audit = (await asks(admin, "GET", "/api/admin/dsa-reports")).reports.filter((row) => row.reporter === reporter.username);
    assert.deepEqual(Object.fromEntries(audit.map(({ postId, decision }) => [postId, decision])), { [fine]: "no_action", [bad]: "action_taken" });
    assert.deepEqual(Object.fromEntries(audit.map(({ postId, status }) => [postId, status])), { [fine]: "dismissed", [bad]: "actioned" }, "decided, not still open");
    await asks(author.person, "GET", "/api/admin/dsa-reports", {}, 403);
  });
});

test("three reports hide a post, new accounts don't count, and it's back once the last one is dismissed", async () => {
  const [author, admin] = [await newMember("floodauthor"), await openAdmin()];
  const reporters = [];
  for (const name of ["a", "b", "c", "d"]) reporters.push(await newMember(`flood${name}`));
  await withPeople("reports-hide", [admin, author.person, ...reporters.map(({ person }) => person)], async () => {
    const post = await postAs(author.person, unique("everybody reports this"));
    const [brandNew, ...grown] = reporters;
    for (const { id } of grown) await changeRows(["UPDATE users SET created_at = created_at - ? WHERE id = ?", 2 * DAY, id]);
    const report = ({ person }) => asks(person, "POST", `/api/posts/${post}/reports`, { reason: "no" }, 201);
    for (const one of [brandNew, grown[0], grown[1]]) await report(one);
    await asks(brandNew.person, "GET", `/api/posts/${post}`);
    await report(grown[2]);
    await asks(brandNew.person, "GET", `/api/posts/${post}`, {}, 404);
    assert.equal(await bells(author.id, "flags:hidden"), 1);
    const open = await reportsOf(admin, post);
    assert.equal(open.length, 4);
    for (const { id } of open) {
      await asks(brandNew.person, "GET", `/api/posts/${post}`, {}, 404);
      await asks(admin, "POST", `/api/admin/reports/${id}/resolve`, { action: "dismiss" });
    }
    await asks(brandNew.person, "GET", `/api/posts/${post}`);
  });
});

test("a policy: members see how many accepted and only themselves, and a new version starts over", async () => {
  const [one, two, admin] = [await newMember("polone"), await newMember("poltwo"), await openAdmin()];
  await withPeople("policy", [admin, one.person, two.person], async () => {
    const post = await postAs(admin, unique("be nice"));
    const reply = await replyAs(admin, post, unique("not this"));
    const read = async (person) => (await asks(person, "GET", `/api/policy?post=${post}`)).policy;
    await asks(admin, "PUT", "/api/policy", { post: reply }, 404);
    await asks(one.person, "POST", "/api/policy/accept", { post }, 404);
    await asks(admin, "PUT", "/api/policy", { post });
    await asks(one.person, "POST", "/api/policy/accept", { post });
    await asks(one.person, "POST", "/api/policy/accept", { post });
    assert.deepEqual(await read(two.person), { version: 1, acceptedCount: 1, accepted: false }, "for a member who hasn't yet");
    assert.deepEqual(await read(one.person), { version: 1, acceptedCount: 1, accepted: true });
    assert.deepEqual((await read(admin)).members.map(({ username }) => username), [one.username]);
    // A banned member's yes leaves the count members see, not the one for staff.
    await changeRows(["INSERT INTO bans (user_id, reason, created_at, created_by, expires_at) VALUES (?, 'for a test', ?, ?, ?)", one.id, now(), two.id, now() + DAY]);
    assert.equal((await read(two.person)).acceptedCount, 0, "a banned member still counts");
    assert.equal((await read(admin)).acceptedCount, 1);
    await changeRows(["UPDATE bans SET revoked_at = ? WHERE user_id = ?", now(), one.id]);
    await asks(one.person, "POST", "/api/policy/bump", { post }, 403);
    await asks(admin, "POST", "/api/policy/bump", { post });
    assert.deepEqual(await read(one.person), { version: 2, acceptedCount: 0, accepted: false }, "a new version asks again");
    assert.deepEqual((await read(admin)).members, [], "who accepted the version before");
    await asks(two.person, "POST", "/api/policy/accept", { post });
    assert.deepEqual((await read(admin)).members.map(({ username }) => username), [two.username]);
    await asks(admin, "DELETE", `/api/policy?post=${post}`);
    assert.equal(await read(one.person), null);
  });
});

test("published pages: one address per post, one post per address, and gone while the post is hidden", async () => {
  const [author, admin, owner] = [await newMember("pageauthor"), await openAdmin(), await openOwner()];
  const visitor = await Person.open("visitor");
  await withPeople("published", [admin, owner, author.person, visitor], async () => {
    const [first, second] = [await postAs(author.person, unique("page one")), await postAs(author.person, unique("page two"))];
    const reply = await replyAs(author.person, first, unique("a reply"));
    const slug = unique("page").replace("_", "-");
    const of = (id) => `/api/published-pages?post=${id}`;
    const page = (name) => `/api/published-pages/${name}`;
    for (const odd of ["ab", "Not Ok", "x".repeat(101)]) await isTold(admin, 400, "3 to 100 lowercase", "PUT", of(first), { slug: odd });
    await isTold(admin, 409, "not replies", "PUT", of(reply), { slug });
    await asks(author.person, "PUT", of(first), { slug }, 403);
    await asks(admin, "PUT", of(first), { slug });
    await isTold(admin, 409, "address is taken", "PUT", of(second), { slug });
    assert.equal((await asks(visitor, "GET", page(slug))).page.postId, first);
    assert.deepEqual(await asks(visitor, "GET", of(first)), { slug, canPublish: false });
    // A new address leaves the old one free for somebody else.
    await asks(admin, "PUT", of(first), { slug: `${slug}-new` });
    await asks(visitor, "GET", page(slug), {}, 404);
    await asks(admin, "PUT", of(second), { slug });
    assert.equal((await asks(visitor, "GET", page(slug))).page.postId, second);
    await asks(admin, "POST", "/api/admin/bulk-hide", { ids: [second] });
    await asks(visitor, "GET", page(slug), {}, 404);
    await asks(admin, "POST", "/api/admin/posts/unhide", { ids: [second] });
    assert.equal((await asks(visitor, "GET", page(slug))).page.postId, second, "back with its post");
    for (const id of [first, second]) await asks(admin, "DELETE", of(id));
    await asks(visitor, "GET", page(`${slug}-new`), {}, 404);
  });
});
