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

// Do the smaller copies show the same picture? (docs/picture-sizes.md)
//
// A free Worker gets 10 ms of CPU, and opening a photo takes more, so this
// runs in the Durable Object class the forum already has (30 s, see
// api/core/anubis.js), in an object of its own.
//
// Every dot counts: the picture is made smaller here too, the way the browser
// should have done it, and each copy must look like that, on a black page and
// on a white one, in every frame, for as long as that frame lasts. One copy
// that doesn't fit and all of them are dropped.
import { OddPicture, openPicture } from "./core/picture-decode.js";
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds } from "./core/db.js";
import { guardedPutVerified, mediaBucket } from "./core/media-store.js";
import { COPY_SIDES, blurOf, copySize, difference, premultiplied, reduce } from "../public/js/shared/picture-match.js";
import { MAX_COPIES, copiesKey } from "./picture-sizes.js";

const MAX_DOTS = 2560 * 2560;
// Every frame of the picture and its copies together: about ten seconds of work.
const MAX_MOVING_DOTS = 80_000_000;
const need = (fine, why) => { if (!fine) throw new OddPicture(why); };
const dots = ({ width, height, frames }) => width * height * frames;

function assertSizes(picture, copies) {
  need(copies.length >= 1 && copies.length <= MAX_COPIES, "an odd number of copies");
  const longest = Math.max(picture.width, picture.height);
  const allowed = new Set(COPY_SIDES.map((side) => { const { width, height } = copySize(picture.width, picture.height, Math.min(side, longest)); return `${width}x${height}`; }));
  for (const { width, height } of copies) need(allowed.delete(`${width}x${height}`), `a copy of ${width} by ${height}`);
  need(picture.width * picture.height <= MAX_DOTS, "too big to check");
  if (picture.moving) need([picture, ...copies].reduce((sum, one) => sum + dots(one), 0) <= MAX_MOVING_DOTS, "too long to check");
}

function assertSame(whole, seen, what) {
  const far = difference(reduce(whole, seen), seen);
  need(far <= 1, `${what} looks different (${far.toFixed(2)})`);
}

async function assertSameStill(picture, copies) {
  const whole = await picture.still();
  for (const copy of copies) {
    need(copy.still, "a copy that moves");
    assertSame(whole, premultiplied(await copy.still()), `${copy.width} by ${copy.height}`);
  }
  return blurOf(whole);
}

// A copy may show one frame where the picture has a few in a row that look the
// same, but it changes exactly when the picture does, and ends with it.
async function assertSameMoving(picture, copies) {
  const running = copies.map((copy) => {
    need(copy.moving, "a copy that stands still");
    return { copy, frames: copy.moving(), left: 0, seen: null };
  });
  let blur = "";
  let count = 0;
  for await (const { time, picture: whole } of picture.moving()) {
    if (count === 0) blur = blurOf(whole);
    for (const one of running) {
      if (one.left <= 0) {
        const { value, done } = await one.frames.next();
        need(!done, "a copy that stops early");
        Object.assign(one, { left: value.time, seen: premultiplied(value.picture) });
      }
      assertSame(whole, one.seen, `${one.copy.width} by ${one.copy.height}, frame ${count}`);
      one.left -= time;
      need(one.left >= 0, "a copy with another rhythm");
    }
    count += 1;
    // The same machine may be answering somebody else's bot check.
    if (count % 5 === 0) await new Promise((next) => { setTimeout(next, 0); });
  }
  for (const { left, frames } of running) need(left === 0 && (await frames.next()).done, "a copy with another rhythm");
  return blur;
}

/** Opens a picture and its copies: { parts, blur }, or an OddPicture error when they don't all show the same. */
export async function checkCopies(bytes, copies) {
  const picture = openPicture(bytes);
  const opened = copies.map(openPicture);
  assertSizes(picture, opened);
  const blur = await (picture.still ? assertSameStill : assertSameMoving)(picture, opened);
  const parts = opened.map(({ width, height, mime }, index) => ({
    width, height, mime, size: copies[index].length, at: copies.slice(0, index).reduce((sum, { length }) => sum + length, 0),
  }));
  return { parts, blur };
}

function unpack(body) {
  const end = body.indexOf(10);
  const { id, hash, sizes } = JSON.parse(new TextDecoder().decode(body.subarray(0, end)));
  let at = end + 1;
  const [bytes, ...copies] = sizes.map((size) => { at += size; return body.subarray(at - size, at); });
  return { id, hash, bytes, copies };
}

async function store(env, { id, hash, copies }, { parts, blur }) {
  const pack = new Uint8Array(await new Blob(copies).arrayBuffer());
  const sha = await sha256Hex(pack);
  // The picture may be gone by now. Its copies then have no row, and the
  // clean-up in R2 finds them (guardedPutVerified).
  need(await guardedPutVerified(env, mediaBucket(env), copiesKey(id), pack, sha), "R2 has no room");
  const hashes = await Promise.all(copies.map((copy) => sha256Hex(copy)));
  await db(env).batch([
    db(env).prepare(
      "INSERT INTO picture_sizes (attachment_id, size, sha256, parts, blur, stored_at) SELECT id, ?, ?, ?, ?, ? FROM attachments WHERE id = ? AND hash = ? " +
        "ON CONFLICT(attachment_id) DO NOTHING",
    ).bind(pack.length, sha, JSON.stringify(parts), blur, nowSeconds(), id, hash),
    ...hashes.map((copyHash) => db(env).prepare("INSERT OR IGNORE INTO picture_size_hashes (hash, original_hash) VALUES (?, ?)").bind(copyHash, hash)),
  ]);
}

let line = Promise.resolve();

/** Runs inside the object. One picture at a time: two big ones at once may not fit in memory. */
export async function checkInObject(request, env) {
  const body = new Uint8Array(await request.arrayBuffer());
  const mine = line.then(async () => {
    const sent = unpack(body);
    try {
      await store(env, sent, await checkCopies(sent.bytes, sent.copies));
      return new Response("kept");
    } catch (error) {
      if (!(error instanceof OddPicture)) throw error;
      return new Response(error.message, { status: 422 });
    }
  });
  line = mine.catch(() => {});
  return mine;
}
