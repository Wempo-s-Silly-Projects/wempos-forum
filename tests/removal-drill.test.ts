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

// Unannounced removal drills (api/removal-drill.ts): beta only, planned at a
// moment nobody can guess, never recognisable while open, and cleaned up
// without touching anybody else's things.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, makeRequest, now as realNow, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { inspectImageUpload } from "../api/core/images.ts";
import { makePrint, printMatcher, sealPrint } from "../api/core/image-print.ts";
import { pictureWork } from "../api/image-copies.ts";
import { DRILL_CLEAN_AFTER_SECONDS, DRILL_RETRY_SECONDS, drillPictures, drillReport, fireDrill, handleRemovalDrillRoutes, runRemovalDrills, secureRandom } from "../api/removal-drill.ts";

const DAY = 86400;
const START = 1_800_000_000;
const PATH = "/api/admin/removal-drills";

function seeded(seed: number): () => number {
  let state = seed;
  return () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
}

// Decodes the drill's own palette PNGs and scales them like the Images binding.
function decode(png: Uint8Array, limit = 256): { rgba: Uint8Array; width: number; height: number } {
  const file = Buffer.from(png);
  const [w, h] = [file.readUInt32BE(16), file.readUInt32BE(20)];
  const parts = new Map<string, Buffer>();
  for (let at = 8; at < file.length;) {
    const size = file.readUInt32BE(at);
    parts.set(file.toString("latin1", at + 4, at + 8), file.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const palette = parts.get("PLTE") ?? Buffer.alloc(0);
  const raw = inflateSync(parts.get("IDAT") ?? Buffer.alloc(0));
  const scale = Math.min(1, limit / w, limit / h);
  const [width, height] = [Math.round(w * scale), Math.round(h * scale)];
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sum = [0, 0, 0];
    let count = 0;
    for (let sy = Math.floor(y / scale); sy < Math.min(h, (y + 1) / scale); sy++) for (let sx = Math.floor(x / scale); sx < Math.min(w, (x + 1) / scale); sx++) {
      const colour = (raw[sy * (w + 1) + 1 + sx] ?? 0) * 3;
      sum.forEach((value, channel) => { sum[channel] = value + (palette[colour + channel] ?? 0); });
      count++;
    }
    sum.forEach((value, channel) => { rgba[(y * width + x) * 4 + channel] = value / count; });
  }
  return { rgba, width, height };
}

const images = {
  input: (stream: ReadableStream) => {
    const chain = { transform: () => chain, output: async () => {
      const { rgba } = decode(new Uint8Array(await new Response(stream).arrayBuffer()));
      return { response: () => new Response(rgba as Uint8Array<ArrayBuffer>) };
    } };
    return chain;
  },
};

let counter = 0;
async function person(env: TestEnv, role: string, name?: string) {
  counter += 1;
  const username = name ?? `drl${counter}`;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
async function setup(extra: Record<string, unknown> = {}) {
  const env = makeEnv({ CAPTCHA: "off", SITE_ORIGIN: "https://wempos-forum.com", REMOVAL_DRILLS: "on", IMAGES: images, ...extra });
  const owner = await person(env, "admin");
  return { env, owner, member: await person(env, "member"), bot: await person(env, "member", "WemposClaude") };
}
const all = (env: TestEnv, sql: string, ...args: (string | number)[]) => env.__sqlite.prepare(sql).all(...args);
const value = (env: TestEnv, sql: string, ...args: (string | number)[]) => Object.values(env.__sqlite.prepare(sql).get(...args) ?? {})[0];
const route = async (env: TestEnv, session: ForgedSession | null, method = "GET"): Promise<Response> => {
  const answer = await handleRemovalDrillRoutes(makeRequest(PATH, { method, session }), env, PATH, method);
  assert.ok(answer);
  return answer;
};
const status = (code: number) => (error: unknown) => (error as { status?: number }).status === code;
const decide = (env: TestEnv, session: ForgedSession, id: number, what: string, body: unknown = {}) =>
  call(env, `/api/admin/take-it-down/${id}/${what}`, { method: "POST", session, body });
interface Drill { id: number; planned_at: number; request_id: number | null; post_id: number; copy_post_id: number; hash: string; copy_hash: string; copy_down: number | null; cleaned_at: number | null }
const drillOf = (env: TestEnv, requestId: number) => env.__sqlite.prepare("SELECT * FROM removal_drills WHERE request_id = ?").get(requestId) as unknown as Drill;

// Counts the statements a piece of work sends.
async function statements(env: TestEnv, work: () => Promise<unknown>): Promise<number> {
  const db = env.FORUM_DB;
  const prepare = db.prepare.bind(db);
  let sent = 0;
  db.prepare = (sql: string) => { sent += 1; return prepare(sql); };
  try { await work(); } finally { db.prepare = prepare; }
  return sent;
}

test("anything but on means no drills: nothing is written and the route is a 404", async () => {
  for (const setting of [undefined, "", "true", "off"]) {
    const { env, owner } = await setup({ REMOVAL_DRILLS: setting });
    assert.equal(await runRemovalDrills(env, START), null);
    assert.equal(await fireDrill(env, START), 0);
    assert.equal((await drillReport(env)).summary.count, 0);
    for (const method of ["GET", "POST"]) await assert.rejects(route(env, owner.session, method), status(404));
    assert.equal(value(env, "SELECT (SELECT COUNT(*) FROM removal_drills) + (SELECT COUNT(*) FROM posts) + (SELECT COUNT(*) FROM ncii_requests)"), 0);
  }
  const { env } = await setup();
  assert.equal(await handleRemovalDrillRoutes(makeRequest("/api/other"), env, "/api/other", "GET"), null);
});

test("the first drill is planned within 7 days, the next 3.5 to 10.5 days after the last", async () => {
  const planned = async (random: number, last?: number) => {
    const { env } = await setup();
    if (last) env.__sqlite.prepare("INSERT INTO removal_drills (planned_at, created_at, cleaned_at) VALUES (?, 0, 1)").run(last);
    assert.equal(await runRemovalDrills(env, START, () => random), "planned");
    assert.equal(await runRemovalDrills(env, START, () => random), null, "one plan at a time");
    return Number(value(env, "SELECT planned_at FROM removal_drills WHERE cleaned_at IS NULL")) - (last ?? START);
  };
  assert.equal(await planned(0), 1);
  assert.equal(await planned(0.999999), 7 * DAY);
  assert.equal(await planned(0, START - DAY), 3.5 * DAY);
  assert.equal(await planned(0.999999, START - DAY), 10.5 * DAY - 1);
  assert.equal(await planned(0.5, START - 90 * DAY), 90 * DAY + 3.5 * DAY + 1, "after a long break it isn't fired on the spot");
});

test("an idle minute is one read, and setting one up stays inside the query limit", async () => {
  const { env } = await setup();
  await runRemovalDrills(env, START, () => 0.5);
  assert.equal(await statements(env, () => runRemovalDrills(env, START + 60)), 1);
  assert.ok(await statements(env, () => fireDrill(env, START + 120, seeded(3))) <= 40);
  const plan = all(env, "EXPLAIN QUERY PLAN SELECT * FROM removal_drills WHERE cleaned_at IS NULL").map((row) => String(row.detail)).join();
  assert.match(plan, /SEARCH removal_drills USING INDEX/);
});

test("the pictures are clean PNGs, and the copy is found though its hash differs", async () => {
  for (let seed = 1; seed <= 12; seed++) {
    const pictures = await drillPictures(seeded(seed));
    const prints: Uint8Array[] = [];
    for (const { bytes, width, height } of pictures) {
      const clean = await inspectImageUpload(bytes);
      assert.ok(clean);
      assert.deepEqual([clean.mime, clean.width, clean.height], ["image/png", width, height]);
      assert.equal(Buffer.compare(clean.bytes, bytes), 0, "the upload cleaner has nothing to change");
      const small = decode(bytes);
      const print = makePrint(small.rgba, small.width, small.height);
      assert.ok(print);
      prints.push(print);
    }
    const [first, copy] = pictures;
    assert.deepEqual([first.width, first.height], [320, 240]);
    assert.ok(copy.width < 260 && copy.height < 195);
    assert.notEqual(Buffer.compare(first.bytes, copy.bytes), 0);
    assert.equal(printMatcher(sealPrint(prints[0] ?? new Uint8Array()))(prints[1] ?? new Uint8Array()).verdict, "copy", `seed ${seed}`);
  }
});

test("a drill is two normal posts and a normal request that names only the first", async () => {
  const { env, bot } = await setup();
  const id = await fireDrill(env, START, seeded(7));
  const drill = drillOf(env, id);
  assert.deepEqual(all(env, "SELECT id, author_id, visibility, staged_at, parent_id FROM posts ORDER BY id").map((row) => ({ ...row })),
    [drill.post_id, drill.copy_post_id].map((post) => ({ id: post, author_id: bot.id, visibility: "public", staged_at: null, parent_id: null })));
  const request = env.__sqlite.prepare("SELECT * FROM ncii_requests WHERE id = ?").get(id);
  assert.equal(request?.locations, `https://wempos-forum.com/posts/${drill.post_id}`);
  assert.deepEqual([request?.drill, request?.source, request?.status, request?.missing], [1, "form", "open", ""]);
  assert.match(String(request?.contact), /@example\.com$/);
  assert.doesNotMatch(JSON.stringify([request?.signature, request?.contact, request?.details, all(env, "SELECT body FROM posts")]), /drill|test/i);
  assert.deepEqual(all(env, "SELECT image_key FROM removal_targets").map((row) => row.image_key), [drill.hash]);
  for (const [post, hash] of [[drill.post_id, drill.hash], [drill.copy_post_id, drill.copy_hash]] as const) {
    const stored = env.__sqlite.prepare("SELECT a.status, a.hash, c.kind, c.data FROM attachments a JOIN attachment_chunks c ON c.attachment_id = a.id WHERE a.post_id = ?").get(post);
    assert.deepEqual([stored?.status, stored?.kind, stored?.hash], ["approved", "approved", hash]);
    assert.equal(createHash("sha256").update(stored?.data as Uint8Array).digest("hex"), hash);
  }
  assert.equal(value(env, "SELECT COUNT(*) FROM print_queue"), 2);
});

test("while it's open nothing says it's a drill, and only the owner reaches the route", async () => {
  const { env, owner, member } = await setup();
  const admin = await person(env, "moderator");
  for (const method of ["GET", "POST"]) {
    await assert.rejects(route(env, null, method), status(method === "GET" ? 401 : 403));
    for (const who of [member, admin]) await assert.rejects(route(env, who.session, method), status(403));
  }
  const fired = await route(env, owner.session, "POST");
  assert.equal(fired.status, 201);
  assert.deepEqual(await fired.json(), { fired: true });
  assert.equal(value(env, "SELECT COUNT(*) FROM ncii_requests WHERE drill = 1"), 1);
  assert.deepEqual(await (await route(env, owner.session)).json(), {
    drills: [], summary: { count: 0, inTime: 0, copiesDown: 0, alert: { median: null, worst: null, never: 0 }, removal: { median: null, worst: null, never: 0 } },
  });
  assert.doesNotMatch(await (await call(env, "/api/admin/take-it-down", { session: owner.session })).text(), /drill/i);
  await assert.rejects(route(env, owner.session, "DELETE"), status(405));
});

test("the whole path: the copy is found, both go down, the report shows it, and a day later it's gone", async () => {
  const { env, owner, member } = await setup();
  const at = realNow() - 600;
  const id = await fireDrill(env, at, seeded(11));
  const drill = drillOf(env, id);
  const bystander = seedPost(env.__sqlite, { authorId: member.id, body: "mine" });
  const reply = seedPost(env.__sqlite, { authorId: member.id, body: "so pretty!", parentId: drill.post_id });
  env.__sqlite.prepare("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, source_kind, hash) VALUES ('00000000-0000-4000-8000-000000000001', ?, ?, 0, 'image/png', 'v1', 'approved', 'legacy', 'real')").run(bystander, member.id);
  for (let tick = 0; tick < 6; tick++) await pictureWork(env, at + 60 * tick);
  assert.deepEqual(all(env, "SELECT image_key, verdict, state FROM removal_suspects").map((row) => ({ ...row })), [{ image_key: drill.copy_hash, verdict: "copy", state: "open" }]);

  const removed = await decide(env, owner.session, id, "remove", { postIds: [drill.post_id], pictures: [drill.copy_hash] });
  assert.equal(removed.status, 200);
  const before = await drillReport(env);
  assert.deepEqual([before.drills.length, before.drills[0]?.outcome, before.drills[0]?.copyDown, before.drills[0]?.inTime, before.drills[0]?.decidedInTime], [1, "removed", true, true, true]);
  assert.ok(Math.abs((before.summary.removal.median ?? 0) - 10) < 1);

  // Somebody's own picture that looked like it, and a request of their own.
  env.__sqlite.exec(`INSERT INTO removal_suspects (request_id, image_key, verdict, score, revoked, created_at) VALUES (${id}, 'real', 'copy', 0.9, 1, 0);
    INSERT INTO revoked_attachment_hashes (hash, revoked_at) VALUES ('real', 0), ('other', 0);
    INSERT INTO ncii_hashes (hash, request_id, created_at) VALUES ('other', NULL, 0)`);
  await runRemovalDrills(env, realNow(), () => 0.5); // plans the next one
  assert.equal(await runRemovalDrills(env, realNow() + DRILL_CLEAN_AFTER_SECONDS - 60), null, "not before 24 hours");
  assert.equal(await runRemovalDrills(env, realNow() + DRILL_CLEAN_AFTER_SECONDS + 60), "cleaned");
  assert.deepEqual(all(env, "SELECT id FROM posts").map((row) => row.id), [bystander]);
  assert.deepEqual(all(env, "SELECT original_post_id FROM post_archive").map((row) => row.original_post_id), [reply], "a member's reply is archived like any other");
  assert.deepEqual(all(env, "SELECT hash FROM ncii_hashes").map((row) => row.hash), ["other"]);
  assert.deepEqual(all(env, "SELECT hash FROM revoked_attachment_hashes").map((row) => row.hash), ["other"]);
  assert.equal(value(env, "SELECT (SELECT COUNT(*) FROM removal_targets) + (SELECT COUNT(*) FROM removal_suspects)"), 0);
  assert.equal(value(env, "SELECT COUNT(*) FROM attachments WHERE hash = 'real'"), 1);
  assert.deepEqual(await drillReport(env), before, "the timings outlive the cleaning");
  assert.equal(await runRemovalDrills(env, realNow() + DRILL_CLEAN_AFTER_SECONDS + 120), null, "cleaned once");
});

test("the report: declined drills, late ones, the safety hide, medians and worst", async () => {
  const { env, owner } = await setup();
  const declined = await fireDrill(env, realNow() - 300, seeded(21));
  assert.equal((await decide(env, owner.session, declined, "decline")).status, 200);
  assert.deepEqual(await drillReport(env).then(({ drills }) => [drills[0]?.outcome, drills[0]?.copyDown]), ["declined", false]);
  const add = env.__sqlite.prepare("INSERT INTO ncii_requests (id, status, locations, acting_for, good_faith, created_at, due_at, first_alert_at, seen_at, acked_at, held_at, decided_at, drill) VALUES (?, 'removed', 'x', 'self', 1, 0, 172800, ?, 600, 660, ?, ?, 1)");
  const link = env.__sqlite.prepare("INSERT INTO removal_drills (planned_at, request_id, copy_down, cleaned_at, created_at) VALUES (0, ?, ?, 1, 0)");
  const rows = [[101, 60, 86400, 180000, 0], [102, 120, null, 3600, 1], [103, 600, null, 7200, 1], [104, null, null, 200000, 0]] as const;
  for (const [id, alert, held, decided, copy] of rows) { add.run(id, alert, held, decided); link.run(id, copy); }
  const { drills, summary } = await drillReport(env);
  const late = drills.find((drill) => drill.requestId === 101);
  assert.deepEqual(late, {
    requestId: 101, filedAt: "1970-01-01T00:00:00.000Z", alertMinutes: 1, openedMinutes: 10, ackMinutes: 11, hideMinutes: 1440, decisionMinutes: 3000,
    inTime: true, decidedInTime: false, copyDown: false, outcome: "removed",
  });
  assert.equal(drills.find((drill) => drill.requestId === 104)?.inTime, false);
  assert.equal(summary.count, 5);
  assert.equal(summary.copiesDown, 2);
  assert.deepEqual(summary.removal, { median: (120 + 3000) / 2, worst: 3333.3, never: 0 });
  assert.equal(summary.alert.worst, 10);
  assert.ok(summary.alert.never >= 1, "alerts that never went out are counted, not hidden");
});

test("a failed set-up leaves nothing behind and is tried again an hour later", async () => {
  const { env } = await setup();
  await runRemovalDrills(env, START, () => 0);
  env.__sqlite.exec("CREATE TRIGGER broken BEFORE INSERT ON ncii_requests BEGIN SELECT RAISE(ABORT, 'broken'); END");
  assert.equal(await runRemovalDrills(env, START + 60, seeded(5)), "failed");
  assert.equal(value(env, "SELECT (SELECT COUNT(*) FROM posts) + (SELECT COUNT(*) FROM attachments) + (SELECT COUNT(*) FROM ncii_requests)"), 0);
  assert.equal(value(env, "SELECT planned_at FROM removal_drills"), START + 60 + DRILL_RETRY_SECONDS);
  env.__sqlite.exec("DROP TRIGGER broken");
  assert.equal(await runRemovalDrills(env, START + 120, seeded(5)), null);
  assert.equal(await runRemovalDrills(env, START + 60 + DRILL_RETRY_SECONDS, seeded(5)), "filed");
  assert.equal(value(env, "SELECT COUNT(*) FROM removal_drills"), 1);
});

test("a tick that died half way: a filed request is kept, unfiled posts are replaced", async () => {
  const { env } = await setup();
  const id = await fireDrill(env, START, seeded(9));
  env.__sqlite.exec("UPDATE removal_drills SET request_id = NULL");
  assert.equal(await fireDrill(env, START + 30), 0, "still being set up");
  assert.equal(await fireDrill(env, START + 3600, seeded(10)), id);
  assert.equal(value(env, "SELECT COUNT(*) FROM ncii_requests"), 1);
  env.__sqlite.exec("UPDATE removal_drills SET request_id = NULL; DELETE FROM ncii_requests");
  assert.ok(await fireDrill(env, START + 7200, seeded(10)));
  assert.equal(value(env, "SELECT COUNT(*) FROM posts"), 2);
});

test("without the bot the owner posts it, and a legal hold stops the cleaning", async () => {
  const env = makeEnv({ CAPTCHA: "off", SITE_ORIGIN: "https://wempos-forum.com", REMOVAL_DRILLS: "on" });
  const at = realNow();
  await assert.rejects(fireDrill(env, at), /no account/);
  const owner = await person(env, "admin");
  const id = await fireDrill(env, at + 3600, seeded(2));
  assert.equal(value(env, "SELECT COUNT(*) FROM posts WHERE author_id = ?", owner.id), 2);
  await decide(env, owner.session, id, "decline");
  await runRemovalDrills(env, at + 3700, () => 0.9);
  env.__sqlite.prepare("INSERT INTO legal_holds (target_kind, target_id, created_at) VALUES ('post', ?, 0)").run(drillOf(env, id).copy_post_id);
  assert.equal(await runRemovalDrills(env, at + 2 * DAY), null);
  assert.equal(value(env, "SELECT COUNT(*) FROM posts"), 2);
  env.__sqlite.exec("DELETE FROM legal_holds");
  assert.equal(await runRemovalDrills(env, at + 2 * DAY), "cleaned");
  assert.equal(value(env, "SELECT COUNT(*) FROM posts"), 0);
});

test("the drill's random numbers stay from 0 up to 1 and spread evenly", () => {
  const rolls = Array.from({ length: 20_000 }, secureRandom);
  assert.ok(rolls.every((roll) => roll >= 0 && roll < 1));
  const tenths = rolls.reduce<readonly number[]>((counts, roll) => counts.map((count, at) => (at === Math.floor(roll * 10) ? count + 1 : count)), Array<number>(10).fill(0));
  // 2,000 each on average; 300 off is seven times the usual wobble.
  assert.ok(tenths.every((count) => Math.abs(count - 2000) < 300), tenths.join(" "));
});
