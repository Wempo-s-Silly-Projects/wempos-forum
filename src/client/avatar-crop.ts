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

// Batch I item 4: a square crop (drag to frame, wheel, pinch or +/- to zoom,
// arrow keys to nudge) before the avatar upload. Cropper.js 2.x (MIT) is a set
// of custom elements: we build them with DOM APIs, not its template string.
// They style their shadow roots through constructable stylesheets
// (adoptedStyleSheets) and CSSOM writes, which style-src 'self' allows; only
// browsers without adoptedStyleSheets fall back to a shadow <style> the CSP
// blocks (Firefox 101+, Chromium 73+ and Safari 16.4+ all have it). The
// cropped Blob goes to the EXISTING upload call; the server still validates
// every byte. GIFs skip the cropper (cropping would drop their animation),
// and if the cropper or the picked file cannot load, the file uploads as it is.
import { t } from "./i18n.ts";

// Mirrors constants.ts AVATAR_CROP_SIZE (pinned equal by the tests).
export const AVATAR_CROP_SIZE = 512;
const CROPPER_SCRIPT = "./vendor/cropper.esm.js";
const LOSSY_QUALITY = 0.9;
const KEPT_TYPES = new Set(["image/png", "image/webp", "image/jpeg"]);
// Sub-pixel slack for transformed rects (the library uses 0.001 the same way).
const EDGE_TOLERANCE = 0.5;
const KEY_STEP = 4;
const KEY_ZOOM = 0.1;
const RESIZE_HANDLES = ["n-resize", "e-resize", "s-resize", "w-resize", "ne-resize", "nw-resize", "se-resize", "sw-resize"];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ToCanvasOptions {
  width: number;
  height: number;
  beforeDraw(context: CanvasRenderingContext2D, target: HTMLCanvasElement): void;
}

// The Cropper.js 2.x custom elements we call into (defined by the vendor module).
interface CropperSelection extends HTMLElement, Rect {
  $toCanvas(options: ToCanvasOptions): Promise<HTMLCanvasElement | null>;
  $move(x: number, y: number): unknown;
  $change(x: number, y: number, width: number, height: number): unknown;
}

interface CropperImage extends HTMLElement {
  $zoom(scale: number): unknown;
  $ready(): Promise<unknown>;
}

interface CropperParts {
  canvas: HTMLElement;
  image: CropperImage;
  selection: CropperSelection;
}

interface CropSource {
  $toCanvas?: unknown;
}

type CropperLoader = (document: Document) => Promise<unknown>;

const isRect = (value: unknown): value is Rect =>
  typeof value === "object" && value !== null &&
  ["x", "y", "width", "height"].every((key) => typeof Reflect.get(value, key) === "number");

const eventRect = (event: Event): Rect | null => {
  const detail: unknown = Reflect.get(event, "detail");
  return isRect(detail) ? detail : null;
};

export const cropOutputType = (type: string): string => (KEPT_TYPES.has(type) ? type : "image/jpeg");

export function shouldCropAvatar(file: { size?: unknown; type?: unknown } | null | undefined): boolean {
  return Boolean(file && Number(file.size) > 0 && typeof file.type === "string" &&
    file.type.startsWith("image/") && file.type !== "image/gif");
}

// The <cropper-selection>, drawn onto an AVATAR_CROP_SIZE square, as a Blob.
// JPEG has no alpha, so it gets a white backdrop instead of black.
export async function cropToBlob(selection: CropSource | null | undefined, type: string): Promise<Blob> {
  const toCanvas: unknown = selection?.$toCanvas;
  if (typeof toCanvas !== "function") throw new Error("crop-selection");
  const canvas: unknown = await Reflect.apply(toCanvas, selection, [{
    width: AVATAR_CROP_SIZE,
    height: AVATAR_CROP_SIZE,
    beforeDraw(context: CanvasRenderingContext2D, target: HTMLCanvasElement) {
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      if (type === "image/jpeg") {
        context.fillStyle = "#fff";
        context.fillRect(0, 0, target.width, target.height);
      }
    },
  }]);
  if (!isCanvas(canvas)) throw new Error("crop-canvas");
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob: Blob | null) => (blob ? resolve(blob) : reject(new Error("crop-blob"))), type, LOSSY_QUALITY);
  });
}

const isCanvas = (value: unknown): value is HTMLCanvasElement =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, "toBlob") === "function";

// True when `inner` (x, y, width, height) lies inside `outer`.
export function rectContains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x - EDGE_TOLERANCE && inner.y >= outer.y - EDGE_TOLERANCE &&
    inner.x + inner.width <= outer.x + outer.width + EDGE_TOLERANCE &&
    inner.y + inner.height <= outer.y + outer.height + EDGE_TOLERANCE;
}

// The largest square centred inside a rect: the starting selection.
export function centredSquare(rect: Rect): Rect {
  const side = Math.min(rect.width, rect.height);
  return { x: rect.x + (rect.width - side) / 2, y: rect.y + (rect.height - side) / 2, width: side, height: side };
}

let cropperLoading: Promise<unknown> | null = null;

function loadCropper(): Promise<unknown> {
  // Importing the module defines the cropper-* custom elements.
  cropperLoading ??= import(CROPPER_SCRIPT).catch((error: unknown) => {
    cropperLoading = null;
    throw error;
  });
  return cropperLoading;
}

function el(document: Document, tag: string, attributes: Readonly<Record<string, string>> = {}): HTMLElement {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

// cropper-canvas > image + shade + a canvas-wide move handle (drag outside
// the square pans the picture) + a fixed-ratio, movable, resizable square.
// The casts are the vendor boundary: importing Cropper.js defines these tags.
function buildCropper(document: Document, source: string): CropperParts {
  const canvas = el(document, "cropper-canvas");
  const image = el(document, "cropper-image", { src: source, alt: "", translatable: "", scalable: "" }) as CropperImage;
  const shade = el(document, "cropper-shade");
  const pan = el(document, "cropper-handle", { action: "move", plain: "" });
  const selection = el(document, "cropper-selection", {
    "aspect-ratio": "1", "initial-coverage": "1", movable: "", resizable: "", outlined: "",
  }) as CropperSelection;
  selection.append(
    el(document, "cropper-grid", { role: "grid", bordered: "", covered: "" }),
    el(document, "cropper-crosshair", { centered: "" }),
    el(document, "cropper-handle", { action: "move", "theme-color": "rgba(255, 255, 255, 0.35)" }),
    ...RESIZE_HANDLES.map((action) => el(document, "cropper-handle", { action })),
  );
  canvas.append(image, shade, pan, selection);
  return { canvas, image, selection };
}

function relativeRect(node: Element, canvas: Element): Rect {
  const box = node.getBoundingClientRect();
  const origin = canvas.getBoundingClientRect();
  return { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height };
}

// Keeps the square on the picture (the old viewMode 1): a selection change
// must stay inside the picture, and a pan or zoom must keep it covered.
function bindLimits({ canvas, image, selection }: CropperParts, isLive: () => boolean): void {
  selection.addEventListener("change", (event: Event) => {
    const next = eventRect(event);
    if (isLive() && next && !rectContains(relativeRect(image, canvas), next)) event.preventDefault();
  });
  image.addEventListener("change", (event: Event) => {
    const next = eventRect(event);
    if (isLive() && next && !rectContains(next, selection)) event.preventDefault();
  });
}

// Our own keys, scoped to the dialog: the library's `keyboard` attribute
// listens on the whole document, is never unbound on disconnect, and deletes
// the square on Delete/Backspace.
function bindKeys(dialog: HTMLElement, { image, selection }: CropperParts): void {
  dialog.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const moves: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-KEY_STEP, 0], ArrowRight: [KEY_STEP, 0], ArrowUp: [0, -KEY_STEP], ArrowDown: [0, KEY_STEP] };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      selection.$move(move[0], move[1]);
    } else if (event.key === "+" || event.key === "=" || event.key === "-") {
      event.preventDefault();
      image.$zoom(event.key === "-" ? -KEY_ZOOM : KEY_ZOOM);
    }
  });
}

function buildDialog(document: Document) {
  const dialog = document.createElement("dialog");
  dialog.className = "profile2-crop-dialog";
  const title = document.createElement("h2");
  title.id = "profile2-crop-title";
  title.textContent = t("profile2.cropTitle");
  dialog.setAttribute("aria-labelledby", title.id);
  const stage = document.createElement("div");
  stage.className = "profile2-crop-stage";
  const actions = document.createElement("div");
  actions.className = "profile2-crop-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = t("common.cancel");
  const use = document.createElement("button");
  use.type = "button";
  use.className = "primary";
  use.textContent = t("profile2.cropUse");
  actions.append(cancel, use);
  dialog.append(title, stage, actions);
  return { dialog, stage, cancel, use };
}

// Resolves the cropped Blob, the original file when cropping is unavailable,
// or null when the member cancels (the upload is then skipped).
export async function cropAvatarFile(document: Document, file: File, { load = loadCropper }: { load?: CropperLoader } = {}): Promise<Blob | null> {
  const urls = document.defaultView?.URL ?? globalThis.URL;
  try {
    await load(document);
  } catch {
    return file;
  }
  const { dialog, stage, cancel, use } = buildDialog(document);
  if (typeof dialog.showModal !== "function") return file;
  const source = urls.createObjectURL(file);
  const parts = buildCropper(document, source);
  stage.append(parts.canvas);
  let live = false;
  bindLimits(parts, () => live);
  bindKeys(dialog, parts);
  document.body.append(dialog);
  dialog.showModal();
  return new Promise<Blob | null>((resolve) => {
    let done = false;
    const finish = (result: Blob | null) => {
      if (done) return;
      done = true;
      live = false;
      dialog.remove();
      urls.revokeObjectURL(source);
      resolve(result);
    };
    cancel.addEventListener("click", () => finish(null));
    dialog.addEventListener("cancel", (event: Event) => {
      event.preventDefault();
      finish(null);
    });
    use.disabled = true;
    use.addEventListener("click", () => {
      use.disabled = true;
      cropToBlob(parts.selection, cropOutputType(file.type)).then(finish, () => finish(file));
    });
    parts.image.$ready().then(() => {
      if (done) return;
      const square = centredSquare(relativeRect(parts.image, parts.canvas));
      parts.selection.$change(square.x, square.y, square.width, square.height);
      live = true;
      use.disabled = false;
    }, () => finish(file));
  });
}
