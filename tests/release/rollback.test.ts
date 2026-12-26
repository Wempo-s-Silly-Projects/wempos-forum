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

// The manual rollback command, against a fake Cloudflare. No network. Every
// id is made up; the answers have the shapes the live API had on 2026-12-26.
import { test } from "node:test";
import assert from "node:assert/strict";
import { history } from "../../scripts/release/platform-cf.ts";
import { rollback } from "../../scripts/release/rollback.ts";

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "made-up-api-token-for-tests";
const id = (n: number): string => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;

interface Version {
  readonly build: string;
  readonly tag?: string | null;
  readonly vars?: Readonly<Record<string, string>>;
  readonly deployable?: boolean;
  readonly trigger?: string;
}
type Split = readonly (readonly [version: number, percentage: number])[];

const ok = (result: unknown): Response => Response.json({ success: true, errors: [], messages: [], result });
const no = (status: number, code: number, message: string): Response =>
  Response.json({ success: false, errors: [{ code, message }], messages: [], result: null }, { status });

// `past` is oldest first; a plain number is that version at 100%.
class Cloud {
  readonly versions: Readonly<Record<number, Version>>;
  readonly worker: string;
  readonly posts: { readonly url: string; readonly body: unknown }[] = [];
  readonly lines: string[] = [];
  appliedTag: string | null = "v1";
  onPost: (() => Response | Error) | null = null;
  broken = "";
  past: { id: string; created_on: string; annotations: Record<string, string>; versions: { version_id: string; percentage: number }[] }[] = [];

  constructor(versions: Readonly<Record<number, Version>>, past: readonly (number | Split)[], worker = "wempos-forum") {
    this.versions = versions;
    this.worker = worker;
    for (const entry of past) this.add((typeof entry === "number" ? [[entry, 100] as const] : entry).map(([n, percentage]) => ({ version_id: id(n), percentage })));
  }

  add(versions: { version_id: string; percentage: number }[]): string {
    const day = String(this.past.length + 1).padStart(2, "0");
    const entry = { id: `dep-${day}`, created_on: `2026-12-${day}T10:00:00.000000Z`, annotations: { "workers/message": `deploy ${day}` }, versions };
    this.past = [entry, ...this.past];
    return entry.id;
  }

  detail(versionId: string): Response {
    const version = Object.entries(this.versions).find(([n]) => id(Number(n)) === versionId)?.[1];
    if (!version || versionId === this.broken) return no(404, 100146, "The requested Worker version could not be found");
    const { build, tag = "v1", vars = {} } = version;
    return ok({
      id: versionId, metadata: { created_on: "2026-12-01T00:00:00Z", author_email: "someone@example.com" },
      resources: {
        script_runtime: tag === null ? {} : { migration_tag: tag },
        bindings: Object.entries({ COMMIT_SHA: build, ...vars }).map(([name, text]) => ({ type: "plain_text", name, text })),
      },
    });
  }

  readonly fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace(`/client/v4/accounts/${ACCOUNT}/workers/scripts`, "");
    const mine = `/${this.worker}`;
    if (init.method === "POST" && path === `${mine}/deployments`) {
      const body = JSON.parse(String(init.body)) as { versions: { version_id: string; percentage: number }[] };
      this.posts.push({ url, body });
      const special = this.onPost?.();
      if (special instanceof Error) throw special;
      return special ?? ok({ id: this.add(body.versions) });
    }
    assert.equal(init.method, "GET", "only the deployment is ever written");
    if (path === "") return ok([{ id: this.worker, ...(this.appliedTag === null ? {} : { migration_tag: this.appliedTag }) }]);
    if (path === `${mine}/deployments`) return ok({ deployments: this.past.slice(0, Number(searchParams.get("per_page") ?? "10")) });
    if (path === `${mine}/versions`) {
      return ok({
        items: Object.entries(this.versions).filter(([, { deployable = true }]) => deployable).reverse().map(([n, version]) => ({
          id: id(Number(n)), number: Number(n), metadata: {}, annotations: { "workers/triggered_by": version.trigger ?? "version_upload" },
        })),
      });
    }
    return await Promise.resolve(this.detail(path.split("/").at(-1) ?? ""));
  };

  async run(...argv: string[]): Promise<{ code: number; text: string }> {
    this.lines.length = 0;
    const code = await rollback(argv, {
      env: { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT },
      print: (line) => { this.lines.push(line); }, fetch: this.fetch, sleep: async () => { await Promise.resolve(); },
    });
    const text = this.lines.join("\n");
    assert.ok(!text.includes(TOKEN) && !text.includes("someone@example.com"));
    return { code, text };
  }
}

const THREE = { 1: { build: "aaaaaa1" }, 2: { build: "bbbbbb2" }, 3: { build: "cccccc3" } };

test("without --yes it only says what it would do", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3]);
  const { code, text } = await cloud.run();
  assert.equal(code, 0);
  assert.match(text, new RegExp(`Live now: +${id(3)} at 100% \\(build cccccc3\\)`));
  assert.match(text, new RegExp(`Going back: ${id(2)} \\(build bbbbbb2\\), had everyone from 2026-12-02 10:00 UTC`));
  assert.match(text, /Database migrations are NOT undone/);
  assert.match(text, new RegExp(`Nothing was changed.*\\n.*--to ${id(2)} --yes`));
  assert.doesNotMatch(text, /WARNING|release may be running/);
  assert.equal(cloud.posts.length, 0);
});

test("--yes moves everyone, reads it back and says how to check", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3]);
  const { code, text } = await cloud.run("--yes");
  assert.equal(code, 0);
  assert.equal(cloud.posts.length, 1);
  assert.deepEqual((cloud.posts[0]?.body as { versions: unknown }).versions, [{ version_id: id(2), percentage: 100 }]);
  assert.match(text, /NOT undone[^]*DONE: [^]*curl -s https:\/\/wempos-forum\.com\/api\/version .*"commit":"bbbbbb2"/);
  assert.match(text, /next push to production: revert/);
});

test("a version that was rolled back itself is skipped", async () => {
  // 3 was bad and 2 came back: going back from 2 means 1, not 3.
  assert.match((await new Cloud(THREE, [1, 2, 3, 2]).run()).text, new RegExp(`Going back: ${id(1)}`));
  // 3 was tried again later and then replaced by something newer: fine again.
  const four = { ...THREE, 4: { build: "ddddddd4" } };
  assert.match((await new Cloud(four, [1, 2, 3, 2, 3, 4]).run()).text, new RegExp(`Going back: ${id(3)}`));
  // 3 was rolled back, 4 is the next try: back to 2.
  assert.match((await new Cloud(four, [1, 2, 3, 2, 4]).run()).text, new RegExp(`Going back: ${id(2)}`));
});

test("splits don't count as having every visitor", async () => {
  const cloud = new Cloud(THREE, [1, [[1, 100], [2, 0]], [[1, 50], [2, 50]], 1, 3]);
  assert.match((await cloud.run()).text, new RegExp(`Going back: ${id(1)}`));
});

test("a release stuck halfway goes back to the version it started from", async () => {
  const { code, text } = await new Cloud(THREE, [1, 2, [[2, 90], [3, 10]]]).run();
  assert.equal(code, 0);
  assert.match(text, new RegExp(`Going back: ${id(2)}`));
  assert.match(text, /release may be running/);
});

test("the same code with another secret is pointed out, with the way to older code", async () => {
  const cloud = new Cloud({ 1: { build: "aaaaaa1" }, 2: { build: "bbbbbb2" }, 3: { build: "bbbbbb2", trigger: "secret" } }, [1, 2, 3]);
  const { text } = await cloud.run();
  assert.match(text, new RegExp(`Going back: ${id(2)}`));
  assert.match(text, /SAME CODE as now/);
  assert.match(text, new RegExp(`last different build is aaaaaa1: .*--to ${id(1)} --yes`));
});

test("a version with maintenance on comes with a warning", async () => {
  const on = { 1: { build: "aaaaaa1", vars: { MAINTENANCE_MODE: "on" } }, 2: { build: "bbbbbb2" } };
  assert.match((await new Cloud(on, [1, 2]).run()).text, /MAINTENANCE MODE ON/);
});

test("a Durable Object migration in between makes it impossible, --yes or not", async () => {
  for (const tag of [null, "v0"]) {
    const cloud = new Cloud({ 1: { build: "aaaaaa1", tag }, 2: { build: "bbbbbb2" } }, [1, 2]);
    for (const argv of [[], ["--yes"], ["--to", id(1), "--yes"]]) {
      const { code, text } = await cloud.run(...argv);
      assert.equal(code, 1);
      assert.match(text, /Can't roll back: .*Durable Object migration lies in between/);
    }
    assert.equal(cloud.posts.length, 0);
    assert.match((await cloud.run("--list")).text, /aaaaaa1 .*can't go back: Durable Object migration/);
  }
});

test("--to goes to exactly that version, even one that was rolled back", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3, 2]);
  assert.equal((await cloud.run("--to", id(3), "--yes")).code, 0);
  assert.deepEqual((cloud.posts[0]?.body as { versions: unknown }).versions, [{ version_id: id(3), percentage: 100 }]);
});

test("--to refuses the live version, an unproven one and one that is too old", async () => {
  const cloud = new Cloud({ ...THREE, 1: { build: "aaaaaa1", deployable: false }, 4: { build: "never" } }, [1, 2, 3]);
  for (const [n, why] of [[3, /already has every visitor/], [4, /never had every visitor/], [1, /newest 100 versions/]] as const) {
    const { code, text } = await cloud.run("--to", id(n), "--yes");
    assert.equal(code, 1);
    assert.match(text, why);
  }
  assert.equal(cloud.posts.length, 0);
});

test("with nothing before the live version it says so", async () => {
  const { code, text } = await new Cloud({ 1: { build: "aaaaaa1" } }, [1]).run("--yes");
  assert.equal(code, 1);
  assert.match(text, /no earlier version/);
});

test("--list shows time, id, build and message, newest first", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3, 2]);
  const { code, text } = await cloud.run("--list");
  assert.equal(code, 0);
  const rows = text.split("\n").slice(1);
  assert.deepEqual(rows, [
    `2026-12-04 10:00 UTC  ${id(2)}  bbbbbb2  deploy 04 [LIVE NOW]`,
    `2026-12-03 10:00 UTC  ${id(3)}  cccccc3  deploy 03 [was rolled back]`,
    `2026-12-01 10:00 UTC  ${id(1)}  aaaaaa1  deploy 01`,
  ]);
  assert.equal(cloud.posts.length, 0);
});

test("--env beta works on beta only", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3], "wempos-forum-beta");
  const { code, text } = await cloud.run("--env", "beta", "--yes");
  assert.equal(code, 0);
  assert.match(cloud.posts[0]?.url ?? "", /\/scripts\/wempos-forum-beta\/deployments$/);
  assert.match(text, /https:\/\/beta\.wempos-forum\.com\/api\/version[^]*next push to development/);
});

test("a rollback that can't be confirmed is never called done", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3]);
  cloud.onPost = () => new TypeError("fetch failed");
  const { code, text } = await cloud.run("--yes");
  assert.equal(code, 1);
  assert.match(text, new RegExp(`NOT CONFIRMED: [^]*Live right now: ${id(3)} at 100%`));
  assert.doesNotMatch(text, /DONE/);
});

test("a secret that changed since then doesn't stop a rollback", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3]);
  cloud.onPost = () => {
    cloud.onPost = null;
    return no(400, 10220, "The following secrets have changed: RELAY_TOKEN");
  };
  const { code, text } = await cloud.run("--yes");
  assert.equal(code, 0);
  assert.match(cloud.posts[1]?.url ?? "", /\?force=true$/);
  assert.match(text, /note: a secret changed/);
});

test("one unreadable old version doesn't block a rollback to another", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3]);
  cloud.broken = id(1);
  assert.equal((await cloud.run("--yes")).code, 0);
  assert.match((await cloud.run("--list")).text, new RegExp(`${id(1)}  unknown`));
});

test("a missing token or account is named plainly", async () => {
  const lines: string[] = [];
  const ask = async (env: Record<string, string>): Promise<string> => {
    lines.length = 0;
    const fetch = async (): Promise<Response> => await Promise.reject(new Error("nothing may be sent"));
    assert.equal(await rollback(["--yes"], { env, print: (line) => { lines.push(line); }, fetch }), 1);
    return lines.join("\n");
  };
  assert.match(await ask({}), /CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are not set/);
  assert.match(await ask({ CLOUDFLARE_API_TOKEN: TOKEN }), /: CLOUDFLARE_ACCOUNT_ID is not set/);
  assert.doesNotMatch(await ask({}), /sign in|log ?in/i);
});

test("wrong options change nothing and show the usage", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3]);
  for (const argv of [["--env", "production"], ["--to", "2222"], ["--list", "--yes"], ["--force"], ["extra"]]) {
    const { code, text } = await cloud.run(...argv);
    assert.equal(code, 2);
    assert.match(text, /usage: node scripts\/release\/rollback\.ts/);
  }
  assert.equal(cloud.posts.length, 0);
});

test("history() reads only the newest versions in full, plus the one asked for", async () => {
  const cloud = new Cloud(THREE, [1, 2, 3]);
  const options = { root: "/nowhere", worker: "wempos-forum", accountId: ACCOUNT, token: () => TOKEN, fetch: cloud.fetch, processEnv: {} };
  const read = async (wanted: Parameters<typeof history>[1]): Promise<boolean[]> =>
    (await history(options, wanted)).versions.map(({ details }) => details !== null);
  assert.deepEqual(await read({ details: 1 }), [true, false, false]);
  assert.deepEqual(await read({ details: 1, include: id(1) }), [true, false, true]);
});
