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

// Removal requests that come in by mail, and the draft report an owner can
// print for one: what a mail becomes at the desk, the same mail twice, and what
// the draft says about posts, holds and how to reach somebody. All made up.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, Person, closeBrowser } from "./browser.js";
import { asks, isTold, newMember, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { postAs } from "./kit.js";

after(closeBrowser);

const REQUESTS = "/api/admin/take-it-down";
const MOST_A_DAY = 5;
const CONSENT = "I believe in good faith that this was shared without my consent.";

/** One mail for the forum, handed to the Worker the way Cloudflare does; answers what it said about it. */
async function mails(from, headers, body) {
  const to = "removals@forum.example";
  const raw = [`From: ${from}`, `To: ${to}`, `Message-ID: <${unique("mail")}@example.com>`, "MIME-Version: 1.0", ...headers, "", ...body].join("\r\n");
  const again = async () => {
    const address = `${BASE_URL}/cdn-cgi/handler/email?${new URLSearchParams({ from, to })}`;
    const { port } = new URL(BASE_URL);
    const answer = await fetch(address.replace(new URL(BASE_URL).host, `127.0.0.1:${port}`), { method: "POST", body: raw });
    return { status: answer.status, text: await answer.text() };
  };
  const first = await again();
  assert.equal(first.status, 200, first.text);
  return again;
}

test("a mail becomes a request: its letters, its links and its signature are read, and a long one to its end", async () => {
  const [owner, member] = [await openOwner(), await newMember("mailed")];
  await withPeople("removal-mail", [owner, member.person], async () => {
    const [plain, linked, last] = [await postAs(member.person, unique("one")), await postAs(member.person, unique("two")), await postAs(member.person, unique("three"))];
    const requestOf = async (from) => (await asks(owner, "GET", REQUESTS)).requests.filter(({ contact }) => contact === from);

    const quoted = `${unique("quoted")}@example.com`;
    await mails(quoted, ["Subject: please help", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: quoted-printable"], [
      `caf=C3=A9 pictures are at ${BASE_URL}/pos=`, `ts/${plain}`, CONSENT, "signed: Zo=C3=AB Example",
    ]);
    const [first, ...none] = await requestOf(quoted);
    assert.equal(none.length, 0);
    assert.deepEqual([first.signature, first.missing], ["Zo\u00eb Example", []], JSON.stringify(first));
    assert.ok(first.locations.includes(`/posts/${plain}`), first.locations);
    assert.ok(first.details.includes("caf\u00e9 pictures"), first.details);

    const drawn = `${unique("drawn")}@example.com`;
    await mails(drawn, ["Subject: a page", "Content-Type: text/html; charset=utf-8"], [
      `<p>this one: <a href="${BASE_URL}&#x2f;posts&#x2F;${linked}">here</a> &#x26; nowhere&#33;</p><p>${CONSENT}</p><p>signed: Jo&#x00e3;o</p>`,
    ]);
    const [page] = await requestOf(drawn);
    assert.ok(page.locations.includes(`/posts/${linked}`), page.locations);
    assert.ok(page.details.includes("& nowhere!"), page.details);
    assert.equal(page.signature, "Jo\u00e3o");

    const wordy = `${unique("wordy")}@example.com`;
    await mails(wordy, ["Subject: a long one", "Content-Type: text/plain; charset=utf-8"], [
      ...Array.from({ length: 700 }, (_, line) => `line ${line} of a long story about a lost sock and who has it now`), `${BASE_URL}/posts/${last}`, CONSENT, "signed: Long Writer",
    ]);
    const [long] = await requestOf(wordy);
    assert.deepEqual([long.details.startsWith("a long one"), long.locations.includes(`/posts/${last}`)], [true, true], `${long.details.slice(0, 80)} / ${long.locations}`);
  });
});

test("somebody can send five mails a day, and one that was sent twice is still only one", async () => {
  const owner = await openOwner();
  await withPeople("removal-mail-limit", [owner], async () => {
    const from = `${unique("often")}@example.com`;
    const send = (number) => mails(from, [`Subject: number ${number}`, "Content-Type: text/plain"], [`${BASE_URL}/posts/1`, CONSENT, "signed: Often Asking"]);
    const again = await send(0);
    for (let number = 1; number < MOST_A_DAY; number += 1) await send(number);
    const filed = async () => (await asks(owner, "GET", REQUESTS)).requests.filter(({ contact }) => contact === from).length;
    assert.equal(await filed(), MOST_A_DAY);
    assert.doesNotMatch((await again()).text, /can't take more requests/, "a mail that's filed already isn't refused");
    await assert.rejects(send(MOST_A_DAY), /can't take more requests/);
    assert.equal(await filed(), MOST_A_DAY);
  });
});

test("the draft report: posts that aren't there, what's held and what isn't, and how to reach whoever asked, only when wanted", async () => {
  const [owner, member, free] = [await openOwner(), await newMember("drafted"), await newMember("notheld")];
  const visitor = await Person.open("visitor-draft");
  await withPeople("removal-draft", [owner, member.person, free.person, visitor], async () => {
    const [held, loose] = [await postAs(member.person, unique("about a hat")), await postAs(free.person, unique("about a coat"))];
    const gone = 888_888_801;
    const contact = `${unique("reach")}@example.com`;
    const { id } = await asks(visitor, "POST", "/api/take-it-down", {
      locations: [held, loose, gone].map((post) => `/posts/${post}`).join("\n"), actingFor: "behalf", goodFaith: true, signature: "Dana Draft", contact, details: "see https://example.com/x",
    }, 201);
    await asks(owner, "POST", "/api/admin/legal-holds", { kind: "user", target: member.username }, 201);
    const draft = async (query = "") => (await asks(owner, "GET", `${REQUESTS}/${id}/packet${query}`)).text;
    const text = await draft();
    const has = (line) => assert.ok(text.includes(line), `no "${line}" in:\n${text}`);
    has(`Post ${gone} was named but isn't on the forum: deleted, or a wrong number.`);
    has(`Held: account ${member.id} (${member.username})`);
    has(`Held: post ${held} (through its author's account)`);
    has(`!!! NO LEGAL HOLD on account ${free.id} (${free.username}). It can still be deleted.`);
    has(`!!! NO LEGAL HOLD on post ${loose}. It can still be deleted.`);
    assert.ok(!text.includes(contact), "who asked is left out");
    const whole = await draft("?requester=1");
    for (const line of ["Asking for: someone they act for", "Name they signed with: Dana Draft", `How to reach them: ${contact}`, "What they added: see [link left out]"]) {
      assert.ok(whole.includes(line), `no "${line}" in:\n${whole}`);
    }
    await isTold(owner, 404, "couldn't find a request", "GET", `${REQUESTS}/999999999/packet`);
    const { holds } = await asks(owner, "GET", "/api/admin/legal-holds");
    await asks(owner, "DELETE", `/api/admin/legal-holds/${holds.find(({ username }) => username === member.username).id}`);
    await asks(owner, "POST", `${REQUESTS}/${id}/decline`);
  });
});
