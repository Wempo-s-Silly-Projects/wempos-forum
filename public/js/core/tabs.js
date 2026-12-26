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

// Several tabs of the same browser. Signing out, the theme and what's unread
// carry over; nothing leaves the device. Also the unread count in the tab's
// title and on its icon, for members who switched that on.
import { emit, on } from "./bus.js";
import { device } from "./storage.js";

const CHANNEL = "wempos-forum-sync";
const COUNT_PREF = "forum-tab-unread";
const TITLE_CAP = 99;
const ICON_CAP = 9;
const SOURCES = ["notifications", "dms"];
const THEMES = ["light", "dark"];
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

/** The other tabs of this browser that listen to the same name, or null where the browser has no such thing. */
export function openPeers(name) {
  if (typeof BroadcastChannel !== "function") return null;
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

/** Tells the other tabs what happens here, and this one what happens there. */
export function startTabSync() {
  const peers = openPeers(CHANNEL);
  if (!peers) return;
  // A count that came from another tab isn't sent back.
  const known = new Map();
  on("signout", () => peers.postMessage({ type: "signout" }));
  on("theme", (theme) => peers.postMessage({ type: "theme", theme }));
  on("unread", (source, count) => {
    if (known.get(source) === count) return;
    known.set(source, count);
    peers.postMessage({ type: "unread", source, count });
  });
  peers.onmessage = ({ data }) => {
    if (data?.type === "signout") emit("remote-signout");
    if (data?.type === "theme" && THEMES.includes(data.theme)) emit("remote-theme", data.theme);
    if (data?.type === "unread" && SOURCES.includes(data.source) && isCount(data.count)) {
      known.set(data.source, data.count);
      emit("remote-unread", data.source, data.count);
    }
  };
}

export const countsInTab = () => device.get(COUNT_PREF) === "on";
export const setCountsInTab = (wanted) => device.set(COUNT_PREF, wanted ? "on" : "off");

const capped = (count, cap) => (count > cap ? `${cap}+` : String(count));

/** "(3) title" when there's something unread, else the plain title. */
export function titleWithCount(title, count) {
  const plain = title.replace(/^\(\d+\+?\) /, "");
  return count > 0 ? `(${capped(count, TITLE_CAP)}) ${plain}` : plain;
}

export function paintTitle(count, title = document.title) {
  document.title = titleWithCount(title, countsInTab() ? count : 0);
}

const SIZE = 32;
const RADIUS = 10;

function badgedIcon(image, label) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  if (image.naturalWidth) pen.drawImage(image, 0, 0, SIZE, SIZE);
  const middle = SIZE - RADIUS;
  pen.fillStyle = "#c65343";
  pen.beginPath();
  pen.arc(middle, middle, RADIUS, 0, 2 * Math.PI);
  pen.fill();
  pen.fillStyle = "#ffffff";
  pen.font = `bold ${label.length > 1 ? 11 : 14}px sans-serif`;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText(label, middle, middle + 1);
  return canvas.toDataURL("image/png");
}

/** While the tab is in the background, its icon shows what's unread. */
export function startIconBadge() {
  const counts = new Map();
  const icons = [...document.querySelectorAll('link[rel="icon"]')].map((link) => ({ link, plain: link.getAttribute("href") }));
  let image = null;
  const total = () => [...counts.values()].reduce((sum, count) => sum + count, 0);
  const shown = () => total() > 0 && document.hidden && countsInTab();
  const paint = async () => {
    if (shown()) {
      image ??= Object.assign(new Image(), { src: "/icons/icon.svg" });
      // Without the picture it's still a dot with a number.
      await image.decode().catch(() => {});
    }
    // Asked again: the reader may be back by now.
    const badged = shown() ? badgedIcon(image, capped(total(), ICON_CAP)) : null;
    for (const { link, plain } of icons) link.setAttribute("href", badged ?? plain);
  };
  const count = (source, unread) => {
    counts.set(source, unread);
    paint();
  };
  on("unread", count);
  on("remote-unread", count);
  document.addEventListener("visibilitychange", paint);
}
