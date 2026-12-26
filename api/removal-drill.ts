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

// Unannounced drills for the 48-hour removal clock (docs/take-it-down-runbook.md).
//
// Beta only: REMOVAL_DRILLS must be "on". Anything else and every function
// here does nothing and the routes answer 404.
//
// About once a week, at a random second nobody can predict, a drill puts two
// harmless made-up landscapes on the forum (the second is a cropped, brighter
// copy) and files a normal removal request that names only the first. People
// handle it like any other; the copy has to be found by the system. While a
// request is open, nothing sent to a client says it's a drill: the report
// lists decided ones only. A day after the decision the drill's own posts,
// blocked hashes and search rows are deleted; the timings stay.
import { archivePostRowsStatement } from "./core/archive.ts";
import { requireAdmin } from "./core/auth.ts";
import { hex, nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { HttpError, json } from "./core/http.ts";
import { ROLE_OWNER_DB } from "./core/roles.ts";
import { configuredOrigin } from "./core/site.ts";
import { WEMPOSCLAUDE_USERNAME } from "../constants.ts";
import { unrevokeStatements } from "./image-copies.ts";
import { persistStagedPostAttachments } from "./posts-write.ts";
import { fileRemovalRequest } from "./removal-clock.ts";
import { syncSearchPosts } from "./search-index.ts";

type Row = Readonly<Record<string, unknown>>;
type Random = () => number;
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const FIRST_WITHIN = 7 * DAY;
const SHORTEST_GAP = 3.5 * DAY;
const GAP_SPREAD = 7 * DAY;
export const DRILL_RETRY_SECONDS = HOUR;
export const DRILL_CLEAN_AFTER_SECONDS = DAY;
const SETUP_SECONDS = MINUTE;

const drillsOn = (env: Env): boolean => env.REMOVAL_DRILLS === "on";
// 52 random bits become the fraction of a number from 1 up to 2, so every value
// is equally likely and nothing is divided or rounded.
export const secureRandom: Random = () => {
  const view = new DataView(crypto.getRandomValues(new Uint8Array(8)).buffer);
  view.setUint16(0, 0x3ff0 | (view.getUint16(0) & 0x000f));
  return view.getFloat64(0) - 1;
};
const pick = <T>(random: Random, from: readonly [T, ...T[]]): T => from[Math.floor(random() * from.length)] ?? from[0];
const between = (random: Random, low: number, high: number): number => low + random() * (high - low);

// ---- the pictures ----------------------------------------------------------
//
// Painted with palette numbers (one byte a pixel): a third of the bytes to
// compress, and the brighter copy only needs a brighter palette.

interface Canvas { readonly pixels: Uint8Array; readonly width: number; readonly height: number }
export interface DrillPicture { readonly bytes: Uint8Array; readonly width: number; readonly height: number }
type Colour = readonly [number, number, number];

const WIDTH = 320;
const HEIGHT = 240;
const PATCH = 5;
const COLUMN = 4;
const SHADES = 32;
// First palette number of each 32-shade ramp, dark to light. Sky has two.
const SKY = 0;
const CLOUD = 64;
const FAR = 96;
const MIDDLE = 128;
const GRASS = 160;
const TREE = 192;
const HOUSE = 224;

const SKIES: readonly [readonly [Colour, Colour], ...(readonly [Colour, Colour])[]] = [
  [[70, 130, 200], [190, 220, 240]], [[90, 100, 170], [250, 190, 140]], [[110, 140, 165], [215, 222, 225]],
];
const FIELDS: readonly [readonly [Colour, Colour], ...(readonly [Colour, Colour])[]] = [
  [[45, 85, 30], [150, 190, 85]], [[110, 85, 30], [215, 185, 100]], [[30, 80, 55], [120, 180, 130]],
];

function makePalette(random: Random, brighter: boolean): Uint8Array {
  const ramps: readonly (readonly [Colour, Colour, number])[] = [
    [...pick(random, SKIES), 2 * SHADES], [[185, 185, 195], [255, 253, 240], SHADES], [[60, 85, 115], [135, 160, 180], SHADES],
    [[40, 80, 60], [125, 160, 110], SHADES], [...pick(random, FIELDS), SHADES], [[15, 40, 20], [85, 130, 55], SHADES],
    [[60, 30, 25], [240, 215, 190], SHADES],
  ];
  const lift = brighter ? (value: number) => Math.min(255, value * 1.1 + 10) : (value: number) => value;
  return Uint8Array.from(ramps.flatMap(([dark, light, count]) => Array.from({ length: count }, (_, step) => dark.map(
    (from, channel) => Math.round(lift(from + (((light[channel] ?? from) - from) * step) / (count - 1))),
  )).flat()));
}

// Small and fast (mulberry32); the seed is what comes from the real source.
function fastRandom(seed: number): Random {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function box({ pixels, width, height }: Canvas, x: number, y: number, w: number, h: number, colour: number): void {
  const left = Math.max(0, Math.round(x));
  const right = Math.min(width, Math.round(x + w));
  if (right <= left) return;
  for (let row = Math.max(0, Math.round(y)); row < Math.min(height, Math.round(y + h)); row++) pixels.fill(colour, row * width + left, row * width + right);
}

// Lit from above: `fall` shades darker from the top to the bottom.
function blob(canvas: Canvas, x: number, y: number, rx: number, ry: number, colour: number, fall = 0): void {
  for (let dy = -Math.floor(ry); dy <= ry; dy++) {
    const half = rx * Math.sqrt(Math.max(0, 1 - (dy / ry) ** 2));
    box(canvas, x - half, Math.round(y) + dy, 2 * half, 1, colour - Math.round((fall * (dy + ry)) / (2 * ry)));
  }
}

function paintSky(canvas: Canvas, random: Random): void {
  for (let y = 0; y < HEIGHT; y++) box(canvas, 0, y, WIDTH, 1, SKY + Math.min(63, Math.floor(y / 2.4)));
  blob(canvas, between(random, 30, 290), between(random, 22, 55), 13, 13, CLOUD + 31);
  for (let cloud = 0; cloud < 7; cloud++) {
    const x = between(random, 0, WIDTH);
    const y = between(random, 12, 85);
    for (let puff = 0; puff < 6; puff++) {
      blob(canvas, x + between(random, -24, 24), y + between(random, -5, 5), between(random, 6, 15), between(random, 4, 9), CLOUD + Math.floor(between(random, 14, 30)), 12);
    }
  }
}

// One layer of hills: a wavy top edge with patchy ground under it, down to
// `bottom` (the next layer covers the rest). Whole rows are copied at once:
// this runs about once a week, so the code is never warmed up, and a loop
// over every pixel cost three times the CPU.
function paintHills({ pixels }: Canvas, random: Random, ramp: number, top: number, wave: number, bottom: number): (x: number) => number {
  const waves = [1, 2.3, 4.7].map((speed) => ({ speed: (speed * between(random, 0.7, 1.3) * 2 * Math.PI) / WIDTH, shift: random() * 7, size: wave / speed }));
  const edge = (x: number): number => Math.round(top + waves.reduce((sum, { speed, shift, size }) => sum + size * Math.sin(x * speed + shift), 0));
  const edges = Array.from({ length: WIDTH / COLUMN }, (_, column) => edge(column * COLUMN));
  const lowest = Math.max(...edges);
  const row = new Uint8Array(WIDTH);
  for (let y = Math.min(...edges); y < bottom; y++) {
    if (y % PATCH === 0 || row[0] === 0) for (let x = 0; x < WIDTH; x += PATCH) row.fill(ramp + 9 + Math.floor(random() * 9), x, x + PATCH);
    for (let from = 0, column = 0; column <= edges.length; column++) {
      // The stretch since `from` is ground; this column isn't (or it's the end).
      if (y >= lowest) column = edges.length;
      else if (y >= (edges[column] ?? HEIGHT)) continue;
      if (column * COLUMN > from) pixels.set(row.subarray(from, column * COLUMN), y * WIDTH + from);
      from = (column + 1) * COLUMN;
    }
  }
  // A sunlit rim along the top.
  edges.forEach((y, column) => { for (let line = y; line < y + 3; line++) pixels.fill(ramp + 22, line * WIDTH + column * COLUMN, line * WIDTH + (column + 1) * COLUMN); });
  return edge;
}

function paintTree(canvas: Canvas, random: Random, x: number, ground: number, size: number): void {
  box(canvas, x - size / 10, ground - size / 2, Math.max(1, size / 5), size / 2, HOUSE + 5);
  const pointed = random() < 0.4;
  const light = Math.floor(between(random, 12, 26));
  for (let part = 0; part < 3; part++) {
    if (pointed) blob(canvas, x, ground - size * (0.4 + part * 0.25), size * (0.34 - part * 0.09), size * 0.2, TREE + light + part * 2, 11);
    else blob(canvas, x + between(random, -size, size) / 5, ground - size * between(random, 0.55, 0.9), size * 0.28, size * 0.24, TREE + light, 11);
  }
}

function paintHouse(canvas: Canvas, random: Random, x: number, ground: number): void {
  const w = between(random, 38, 56);
  const h = w * 0.55;
  const top = ground - h;
  box(canvas, x, top, w, h, HOUSE + 26);
  box(canvas, x + w * 0.75, top - h * 0.75, w * 0.1, h * 0.6, HOUSE + 9);
  for (let row = 0; row < h * 0.6; row++) box(canvas, x - 4 + row, top - row, w + 8 - 2 * row, 1, HOUSE + 11 + ((row >> 1) & 3));
  box(canvas, x + w * 0.42, ground - h * 0.6, w * 0.16, h * 0.6, HOUSE + 5);
  for (const part of [0.12, 0.7]) {
    box(canvas, x + w * part, top + h * 0.25, w * 0.18, h * 0.32, SKY + 12);
    box(canvas, x + w * (part + 0.08), top + h * 0.25, w * 0.03, h * 0.32, HOUSE + 31);
  }
}

function paintLandscape(random: Random): Canvas {
  const canvas: Canvas = { pixels: new Uint8Array(WIDTH * HEIGHT), width: WIDTH, height: HEIGHT };
  paintSky(canvas, random);
  paintHills(canvas, random, FAR, between(random, 92, 108), 16, 160);
  const middle = paintHills(canvas, random, MIDDLE, between(random, 122, 136), 11, 190);
  for (let tree = 0; tree < 16; tree++) {
    const x = between(random, 0, WIDTH);
    paintTree(canvas, random, x, middle(x) + between(random, 2, 12), between(random, 10, 20));
  }
  const field = paintHills(canvas, random, GRASS, between(random, 160, 172), 7, HEIGHT);
  const home = between(random, 60, 200);
  paintHouse(canvas, random, home, field(home + 24) + 8);
  for (let tree = 0; tree < 9; tree++) {
    const x = between(random, 0, WIDTH);
    if (x < home - 14 || x > home + 70) paintTree(canvas, random, x, field(x) + between(random, 4, 26), between(random, 26, 48));
  }
  for (let tuft = 0; tuft < 150; tuft++) {
    const x = between(random, 0, WIDTH);
    const near = random();
    const flower = random() < 0.2;
    blob(canvas, x, field(x) + 12 + near * 62, 1.5 + near * 4, 1 + near * 2.5, (flower ? CLOUD : GRASS) + Math.floor(between(random, flower ? 20 : 1, 31)));
  }
  return canvas;
}

// About three quarters of it, from a random corner. The fingerprint scales
// the big one down and leaves this one alone, so their scales differ too.
function cropped(from: Canvas, random: Random): Canvas {
  const width = Math.round(from.width * between(random, 0.73, 0.78));
  const height = Math.round(from.height * between(random, 0.73, 0.78));
  const left = Math.floor(random() * (from.width - width));
  const top = Math.floor(random() * (from.height - height));
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const start = (top + y) * from.width + left;
    pixels.set(from.pixels.subarray(start, start + width), y * width);
  }
  return { pixels, width, height };
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let at = 0; at < bytes.length; at++) crc = (CRC_TABLE[(crc ^ (bytes[at] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(name: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(name), 4);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
  return out;
}

async function toPng({ pixels, width, height }: Canvas, palette: Uint8Array): Promise<DrillPicture> {
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, width);
  new DataView(header.buffer).setUint32(4, height);
  header.set([8, 3], 8); // 8 bits a pixel, palette colour
  const rows = new Uint8Array((width + 1) * height); // each row starts with filter 0
  for (let y = 0; y < height; y++) rows.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  const packed = new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), pngChunk("IHDR", header), pngChunk("PLTE", palette), pngChunk("IDAT", packed), pngChunk("IEND", new Uint8Array(0))];
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return { bytes, width, height };
}

// A made-up landscape, and an altered copy of it.
export async function drillPictures(random: Random): Promise<readonly [DrillPicture, DrillPicture]> {
  const seed = Math.floor(random() * 2 ** 32);
  const scene = fastRandom(seed);
  const canvas = paintLandscape(scene);
  const copy = cropped(canvas, scene);
  // The same seed twice: the same colours, only brighter.
  return [await toPng(canvas, makePalette(fastRandom(seed), false)), await toPng(copy, makePalette(fastRandom(seed), true))];
}

// ---- setting one up --------------------------------------------------------

const FIRST_TEXTS = ["found this view on my walk", "the weather was so nice today, look at this", "little house i pass on the way home", "took the long way round and it was worth it", "quiet afternoon out by the hills"] as const;
const COPY_TEXTS = ["saving this one, it's so peaceful", "my new wallpaper", "i want to live here", "this picture makes me happy", "zoomed in a bit, look at the trees"] as const;
const FIRST_NAMES = ["Robin", "Alex", "Jamie", "Morgan", "Taylor", "Casey", "Jordan", "Riley"] as const;
const LAST_NAMES = ["Hale", "Marsh", "Linden", "Frost", "Brook", "Vale", "Carter", "Ellis"] as const;
const DETAILS = ["", "please take this down, i never said yes to it being posted.", "i didn't agree to this being shared."] as const;

interface OpenDrill {
  readonly id: number; readonly plannedAt: number; readonly triedAt: number; readonly requestId: number | null;
  readonly posts: readonly number[]; readonly hashes: readonly string[]; readonly decidedAt: number | null;
}

const present = (values: readonly unknown[]): unknown[] => values.filter((value) => value !== null && value !== undefined);

// Every drill that isn't cleaned up yet, the waiting one first. Reads the
// index the UNIQUE (cleaned_at, id) makes: one or two rows.
async function openDrills(db: ForumDb): Promise<OpenDrill[]> {
  const { results = [] } = await db.prepare(
    "SELECT d.*, r.decided_at FROM removal_drills d LEFT JOIN ncii_requests r ON r.id = d.request_id " +
      "WHERE d.cleaned_at IS NULL ORDER BY (d.request_id IS NULL) DESC, d.id LIMIT 10",
  ).all<Row>();
  return results.map((row) => ({
    id: Number(row.id), plannedAt: Number(row.planned_at), triedAt: Number(row.tried_at), requestId: row.request_id === null ? null : Number(row.request_id),
    posts: present([row.post_id, row.copy_post_id]).map(Number), hashes: present([row.hash, row.copy_hash]).map(String),
    decidedAt: row.decided_at === null ? null : Number(row.decided_at),
  }));
}

// Takes the plan (or makes one) and moves it an hour on first, so a set-up
// that dies half way is simply tried again. Null: somebody else is on it.
async function claimDrill(db: ForumDb, waiting: OpenDrill | undefined, now: number): Promise<number | null> {
  const retry = now + DRILL_RETRY_SECONDS;
  if (waiting && now - waiting.triedAt < SETUP_SECONDS) return null;
  const row = await (waiting
    ? db.prepare("UPDATE removal_drills SET planned_at = ?, tried_at = ? WHERE id = ? AND planned_at = ? AND request_id IS NULL RETURNING id").bind(retry, now, waiting.id, waiting.plannedAt)
    : db.prepare("INSERT INTO removal_drills (planned_at, tried_at, created_at) VALUES (?, ?, ?) RETURNING id").bind(retry, now, now)
  ).first<Row>();
  return row ? Number(row.id) : null;
}

async function posterId(db: ForumDb): Promise<number> {
  const bot = WEMPOSCLAUDE_USERNAME.toLowerCase();
  const row = await db.prepare(
    `SELECT id FROM users WHERE username_key = ?1 OR role = '${ROLE_OWNER_DB}' ORDER BY (username_key = ?1) DESC, id LIMIT 1`,
  ).bind(bot).first<Row>();
  if (!row) throw new Error("no account to post from");
  return Number(row.id);
}

const linkTo = (env: Env, postId: number): string => `${configuredOrigin(env.SITE_ORIGIN)}/posts/${postId}`;

// What an unfinished set-up left behind: a request that did get filed is
// taken on (its id comes back), otherwise its posts are deleted.
async function settleLeftovers(env: Env, drillId: number): Promise<number> {
  const db = forumDb(env);
  const row = await db.prepare("SELECT post_id, copy_post_id FROM removal_drills WHERE id = ? AND request_id IS NULL LIMIT 1").bind(drillId).first<Row>();
  const posts = present([row?.post_id, row?.copy_post_id]).map(Number);
  if (!posts.length) return 0;
  const filed = await db.prepare("SELECT id FROM ncii_requests WHERE drill = 1 AND locations = ? LIMIT 1").bind(linkTo(env, posts[0] ?? 0)).first<Row>();
  if (filed) {
    await finishDrill(db, drillId, Number(filed.id));
    return Number(filed.id);
  }
  await db.batch([
    db.prepare("DELETE FROM posts WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(posts)),
    db.prepare("UPDATE removal_drills SET post_id = NULL, copy_post_id = NULL, hash = NULL, copy_hash = NULL WHERE id = ?").bind(drillId),
  ]);
  await syncSearchPosts(env, null, posts);
  return 0;
}

// planned_at becomes the time it was really filed: the next one counts from it.
async function finishDrill(db: ForumDb, drillId: number, requestId: number): Promise<void> {
  await db.prepare(
    "UPDATE removal_drills SET request_id = ?1, planned_at = (SELECT created_at FROM ncii_requests WHERE id = ?1) WHERE id = ?2",
  ).bind(requestId, drillId).run();
}

interface Draft { readonly text: string; readonly at: number; readonly hash: string; readonly picture: DrillPicture }

async function makeDrafts(now: number, random: Random): Promise<readonly [Draft, Draft]> {
  const [first, copy] = await drillPictures(random);
  const hash = async (bytes: Uint8Array): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  const at = now - Math.floor(between(random, 3 * HOUR, 20 * HOUR));
  return [
    { text: pick(random, FIRST_TEXTS), at, hash: await hash(first.bytes), picture: first },
    { text: pick(random, COPY_TEXTS), at: at + Math.floor(between(random, HOUR, 2.5 * HOUR)), hash: await hash(copy.bytes), picture: copy },
  ];
}

// Hidden and staged at first, like any post with pictures; its number is
// written on the drill in the same transaction, so it can't get lost.
async function publishDrafts(db: ForumDb, drillId: number, drafts: readonly [Draft, Draft]): Promise<number[]> {
  const author = await posterId(db);
  const insert = ({ text, at }: Draft) => db.prepare(
    "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board, staged_at) VALUES (?1, NULL, ?2, 'hidden', ?3, ?3, 'general', ?3) RETURNING id",
  ).bind(author, text, at);
  const results = await db.batch<Row>([
    insert(drafts[0]),
    db.prepare("UPDATE removal_drills SET post_id = last_insert_rowid(), hash = ? WHERE id = ?").bind(drafts[0].hash, drillId),
    insert(drafts[1]),
    db.prepare("UPDATE removal_drills SET copy_post_id = last_insert_rowid(), copy_hash = ? WHERE id = ?").bind(drafts[1].hash, drillId),
  ]);
  const ids = [results[0], results[2]].map((result) => Number(result?.results?.[0]?.id));
  for (const [index, { hash, picture }] of drafts.entries()) {
    await persistStagedPostAttachments(db, ids[index], author, [{ mime: "image/png", hash, preApproved: true, ...picture }], []);
  }
  return ids;
}

async function setUpDrill(env: Env, drillId: number, now: number, random: Random): Promise<number> {
  const db = forumDb(env);
  const posts = await publishDrafts(db, drillId, await makeDrafts(now, random));
  const [first, last] = [pick(random, FIRST_NAMES), pick(random, LAST_NAMES)];
  const { id } = await fileRemovalRequest(env, null, {
    locations: linkTo(env, posts[0] ?? 0), details: pick(random, DETAILS), actingFor: "self", signature: `${first} ${last}`,
    contact: `${first}.${last}@example.com`.toLowerCase(), source: "form", missing: [], mailKey: null, drill: true,
  }, now);
  if (!id) throw new Error("the request wasn't stored");
  await finishDrill(db, drillId, id);
  await syncSearchPosts(env, null, posts);
  return id;
}

// Sets one up now and returns the request's number (0: drills are off, or one
// is being set up this minute). Uses up the waiting plan, so the next one is
// planned from here.
export async function fireDrill(env: Env, now: number = nowSeconds(), random: Random = secureRandom): Promise<number> {
  if (!drillsOn(env)) return 0;
  const db = forumDb(env);
  const drillId = await claimDrill(db, (await openDrills(db)).find((drill) => drill.requestId === null), now);
  if (drillId === null) return 0;
  const already = await settleLeftovers(env, drillId);
  if (already) return already;
  try {
    return await setUpDrill(env, drillId, now, random);
  } catch (error) {
    const filed = await settleLeftovers(env, drillId);
    if (filed) return filed;
    throw error;
  }
}

// ---- the minute tick -------------------------------------------------------

async function planDrill(db: ForumDb, now: number, random: Random): Promise<void> {
  const last = await db.prepare("SELECT planned_at FROM removal_drills ORDER BY id DESC LIMIT 1").first<Row>();
  const spaced = last ? Number(last.planned_at) + SHORTEST_GAP + Math.floor(random() * GAP_SPREAD) : 0;
  // None yet, or drills were off for a while: some time in the next 7 days.
  const at = spaced > now ? spaced : now + 1 + Math.floor(random() * FIRST_WITHIN);
  await db.prepare(
    "INSERT INTO removal_drills (planned_at, created_at) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM removal_drills WHERE cleaned_at IS NULL AND request_id IS NULL)",
  ).bind(at, now).run();
}

// Called every minute. What it returns is for the log, and never says which
// request is a drill.
export async function runRemovalDrills(env: Env, now: number = nowSeconds(), random: Random = secureRandom): Promise<string | null> {
  if (!drillsOn(env)) return null;
  const db = forumDb(env);
  const drills = await openDrills(db);
  const waiting = drills.find((drill) => drill.requestId === null);
  if (!waiting) {
    await planDrill(db, now, random);
    return "planned";
  }
  if (waiting.plannedAt <= now) {
    try {
      return await fireDrill(env, now, random) ? "filed" : null;
    } catch (error) {
      console.error("removal drill set-up failed", error instanceof Error ? error.message : "unknown");
      return "failed";
    }
  }
  for (const drill of drills) {
    if (drill.decidedAt !== null && drill.decidedAt <= now - DRILL_CLEAN_AFTER_SECONDS && await cleanDrill(env, drill, now)) return "cleaned";
  }
  return null;
}

// ---- cleaning up -----------------------------------------------------------

// Did the altered copy go down too? d = removal_drills, r = ncii_requests.
const COPY_DOWN_SQL = "(r.status = 'removed' AND (EXISTS (SELECT 1 FROM removal_suspects s WHERE s.request_id = r.id AND s.image_key = d.copy_hash AND s.state = 'removed') " +
  "OR NOT EXISTS (SELECT 1 FROM attachments a JOIN posts p ON p.id = a.post_id WHERE a.post_id = d.copy_post_id AND a.status = 'approved' AND p.visibility = 'public' " +
  "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes h WHERE h.hash = a.hash))))";

const THREAD_SQL = "SELECT id FROM posts WHERE id IN (SELECT value FROM json_each(?1)) OR parent_id IN (SELECT value FROM json_each(?1)) " +
  "OR parent_id IN (SELECT id FROM posts WHERE parent_id IN (SELECT value FROM json_each(?1)))";

// False when a legal hold covers something in those two threads: then nothing
// is deleted until the hold is released.
async function cleanDrill(env: Env, drill: OpenDrill, now: number): Promise<boolean> {
  const db = forumDb(env);
  const [posts, hashes] = [JSON.stringify(drill.posts), JSON.stringify(drill.hashes)];
  const held = await db.prepare(
    `SELECT 1 FROM legal_holds h JOIN posts p ON (h.target_kind = 'post' AND h.target_id = p.id) OR (h.target_kind = 'user' AND h.target_id = p.author_id) WHERE p.id IN (${THREAD_SQL}) LIMIT 1`,
  ).bind(posts).first();
  if (held) return false;
  // Pictures that aren't the drill's but looked like it and are waiting for
  // somebody to decide: put back, because nobody will after this.
  const { results: others = [] } = await db.prepare(
    "SELECT image_key FROM removal_suspects WHERE request_id = ? AND state = 'open' AND image_key NOT IN (SELECT value FROM json_each(?)) LIMIT 500",
  ).bind(drill.requestId, hashes).all<Row>();
  await db.batch([
    db.prepare(`UPDATE removal_drills AS d SET copy_down = (SELECT ${COPY_DOWN_SQL} FROM ncii_requests r WHERE r.id = d.request_id), cleaned_at = ? WHERE id = ?`).bind(now, drill.id),
    ...unrevokeStatements(db, "removal_suspects", drill.requestId ?? 0, others.map((row) => String(row.image_key)), now),
    // Replies people wrote there go with the thread; keep them like any deleted thread does.
    archivePostRowsStatement(db, `p.id IN (${THREAD_SQL.replaceAll("?1", "?")}) AND p.id NOT IN (SELECT value FROM json_each(?))`, [posts, posts, posts, posts], "post-delete", now),
    db.prepare("DELETE FROM posts WHERE id IN (SELECT value FROM json_each(?))").bind(posts),
    db.prepare("DELETE FROM ncii_hashes WHERE request_id = ? AND hash IN (SELECT value FROM json_each(?))").bind(drill.requestId, hashes),
    db.prepare("DELETE FROM removal_targets WHERE request_id = ?").bind(drill.requestId),
    db.prepare("DELETE FROM removal_suspects WHERE request_id = ?").bind(drill.requestId),
    // Unless another request blocks the same picture.
    db.prepare(
      "DELETE FROM revoked_attachment_hashes WHERE hash IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = revoked_attachment_hashes.hash) " +
        "AND NOT EXISTS (SELECT 1 FROM removal_targets t WHERE t.image_key = hash AND t.revoked = 1) AND NOT EXISTS (SELECT 1 FROM removal_suspects s WHERE s.image_key = hash AND s.revoked = 1)",
    ).bind(hashes),
  ]);
  await syncSearchPosts(env, null, drill.posts);
  return true;
}

// ---- the report ------------------------------------------------------------

export interface DrillResult {
  readonly requestId: number;
  readonly filedAt: string;
  // Minutes after filing; null = it never happened.
  readonly alertMinutes: number | null;
  readonly openedMinutes: number | null;
  readonly ackMinutes: number | null;
  readonly hideMinutes: number | null;
  readonly decisionMinutes: number | null;
  /** Hidden or decided before the 48 hours ran out. */
  readonly inTime: boolean;
  /** A person decided before the 48 hours ran out. */
  readonly decidedInTime: boolean;
  readonly copyDown: boolean;
  readonly outcome: "removed" | "declined";
}
export interface DrillTimes { readonly median: number | null; readonly worst: number | null; readonly never: number }
export interface DrillReport {
  readonly drills: readonly DrillResult[];
  readonly summary: { readonly count: number; readonly inTime: number; readonly copiesDown: number; readonly alert: DrillTimes; readonly removal: DrillTimes };
}

function timesOf(minutes: readonly (number | null)[]): DrillTimes {
  const known = minutes.filter((value) => value !== null).sort((a, b) => a - b);
  const middle = known.length / 2;
  const median = known.length ? ((known[Math.ceil(middle) - 1] ?? 0) + (known[Math.floor(middle)] ?? 0)) / 2 : null;
  return { median, worst: known.at(-1) ?? null, never: minutes.length - known.length };
}

function resultOf(row: Row): DrillResult {
  const filed = Number(row.created_at);
  const minutes = (at: unknown): number | null => (at === null ? null : Math.round((Number(at) - filed) / 6) / 10);
  const before = (at: unknown): boolean => at !== null && Number(at) <= Number(row.due_at);
  return {
    requestId: Number(row.id), filedAt: new Date(filed * 1000).toISOString(),
    alertMinutes: minutes(row.first_alert_at), openedMinutes: minutes(row.seen_at), ackMinutes: minutes(row.acked_at),
    hideMinutes: minutes(row.held_at), decisionMinutes: minutes(row.decided_at),
    inTime: before(row.held_at) || before(row.decided_at), decidedInTime: before(row.decided_at),
    copyDown: Number(row.copy_down) === 1, outcome: row.status === "removed" ? "removed" : "declined",
  };
}

// Decided drills only. Not even a count of open or planned ones: that would
// tell people the request in front of them might be a drill.
export async function drillReport(env: Env): Promise<DrillReport> {
  const { results = [] } = drillsOn(env) ? await forumDb(env).prepare(
    `SELECT r.*, COALESCE(d.copy_down, ${COPY_DOWN_SQL}) AS copy_down FROM removal_drills d JOIN ncii_requests r ON r.id = d.request_id ` +
      "WHERE r.status <> 'open' ORDER BY r.created_at DESC LIMIT 200",
  ).all<Row>() : {};
  const drills = results.map(resultOf);
  const removed = drills.filter((drill) => drill.outcome === "removed");
  return {
    drills,
    summary: {
      count: drills.length, inTime: drills.filter((drill) => drill.inTime).length, copiesDown: removed.filter((drill) => drill.copyDown).length,
      alert: timesOf(drills.map((drill) => drill.alertMinutes)),
      // Until a person removed it; the clock's own hide is hideMinutes.
      removal: timesOf(removed.map((drill) => drill.decisionMinutes)),
    },
  };
}

async function fireNow(request: Request, env: Env): Promise<Response> {
  await requireAdmin(request, env);
  try {
    if (!await fireDrill(env)) throw new HttpError(409, "one is being set up right now. give it a minute.");
  } catch (error) {
    if (error instanceof HttpError) throw error;
    console.error("removal drill set-up failed", error instanceof Error ? error.message : "unknown");
    throw new HttpError(503, "couldn't set up a drill. it's tried again by itself in an hour.");
  }
  // No request number: the queue shouldn't show which one it is.
  return json({ fired: true }, 201);
}

export async function handleRemovalDrillRoutes(request: Request, env: Env, path: string, method: string): Promise<Response | null> {
  if (path !== "/api/admin/removal-drills") return null;
  if (!drillsOn(env)) throw new HttpError(404, ERROR_CODES.not_found);
  if (method === "POST") return fireNow(request, env);
  if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
  await requireAdmin(request, env, false);
  return json(await drillReport(env));
}
