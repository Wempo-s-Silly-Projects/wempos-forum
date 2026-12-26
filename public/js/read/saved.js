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

// Saved posts: the list, its folders and a search in it.
import { api } from "../core/api.js";
import { el, heading, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { navigate, rerender } from "../core/router.js";
import { PAGE_SIZE, addOlder, olderButton, postList, signInPrompt } from "./post-list.js";

const FOLDERS = "/api/me/bookmark-folders";
const NAME_CHARS = 40;
const folderPath = (id, rest = "") => `${FOLDERS}/${Number(id)}${rest}`;
const older = (path, before) => (before ? `${path}?before=${encodeURIComponent(before)}` : path);
const folderAddress = (id) => (id ? `/bookmarks?folder=${Number(id)}` : "/bookmarks");

// The last list we got, for the pickers on cards that come later.
let folders = [];

const folderChip = (label, id, active) =>
  el("a", { class: "feed-view", href: folderAddress(id), "aria-current": active ? "page" : null, text: label });
const folderButton = (name, label, data) =>
  el("button", { type: "button", class: `button button-quiet ${name}`, data, text: label });

const folderRow = (active) => el("div", { class: "saved-filters" },
  el("nav", { class: "feed-views saved-folders", "aria-label": t("folders.filterLabel") },
    folderChip(t("folders.allSaved"), null, !active),
    folders.map(({ id, name }) => folderChip(name, id, Number(id) === active)),
    folderButton("folder-create", t("folders.new"), { action: "folder-create" })));

const folderTools = ({ id, name }) => el("div", { class: "form-actions folder-manage" }, ["rename", "delete"].map((what) =>
  folderButton(`folder-${what}`, t(`folders.${what}`), { action: `folder-${what}`, folderId: id, folderName: name })));

/** "put it in a folder" on a card. */
function folderPicker(postId) {
  const select = el("select", { class: "folder-add", "aria-label": t("folders.addTo") },
    el("option", { value: "", text: t("folders.addTo") }), folders.map(({ id, name }) => el("option", { value: id, text: name })));
  select.addEventListener("change", async () => {
    const folder = folders.find(({ id }) => String(id) === select.value);
    if (!folder) return;
    try {
      await api(folderPath(folder.id, `/items/${postId}`), { method: "PUT" });
      setMessage(t("folders.added", { name: folder.name }));
    } catch (error) {
      setMessage(error.message, true);
    }
  });
  return select;
}

/** In a folder a card can be taken out, elsewhere it can be put into one. */
function addFolderControls(root, active) {
  if (!active && !folders.length) return;
  for (const card of root.querySelectorAll("article.post-card:not([data-folder-control])")) {
    const { postId } = card.dataset;
    card.dataset.folderControl = "1";
    card.append(active
      ? folderButton("folder-remove", t("folders.removeFrom"), { action: "folder-remove-item", folderId: active, postId })
      : folderPicker(postId));
  }
}

/** Finds saved posts that are already on the page, small typos included. */
function savedSearch(root) {
  const input = el("input", { id: "saved-search-input", type: "search", class: "saved-search-input", autocomplete: "off" });
  const none = el("p", { class: "saved-search-none muted", role: "status", hidden: true, text: t("feed.savedSearchNone") });
  let library = null;
  input.addEventListener("input", async () => {
    const typed = input.value;
    library ??= import("/js/vendor/minisearch.js");
    const module = await library.catch(() => null);
    if (!module || input.value !== typed) return;
    const cards = [...root.querySelectorAll(".post-list > .post-card")];
    const index = new module.default({ fields: ["text"], searchOptions: { prefix: true, fuzzy: 0.2, combineWith: "AND" } });
    index.addAll(cards.map((card, id) => ({ id, text: card.textContent })));
    const found = typed.trim() ? new Set(index.search(typed.trim()).map(({ id }) => id)) : null;
    cards.forEach((card, id) => { card.hidden = found !== null && !found.has(id); });
    none.hidden = found?.size !== 0;
  });
  return el("div", { class: "saved-search" },
    el("label", { class: "saved-search-label", for: input.id, text: t("feed.savedSearchLabel") }), input, none);
}

const olderSaved = (before, folder) => olderButton(t("feed.loadOlderSaved"), { before, folder }, "load-more-bookmarks");

async function savedPage({ folder = null, before = null, signal }) {
  const answer = await api(older(folder ? folderPath(folder, "/items") : "/api/me/bookmarks", before), { signal });
  const posts = folder ? answer.posts : answer.bookmarks;
  return { posts, folder: answer.folder, next: folder || posts.length === PAGE_SIZE ? answer.nextBefore : null };
}

async function bookmarks({ main, route, user, signal }) {
  if (!user) {
    main.append(...signInPrompt(t("feed.savedTitle"), t("feed.signInSaved")));
    return;
  }
  const { folder = null } = route;
  const [saved, list] = await Promise.all([
    savedPage({ folder, signal }),
    // Without its folders the list still works.
    api(FOLDERS, { signal }).catch(() => null),
  ]);
  signal.throwIfAborted();
  folders = list?.folders ?? [];
  main.append(heading(folder ? saved.folder.name : t("feed.savedTitle"), 2), el("p", { class: "muted", text: t("feed.savedPrivate") }), folderRow(folder));
  if (folder) main.append(folderTools(saved.folder));
  else if (saved.posts.length) main.append(savedSearch(main));
  main.append(postList(saved.posts, t(folder ? "folders.empty" : "feed.bookmarksEmpty")));
  addFolderControls(main, folder);
  if (saved.next) main.append(olderSaved(saved.next, folder));
}

async function loadMore(button) {
  const root = button.parentElement;
  const folder = Number(button.dataset.folder) || null;
  const saved = await savedPage({ folder, before: button.dataset.before });
  addOlder(button, saved.posts);
  addFolderControls(root, folder);
  button.replaceWith(...(saved.next ? [olderSaved(saved.next, folder)] : []));
}

function askName(before = "") {
  const name = (prompt(t("folders.namePrompt"), before) ?? "").trim();
  return name && [...name].length <= NAME_CHARS && !/\p{Cc}/u.test(name) ? name : null;
}

async function createFolder() {
  const name = askName();
  if (!name) return;
  const { folder } = await api(FOLDERS, { method: "POST", body: { name } });
  await navigate(folderAddress(folder?.id));
  setMessage(t("folders.created"));
}

async function renameFolder({ dataset }) {
  const name = askName(dataset.folderName);
  if (!name) return;
  await api(folderPath(dataset.folderId), { method: "PATCH", body: { name } });
  await rerender();
  setMessage(t("folders.renamed"));
}

async function deleteFolder({ dataset }) {
  if (!confirm(t("folders.deleteConfirm", { name: dataset.folderName }))) return;
  await api(folderPath(dataset.folderId), { method: "DELETE" });
  await navigate(folderAddress(null));
  setMessage(t("folders.deleted"));
}

async function takeOut({ dataset }) {
  await api(folderPath(dataset.folderId, `/items/${Number(dataset.postId)}`), { method: "DELETE" });
  await rerender();
  setMessage(t("folders.removed"));
}

export const PAGES = { bookmarks };
export const ACTIONS = {
  "load-more-bookmarks": loadMore, "folder-create": createFolder, "folder-rename": renameFolder, "folder-delete": deleteFolder, "folder-remove-item": takeOut,
};
