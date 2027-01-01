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

// Puts this device's look on the page before the first paint: theme, text
// size, spacing, contrast and font. A classic script in <head>, so the page
// never flashes. Storage can be blocked; then the defaults hold.
{
  const root = document.documentElement;
  const stored = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const oneOf = (key, values) => {
    const value = stored(key);
    return values.includes(value) ? value : null;
  };
  const mark = (name, value) => { if (value) root.dataset[name] = value; };

  mark("theme", oneOf("forum-theme", ["dark", "light"]));
  mark("textSize", oneOf("forum-text-size", ["large", "larger"]));
  // The server writes the owner's size on <html>; the reader's own "default" wins.
  if (stored("forum-text-size") === "default") delete root.dataset.textSize;
  mark("lineSpacing", oneOf("forum-line-spacing", ["relaxed", "spacious"]));
  mark("linkUnderline", oneOf("forum-link-underline", ["on"]));
  root.classList.toggle("easy-reading", stored("forum-easy-reading") === "on");

  // Text drawn in Comic Sans is another width than the plain font when the
  // device has it. When we can't tell, our own stand-in is fetched early.
  const hasComicSans = () => {
    try {
      const pen = document.createElement("canvas").getContext("2d");
      const widthIn = (font) => {
        pen.font = `72px ${font}`;
        return pen.measureText("mmmmmmmmmmlli 0123456789").width; // i18n-ignore
      };
      return ["monospace", "serif"].some((plain) => widthIn(plain) !== widthIn(`"Comic Sans MS", ${plain}`));
    } catch {
      return false;
    }
  };
  if (stored("forum-font") === "standard") root.dataset.font = "standard";
  else if (!hasComicSans()) {
    const font = Object.assign(document.createElement("link"), {
      rel: "preload", as: "font", type: "font/woff2", crossOrigin: "anonymous", href: "/fonts/forum/comic-neue-bold.woff2",
    });
    document.head.append(font);
  }

  // Auto follows the device, also when it changes later.
  const wantsMore = matchMedia("(prefers-contrast: more)");
  const paint = () => {
    const now = oneOf("forum-contrast", ["on", "off"]) ?? "auto";
    root.dataset.contrast = now;
    root.classList.toggle("high-contrast", now === "on" || (now === "auto" && wantsMore.matches));
  };
  paint();
  wantsMore.addEventListener("change", paint);

  // A ready page (js/core/ready.js) is made for a guest. Who's looking has to be
  // clear before its posts show: a member may have blocked somebody in them.
  // Everything in <head> is there once <body> is, and nothing is painted yet.
  const MARK = "wf.member";
  const NO_MEANING = /^(?:utm_\w+|fbclid|gclid|msclkid|igshid|mc_[ce]id)$/;
  const whoIsLooking = () => {
    try {
      const mark = localStorage.getItem(MARK);
      if (mark === "1") return "member";
      if (mark !== "0" && (localStorage.length > 0 || navigator.serviceWorker?.controller)) return "ask";
      localStorage.setItem(MARK, "0");
      return "guest";
    } catch {
      return "ask"; // storage is blocked
    }
  };
  const readable = (path) => {
    try {
      return decodeURI(path);
    } catch {
      return path;
    }
  };
  const lookAtPage = () => {
    const meta = (name) => document.querySelector(`meta[name="${name}"]`)?.content;
    if (!meta("ready")) return;
    const isOurs = readable(meta("ready-path") ?? "") === readable(location.pathname)
      && (location.pathname === "/search" // it reads the words by itself
        || [...new URLSearchParams(location.search).keys()].every((name) => NO_MEANING.test(name)));
    // Going back can bring a copy from the browser's own store without a question.
    const isBack = performance.getEntriesByType?.("navigation")[0]?.type === "back_forward";
    root.dataset.ready = whoIsLooking();
    root.dataset.readyUse = !isOurs ? "no" : isBack ? "again" : "own";
  };
  const watcher = new MutationObserver(() => {
    if (!document.body) return;
    watcher.disconnect();
    lookAtPage();
  });
  watcher.observe(root, { childList: true });
}
