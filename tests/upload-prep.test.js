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

// What happens to a picture before it's uploaded (public/js/core/upload-prep.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { imageTypeOf, prepareImageUpload, prepareImageUploads } from "../public/js/core/upload-prep.js";

const bytes = (text) => Uint8Array.from(text.padEnd(20, "."), (char) => char.charCodeAt(0));
const JPEG = bytes("\xff\xd8\xff\xe0");
const PNG = bytes("\x89PNG\r\n\x1a\n");
const WEBP = bytes("RIFF1234WEBP");
const GIF = bytes("GIF89a");
const file = (content, name = "pic") => new File([content], name, { type: "image/png", lastModified: 5 });
const never = () => assert.fail("not needed for this one");
const helpers = { shrink: async () => new Blob([JPEG, "small"]), isAnimated: async () => false, placeIn: async () => undefined };

test("a picture is told by its first bytes", () => {
  assert.deepEqual([JPEG, PNG, WEBP, GIF, bytes("GIF87a")].map(imageTypeOf), ["image/jpeg", "image/png", "image/webp", "image/gif", "image/gif"]);
  assert.deepEqual([bytes("<svg onload=x>"), bytes("GIF88a"), bytes("RIFF1234WAVE"), new Uint8Array(3)].map(imageTypeOf), [null, null, null, null]);
});

test("a photo is redrawn and keeps its name", async () => {
  const sent = await prepareImageUpload(file(JPEG, "beach.jpg"), { ...helpers, placeIn: never });
  assert.deepEqual([sent.name, sent.type, sent.lastModified, sent.size], ["beach.jpg", "image/jpeg", 5, 25]);
});

test("moving pictures stay as they are", async () => {
  for (const content of [GIF, PNG, WEBP]) {
    const original = file(content);
    assert.equal(await prepareImageUpload(original, { shrink: never, placeIn: never, isAnimated: async () => true }), original);
  }
});

test("a photo that can't be redrawn only goes when it doesn't tell where it was taken", async () => {
  const original = file(JPEG, "home.jpg");
  const broken = async () => { throw new Error("no canvas"); };
  const nonsense = async () => new Blob(["not a picture at all"]);
  for (const shrink of [broken, nonsense]) {
    assert.equal(await prepareImageUpload(original, { ...helpers, shrink }), original);
    assert.equal(await prepareImageUpload(original, { ...helpers, shrink, placeIn: broken }), original);
    await assert.rejects(prepareImageUpload(original, { ...helpers, shrink, placeIn: async () => ({ latitude: 0, longitude: 1 }) }));
  }
});

test("something else is refused, and one refusal stops them all", async () => {
  await assert.rejects(prepareImageUpload(file(bytes("MZ program"), "cat.png"), helpers));
  await assert.rejects(prepareImageUpload(file(GIF), { ...helpers, accept: ["image/png"], wrongType: (name) => `not ${name}` }), /^Error: not pic$/);
  await assert.rejects(prepareImageUploads([file(JPEG), file(bytes("nope"))], helpers));
  assert.equal((await prepareImageUploads([file(JPEG), file(PNG)], helpers)).length, 2);
  assert.deepEqual(await prepareImageUploads(null), []);
});
