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

// Emoji you made for everybody. An admin looks at each one first.
import { api } from "../core/api.js";
import { el, panel } from "../core/dom.js";
import { loadCustomEmoji, readEmoji } from "../core/emoji.js";
import { flashWarning, warnAboutFlashes } from "../core/flash-notes.js";
import { t } from "../core/i18n.js";

const EMOJI = "/api/emoji";
const SIZE = 32;

/** [{ id, status, name, url, flash }] without anything that isn't an emoji. */
export const readMine = (rows) => (Array.isArray(rows) ? rows : []).flatMap((row) => {
  const [emoji] = readEmoji([row]);
  const known = emoji && Number.isInteger(row.id) && row.id > 0 && ["pending", "approved"].includes(row.status);
  return known ? [{ ...emoji, id: row.id, status: row.status, flash: row.flash ?? null }] : [];
});

/** ":Cat:" and "cat" are both "cat". */
export const emojiName = (typed) => typed.trim().toLowerCase().replace(/^:|:$/g, "");

export function emojiPanel() {
  const status = el("p", { class: "muted community-emoji-status", role: "status" });
  const list = el("ul", { class: "community-emoji-mine" });
  const failed = (error) => { status.textContent = error.message || t("sidebarLinks.failed"); };
  const refresh = () => api(`${EMOJI}/mine`).then((answer) => list.replaceChildren(...readMine(answer?.emoji).map(row)), failed);

  async function withdraw(button, id) {
    button.disabled = true;
    try {
      await api(`${EMOJI}/${id}`, { method: "DELETE" });
      await refresh();
    } catch (error) {
      failed(error);
      button.disabled = false;
    }
  }
  function row({ id, name, url, status: state, flash }) {
    const take = state === "pending" && el("button", { type: "button", class: "button button-quiet", icon: "x", text: t("communityEmoji.withdraw") });
    if (take) take.addEventListener("click", () => withdraw(take, id));
    return el("li", { class: "community-emoji-item" },
      el("img", { class: "community-emoji-preview", src: url, alt: `:${name}:`, width: SIZE, height: SIZE }), " ",
      el("code", { text: `:${name}:` }), " ", el("span", { class: "muted", text: t(`communityEmoji.${state}`) }), take && " ", take, flashWarning(flash));
  }

  const name = el("input", { type: "text", class: "community-emoji-name", name: "name", required: true, maxlength: 32, pattern: "[a-z0-9_]{2,32}", autocomplete: "off", spellcheck: "false" });
  const picture = el("input", { type: "file", class: "community-emoji-file", name: "image", required: true, accept: "image/png,image/webp,image/gif" });
  const send = el("button", { type: "submit", class: "button button-primary", icon: "cloud-upload", text: t("communityEmoji.upload") });
  const form = el("form", { class: "community-emoji-form" },
    el("label", { class: "form-field" }, `${t("communityEmoji.name")} `, name), el("p", { class: "muted", text: t("communityEmoji.rules") }),
    el("label", { class: "form-field" }, `${t("communityEmoji.picture")} `, picture), send);
  picture.addEventListener("change", () => warnAboutFlashes(picture.files).catch(() => {}));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = new FormData();
    body.append("name", emojiName(name.value));
    body.append("image", picture.files[0]);
    send.disabled = true;
    try {
      const approved = (await api(EMOJI, { method: "POST", body }))?.status === "approved";
      status.textContent = t(approved ? "communityEmoji.addedNow" : "communityEmoji.sentForReview");
      form.reset();
      if (approved) loadCustomEmoji({ force: true });
      await refresh();
    } catch (error) {
      failed(error);
    }
    send.disabled = false;
  });

  refresh();
  const node = panel({ icon: "smile", text: t("communityEmoji.title") }, t("communityEmoji.intro"), form, status, el("h3", { icon: "smile", text: t("communityEmoji.mine") }), list);
  node.classList.add("community-emoji-panel");
  return node;
}
