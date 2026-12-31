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

// A picture of a post to share: who said it on the left, what they said on
// the right. Drawn here in the browser and sent nowhere.
import bidiFactory from "/js/vendor/bidi.js";
import { drawTextLayout, layoutText } from "/js/vendor/canvas-txt.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { maskSpoilers } from "../shared/markdown-core.js";

const PNG = "image/png";
const WIDTH = 1200;
const HEIGHT = 630;
const MOST_CHARS = 500;
const FACE_WIDTH = 480;
const FADE_FROM = 250;
const TEXT = { x: 540, y: 70, width: 600, height: 370 };
const BAR = { width: 6, gap: 26 };
const SIZES = { biggest: 64, smallest: 24, step: 2 };
const LETTER_SIZE = 220;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", "Noto Sans Hebrew", sans-serif, ' +
  '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
const THEMES = {
  dark: { background: "#101218", clear: "rgba(16, 18, 24, 0)", text: "#f4f5f7", muted: "#a3abb8", accent: "#8ab4ff" },
  light: { background: "#f7f7f5", clear: "rgba(247, 247, 245, 0)", text: "#16181d", muted: "#545b68", accent: "#2f5bd3" },
};

const letters = (text) => Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), ({ segment }) => segment);

/** What goes on the card: the member's own lines, without markup, GIFs or uncovered spoilers. */
export function cardText(body) {
  const all = maskSpoilers(body).replace(/\[gif:[0-9a-f-]{36}\]/g, "").split(/\r?\n/);
  const own = all.filter((line) => !/^\s*>/.test(line));
  const lines = own.join("").trim() ? own : all;
  const text = lines.map((line) => line.replace(/\*\*|__|~~|`/g, "").replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  const parts = letters(text);
  return parts.length > MOST_CHARS ? `${parts.slice(0, MOST_CHARS - 1).join("").trimEnd()}\u2026` : text;
}

const bidi = bidiFactory();
const isRtl = (text) => (bidi.getEmbeddingLevels(text).paragraphs[0]?.level ?? 0) % 2 === 1;

function drawFace(ctx, image, username) {
  if (image) {
    const { naturalWidth: width, naturalHeight: height } = image;
    const scale = Math.max(FACE_WIDTH / width, HEIGHT / height);
    const [cutWidth, cutHeight] = [FACE_WIDTH / scale, HEIGHT / scale];
    ctx.drawImage(image, (width - cutWidth) / 2, (height - cutHeight) / 2, cutWidth, cutHeight, 0, 0, FACE_WIDTH, HEIGHT);
    return;
  }
  // No picture: the first letter, on a colour that's always the same for a name.
  const hue = Array.from(username).reduce((sum, char) => (sum * 31 + char.codePointAt(0)) % 360, 7);
  ctx.fillStyle = `hsl(${hue}, 42%, 38%)`;
  ctx.fillRect(0, 0, FACE_WIDTH, HEIGHT);
  Object.assign(ctx, { font: `700 ${LETTER_SIZE}px ${FONT}`, textAlign: "center", textBaseline: "middle", direction: "ltr", fillStyle: "#ffffff" });
  ctx.fillText((letters(username)[0] ?? "?").toUpperCase(), FACE_WIDTH / 2, HEIGHT / 2);
}

function drawQuote(ctx, text, rtl, colours) {
  ctx.fillStyle = colours.accent;
  ctx.fillRect(rtl ? TEXT.x + TEXT.width + BAR.gap - BAR.width : TEXT.x - BAR.gap, TEXT.y, BAR.width, TEXT.height);
  const layout = (fontSize, overflow) => layoutText(ctx, text, {
    width: TEXT.width, height: TEXT.height, font: FONT, fontSize, fontWeight: "600", lineHeight: Math.round(fontSize * 1.3),
    direction: rtl ? "rtl" : "ltr", align: rtl ? "right" : "left", vAlign: "middle", overflow, cache: false,
  });
  // As big as fits; the smallest size is cut off.
  let size = SIZES.biggest;
  let fitted = layout(size, "visible");
  while (fitted.height > TEXT.height && size > SIZES.smallest) {
    size -= SIZES.step;
    fitted = layout(size, "visible");
  }
  if (fitted.height > TEXT.height) fitted = layout(size, "ellipsis");
  drawTextLayout(ctx, fitted, { x: TEXT.x, y: TEXT.y, style: { fill: colours.text } });
}

const drawLine = (ctx, text, { y, height, size, weight, fill, align }) => drawTextLayout(ctx, layoutText(ctx, text, {
  width: TEXT.width, height, font: FONT, fontSize: size, fontWeight: weight, direction: isRtl(text) ? "rtl" : "ltr", align,
  vAlign: "middle", maxLines: 1, overflow: "ellipsis", cache: false,
}), { x: TEXT.x, y, style: { fill } });

function draw(canvas, { username, displayName }, text, image, colours) {
  Object.assign(canvas, { width: WIDTH, height: HEIGHT });
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = colours.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawFace(ctx, image, username);
  const fade = ctx.createLinearGradient(FADE_FROM, 0, FACE_WIDTH, 0);
  fade.addColorStop(0, colours.clear);
  fade.addColorStop(1, colours.background);
  ctx.fillStyle = fade;
  ctx.fillRect(FADE_FROM, 0, FACE_WIDTH - FADE_FROM, HEIGHT);
  const rtl = isRtl(text);
  drawQuote(ctx, text, rtl, colours);
  const align = rtl ? "right" : "left";
  drawLine(ctx, `\u2014 ${displayName}`, { y: 462, height: 52, size: 34, weight: "700", fill: colours.text, align });
  drawLine(ctx, `@${username}`, { y: 516, height: 36, size: 26, weight: "400", fill: colours.muted, align });
  drawLine(ctx, t("app.siteName"), { y: 574, height: 30, size: 22, weight: "600", fill: colours.muted, align: rtl ? "left" : "right" });
}

/** The profile picture, or null. Only from this forum: another site's would lock the canvas. */
async function facePicture(avatarUrl) {
  const url = avatarUrl && new URL(avatarUrl, location.origin);
  if (!url || url.origin !== location.origin || !url.pathname.startsWith("/api/avatars/")) return null;
  const image = el("img", { src: url.href });
  return image.decode().then(() => image, () => null);
}

const picture = (canvas) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no picture"))), PNG);
});

function save(blob, name) {
  const href = URL.createObjectURL(blob);
  el("a", { href, download: name }).click();
  // The browser needs it for a moment longer.
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** Opens the window with the card. opener gets the keyboard back. */
export async function openQuoteCard(quote, opener) {
  const canvas = el("canvas");
  const text = cardText(quote.body);
  const face = facePicture(quote.avatarUrl);
  const preview = el("img", { class: "quote-card-preview", width: WIDTH, height: HEIGHT, alt: text });
  Object.assign(preview.style, { maxWidth: "100%", height: "auto" });
  const status = el("p", { class: "quote-card-status", role: "status" });
  const say = (key) => { status.textContent = key ? t(key) : ""; };
  const button = (name, picture, key, click) => el("button", { type: "button", class: `button ${name}`, icon: picture, on: { click }, text: t(key) });

  let light = false;
  const paint = async () => {
    say("quotecard.preparing");
    try {
      draw(canvas, quote, text, await face, light ? THEMES.light : THEMES.dark);
      preview.src = canvas.toDataURL(PNG);
      say("");
    } catch {
      say("quotecard.failed");
    }
  };
  // One at a time: a picture is never saved half drawn.
  let drawn = paint();
  const theme = button("button-quiet quote-card-theme", "sun", "quotecard.lightTheme", () => {
    light = !light;
    theme.setAttribute("aria-pressed", String(light));
    drawn = drawn.then(paint);
  });
  theme.setAttribute("aria-pressed", "false");
  const download = button("button-primary quote-card-download", "download", "quotecard.download", () => drawn.then(() => picture(canvas))
    .then((blob) => save(blob, `quote-${quote.username.replace(/[^\w-]/g, "_")}.png`)).catch(() => say("quotecard.failed")));
  // The picture may come later, the asking has to be right in the click.
  const copy = button("button-secondary quote-card-copy", "copy", "quotecard.copy", () => navigator.clipboard.write([new ClipboardItem({ [PNG]: drawn.then(() => picture(canvas)) })])
    .then(() => say("quotecard.copied"), () => say("quotecard.copyFailed")));
  copy.hidden = typeof navigator.clipboard?.write !== "function" || typeof ClipboardItem !== "function";
  const close = button("button-quiet quote-card-close", "x", "common.close", () => dialog.close());
  const dialog = el("dialog", { class: "quote-card-dialog", "aria-labelledby": "quote-card-title" },
    el("h2", { id: "quote-card-title", icon: "image", text: t("quotecard.title") }), preview, status, el("div", { class: "quote-card-actions" }, theme, download, copy, close));
  dialog.addEventListener("close", () => {
    dialog.remove();
    opener?.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
  await drawn;
}
