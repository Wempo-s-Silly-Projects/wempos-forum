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

// "Share": the device's own share window, or a small menu with a few sites.
import { copyText } from "../core/copy-button.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { isStaff } from "../core/state.js";
import { device } from "../core/storage.js";
import { maskSpoilers, maskedExcerpt } from "../shared/markdown-core.js";
import { postLink } from "./copy-link.js";

const MASTODON_KEY = "forum-share-mastodon";
export const forgetShare = () => device.remove(MASTODON_KEY);
const TITLE_CHARS = 100;
const HOST_CHARS = 253;
const SHOWN_MS = 2000;
const HOST = /^(?=.{4,253}(?::\d{1,5})?$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?$/;

/** Somebody's Mastodon server as they typed it, tidied up; "" when it can't be one. */
export function mastodonHost(typed) {
  const host = String(typed ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!HOST.test(host) || !URL.canParse(`https://${host}`)) return "";
  // A port like 443 or 0 changes what the address means.
  const url = new URL(`https://${host}`);
  return url.host === host && url.port !== "0" ? host : "";
}

const withQuery = (address, values) => `${address}?${new URLSearchParams(values)}`;
/** [name, address] for every site there's a link for. */
export function shareTargets(url, title, host) {
  const text = title ? `${title} ${url}` : url;
  return [
    ["X", withQuery("https://x.com/intent/tweet", { text: title, url })],
    ["Bluesky", withQuery("https://bsky.app/intent/compose", { text })],
    ["Reddit", withQuery("https://www.reddit.com/submit", { url, title })],
    ...(host ? [["Mastodon", withQuery(`https://${host}/share`, { text })]] : []),
  ];
}

/** The first line of a post, with its spoilers covered. */
export const shareTitle = (body) => maskedExcerpt(maskSpoilers(body).split("\n").map((line) => line.trim()).find(Boolean) ?? "", TITLE_CHARS);

// Staff see posts others can't, so they don't get the button at all.
const canShare = (post, viewer) => post.visibility === "public" && !post.parent && !(Number(post.publicLevel) > 0) && !isStaff(viewer);

/** Without the device's own window the menu has "copy link" too. */
export const shareCopiesLink = () => typeof navigator.share !== "function";

function copyLink(url) {
  const status = el("span", { class: "share-status", role: "status" });
  const copy = async () => {
    const copied = await copyText(url);
    status.textContent = t(copied ? "render.linkCopied" : "render.copyLinkFailed");
    setTimeout(() => { status.textContent = ""; }, SHOWN_MS);
  };
  return [el("button", { type: "button", class: "button button-quiet share-copy", icon: "link", on: { click: copy }, text: t("render.copyLink") }), status];
}

function mastodonForm(onSaved) {
  const input = el("input", {
    type: "text", id: "share-mastodon-host", class: "share-mastodon-input", autocomplete: "off", inputmode: "url", maxlength: HOST_CHARS,
    value: mastodonHost(device.get(MASTODON_KEY)),
  });
  const error = el("p", { class: "share-mastodon-error", role: "status" });
  const save = (event) => {
    event.preventDefault();
    const host = mastodonHost(input.value);
    error.textContent = host ? "" : t("share.mastodonInvalid");
    if (!host) return;
    device.set(MASTODON_KEY, host);
    onSaved();
  };
  return el("form", { class: "share-mastodon", on: { submit: save } },
    el("label", { class: "share-mastodon-label", for: input.id, text: t("share.mastodonInstance") }), input,
    el("button", { type: "submit", class: "button button-secondary", icon: "save", text: t("share.mastodonSave") }), error);
}

/** The button with its menu, or null where a post isn't for sharing. */
export function shareButton(post, viewer) {
  if (!canShare(post, viewer)) return null;
  const url = postLink(post.id);
  const title = shareTitle(post.body);
  const menu = el("div", { class: "share-menu", id: `share-menu-${post.id}`, role: "group", "aria-label": t("share.menuLabel"), hidden: true });
  const fill = () => menu.replaceChildren(...copyLink(url),
    el("div", { class: "share-links" }, shareTargets(url, title, mastodonHost(device.get(MASTODON_KEY))).map(([service, href]) =>
      el("a", { class: "share-link", href, target: "_blank", rel: "noopener noreferrer", text: t("share.on", { service }) }))),
    mastodonForm(fill));
  fill();
  const button = el("button", { type: "button", class: "button button-secondary share-button", icon: "share-2", "aria-expanded": "false", "aria-controls": menu.id, text: t("share.button") });
  button.addEventListener("click", async () => {
    if (!shareCopiesLink()) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        // Closed again. Anything else: the menu still works.
        if (error.name === "AbortError") return;
      }
    }
    menu.hidden = !menu.hidden;
    button.setAttribute("aria-expanded", String(!menu.hidden));
  });
  return el("div", { class: "share-wrap" }, button, menu);
}
