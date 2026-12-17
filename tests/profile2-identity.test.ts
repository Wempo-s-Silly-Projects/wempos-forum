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

// Batch I items 2-6: profiles and identity on vendored FLOSS libraries.
//   2. colord + a11y: WCAG contrast warnings for member colours (both themes),
//      with a suggested fix; Coloris as the colour picker.
//   3. minidenticons: deterministic inline-SVG fallback avatars.
//   4. cropperjs: square crop before the avatar upload.
//   5. node-vibrant: optional header tint from a same-origin avatar.
//   6. a zero-image header pattern the member picks (stored, migration 0084).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as constants from "../constants.ts";
import { vendorLicense, vendorPin } from "#client/vendor-cdn.js";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { avatarSource, identiconDataUrl, identiconSvg } from "#client/profile-identity.js";
import {
  PROFILE_CONTRAST_MIN, THEME_SURFACES, accentContrastReport, bannerContrastReport, contrastRatio, suggestContrastFix,
} from "#client/profile-colours.js";
import {
  AVATAR_CROP_SIZE, centredSquare, cropOutputType, cropToBlob, rectContains, shouldCropAvatar,
} from "#client/avatar-crop.js";
import {
  PROFILE_HEADER_STYLES, applyProfileHeader, canTintHeader, headerClassFor, pickTint,
} from "#client/profile-header.js";

const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const sha256 = (path: string) => createHash("sha256").update(readFileSync(new URL(path, ROOT))).digest("hex");

// ---------------------------------------------------------------- vendor pins

const VENDORED = {
  "public/js/vendor/colord.mjs": "6a611b2019de34bd22f86207aec82a6f2ef946ba65553fad5d1fa30b12cc8c45",
  "public/js/vendor/colord-a11y.mjs": "9cddcbce4c7aa8f1900935429dcfa27b1210499eb4a4ba34c8bab1f014a71d50",
  "public/js/vendor/coloris.min.js": "b02be341f56cd7a6fbceb5d2d8e6ba7708524e7f08cc47a2f6d38dc29e89f380",
  "public/js/vendor/coloris.min.css": "b5e003381340500620df07a09b982abbfe1a848f9ca7efc4f3b3d91f89b9d83d",
  "public/js/vendor/minidenticons.js": "3808f40f07c6a275b6437753739285eb8f58eba0a917d5873b0bf5a565a272e9",
  "public/js/vendor/cropper.esm.js": "85e8c4c0dcedfc656f9586cc3bb54000e2c147196879208ddd04a06b5d8d8175",
  "public/js/vendor/node-vibrant/browser.js": "e720548863f152ca38c2f88c5db61d1c561f2ba4aec032169f4eaecafc5bb497",
};

test("each vendored profile library is the approved upstream build, byte for byte", () => {
  for (const [path, digest] of Object.entries(VENDORED)) assert.equal(sha256(path), digest, path);
});

// Since 2026-12-13 (owner decision) these load from jsDelivr: the licence
// lives in the pin row of public/js/vendor-cdn.js, not in REUSE.toml.
test("every vendored profile library is pinned in vendor-cdn.js as MIT", () => {
  for (const path of Object.keys(VENDORED)) {
    assert.ok(vendorPin(path), "vendor-cdn.js pins " + path);
    assert.equal(vendorLicense(path), "MIT", path);
  }
});

test("css-tree is a Worker dependency and the CSP is unchanged by this batch", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.dependencies["css-tree"], /^\^\d+\.\d+\.\d+$/);
  const vendorHttp = read("api/core/http-base.ts");
  assert.match(vendorHttp, /style-src 'self';/);
  assert.match(vendorHttp, /img-src 'self' data:;/);
});

// ---------------------------------------------------------------- identicons

test("identicons are deterministic inline SVG with no network reference", () => {
  const first = identiconSvg("wempo");
  assert.equal(identiconSvg("wempo"), first);
  assert.notEqual(identiconSvg("alice"), identiconSvg("bob"));
  assert.match(first, /^<svg [^>]*viewBox=/);
  assert.doesNotMatch(first.replace('xmlns="http://www.w3.org/2000/svg"', ""), /https?:|url\(/);
  const dataUrl = identiconDataUrl("wempo");
  assert.ok(dataUrl.startsWith("data:image/svg+xml;charset=utf-8,"));
  assert.equal(decodeURIComponent(dataUrl.slice(dataUrl.indexOf(",") + 1)), first);
});

test("the avatar source keeps an uploaded avatar and falls back to the identicon", () => {
  assert.equal(avatarSource("/api/users/7/avatar", "wempo"), "/api/users/7/avatar");
  assert.equal(avatarSource("", "wempo"), identiconDataUrl("wempo"));
  assert.equal(avatarSource(null, "wempo"), identiconDataUrl("wempo"));
});

test("the profile heading and post cards paint the fallback instead of nothing", () => {
  assert.match(read("public/js/routes/profile.js"), /avatarSource\(profile\.avatarUrl, profile\.username\)/);
  assert.match(read("public/js/render.js"), /avatarSource\(post\.author\.avatarUrl, post\.author\.username\)/);
});

// ---------------------------------------------------------------- contrast

test("the contrast floor lives in constants.ts and the client mirrors it", () => {
  assert.equal(constants.PROFILE_CONTRAST_MIN, 4.5);
  assert.equal(PROFILE_CONTRAST_MIN, constants.PROFILE_CONTRAST_MIN);
  assert.deepEqual(THEME_SURFACES, { light: "#fffaf0", dark: "#1d2836" });
  const styles = read("public/styles.css");
  assert.match(styles, /--paper: #fffaf0;/);
  assert.match(styles, /--paper: #1d2836;/);
});

test("contrast maths follows WCAG 2 relative luminance", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);
  // WCAG's exact value is 4.478...; colord truncates to two decimals, which
  // can only under-state a ratio (the safe direction for a floor check).
  assert.equal(contrastRatio("#777777", "#ffffff"), 4.47);
  assert.ok(contrastRatio("#777777", "#ffffff") < PROFILE_CONTRAST_MIN);
});

test("an accent is checked against both themes, with a fix that passes the failing one", () => {
  const yellow = accentContrastReport("#ffff00") ?? assert.fail("a report");
  assert.equal(yellow.light.ok, false);
  assert.equal(yellow.dark.ok, true);
  assert.equal(yellow.failing, "light");
  assert.ok(contrastRatio(yellow.suggestion ?? assert.fail("a suggestion"), THEME_SURFACES.light) >= PROFILE_CONTRAST_MIN);
  const navy = accentContrastReport("#1a1a40") ?? assert.fail("a report");
  assert.equal(navy.light.ok, true);
  assert.equal(navy.dark.ok, false);
  assert.equal(navy.failing, "dark");
  assert.ok(contrastRatio(navy.suggestion ?? assert.fail("a suggestion"), THEME_SURFACES.dark) >= PROFILE_CONTRAST_MIN);
  assert.equal(accentContrastReport("not a colour"), null);
  assert.equal(accentContrastReport(""), null);
});

test("a banner colour is checked against its white text", () => {
  const pale = bannerContrastReport("#f0f0f0") ?? assert.fail("a report");
  assert.equal(pale.ok, false);
  assert.ok(contrastRatio(pale.suggestion ?? assert.fail("a suggestion"), "#ffffff") >= PROFILE_CONTRAST_MIN);
  assert.equal(bannerContrastReport("#2d6543")?.ok, true);
  assert.equal(bannerContrastReport("#2d6543")?.suggestion, null);
});

test("suggestContrastFix returns the colour itself when it already passes", () => {
  assert.equal(suggestContrastFix("#000000", "#ffffff"), "#000000");
});

// ---------------------------------------------------------------- crop

// cropperjs 2.x: the crop comes from <cropper-selection>.$toCanvas(), which
// resolves a canvas and calls beforeDraw(context, canvas) before drawing.
interface CropRequest { width: number; height: number; beforeDraw?: (context: FakeContext, canvas: FakeCanvas) => void }
interface FakeCanvas { width: number; height: number; toBlob(done: (blob: unknown) => void, type: string, quality?: number): void }
interface FakeContext { fillStyle?: string; imageSmoothingQuality?: string; fillRect(...rect: number[]): void }
function fakeSelection(calls: CropRequest[], fills: unknown[]) {
  return {
    async $toCanvas(options: CropRequest) {
      calls.push(options);
      const canvas: FakeCanvas = {
        width: options.width,
        height: options.height,
        toBlob(done, type, quality) {
          done({ type, size: 1234, quality, width: canvas.width, height: canvas.height });
        },
      };
      const context: FakeContext = { fillRect: (...rect: number[]) => fills.push({ style: context.fillStyle, rect }) };
      options.beforeDraw?.(context, canvas);
      assert.equal(context.imageSmoothingQuality, "high");
      return canvas;
    },
  };
}

test("the crop canvas is a square of AVATAR_CROP_SIZE and the blob keeps a safe type", async () => {
  assert.equal(AVATAR_CROP_SIZE, constants.AVATAR_CROP_SIZE);
  assert.equal(AVATAR_CROP_SIZE, 512);
  const calls: CropRequest[] = [];
  const fills: unknown[] = [];
  const blob = (await cropToBlob(fakeSelection(calls, fills), "image/jpeg")) as Blob & { width: number; height: number };
  assert.equal(calls[0]?.width, 512);
  assert.equal(calls[0]?.height, 512);
  assert.equal(blob.width, 512);
  assert.equal(blob.height, 512);
  assert.equal(blob.type, "image/jpeg");
  assert.deepEqual(fills, [{ style: "#fff", rect: [0, 0, 512, 512] }], "JPEG gets a white backdrop");
  assert.equal(cropOutputType("image/png"), "image/png");
  assert.equal(cropOutputType("image/webp"), "image/webp");
  assert.equal(cropOutputType("image/heic"), "image/jpeg");
});

test("transparent PNG and WebP crops keep their alpha (no backdrop fill)", async () => {
  for (const type of ["image/png", "image/webp"]) {
    const fills: unknown[] = [];
    const blob = await cropToBlob(fakeSelection([], fills), type);
    assert.equal(blob.type, type);
    assert.deepEqual(fills, [], type);
  }
});

test("cropToBlob rejects when the selection or canvas cannot be produced", async () => {
  await assert.rejects(cropToBlob(null, "image/png"));
  await assert.rejects(cropToBlob({ $toCanvas: async () => null }, "image/png"));
  await assert.rejects(cropToBlob({ $toCanvas: async () => { throw new Error("detached"); } }, "image/png"));
});

test("the starting square is the largest one centred on the picture, and stays inside it", () => {
  const wide = { x: 0, y: 40, width: 400, height: 200 };
  assert.deepEqual(centredSquare(wide), { x: 100, y: 40, width: 200, height: 200 });
  assert.deepEqual(centredSquare({ x: 10, y: 0, width: 100, height: 300 }), { x: 10, y: 100, width: 100, height: 100 });
  assert.ok(rectContains(wide, centredSquare(wide)));
  assert.ok(!rectContains(wide, { x: 300, y: 40, width: 200, height: 200 }), "a square past the edge is refused");
  assert.ok(rectContains(wide, { x: -0.2, y: 40, width: 200, height: 200 }), "sub-pixel drift is tolerated");
});

test("avatar-crop builds the v2 elements with DOM APIs and keeps keys scoped to the dialog", () => {
  const source = read("public/js/avatar-crop.js");
  assert.doesNotMatch(source, /innerHTML|getCroppedCanvas|cropper\.min\.css/);
  assert.doesNotMatch(source, /"keyboard"/, "the library keyboard attribute leaks a document listener");
  assert.match(source, /"aspect-ratio": "1"/);
});

test("animated GIFs skip the cropper so their animation survives", () => {
  assert.equal(shouldCropAvatar({ type: "image/gif", size: 10 }), false);
  assert.equal(shouldCropAvatar({ type: "image/png", size: 10 }), true);
  assert.equal(shouldCropAvatar({ type: "image/png", size: 0 }), false);
  assert.equal(shouldCropAvatar(null), false);
});

// ---------------------------------------------------------------- header tint + pattern

test("header styles: the client list mirrors constants.ts", () => {
  assert.deepEqual(PROFILE_HEADER_STYLES, constants.PROFILE_HEADER_STYLES);
  assert.deepEqual(constants.PROFILE_HEADER_STYLES, ["", "tint", "dots", "stripes", "grid"]);
  assert.equal(headerClassFor("dots"), "profile-header-dots");
  assert.equal(headerClassFor("tint"), "");
  assert.equal(headerClassFor("evil class"), "");
});

test("pickTint prefers the Vibrant swatch, then the muted ones", () => {
  const swatch = (hex: string) => ({ hex, getHex: () => hex });
  assert.equal(pickTint({ Vibrant: swatch("#aa3300"), Muted: swatch("#556677") }), "#aa3300");
  assert.equal(pickTint({ Vibrant: null, Muted: swatch("#556677") }), "#556677");
  assert.equal(pickTint({}), "");
  assert.equal(pickTint(null), "");
});

test("the tint runs only when chosen, never over a member colour, and only on same-origin images", () => {
  const origin = "https://wempos-forum.com";
  const base = { profileHeader: "tint", bannerColor: "", avatarUrl: "/api/users/1/avatar" };
  assert.equal(canTintHeader(base, origin), true);
  assert.equal(canTintHeader({ ...base, bannerColor: "#112233" }, origin), false);
  assert.equal(canTintHeader({ ...base, profileHeader: "dots" }, origin), false);
  assert.equal(canTintHeader({ ...base, avatarUrl: "https://evil.example/a.png" }, origin), false);
  assert.equal(canTintHeader({ ...base, avatarUrl: "" }, origin), false);
});

// node-vibrant 4 (Vibrant.from(src).getPalette(), swatches with a .hex getter):
// a palette tints the heading; a failed load or an unreadable image leaves it plain.
test("applyProfileHeader tints from a v4 palette and falls back to plain on any failure", async () => {
  const heading = () => {
    const classes = new Set<string>();
    const props = new Map<string, string>();
    return {
      classes, props, isConnected: true,
      classList: { add: (...names: string[]) => names.forEach((name) => classes.add(name)) },
      style: { setProperty: (name: string, value: string) => props.set(name, value) },
      ownerDocument: { defaultView: { location: { origin: "https://wempos-forum.com" } } },
    };
  };
  const profile = { profileHeader: "tint", bannerColor: "", avatarUrl: "/api/users/1/avatar" };
  const vibrant = (getPalette: () => Promise<unknown>) => ({ from: (src: string) => (assert.equal(src, profile.avatarUrl), { getPalette }) }) as never;

  const tinted = heading();
  const palette = { Vibrant: { hex: "#AA3300" }, Muted: { hex: "#556677" } };
  assert.equal(await applyProfileHeader(tinted, profile, { load: async () => vibrant(async () => palette) }), "#aa3300");
  assert.ok(tinted.classes.has("profile-header-tinted"));
  assert.equal(tinted.props.get("--profile-header-tint"), "#aa3300");

  const corrupt = heading();
  const failing = vibrant(async () => { throw new Error("Fail to load image"); });
  assert.equal(await applyProfileHeader(corrupt, profile, { load: async () => failing }), "");
  assert.equal(corrupt.classes.size, 0);

  const offline = heading();
  assert.equal(await applyProfileHeader(offline, profile, { load: () => Promise.reject(new Error("blocked")) }), "");
  assert.equal(offline.classes.size, 0);

  const blank = heading();
  assert.equal(await applyProfileHeader(blank, profile, { load: async () => vibrant(async () => ({})) }), "");
  assert.equal(blank.classes.size, 0);
});

test("profile-header.js loads the v4 browser entry as a module, not the gone classic build", () => {
  const source = read("public/js/profile-header.js");
  assert.match(source, /import\("\.\/vendor\/node-vibrant\/browser\.js"\)/);
  assert.doesNotMatch(source, /vibrant\.min\.js/);
  assert.ok(vendorPin("/js/vendor/node-vibrant/browser.js"));
});

test("header patterns are zero-image, static CSS (nothing to animate under reduced motion)", () => {
  const styles = read("public/styles.css");
  for (const key of ["dots", "stripes", "grid"]) {
    const rule = styles.match(new RegExp("\\.profile-header-" + key + "\\s*\\{([^}]*)\\}"));
    assert.ok(rule, "a rule for " + key);
    assert.doesNotMatch(rule[1] ?? "", /url\(|animation/);
  }
});

// ---------------------------------------------------------------- server: header style

const MIGRATION = "migrations/0084_profile_header_styles.sql";

test("migration 0084 is CREATE-only with a users FK that cascades", () => {
  const sql = read(MIGRATION).replace(/--.*$/gm, "");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS profile_header_styles/);
  assert.doesNotMatch(sql.replace(/ON DELETE CASCADE/g, ""), /\b(DROP|ALTER|INSERT|UPDATE|DELETE|REPLACE)\b/i);
  const env = makeEnv();
  const fks = env.__sqlite.prepare("PRAGMA foreign_key_list(profile_header_styles)").all() as { table: string; on_delete: string }[];
  assert.equal(fks[0]?.table, "users");
  assert.equal(fks[0]?.on_delete, "CASCADE");
});

test("PUT /api/me/profile-header stores a listed style, clears on empty, refuses others", async () => {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "alice" });
  const session = forgeSession(env.__sqlite, id);
  const put = (style: unknown) => call(env, "/api/me/profile-header", { method: "PUT", body: { style }, session });
  const ok = await put("dots");
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { style: "dots" });
  const profile = (await (await call(env, "/api/users/alice")).json()) as { profileHeader: string };
  assert.equal(profile.profileHeader, "dots");
  assert.equal((await put("<script>")).status, 400);
  assert.equal((await put(42)).status, 400);
  assert.equal((await put("")).status, 200);
  const row = env.__sqlite.prepare("SELECT * FROM profile_header_styles WHERE user_id = ?").get(id);
  assert.equal(row, undefined);
  assert.equal(((await (await call(env, "/api/users/alice")).json()) as { profileHeader: string }).profileHeader, "");
});

test("PUT /api/me/profile-header needs a signed-in member", async () => {
  const env = makeEnv();
  const response = await call(env, "/api/me/profile-header", { method: "PUT", body: { style: "dots" } });
  assert.ok([401, 403].includes(response.status));
});
