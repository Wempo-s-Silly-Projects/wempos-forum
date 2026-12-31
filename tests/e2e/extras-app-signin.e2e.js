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

// Signing in to the forum's apps through the browser (module app-sign-in): the
// app opens a page, the person says yes there, and the app gets its own key.
// The app itself is played here: a small server on this machine, like the CLI's.
/* global document */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { after, test } from "node:test";
import { authenticatorCode, openSettings, say, seenBy, userId } from "./account-kit.js";
import { BASE_URL, closeBrowser, PASSWORD } from "./browser.js";
import { freshMember } from "./kit.js";
import { callAs, turnOnTwoSteps } from "./people.js";

after(closeBrowser);

const PANEL = ".app-signin-panel";
const YES = '[data-action="app-signin-yes"]';

/** One try to sign in, the way an app starts it. */
function newTry(parts) {
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, state, path: `/app-signin?${new URLSearchParams({ challenge, state, ...parts })}` };
}

/** An app asking the forum for something, without a browser. */
async function appAsks(method, path, { body, cookie } = {}) {
  const { host, port, origin } = new URL(BASE_URL);
  // An app has no Origin until it's signed in and does what the website does.
  const headers = { host, "content-type": "application/json", "x-wempo-client": "e2e", ...(cookie ? { origin, cookie } : {}) };
  // 127.0.0.1, because Node can't look up forum.localhost everywhere.
  const sent = request({ hostname: "127.0.0.1", port, method, path, headers });
  sent.end(body && JSON.stringify(body));
  const [answer] = await once(sent, "response");
  const text = (await answer.toArray()).join("");
  return { status: answer.statusCode, data: JSON.parse(text), cookie: answer.headers["set-cookie"]?.[0].split(";")[0] };
}

const redeem = (code, verifier) => appAsks("POST", "/api/app-signin/redeem", { body: { code, verifier } });

/** An app that waits on this machine for the browser to come back. */
async function waitingApp(person) {
  const server = createServer((_asked, answer) => { answer.end("back in the app"); });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await person.context.route((url) => url.port === String(port), (route) => route.continue());
  return { port: String(port), close: () => server.close(), back: (step) => person.page.waitForURL((url) => url.port === String(port)).then(() => new URL(person.page.url()).searchParams, (error) => { throw new Error(step, { cause: error }); }) };
}

test("a guest signs in on the website, says yes, and the app is in until they sign it out in settings", async () => {
  const { person, username } = await freshMember("appcli");
  const app = await waitingApp(person);
  await person.run("app-guest", async () => {
    const { page } = person;
    // Leave the page first: what it's still asking for would go out signed out.
    await page.goto("about:blank");
    await person.context.clearCookies();
    const { path, state, verifier } = newTry({ app: "cli", port: app.port, device: "my laptop" });
    await person.goto(path);
    await page.fill("#signin-username", username);
    await page.fill("#signin-password", PASSWORD);
    await page.click('form[data-form="signin"] button[type=submit]');
    await page.locator(PANEL).waitFor();
    assert.match(await page.locator(PANEL).innerText(), new RegExp(`${username}[^]*my laptop`));
    await person.settle();
    await person.snapshot("app-signin-yes");
    await page.click(YES);
    const answer = await app.back("the browser never went back to the app");
    assert.equal(answer.get("state"), state);

    const { status, data, cookie } = await redeem(answer.get("code"), verifier);
    assert.equal(status, 200, JSON.stringify(data));
    const me = await appAsks("GET", "/api/session", { cookie });
    assert.equal(me.data.user.username, username);
    assert.equal(me.data.app.name, "cli");

    await openSettings(person, "security");
    const panel = page.locator(".apps-panel");
    await panel.getByText("my laptop").waitFor();
    await person.snapshot("app-signin-list");
    await person.write("DELETE", /^\/api\/me\/apps\//, () => panel.getByRole("button", { name: say("common.signOut") }).click());
    await panel.getByText(say("appSignIn.none")).waitFor();
    assert.equal((await appAsks("GET", "/api/session", { cookie })).data?.user ?? null, null, "the app is still in");
    await person.expectClean("signing the app out");
  }).finally(app.close);
});

test("a guest without an account makes one, and the app's question is still there", async () => {
  const { person } = await freshMember("appnew");
  const app = await waitingApp(person);
  await person.run("app-new-member", async () => {
    const { page } = person;
    await person.settle(); // nothing may still be asking when the sign-in goes
    await person.context.clearCookies();
    const { path, state } = newTry({ app: "cli", port: app.port, device: "José's büro ❤️" });
    const name = `appnew_${randomBytes(4).toString("hex")}`;
    await person.goto(path);
    await page.locator("main").getByRole("link", { name: say("auth.signUpTitle") }).click();
    await page.fill("#signup-username", name);
    await page.fill("#signup-password", PASSWORD);
    await page.selectOption("#signup-birth-month", "1");
    await page.selectOption("#signup-birth-year", "1990");
    await page.selectOption("#signup-consent-country", "CA");
    await page.check("#signup-consent-agree");
    await page.click('form[data-form="signup"] button[type=submit]');
    await page.locator(PANEL).waitFor();
    assert.match(await page.locator(PANEL).innerText(), new RegExp(`${name}[^]*José's büro ❤️`));
    await page.click(YES);
    const answer = await app.back("the browser never went back to the app");
    assert.deepEqual([answer.get("state"), Boolean(answer.get("code"))], [state, true]);
  }).finally(app.close);
});

test("no sends the app away, and a terminal without a browser gets a code to type", async () => {
  const { person } = await freshMember("appno");
  const app = await waitingApp(person);
  await person.run("app-no-and-code", async () => {
    const { page } = person;
    const refused = newTry({ app: "desktop", port: app.port });
    await person.goto(refused.path);
    await page.click('[data-action="app-signin-no"]');
    const answer = await app.back("no never went back to the app");
    assert.deepEqual([answer.get("error"), answer.get("code"), answer.get("state")], ["denied", null, refused.state]);

    const typed = newTry({ app: "cli", device: "the server in the cupboard" });
    await person.goto(typed.path);
    await page.click(YES);
    const code = (await page.locator(".app-signin-code").innerText()).trim();
    assert.equal(await page.evaluate(() => document.activeElement.className.includes("app-signin-panel")), true, "the keyboard went with the code");
    await person.snapshot("app-signin-code");
    assert.equal((await redeem(code, typed.verifier)).status, 200);
    assert.notEqual((await redeem(code, typed.verifier)).status, 200, "the code worked twice");

    await person.goto("/app-signin?app=cli&challenge=short&state=x");
    await page.getByText(say("appSignIn.broken")).waitFor();
    assert.equal(await page.locator(YES).count(), 0);
    await person.expectClean("a broken link");
  }).finally(app.close);
});

test("the phone app gets a link back to it, on a screen of 320 without anything sticking out", async () => {
  const { person } = await freshMember("appphone");
  await person.run("app-phone", async () => {
    const { page } = person;
    await page.setViewportSize({ width: 320, height: 720 });
    const { path, state } = newTry({ app: "mobile", device: "W".repeat(60) });
    await person.goto(path);
    await page.locator(PANEL).waitFor();
    const wide = await page.evaluate(() => Math.max(...[...document.querySelectorAll(".app-signin-panel, .app-signin-panel *")].map((node) => node.getBoundingClientRect().left + Math.max(node.clientWidth, node.scrollWidth))));
    assert.ok(wide <= 320, `it goes on to ${wide} px`);
    await person.snapshot("app-signin-phone");
    await page.click(YES);
    const link = new URL(await page.locator(`${PANEL} a`).getAttribute("href"));
    assert.equal(link.protocol, "wempos-forum:");
    assert.equal(link.searchParams.get("state"), state);
    await person.expectClean("the phone app");
  });
});

test("the admin app is for staff: a member can't say yes, an admin needs the password and a code", async () => {
  const { person, username } = await freshMember("appadmin");
  await person.run("app-admin", async () => {
    const { page } = person;
    await person.goto(newTry({ app: "admin" }).path);
    await page.getByText(say("admin.staffOnly")).waitFor();
    assert.equal(await page.locator(YES).count() + await page.locator("#app-signin-password").count(), 0);

    const secret = await turnOnTwoSteps(person);
    const id = await userId(person, username);
    await seenBy("owner", "app-admin-promote", async (owner) => {
      assert.equal((await callAs(owner, "POST", `/api/admin/users/${id}/promote`)).status, 200);
    });
    const { path, verifier } = newTry({ app: "admin", device: "my phone" });
    await person.goto(path);
    await person.snapshot("app-signin-admin");
    const send = async (password, code) => {
      await page.fill("#app-signin-password", password);
      await page.fill("#app-signin-code", code);
      return await person.write("POST", /^\/api\/app-signin\/approve$/, () => page.click('form[data-form="app-signin-desk"] button[type=submit]'));
    };
    person.allow({ method: "POST", path: /^\/api\/app-signin\/approve$/, status: 401 });
    assert.equal((await send("somebody else's guess", authenticatorCode(secret, 1))).status, 401);
    assert.notEqual(await person.errorLine(), "");
    const said = await send(PASSWORD, authenticatorCode(secret, 1));
    assert.equal(said.status, 200, said.text);
    const code = new URL(said.json().to).searchParams.get("code");
    const { cookie } = await redeem(code, verifier);
    assert.equal((await appAsks("GET", "/api/session", { cookie })).data.user.role, "admin");
    await person.expectClean("the admin app");
  });
});
