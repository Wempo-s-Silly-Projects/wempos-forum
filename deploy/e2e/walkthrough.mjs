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

// A real browser walks through a freshly installed self-hosted forum, the way
// an owner and a member would. It passes the Anubis CAPTCHA for real.
//
//   FORUM_URL=https://host/ FORUM_SETUP_KEY="$(sudo forumctl setup-key)" \
//     node deploy/e2e/walkthrough.mjs
//
// Needs a forum with no owner yet, and Playwright with Chromium. Optional:
// E2E_SCREENS=<dir> saves a screenshot per step, E2E_VERIFY_TLS=1 refuses
// self-signed certificates (they are accepted by default for Caddy's own CA).
// All accounts and passwords are made up per run and never printed.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import process from "node:process";
import { Buffer } from "node:buffer";
import { URL } from "node:url";
import { join } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");

const base = (process.env.FORUM_URL || "").replace(/\/+$/, "");
const setupKey = (process.env.FORUM_SETUP_KEY || "").trim();
if (!base || !setupKey) {
  process.stderr.write("set FORUM_URL and FORUM_SETUP_KEY\n");
  process.exit(2);
}
const screens = process.env.E2E_SCREENS || "";
if (screens) mkdirSync(screens, { recursive: true });

// Anubis challenges browsers, and denies ones that call themselves headless.
// The launch flag covers service worker requests too.
const userAgent = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const password = () => `e2e-${randomBytes(12).toString("base64url")}!9a`;
const run = randomBytes(3).toString("hex");
const owner = { name: `owner_${run}`, password: password() };
const member = { name: `member_${run}`, password: password() };
const word = `zephyrquill${run}`;
const notice = `welcome to the self-hosted forum (${run})`;
const secrets = [setupKey, owner.password, member.password];
const redact = (text) => secrets.reduce((out, secret) => out.replaceAll(secret, "[redacted]"), text);

function testPicture(width = 480, height = 270) {
  const chunk = (type, data) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "ascii");
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rows.set([Math.floor((x * 255) / width), Math.floor((y * 255) / height), 180], y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const browser = await chromium.launch({ args: [`--user-agent=${userAgent}`] });
const contextOptions = {
  ignoreHTTPSErrors: process.env.E2E_VERIFY_TLS !== "1",
  viewport: { width: 1200, height: 800 },
  deviceScaleFactor: 2,
  userAgent,
  locale: "en-US",
  // No typing or fade-in effects caught halfway in the screenshots.
  reducedMotion: "reduce",
};
const context = await browser.newContext(contextOptions);
context.setDefaultTimeout(30_000);
const page = await context.newPage();
const serverErrors = [];
context.on("response", (response) => {
  if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`);
});

let shot = 0;
async function snap(name, options = {}, target = page) {
  if (!screens) return;
  shot += 1;
  await target.screenshot({ path: join(screens, `${String(shot).padStart(2, "0")}-${name}.png`), ...options });
}

let failures = 0;
async function step(name, action) {
  try {
    const note = await action();
    process.stdout.write(`PASS ${name}${note ? `: ${note}` : ""}\n`);
  } catch (error) {
    failures += 1;
    process.stdout.write(`FAIL ${name}: ${redact(String(error?.message || error)).split("\n").slice(0, 4).join(" | ")}\n`);
    await snap(`failed-${name}`).catch(() => {});
  }
}

const visit = (path) => page.goto(base + path, { waitUntil: "domcontentloaded" });
const form = (name) => page.locator(`form[data-form="${name}"]`);
const main = () => page.locator("main");
const posted = (text) => main().getByText(text).first();

async function signOut() {
  await visit("/");
  await page.getByRole("button", { name: "account", exact: true }).click();
  await page.getByRole("button", { name: "sign out" }).click();
  await page.locator('header a[href="/signin"]').first().waitFor();
}

async function signIn(who) {
  await visit("/signin");
  const signin = form("signin");
  await signin.locator("#signin-username").fill(who.name);
  await signin.locator("#signin-password").fill(who.password);
  await signin.locator('button[type="submit"]').click();
  await page.getByRole("button", { name: "account", exact: true }).waitFor();
}

let postPath = "";

await step("captcha", async () => {
  // A throwaway visitor whose answer is swallowed (204 keeps the challenge on
  // screen), only so the challenge can be seen and photographed.
  const visitor = await browser.newContext(contextOptions);
  const look = await visitor.newPage();
  await visitor.route("**/pass-challenge*", (route) => route.fulfill({ status: 204 }));
  const answered = look.waitForRequest("**/pass-challenge*", { timeout: 90_000 });
  await look.goto(`${base}/setup`, { waitUntil: "domcontentloaded" });
  await answered;
  await snap("captcha", {}, look);
  await visitor.close();
  // The real visit: the browser solves it and gets through on its own.
  const solved = page.waitForResponse("**/pass-challenge*", { timeout: 90_000 });
  await visit("/setup");
  await solved;
  await page.locator("#setup-username").waitFor({ timeout: 90_000 });
  return "challenge solved by the browser";
});

await step("owner-setup", async () => {
  await page.locator("#setup-username").fill(owner.name);
  await page.locator("#setup-password").fill(owner.password);
  await snap("owner-setup");
  await page.locator("#setup-key").fill(setupKey);
  await form("setup").locator('button[type="submit"]').click();
  await page.getByRole("button", { name: "account", exact: true }).waitFor();
  await form("post-create").waitFor();
  await snap("owner-home");
});

await step("owner-sign-out", async () => {
  await signOut();
  await snap("signed-out");
});

await step("member-register", async () => {
  await visit("/signin");
  const signup = form("signup");
  await signup.locator("#signup-username").fill(member.name);
  await signup.locator("#signup-password").fill(member.password);
  await signup.getByLabel("month").selectOption({ label: "March" });
  await signup.getByLabel("year").selectOption({ label: "1995" });
  await signup.getByLabel("where are you joining from?").selectOption("US");
  await signup.getByLabel("which U.S. state?").selectOption({ label: "Oregon" });
  await signup.locator("#signup-consent-agree").check();
  await signup.scrollIntoViewIfNeeded();
  await snap("member-sign-up");
  await signup.locator('button[type="submit"]').click();
  await page.getByRole("button", { name: "account", exact: true }).waitFor();
});

await step("member-post-with-picture", async () => {
  await visit("/");
  const composer = form("post-create");
  await composer.locator('textarea[name="body"]').fill(`hello from a brand new member! the magic word is ${word} :3`);
  await composer.locator('input[data-composer-input="images"]').setInputFiles({ name: "sunset.png", mimeType: "image/png", buffer: testPicture() });
  await composer.getByText("sunset").waitFor();
  await composer.scrollIntoViewIfNeeded();
  await snap("new-post");
  await composer.locator('button[type="submit"]').click();
  await posted(word).waitFor();
  // Posting lands on the thread; fall back to the card's link in the feed.
  const here = new URL(page.url()).pathname;
  postPath = /^\/posts\/\d+$/.test(here) ? here : await page.locator('main a[href^="/posts/"]').first().getAttribute("href");
  await visit(postPath);
  await posted(word).waitFor();
  await snap("post-as-member");
});

await step("member-sign-out", signOut);

// The /setup owner has no age group or country on file, and posting is
// refused until the banner at the top of the page is filled in.
await step("owner-quick-check", async () => {
  await signIn(owner);
  const banner = page.locator("#facts-title").locator("xpath=ancestor::*[.//form][1]");
  await banner.getByLabel("where are you joining from?").selectOption("US");
  await banner.getByLabel("which U.S. state?").selectOption({ label: "Oregon" });
  await banner.getByLabel("month").selectOption({ label: "March" });
  await banner.getByLabel("year").selectOption({ label: "1995" });
  await snap("owner-quick-check");
  await banner.getByRole("button", { name: "save" }).click();
  await page.locator("#facts-title").waitFor({ state: "detached" });
});

await step("owner-reply", async () => {
  await visit(postPath);
  const reply = form("reply").first();
  await reply.locator('textarea[name="body"]').fill(`welcome aboard ${member.name}! glad you made it`);
  const [sent] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/api/posts")),
    reply.locator('button[type="submit"]').click(),
  ]);
  if (!sent.ok()) throw new Error(`replying answered ${sent.status()} ${(await sent.text()).slice(0, 200)}`);
  await posted(`welcome aboard ${member.name}`).waitFor();
  await posted(`welcome aboard ${member.name}`).scrollIntoViewIfNeeded();
  await snap("owner-reply");
});

await step("picture-renders", async () => {
  await visit(postPath);
  const picture = main().locator(".post-attachments img").first();
  await picture.waitFor();
  await picture.scrollIntoViewIfNeeded();
  await page.waitForFunction((img) => img.complete, await picture.elementHandle());
  await snap("picture");
  if (!(await picture.evaluate((img) => img.naturalWidth > 0))) throw new Error("the picture is broken (naturalWidth 0)");
});

await step("search", async () => {
  await visit("/");
  const box = page.getByRole("searchbox", { name: "search posts and people" });
  await box.fill(word);
  await box.press("Enter");
  await main().getByRole("heading", { name: "search results" }).waitFor();
  const hit = main().locator("article", { hasText: word }).first();
  await hit.waitFor();
  await hit.scrollIntoViewIfNeeded();
  await snap("search");
});

await step("password-sign-in-again", async () => {
  await signOut();
  await signIn(owner);
  await snap("signed-in-again");
});

await step("admin-panel", async () => {
  await visit("/admin");
  await main().getByRole("heading", { name: "overview" }).waitFor();
  if (new URL(page.url()).origin !== new URL(base).origin) throw new Error("/admin left the forum's own address");
  await snap("admin");
  return "served at /admin on the forum's own address";
});

await step("change-setting", async () => {
  await visit("/admin/settings");
  await main().getByRole("searchbox", { name: "find a setting" }).fill("global_notice");
  const row = main().locator(".desk-setting").first();
  await row.locator("input, textarea").first().fill(notice);
  const [saved] = await Promise.all([
    page.waitForResponse((response) => response.url().includes("/api/admin/settings") && response.request().method() !== "GET"),
    row.getByRole("button", { name: "save" }).click(),
  ]);
  if (!saved.ok()) throw new Error(`saving answered ${saved.status()}`);
  await snap("setting-saved");
  await visit("/");
  await page.getByText(notice).first().waitFor();
  await snap("setting-visible");
});

if (serverErrors.length) {
  failures += 1;
  process.stdout.write(`FAIL server-errors: ${[...new Set(serverErrors)].join(", ")}\n`);
}
await browser.close();
process.stdout.write(failures ? `${failures} step(s) failed\n` : "all steps passed\n");
process.exit(failures ? 1 : 0);
