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

// Polytoria worlds (.poly files) on posts: stored under their own type, held
// for staff like a picture, and only ever handed out as a download.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isPolyWorldName, sniffPolyWorld } from "../api/core/poly-world.js";
import { addPictures } from "../public/js/core/composer-files.js";
import { prepareImageUploads } from "../public/js/core/upload-prep.js";
import { exportPictures } from "../public/js/members/account.js";
import { readWorld } from "../public/js/text/poly-world.js";
import { layout, parseColor } from "../public/polytoria/world/layout.js";
import { LIMITS, parseWorld } from "../public/polytoria/world/poly-format.js";
import { shapeName } from "../public/polytoria/world/viewer.js";
import { resolveModules } from "../api/core/modules.js";
import { scanStoredPictures } from "../api/image-scan-job.js";
import { TestD1 } from "./helpers/d1.js";
import { ANN, NOW, OWNER, forum as smallForum } from "./helpers/forum.js";
import { fakeBucket } from "./helpers/media.js";
import { png } from "./helpers/png.js";

// With the owner's switch on.
async function forum() {
  const made = await smallForum();
  made.switchOn("poly-worlds");
  return made;
}

const WORLD = "application/x-poly-world";
const TWO_MB = 2 * 1024 * 1024;
const world = (text = '{"format":"poly"}') => new TextEncoder().encode(text);
const file = (bytes, name = "castle.poly") => new File([bytes], name);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function form(files, body = "look at my world") {
  const sent = new FormData();
  sent.append("body", body);
  sent.append("board", "general");
  for (const one of files) sent.append("images", one, one.name);
  return sent;
}

async function posted(asker, files) {
  const answer = await asker("posts", "POST", form(files));
  assert.equal(answer.status, 201, JSON.stringify(answer.body));
  return answer.body;
}

const stored = (run) => run("SELECT * FROM attachments ORDER BY rowid");

// ---- what counts as a world ---------------------------------------------------------

test("a world is known by its name and its first bytes", () => {
  assert.ok(["a.poly", "A.POLY", " a.poly "].every(isPolyWorldName));
  assert.ok(![undefined, "", "poly", "a.poly.png", "a.polyx"].some(isPolyWorldName));
  const starts = { zstd: [0x28, 0xb5, 0x2f, 0xfd], json: [0x7b, 0x7d], xml: [0x3c, 0x61], bomXml: [0xef, 0xbb, 0xbf, 0x3c] };
  for (const [name, bytes] of Object.entries(starts)) assert.ok(sniffPolyWorld(new Uint8Array(bytes)), name);
  for (const bytes of [[], [0x7b], [0x50, 0x4b, 3, 4], [0x50, 0x4b, 5, 6], [0x4d, 0x5a, 0, 0], [0xef, 0xbb, 0xbf]]) assert.ok(!sniffPolyWorld(new Uint8Array(bytes)), String(bytes));
});

test("the migration leaves what's there alone and lets nothing but a yes or no in", () => {
  const d1 = new TestD1().migrate(279);
  const run = (sql, ...values) => d1.prepare(sql).bind(...values).runSync().results;
  run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (1, 'Ann', 'ann', 's', 'h', 1)");
  run("INSERT INTO posts (id, author_id, body, created_at, last_activity_at) VALUES (1, 1, 'hi', 1, 1)");
  run("INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind) VALUES ('a', 1, 1, 1, 'approved', 'v', 'image/webp', 'h', 'upload')");
  run("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES ('a', 'approved', 0, X'01')");
  const [before] = run("SELECT * FROM attachments");
  d1.database.exec(readFileSync(new URL("../migrations/0280_poly_worlds.sql", import.meta.url), "utf8"));
  assert.deepEqual(d1.database.prepare("SELECT * FROM attachments").all().map((row) => ({ ...row })), [{ ...before, world: 0 }]);
  assert.equal(run("SELECT COUNT(*) AS n FROM attachment_chunks")[0].n, 1);
  for (const value of [2, null]) assert.throws(() => run("UPDATE attachments SET world = ?", value), /constraint failed/);
});

// ---- uploading ----------------------------------------------------------------------

test("a member's world waits for staff: only they and staff can open it", async () => {
  const { run, ann, bob, guest, admin } = await forum();
  const bytes = world();
  await posted(ann, [file(bytes)]);
  const [row] = stored(run);
  assert.deepEqual([row.world, row.status, row.hash, row.created_by], [1, "pending", sha256(bytes), ANN]);
  assert.equal(run("SELECT COUNT(*) AS n FROM image_dimensions")[0].n, 0);

  for (const [asker, status] of [[ann, 200], [admin, 200], [bob, 404], [guest, 404]]) {
    assert.equal((await asker(`attachments/${row.id}`)).status, status);
  }
  const seenBy = async (asker) => (await asker("posts")).body.posts[0].attachments;
  assert.deepEqual((await seenBy(ann)).map(({ mime, awaiting }) => [mime, awaiting]), [[WORLD, true]]);
  assert.deepEqual(await seenBy(bob), []);

  const queue = (await admin("admin/attachments")).body.attachments;
  assert.deepEqual(queue.map(({ id, mime, sizeBytes }) => [id, mime, sizeBytes]), [[row.id, WORLD, bytes.length]]);
  assert.equal((await admin(`admin/attachments/${row.id}/approve`, "POST")).status, 200);
  const open = await guest(`attachments/${row.id}`);
  assert.equal(open.status, 200);
  assert.deepEqual(open.body, bytes);
});

test("switched off, a .poly is refused like any other file, and old worlds still open", async () => {
  const { run, setting, ann, owner, guest } = await forum();
  await posted(owner, [file(world())]);
  run("UPDATE instance_modules SET enabled = 0 WHERE id = 'poly-worlds'");
  setting("x", "y"); // forgets the switches it had read
  const { status, body } = await ann("posts", "POST", form([file(world('{"n":2}'))]));
  assert.equal(status, 400);
  assert.match(body.error, /only JPEG/);
  assert.equal((await guest(`attachments/${stored(run)[0].id}`)).status, 200);
});

test("off until the owner says so", () => assert.equal(resolveModules({}).get("poly-worlds").enabled, false));

test("without the new column pictures work like before", async () => {
  const { run, ann, bob, admin, guest, owner } = await smallForum();
  run("ALTER TABLE attachments DROP COLUMN world");
  await posted(ann, [new File([png()], "dot.png")]);
  const [{ id }] = stored(run);
  assert.equal((await admin("admin/attachments")).body.attachments[0].mime, "image/png");
  assert.equal((await admin(`admin/attachments/${id}/approve`, "POST")).status, 200);
  assert.equal((await guest(`attachments/${id}`)).headers.get("Content-Type"), "image/png");
  assert.deepEqual((await bob("posts")).body.posts[0].attachments.map(({ mime }) => mime), ["image/png"]);
  assert.deepEqual((await ann("me/export")).body.uploads.map(({ mime }) => mime), ["image/png"]);
  run("UPDATE posts SET board = 'showcase'");
  assert.equal((await guest("traditions/showcase")).body.items.length, 1);
  await posted(owner, [new File([png()], "again.png")]);
});

test("a world is a download that can't run or be drawn as a page", async () => {
  const { run, owner, guest } = await forum();
  await posted(owner, [file(world("<html><script>alert(1)</script></html>"))]);
  const { headers } = await guest(`attachments/${stored(run)[0].id}`);
  assert.equal(headers.get("Content-Type"), WORLD);
  assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headers.get("Content-Disposition"), 'attachment; filename="world.poly"');
  assert.match(headers.get("Content-Security-Policy"), /default-src 'none'.*sandbox/);
});

test("too big, not a world, or a world with a picture's name: refused, and nothing is stored", async () => {
  const { run, ann } = await forum();
  const refused = async (one) => {
    const { status, body } = await ann("posts", "POST", form([one]));
    return [status, body.code];
  };
  const big = new Uint8Array(TWO_MB + 1).fill(0x7b);
  assert.deepEqual(await refused(file(big)), [413, "poly_world_too_large"]);
  assert.deepEqual(await refused(file(new TextEncoder().encode("MZ not a world"))), [400, "poly_world_invalid"]);
  assert.deepEqual(await refused(file(png())), [400, "poly_world_invalid"]);
  assert.equal((await refused(file(world(), "castle.png")))[0], 400);
  assert.equal(run("SELECT COUNT(*) AS n FROM posts")[0].n, 0);
  await posted(ann, [file(big.subarray(1))]);
});

test("a world counts as one of the three, and goes with pictures", async () => {
  const { run, ann } = await forum();
  assert.equal((await ann("posts", "POST", form([1, 2, 3, 4].map((n) => file(world(`{"n":${n}}`)))))).status, 400);
  await posted(ann, [file(world()), new File([png()], "dot.png")]);
  assert.deepEqual(stored(run).map(({ world: flag }) => flag).sort(), [0, 1]);
});

test("a world that was taken down stays down", async () => {
  const { run, ann, bob, admin } = await forum();
  await posted(ann, [file(world())]);
  const { id, hash } = stored(run)[0];
  await admin(`admin/attachments/${id}/approve`, "POST");
  // The same bytes again don't need a second look.
  await posted(bob, [file(world())]);
  assert.deepEqual(stored(run).map(({ status }) => status), ["approved", "approved"]);
  await admin(`admin/attachments/${id}/reject`, "POST");
  assert.equal(stored(run).length, 0);
  await posted(ann, [file(world())]);
  assert.deepEqual(stored(run).map(({ status }) => status), ["pending"]);
  run("INSERT INTO ncii_hashes (hash, created_at) VALUES (?, ?)", hash, NOW);
  assert.equal((await ann("posts", "POST", form([file(world())], "again"))).body.code, "image_blocked");
});

const GONE = {
  "on a hidden post": ({ run }, { post_id: post }) => run("UPDATE posts SET visibility = 'hidden' WHERE id = ?", post),
  "on a deleted post": async ({ ann }, { post_id: post }) => assert.equal((await ann(`posts/${post}`, "DELETE")).status, 200),
  "by a banned author": ({ run }) => run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", ANN, OWNER, NOW),
  "taken down by staff": ({ run }, { hash }) => run("INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES (?, ?, ?)", hash, NOW, OWNER),
  "taken down for good": ({ run }, { hash }) => run("INSERT INTO ncii_hashes (hash, created_at) VALUES (?, ?)", hash, NOW),
};
for (const [name, hide] of Object.entries(GONE)) {
  test(`a world ${name} answers like a file that was never there`, async () => {
    const made = await forum();
    const { run, ann, bob, guest, admin } = made;
    await posted(ann, [file(world())]);
    const [row] = stored(run);
    await admin(`admin/attachments/${row.id}/approve`, "POST");
    assert.equal((await guest(`attachments/${row.id}`)).status, 200);
    await hide(made, row);
    for (const asker of [guest, bob]) {
      const answer = async (id) => {
        const { status, headers, body } = await asker(`attachments/${id}`);
        return { status, body, type: headers.get("Content-Type"), cache: headers.get("Cache-Control"), names: [...headers.keys()].sort() };
      };
      const missing = await answer("00000000-0000-4000-8000-000000000000");
      assert.equal(missing.status, 404);
      assert.deepEqual(await answer(row.id), missing);
    }
  });
}

test("the picture scanner is never asked about a world", async (context) => {
  const { env, run, ann } = await forum();
  Object.assign(env, {
    IMAGE_SCAN: "on", IMAGE_SCAN_USERNAME: "user", IMAGE_SCAN_PASSWORD: "made up",
    IMAGE_SCAN_ALERT_EMAILS: "adult@example.com, backup@example.com", RESEND_API_KEY: "made up", MAIL_FROM: "forum@example.com",
  });
  const asked = context.mock.method(globalThis, "fetch", async () => { throw new Error("nobody should be asked"); });
  await posted(ann, [file(world())]);
  await scanStoredPictures(env, new Date("2026-12-30T12:07:00Z"));
  assert.equal(asked.mock.callCount(), 0);
  assert.equal(run("SELECT COUNT(*) AS n FROM image_scans")[0].n, 0);
});

test("the show & tell gallery only shows pictures", async () => {
  const { run, owner, guest } = await forum();
  const share = async (files) => {
    await posted(owner, files);
    run("UPDATE posts SET board = 'showcase'");
  };
  await share([file(world())]);
  const items = async () => (await guest("traditions/showcase")).body.items.map(({ image }) => image.mime);
  assert.deepEqual(await items(), []);
  await share([file(world('{"n":2}')), new File([png()], "dot.png")]);
  assert.deepEqual(await items(), ["image/png"]);
});

test("a world in R2 comes back byte for byte", async () => {
  const { env, run, ann, admin, guest } = await forum();
  Object.assign(env, { MEDIA: fakeBucket(), MEDIA_STEP: "4" });
  const bytes = world('{"n":"R2"}');
  await posted(ann, [file(bytes)]);
  const { id } = stored(run)[0];
  assert.equal(run("SELECT length(data) AS n FROM attachment_chunks")[0].n, 0);
  assert.equal((await admin("admin/attachments")).body.attachments[0].sizeBytes, bytes.length);
  await admin(`admin/attachments/${id}/approve`, "POST");
  assert.deepEqual((await guest(`attachments/${id}`)).body, bytes);
});

test("your data says it's a world, and sending the same post twice makes one", async () => {
  const { run, ann } = await forum();
  const key = { "Idempotency-Key": crypto.randomUUID() };
  const send = () => ann("posts", "POST", form([file(world())]), key);
  const [first, second] = [await send(), await send()];
  assert.equal(first.status, 201);
  assert.ok(second.status < 300, String(second.status));
  assert.equal(stored(run).length, 1);
  assert.deepEqual((await ann("me/export")).body.uploads.map(({ mime }) => mime), [WORLD]);
});

// ---- the browser's side --------------------------------------------------------------

test("the composer takes a .poly up to 2 MB and leaves it as it is", async (context) => {
  const ok = file(world());
  assert.equal(addPictures([], [ok]).notices.length, 1, "not while it's off");
  const before = globalThis.document;
  context.after(() => { globalThis.document = before; });
  globalThis.document = { querySelector: () => ({ content: "poly-worlds" }) };
  assert.deepEqual(addPictures([], [ok]), { files: [ok], notices: [] });
  assert.equal(addPictures([], [file(new Uint8Array(TWO_MB + 1))]).notices.length, 1);
  assert.equal(addPictures([], [file(world(), "castle.zip")]).notices.length, 1);
  assert.deepEqual(await prepareImageUploads([ok]), [ok]);
});

test("your own worlds keep their name ending in the data download", () => {
  const id = "11111111-2222-3333-4444-555555555555";
  assert.deepEqual(exportPictures({ uploads: [{ id, mime: WORLD }] }), [{ path: `/api/attachments/${id}`, name: `images/uploads/${id}.poly` }]);
});

// A worker that answers with `reply`, or never.
function pretendWorker(reply) {
  const made = { stopped: 0, terminate() { made.stopped += 1; }, postMessage() { if (reply) queueMicrotask(() => made.onmessage({ data: reply })); } };
  return made;
}

test("reading a world always ends, and always stops its worker", async () => {
  const root = { children: [] };
  const read = (reply) => {
    const worker = pretendWorker(reply);
    return { worker, answer: readWorld(new ArrayBuffer(2), { makeWorker: () => worker, limit: 20 }) };
  };
  const good = read({ ok: true, world: { root } });
  assert.deepEqual(await good.answer, { root });
  const broken = read({ ok: false, error: "broken zip archive" });
  await assert.rejects(broken.answer, /broken zip archive/);
  const huge = read({ ok: false, tooBig: true, error: "too many" });
  await assert.rejects(huge.answer, { name: "TooBigError" });
  const endless = read(null);
  await assert.rejects(endless.answer, { name: "TimeoutError" });
  assert.deepEqual([good, broken, huge, endless].map(({ worker }) => worker.stopped), [1, 1, 1, 1]);
});

test("too many objects, too deep or too much to unpack says so, and a broken file doesn't", () => {
  const part = (extra) => ({ ClassName: "Part", Name: "p", Properties: {}, ...extra });
  const json = (root) => new TextEncoder().encode(JSON.stringify({ Objects: [root] }));
  const nested = (depth) => Array.from({ length: depth }).reduce((inside) => part({ Children: [inside] }), part());
  const xml = (inner) => new TextEncoder().encode(`<game>${inner}</game>`);
  // One zstd frame of 128 KB repeats of a single letter, which unpacks past the limit.
  const block = [0x02, 0x00, 0x10, 0x41];
  const count = Math.ceil(LIMITS.expanded / (1 << 17)) + 1;
  const bomb = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x58, ...Array.from({ length: count }).flatMap(() => block), 0x03, 0x00, 0x10, 0x41]);
  const many = Array.from({ length: LIMITS.nodes + 1 }, () => part());
  for (const [name, bytes] of Object.entries({
    objects: json(part({ Children: many })), deep: json(nested(LIMITS.depth + 1)),
    properties: json({ Children: [part({ Properties: Object.fromEntries(Array.from({ length: LIMITS.props + 1 }, (_, n) => [`p${n}`, 1])) })] }),
    bomb, junk: new TextEncoder().encode(`{"Objects":[{"ClassName":"Part"}],"x":[${"{},".repeat(LIMITS.marks)}0]}`), xmlDeep: xml("<a>".repeat(LIMITS.depth + 20)),
  })) assert.throws(() => parseWorld(bytes), { name: "TooBigError" }, name);
  for (const bytes of [new TextEncoder().encode("{}"), new Uint8Array(), xml("<a"), new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0xff])]) assert.throws(() => parseWorld(bytes), { name: "Error" });
});

test("what the reader wouldn't use is listed, so staff can see it", () => {
  const read = (value) => parseWorld(new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)));
  const world = { ClassName: "World", Name: "World", ID: "1", Properties: {}, Children: [] };
  assert.deepEqual(read({ Version: "2.0.29", FileType: 0, NonInstanceObjects: [], Objects: [world] }).assets, []);
  const { root, assets } = read({ Version: "x".repeat(101), note: "psst", NonInstanceObjects: [{ ClassName: "ImageAsset", Name: "pic" }], Objects: [{ ...world, secret: [1], LinkedModel: "other" }, { ...world, Name: "second" }] });
  assert.deepEqual(assets.map(({ name }) => name), ["pic", "second", "Version", "note"]);
  assert.equal(assets[3].props.note, "psst");
  assert.deepEqual({ ...root.props }, { "? secret": [1], "? LinkedModel": "other" });
  assert.deepEqual(read('<game><Item class="Part"><Properties><string name="secret">psst</string></Properties></Item></game>').assets.map(({ className }) => className), ["Part"]);
  assert.throws(() => read({ Objects: [{ ...world, Properties: { ["k".repeat(101)]: 1 } }] }), /name is too long/);
  // A zstd frame that only holds bytes to skip.
  assert.throws(() => parseWorld(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x58, 0x11, 0, 0, 0x7b, 0x7d, 0x50, 0x2a, 0x4d, 0x18, 1, 0, 0, 0, 65])), /corrupt/);
});

test("odd colours and shapes don't stop a world from opening", () => {
  assert.deepEqual(parseColor([{ toString: 1, valueOf: 1 }, 1, 0]), { rgb: 0x00ff00, alpha: 1 });
  const { root } = parseWorld(new TextEncoder().encode('{"Objects":[{"ClassName":"Part","Name":"p","Properties":{"Shape":{},"Material":[{}]}}]}'));
  assert.equal(root.className, "Part");
});

test("made-up shapes and numbers from a file stay small and harmless", () => {
  assert.equal(shapeName("Sphere"), "Sphere");
  for (const odd of [["Sphere"], "toString", { a: 1 }, 7, null]) assert.equal(shapeName(odd), "Brick");
  const node = (props, children = []) => ({ className: "Part", name: "p", props, children });
  const child = node({ LocalSize: [1e308, 1e308, 1e308], LocalPosition: [1e308, -1e308, { toString: 1, valueOf: 1 }] });
  const placed = layout(node({ Size: [1e308, 1, "x"], Position: [{ toString: 1 }, "2", null] }, [child]));
  for (const { pos, size } of placed.values()) assert.ok([...pos, ...size].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6), `${pos} ${size}`);
});
