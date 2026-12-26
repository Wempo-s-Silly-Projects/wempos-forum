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

// Apply a saved theme before styles.css paints. This same-origin script is
// allowed by the forum's strict script-src Content Security Policy.
let storedTheme = null;
try {
  storedTheme = localStorage.getItem("forum-theme");
} catch {
  // Storage can be blocked; CSS prefers-color-scheme remains the fallback.
}
if (storedTheme === "dark" || storedTheme === "light") {
  document.documentElement.dataset.theme = storedTheme;
}
// Reader text size (wave 2026-11-21-4): same early apply, same fallback.
let storedTextSize = null;
try {
  storedTextSize = localStorage.getItem("forum-text-size");
} catch {
  // Blocked storage: the default size.
}
if (storedTextSize === "large" || storedTextSize === "larger") {
  document.documentElement.dataset.textSize = storedTextSize;
}
// An explicit "default" beats the site's default_text_size (G15), which the
// worker stamped on <html> for devices that never chose.
if (storedTextSize === "default") delete document.documentElement.dataset.textSize;
// Reading comfort + high contrast (wave 5.27): painted here, before first
// paint, like the text size. Normal spacing and links-as-styled need no
// attribute; data-contrast always records the mode (default Auto).
{
  const readPref = (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; // Blocked storage: the default.
    }
  };
  const storedLineSpacing = readPref("forum-line-spacing");
  if (storedLineSpacing === "relaxed" || storedLineSpacing === "spacious") {
    document.documentElement.dataset.lineSpacing = storedLineSpacing;
  }
  if (readPref("forum-link-underline") === "on") {
    document.documentElement.dataset.linkUnderline = "on";
  }
  // Forum font (2026-12-16, Comic Sans first 2026-12-20): "standard" swaps
  // --forum-font for the device's sans serif and downloads no font file. The
  // default uses the reader's own Comic Sans; only readers without it get the
  // preload for our Comic Neue stand-in.
  if (readPref("forum-font") === "standard") {
    document.documentElement.dataset.font = "standard";
  } else {
    // Is Comic Sans MS installed? Text measured in it differs from the same
    // text in a generic family when it is. Any failure (no canvas, blocked)
    // says no, which only means the stand-in font gets preloaded.
    let hasComicSans = false;
    try {
      const context = document.createElement("canvas").getContext("2d");
      if (context) {
        const sample = "mmmmmmmmmmlli 0123456789"; // i18n-ignore
        hasComicSans = ["monospace", "serif"].some((generic) => {
          context.font = "72px " + generic; // i18n-ignore
          const plain = context.measureText(sample).width;
          context.font = '72px "Comic Sans MS", ' + generic; // i18n-ignore
          return context.measureText(sample).width !== plain;
        });
      }
    } catch {
      // No canvas: treat Comic Sans as missing.
    }
    if (!hasComicSans) {
      // Page speed 2026-12-26: the bold face (headings, names) too, so the
      // server-painted first screen shows in its own font and the app's
      // repaint doesn't grow the headings (that moved LCP to ~6 s).
      for (const href of ["/fonts/forum/comic-neue-bold.woff2", "/fonts/forum/comic-relief-bold-latin.woff2"]) {
        try {
          const preload = document.createElement("link");
          preload.rel = "preload";
          preload.href = href;
          preload.as = "font";
          preload.type = "font/woff2";
          preload.crossOrigin = "anonymous";
          document.head?.append(preload);
        } catch {
          // No preload: the font still loads from forum-font.css, a little later.
        }
      }
    }
  }
  // Easy-reading spacing (v5.40.0): a class, only for an exact "on".
  if (readPref("forum-easy-reading") === "on") {
    document.documentElement.classList.add("easy-reading");
  }
  let moreContrastQuery = null;
  try {
    moreContrastQuery = typeof matchMedia === "function" ? matchMedia("(prefers-contrast: more)") : null; // i18n-ignore
  } catch {
    // No media queries: Auto means off.
  }
  const paintContrast = (deviceWantsMore: boolean): void => {
    const stored = readPref("forum-contrast");
    const mode = stored === "on" || stored === "off" ? stored : "auto";
    document.documentElement.dataset.contrast = mode;
    const on = mode === "on" || (mode === "auto" && deviceWantsMore);
    document.documentElement.classList.toggle("high-contrast", on);
  };
  paintContrast(Boolean(moreContrastQuery?.matches));
  moreContrastQuery?.addEventListener?.("change", (event) => paintContrast(Boolean(event.matches)));
}
