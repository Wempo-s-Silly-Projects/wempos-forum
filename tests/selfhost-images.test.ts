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

// Pictures on the self-hosted forum, end to end over HTTP: the real host
// (deploy/host/start.ts) on a throwaway data folder, uploads sent the way the
// composer and profile page send them, then the picture URLs fetched back.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sanitizeImage } from "../api/core/images.ts";

const root = join(import.meta.dirname, "..");
const PNG = new Uint8Array(readFileSync(join(root, "public", "icons", "icon-192.png")));
// An 8x8 one-colour JPEG.
const JPEG = new Uint8Array(Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PT" +
  "gyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAI" +
  "AAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhBy" +
  "JxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKT" +
  "lJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAA" +
  "AAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRom" +
  "JygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExc" +
  "bHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDnaKKKk/RD/9k=",
  "base64"));

let dataDir = "";
let origin = "";
let server: ChildProcess;
let cookie = "";
let csrf = "";

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

async function call(path: string, init: { method?: string; body?: FormData | object } = {}): Promise<Response> {
  const headers: Record<string, string> = { Origin: origin, Cookie: cookie };
  if (csrf) headers["X-CSRF-Token"] = csrf;
  const form = init.body instanceof FormData;
  if (init.body && !form) headers["Content-Type"] = "application/json";
  // Browsers send multipart with a Content-Length; fetch does the same.
  const response = await fetch(origin + path, {
    method: init.method ?? "GET",
    headers,
    body: init.body ? (form ? init.body as FormData : JSON.stringify(init.body)) : null,
  });
  const set = response.headers.getSetCookie()[0];
  if (set) cookie = set.split(";")[0] ?? "";
  return response;
}

// Test responses are read loosely; the assertions check the shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ok(response: Response): Promise<any> {
  const text = await response.text();
  assert.ok(response.ok, `${response.status} ${text}`);
  return JSON.parse(text);
}

function picture(bytes: Uint8Array, mime: string, field: string, extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(extra)) form.append(name, value);
  form.append(field, new File([new Uint8Array(bytes)], "picture", { type: mime }));
  return form;
}

async function assertServed(url: string, original: Uint8Array, mime: string): Promise<void> {
  const expected = sanitizeImage(original)?.bytes;
  assert.ok(expected);
  // Twice: the second answer comes from the host's Cache API.
  for (let round = 0; round < 2; round += 1) {
    const response = await call(url);
    assert.equal(response.status, 200, url);
    assert.equal(response.headers.get("content-type"), mime);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array(expected));
  }
}

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "forum-images-"));
  const port = await freePort();
  origin = `http://localhost:${port}`;
  const setupSecret = randomBytes(24).toString("hex");
  writeFileSync(join(dataDir, "secrets.env"),
    `PASSWORD_PEPPER=${randomBytes(32).toString("hex")}\nSETUP_SECRET=${setupSecret}\n`, { mode: 0o600 });
  writeFileSync(join(dataDir, "forum.env"), `SITE_ORIGIN=${origin}\nCAPTCHA=off\n`);
  server = spawn(process.execPath, ["--no-warnings", join(root, "deploy", "host", "start.ts")], {
    env: { PATH: process.env.PATH, FORUM_DATA: dataDir, PORT: String(port) } as unknown as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    server.on("exit", (code) => reject(new Error(`host exited ${code}`)));
    server.stdout?.on("data", (chunk) => { if (String(chunk).includes("listening on")) resolve(); });
  });
  csrf = (await ok(await call("/api/session"))).csrfToken;
  const setup = await ok(await call("/api/setup", {
    method: "POST",
    body: { username: "host_owner", password: randomBytes(18).toString("hex"), setupKey: setupSecret },
  }));
  csrf = setup.csrfToken;
  await ok(await call("/api/me/facts", {
    method: "POST",
    body: { country: "US", region: "CA", age: { birthYear: 1990, birthMonth: 1 } },
  }));
});

after(() => {
  server?.removeAllListeners("exit");
  server?.kill("SIGTERM");
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

test("a PNG on a post and a JPEG on a reply come back byte for byte", async () => {
  const post = await ok(await call("/api/posts", { method: "POST", body: picture(PNG, "image/png", "images", { body: "png post" }) }));
  const id = post.post?.id ?? post.id;
  await ok(await call(`/api/posts/${id}/replies`, { method: "POST", body: picture(JPEG, "image/jpeg", "images", { body: "jpeg reply" }) }));

  const thread = await ok(await call(`/api/posts/${id}/replies`));
  const reply = (thread.replies ?? thread.posts)[0];
  assert.equal(reply.attachments.length, 1, "the reply lists its picture");
  await assertServed(`/api/attachments/${reply.attachments[0].id}?v=${reply.attachments[0].version}`, JPEG, "image/jpeg");

  const feed = await ok(await call("/api/posts"));
  const listed = (feed.posts ?? feed).find((entry: { id: number }) => entry.id === id);
  assert.equal(listed.attachments.length, 1, "the post lists its picture");
  await assertServed(`/api/attachments/${listed.attachments[0].id}?v=${listed.attachments[0].version}`, PNG, "image/png");
});

test("an avatar upload is served back byte for byte", async () => {
  const uploaded = await ok(await call("/api/me/avatar", { method: "POST", body: picture(PNG, "image/png", "avatar") }));
  await assertServed(uploaded.avatarUrl, PNG, "image/png");
});

test("a community emoji is served back byte for byte", async () => {
  const uploaded = await ok(await call("/api/emoji", { method: "POST", body: picture(PNG, "image/png", "image", { name: "hostcheck" }) }));
  const { emoji } = await ok(await call("/api/emoji"));
  const url = emoji.find((entry: { name: string }) => entry.name === "hostcheck")?.url;
  assert.ok(url, JSON.stringify(uploaded));
  await assertServed(url, PNG, "image/png");
});

// Over 1.9 MB, so the bytes are split across several BLOB rows.
function bigPng(): Uint8Array {
  const data = randomBytes(4_500_000);
  const chunk = Buffer.alloc(12 + data.length); // sanitizer keeps unknown chunks; CRC is not checked
  chunk.writeUInt32BE(data.length, 0);
  chunk.write("prVt", 4);
  data.copy(chunk, 8);
  const end = PNG.length - 12; // before IEND
  return new Uint8Array(Buffer.concat([PNG.subarray(0, end), chunk, PNG.subarray(end)]));
}

test("a picture stored in several chunks comes back whole", async () => {
  const big = bigPng();
  const post = await ok(await call("/api/posts", { method: "POST", body: picture(big, "image/png", "images", { body: "big picture" }) }));
  const feed = await ok(await call("/api/posts"));
  const listed = (feed.posts ?? feed).find((entry: { id: number }) => entry.id === (post.post?.id ?? post.id));
  await assertServed(`/api/attachments/${listed.attachments[0].id}`, big, "image/png");
});

// Same rule as on Cloudflare: a member's picture waits for staff. Its author
// sees it at once, everyone else only after approval.
test("a member's reply picture shows to guests once staff approve it", async () => {
  // Bytes nobody approved yet: already approved ones skip the queue.
  const fresh = new Uint8Array(readFileSync(join(root, "public", "icons", "apple-touch-icon.png")));
  const owner = { cookie, csrf };
  const use = (next: { cookie: string; csrf: string }) => { ({ cookie, csrf } = next); };
  const thread = await ok(await call("/api/posts", { method: "POST", body: { body: "say hi with a picture" } }));
  const path = `/api/posts/${thread.post?.id ?? thread.id}/replies`;
  const pictures = async () => {
    const found = await ok(await call(path));
    return (found.replies ?? found.posts)[0]?.attachments ?? [];
  };

  use({ cookie: "", csrf: "" });
  csrf = (await ok(await call("/api/session"))).csrfToken;
  const joined = await ok(await call("/api/auth/register", { method: "POST", body: {
    username: "host_member", password: randomBytes(18).toString("hex"), country: "US", region: "CA",
    age: { birthYear: 1990, birthMonth: 1 }, birthYear: 1990, birthMonth: 1, consent: { country: "US", agree: true },
  } }));
  csrf = joined.csrfToken;
  await ok(await call("/api/me/facts", { method: "POST", body: { country: "US", region: "CA", age: { birthYear: 1990, birthMonth: 1 } } }));
  await ok(await call(path, { method: "POST", body: picture(fresh, "image/png", "images", { body: "hi!" }) }));
  const [mine] = await pictures();
  assert.equal(mine?.awaiting, true);
  await assertServed(`/api/attachments/${mine.id}?v=${mine.version}`, fresh, "image/png");

  use({ cookie: "", csrf: "" });
  assert.deepEqual(await pictures(), []);
  assert.equal((await call(`/api/attachments/${mine.id}`)).status, 404);

  use(owner);
  await ok(await call(`/api/admin/attachments/${mine.id}/approve`, { method: "POST" }));
  use({ cookie: "", csrf: "" });
  const [approved] = await pictures();
  await assertServed(`/api/attachments/${approved.id}?v=${approved.version}`, fresh, "image/png");
  use(owner);
});
