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

// Shared steps for the admin specs (not a spec itself: no .e2e.ts): getting
// to the desk the way an
// admin does, the staff menu on a post, reporting something, being locked out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "playwright";
import { ADMIN_URL, PASSWORD, Person } from "./browser.ts";
import { cardControl, openUntilSeen } from "./kit.ts";
import { callAs } from "./people.ts";
import { ROOT } from "./server.ts";

const strings = JSON.parse(readFileSync(join(ROOT, "public", "locales", "en.json"), "utf8")) as Record<string, string>;

// The English line a person reads for a key, with its {blanks} filled in.
export function say(key: string, blanks: Record<string, string | number> = {}): string {
  const line = strings[key];
  assert.ok(line, `no English text for ${key}`);
  return line.replace(/\{(\w+)\}/g, (_whole, name: string) => String(blanks[name] ?? `{${name}}`));
}

export async function seeStatus(person: Person, key: string, blanks: Record<string, string | number> = {}): Promise<void> {
  await person.page.locator("#status-message", { hasText: say(key, blanks) }).waitFor();
}

// The admin host has its own sign-in: a handoff through the forum.
export async function openDesk(person: Person, who: string, path = "/admin"): Promise<void> {
  const page = person.page;
  await page.goto(ADMIN_URL + "/admin", { waitUntil: "domcontentloaded" });
  await person.settle();
  await page.locator('a[href^="/admin-handoff/start"]').click();
  await page.locator(".desk-signin", { hasText: say("admin.signedInAs", { username: who }) }).waitFor();
  await person.settle();
  await person.expectClean("signing in at the desk");
  if (path !== "/admin") await deskGo(person, path);
}

export async function deskGo(person: Person, path: string): Promise<void> {
  await person.page.goto(ADMIN_URL + path, { waitUntil: "domcontentloaded" });
  await person.page.locator(".desk-content h1").waitFor();
  await person.settle();
}

export async function openAdminDesk(path = "/admin"): Promise<Person> {
  const admin = await Person.open("admin_c", "admin_c");
  await openDesk(admin, "admin_c", path);
  return admin;
}

// A control in the root post's More menu, under its Admin group.
export async function staffControl(person: Person, postId: number, selector: string): Promise<Locator> {
  const page = person.page;
  const root = page.locator(`article.post-card[data-post-id="${postId}"]`).first();
  const target = root.locator(selector).first();
  await target.waitFor({ state: "attached" });
  // More first; the Admin menu inside it only shows once More is open.
  const closed = [`thread-more-${postId}`, `thread-staff-${postId}`].map((panel) => `[aria-controls="${panel}"][aria-expanded="false"]:visible`);
  await openUntilSeen(target, root.locator(closed.join(", ")).first());
  return target;
}

export async function memberId(person: Person, username: string): Promise<number> {
  const found = await callAs(person, "GET", `/api/users/${username}`);
  const data = found.data as { user?: { id?: number }; id?: number } | null;
  const id = Number(data?.user?.id ?? data?.id);
  assert.ok(id > 0, `look up ${username}: ${JSON.stringify(found)}`);
  return id;
}

async function sendReport(person: Person, path: RegExp, reason: string): Promise<void> {
  const page = person.page;
  await page.locator("#report-dialog[open]").waitFor();
  await page.fill("#report-reason", reason);
  const sent = await person.write("POST", path, () => page.click('#report-dialog button[type="submit"]'));
  assert.equal(sent.status, 201, `report: ${sent.status} ${sent.text}`);
  await seeStatus(person, "reports.sent");
  await page.locator("#report-dialog").waitFor({ state: "hidden" });
  await person.expectClean("sending a report");
}

export async function reportPost(person: Person, postId: number, reason: string): Promise<void> {
  await person.goto(`/posts/${postId}`);
  await (await cardControl(person, postId, '[data-action="report"]')).click();
  await sendReport(person, new RegExp(`^/api/posts/${postId}/reports$`), reason);
}

export async function reportProfile(person: Person, username: string, reason: string): Promise<void> {
  await person.goto(`/users/${username}`);
  await person.page.click('[data-action="report-profile"]');
  await sendReport(person, /^\/api\/users\/\d+\/reports$/, reason);
}

// A banned member types their password: the server says no, says why, and
// leaves them signed out. What the page makes of that answer is its own check
// (admin-bans.e2e.ts, the ban screen).
export async function signInBanned(person: Person, username: string, reason?: string): Promise<void> {
  const page = person.page;
  await person.goto("/signin");
  await page.fill("#signin-username", username);
  await page.fill("#signin-password", PASSWORD);
  person.allow({ method: "POST", path: /^\/api\/auth\/login$/, status: 403 });
  const answer = await person.write("POST", /^\/api\/auth\/login$/, () =>
    page.click('form:has(#signin-username) button[type=submit]'));
  assert.equal(answer.status, 403, `a banned member signing in: ${answer.status} ${answer.text}`);
  const given = (answer.json() as { reason?: unknown }).reason;
  assert.ok(reason === undefined ? given : given === reason, `the refusal carries the ban's reason: ${answer.text}`);
  const session = await callAs(person, "GET", "/api/session");
  assert.equal((session.data as { user?: unknown }).user ?? null, null, "a banned member stays signed out");
}

// The member's unread bell line, read on their own notifications page.
export async function seeNotification(person: Person, text: string): Promise<void> {
  await person.goto("/notifications");
  await person.page.locator(".notification-unread", { hasText: text }).first().waitFor();
  await person.expectClean(`reading the notification "${text}"`);
}
