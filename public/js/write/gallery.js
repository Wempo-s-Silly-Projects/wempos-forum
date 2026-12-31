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

// The gallery: pictures members added and staff approved. You can put them on
// your post, or add one of your own.
import { api } from "../core/api.js";
import { MAX_PICTURES } from "../core/composer-files.js";
import { el, setMessage } from "../core/dom.js";
import { flashText, warnAboutFlashes } from "../core/flash-notes.js";
import { t, tn } from "../core/i18n.js";
import { state } from "../core/state.js";
import { device } from "../core/storage.js";
import { prepareImageUpload } from "../core/upload-prep.js";
import { attach, attachedTo, freeSlots, holdStill } from "./pictures.js";

const RECENT_KEY = "forum-gallery-recents";
const MOST_RECENT = 8;
const ID = /^[0-9a-f-]{36}$/;

const dialog = () => document.querySelector("#gif-picker");
const part = (id) => dialog().querySelector(`#${id}`);

// The composer it was opened from, and what the library answered.
let target = null;
let library = [];

// ---- used lately --------------------------------------------------------------

const recentKey = () => `${RECENT_KEY}:u${state.user.id}`;

function recentIds() {
  try {
    return [JSON.parse(device.get(recentKey()))].flat().filter((id) => ID.test(id)).slice(0, MOST_RECENT);
  } catch {
    return [];
  }
}

const remember = (ids) => device.set(recentKey(), JSON.stringify([...new Set([...ids, ...recentIds()])].slice(0, MOST_RECENT)));

/** { recent, rest }: yours come first, and only ones the library still has. "popular" sorts the rest by how often they're used. */
export function arrange(pictures, lately, sort) {
  const recent = lately.map((id) => pictures.find((picture) => picture.id === id)).filter(Boolean);
  const rest = pictures.filter((picture) => !recent.includes(picture));
  return { recent, rest: sort === "popular" ? rest.toSorted((a, b) => b.useCount - a.useCount) : rest };
}

// ---- the window ---------------------------------------------------------------

const picked = () => [...dialog().querySelectorAll('.gif-grid-item[aria-pressed="true"]')].map(({ dataset }) => dataset.gifId);

function toggle(event) {
  const button = event.currentTarget;
  const on = button.getAttribute("aria-pressed") === "true";
  if (!on && picked().length >= freeSlots(target)) setMessage(t("composer.slotsExceeded", { max: MAX_PICTURES }), true);
  else button.setAttribute("aria-pressed", String(!on));
}

function paint(chosen = picked()) {
  const thumb = ({ id, url, flash }) => el("button", {
    type: "button", class: "gif-grid-item", data: { gifId: id }, "aria-pressed": String(chosen.includes(id)), title: flashText(flash) ?? t("composer.useImage"), on: { click: toggle },
  }, holdStill(el("img", { src: url, loading: "lazy", alt: t("composer.libraryImage") })), flash === "held" && el("span", { class: "flash-badge", icon: "triangle-alert", text: t("flash.badge") }));
  const { recent, rest } = arrange(library, recentIds(), part("gif-sort").value);
  part("gif-recents").replaceChildren(...recent.map(thumb));
  for (const id of ["gif-recents", "gif-recents-title"]) part(id).hidden = recent.length === 0;
  part("gif-grid").replaceChildren(...rest.map(thumb));
}

async function open({ form }) {
  target = form;
  ({ gifs: library } = await api("/api/gifs"));
  // The window is part of index.html and stays, so this replaces itself.
  part("gif-sort").onchange = () => paint();
  part("gif-marketplace-file").onchange = (event) => upload(event.target).catch((error) => setMessage(error.message, true));
  paint([]);
  dialog().showModal();
}

function close() {
  dialog().close();
  target = null;
}

/** Puts them on the post, as far as they fit; answers the ones that did. */
function use(form, ids) {
  const added = ids.slice(0, freeSlots(form));
  attach(form, { gifs: [...attachedTo(form).gifs, ...added] });
  return added;
}

function confirm() {
  const [form, ids] = [target, picked()];
  close();
  if (!form?.isConnected || !ids.length) return;
  const added = use(form, ids);
  if (added.length < ids.length) setMessage(tn("composer.slotsPartial", added.length), true);
  remember(added);
}

async function upload(input) {
  const [file] = input.files;
  if (!file) return;
  try {
    warnAboutFlashes([file]).catch(() => {});
    const prepared = await prepareImageUpload(file);
    const body = new FormData();
    body.append("gif", prepared, prepared.name);
    const { id, reuse, approved } = await api("/api/gifs", { method: "POST", body });
    const ready = reuse || approved;
    if (!ready || !target?.isConnected) {
      setMessage(t(reuse ? "composer.gifAlreadyApproved" : approved ? "composer.gifAddedToLibrary" : "composer.gifSubmitted"));
    } else if (use(target, [String(id)]).length) {
      close();
      setMessage(t("composer.gifAttached"));
    } else setMessage(t("composer.gifNoSlots"), true);
  } finally {
    input.value = "";
  }
}

export const ACTIONS = {
  "open-gif-picker": open,
  "confirm-gif-picker": confirm,
  "cancel-gif-picker": close,
  "choose-gif-upload": () => part("gif-marketplace-file").click(),
};
