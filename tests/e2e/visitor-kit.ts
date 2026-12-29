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

// Shared steps for the visitor specs (not a spec itself: no .e2e.ts).
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { Locator } from "playwright";
import { totpAt } from "../../api/core/totp.ts";
import { PASSWORD, Person, STEP_MS, type Answer } from "./browser.ts";
import { freshMember, unique } from "./kit.ts";
import { callAs } from "./people.ts";

export const SIGN_UP_FORM = 'form[data-form="signup"]';
export const SIGN_IN_FORM = 'form[data-form="signin"]';
export const WRONG_PASSWORD = "not the right password 1234";

// Waits (bounded) until exactly `count` of something are on the page.
export async function exactly(things: Locator, count: number, what: string): Promise<void> {
  const deadline = Date.now() + STEP_MS;
  while (await things.count() !== count && Date.now() < deadline) await things.page().waitForTimeout(50);
  assert.equal(await things.count(), count, what);
}

// One test with one visitor: a fresh browser that never signed in.
export function visiting(label: string, body: (person: Person) => Promise<void>): void {
  test(label, async () => {
    const person = await Person.open("visitor");
    await person.run(label, () => body(person));
  });
}

export interface SignUpFacts { username: string; password?: string; birthYear?: string; country?: string; state?: string }

// Types a sign-up the way a visitor does; the page must be /signin already.
export async function fillSignUp(person: Person, facts: SignUpFacts): Promise<void> {
  const { page } = person;
  await page.fill("#signup-username", facts.username);
  await page.fill("#signup-password", facts.password ?? PASSWORD);
  await page.selectOption("#signup-birth-month", "1");
  await page.selectOption("#signup-birth-year", facts.birthYear ?? "1990");
  await page.selectOption("#signup-consent-country", { label: facts.country ?? "Canada" });
  if (facts.state) await page.selectOption("#signup-region", { label: facts.state });
  await page.check("#signup-consent-agree");
}

export async function submitSignUp(person: Person): Promise<Answer> {
  return await person.write("POST", /^\/api\/auth\/register$/, () => person.page.locator(`${SIGN_UP_FORM} button[type=submit]`).click());
}

export async function submitSignIn(person: Person, username: string, password: string): Promise<Answer> {
  await person.page.fill("#signin-username", username);
  await person.page.fill("#signin-password", password);
  return await person.write("POST", /^\/api\/auth\/login$/, () => person.page.locator(`${SIGN_IN_FORM} button[type=submit]`).click());
}

// Reads one refusal: the status, the line the person sees, and nothing else.
export async function expectRefusal(person: Person, answer: Answer, status: number, line: RegExp, step: string): Promise<void> {
  assert.equal(answer.status, status, `${step}: ${answer.text}`);
  assert.match(await person.errorLine(), line, `${step}: the message shown`);
  assert.deepEqual(person.problems, [], `${step}: nothing else went wrong`);
}

// The header tells a visitor from a member: "sign in" or the Account menu.
export async function expectSignedOut(person: Person): Promise<void> {
  await person.page.locator('#account-actions a[href="/signin"]').waitFor();
  assert.equal(await person.page.locator("#account-actions .nav-account").count(), 0, "no account menu for a visitor");
}

export async function expectSignedInAs(person: Person, username: string): Promise<void> {
  await person.page.locator("#account-actions .nav-account").waitFor();
  const link = person.page.locator(`#account-actions .nav-account a[href="/users/${username}"]`);
  assert.equal(await link.count(), 1, `the header belongs to ${username}`);
  assert.equal(await person.page.locator('#account-actions a[href="/signin"]').count(), 0, "no sign-in link for a member");
}

export async function signOut(person: Person): Promise<void> {
  await person.page.locator("#account-actions .nav-account .nav-menu-toggle").click();
  const answer = await person.write("POST", /^\/api\/auth\/logout$/, () =>
    person.page.locator('#account-actions .nav-account [data-action="logout"]').click());
  assert.equal(answer.status, 204, "signing out");
}

export async function userId(person: Person, username: string): Promise<number> {
  const found = await callAs(person, "GET", `/api/users/${username}`);
  const id = Number((found.data as { id?: number } | null)?.id);
  assert.ok(id > 0, `look up ${username}: ${JSON.stringify(found)}`);
  return id;
}

export function totpCode(secret: string, offsetSteps = 0): Promise<string> {
  return totpAt(secret, Math.floor(Date.now() / 1000) + offsetSteps * 30);
}

// ---- links that normally arrive by email ------------------------------------
// The check has no mail provider, and the forum keeps only a SHA-256 of each
// link's token. These stand in for the mail: they store a token this spec
// knows in the check's own throwaway database. Setup only; opening the link
// and everything after it goes through the browser.

export function onForumDatabase<T>(use: (db: DatabaseSync) => T): T {
  const stateDir = process.env.E2E_STATE_DIR ?? "";
  assert.ok(stateDir, "E2E_STATE_DIR is not set: run the check with `pnpm e2e`");
  const dir = join(dirname(stateDir), "v3", "d1", "miniflare-D1DatabaseObject");
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".sqlite") && file !== "metadata.sqlite")) {
    const db = new DatabaseSync(join(dir, name), { timeout: 5000 });
    try {
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'email_tokens'").get()) return use(db);
    } finally {
      db.close();
    }
  }
  throw new Error(`no forum database in ${dir}`);
}

export const nowSeconds = (): number => Math.floor(Date.now() / 1000);

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: createHash("sha256").update(token).digest("hex") };
}

export function mailLink(user: number, purpose: "verify" | "reset", email: string | null, ttl = 1800): string {
  const { token, hash } = newToken();
  onForumDatabase((db) => db.prepare(
    "INSERT INTO email_tokens (token_hash, user_id, purpose, email, consent_version, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(hash, user, purpose, email, purpose === "verify" ? "2026-12-20" : null, nowSeconds(), nowSeconds() + ttl));
  return `/signin#${purpose}=${token}`;
}

// Runs a body while the owner's settings are different, and puts them back
// whatever happens (solo specs only: this changes the forum for everyone).
export async function withSettings(settings: Record<string, boolean | string>, body: () => Promise<void>): Promise<void> {
  const set = async (values: readonly (readonly [string, unknown])[]): Promise<void> => {
    const owner = await Person.open("visitor-settings-owner", "owner");
    try {
      await owner.goto("/tags");
      for (const [key, change] of values) {
        const saved = await callAs(owner, "PUT", "/api/admin/settings", { key, ...(change as object) });
        assert.equal(saved.status, 200, `setting ${key}: ${JSON.stringify(saved)}`);
      }
    } finally {
      await owner.close();
    }
  };
  try {
    await set(Object.entries(settings).map(([key, value]) => [key, { value }]));
    await body();
  } finally {
    await set(Object.keys(settings).map((key) => [key, { reset: true }]));
  }
}

// ---- kid accounts: rows that stand in for an approved form and mailed links ----

export interface Kid { id: number; username: string }

// A kid's account the way an approved setup leaves it.
export async function kidAccount(prefix: string): Promise<Kid> {
  const { person, username } = await freshMember(prefix);
  const id = await userId(person, username);
  await person.close();
  onForumDatabase((db) => {
    const now = nowSeconds();
    db.prepare("UPDATE member_facts SET country = 'US', region = 'VT', age_bracket = '9-12' WHERE user_id = ?").run(id);
    db.prepare("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'sealed', ?, ?)").run(id, now, now);
    db.prepare("INSERT INTO parental_consents (request_code, user_id, method, public_posts_ok, dms_ok, reviewer_id, consented_at) VALUES (?, ?, 'signed_form', 1, 0, 1, ?)")
      .run(unique("C").slice(0, 10).toUpperCase(), id, now);
  });
  return { id, username };
}

export function parentLink(kid: Kid): string {
  const { token, hash } = newToken();
  onForumDatabase((db) => db.prepare("INSERT INTO kid_tokens (token_hash, purpose, user_id, created_at, expires_at) VALUES (?, 'parent', ?, ?, ?)")
    .run(hash, kid.id, nowSeconds(), nowSeconds() + 1800));
  return `/kids/parent#token=${token}`;
}

export const kidRow = (kid: Kid) => onForumDatabase((db) => db.prepare("SELECT status, dms_allowed FROM kid_accounts WHERE user_id = ?").get(kid.id)) as
  { status: string; dms_allowed: number } | undefined;

// The page reads its link on load only, and a new hash alone loads nothing.
export async function openParentPage(person: Person, kid: Kid): Promise<void> {
  await person.goto("/tags");
  await person.goto(parentLink(kid));
  await person.page.locator(".kid-parent h2", { hasText: kid.username }).waitFor();
}

export async function pressParentButton(person: Person, button: string, status: number): Promise<void> {
  if (status >= 400) person.allow({ method: "POST", path: /^\/api\/kids\/parent$/, status });
  const answer = await person.write("POST", /^\/api\/kids\/parent$/, () => person.page.getByRole("button", { name: button, exact: true }).click());
  assert.equal(answer.status, status, `${button}: ${answer.text}`);
}
