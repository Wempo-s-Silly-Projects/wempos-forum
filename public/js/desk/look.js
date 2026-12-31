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

// The forum's name and rules, its word filter, tags and menu links, and which
// posts moved between boards.
import { api } from "../core/api.js";
import { boardLabel } from "../core/boards.js";
import { el, setMessage } from "../core/dom.js";
import { form, inputField, textareaField } from "../core/forms.js";
import { currentLocale, t, tn } from "../core/i18n.js";
import { forgetMenuLinks, readMenuLinks, safeMenuHref } from "../core/menu-links.js";
import { navigate } from "../core/router.js";
import { otherHostUrl } from "../core/site.js";
import { BOARDS } from "../shared/boards.js";
import { actionButton, button, count, dateTime, empty, list, listEditor, muted, refreshed } from "./parts.js";

const FOOLS = "/api/admin/saturday-fools";
const LONGEST_RULES = 1_000_000;
const LONGEST_FILTER = 262_144;
const [TAG_LENGTH, LINK_NAME_LENGTH, LINK_LENGTH] = [24, 40, 300];

// An empty box means "the usual words", so those show as the placeholder.
const brandingForm = ({ saved, defaults, limits }) => form("branding-save", ["name", "tagline", "footer"].map((name) => inputField({
  id: `branding-${name}`, name, label: t(`desk.branding.${name}Label`), maxlength: limits?.[name], value: saved?.[name] ?? "",
  placeholder: defaults?.[name], description: name === "tagline" ? t("desk.branding.taglineHelp") : null,
})), t("desk.branding.saveButton"));

const foolsSwitch = (forcedOff) => el("section", { class: "panel fools-owner-switch" }, el("h2", { icon: "party-popper", text: t("desk.fools.title") }),
  form("saturday-fools-save", [
    el("label", { for: "fools-forced-off" }, el("input", { type: "checkbox", id: "fools-forced-off", name: "forcedOff", checked: forcedOff }), ` ${t("desk.fools.offLabel")}`),
  ], t("desk.fools.save")));

export const branding = {
  load: async (ask, view, viewer) => {
    const [brand, fools] = await Promise.all([ask("/api/branding"), viewer.role === "owner" && ask(FOOLS)]);
    return { brand, fools };
  },
  build: ({ brand, fools }) => [brandingForm(brand), fools && foolsSwitch(fools.forcedOff === true)],
};

export const rules = {
  load: (ask) => ask("/api/rules"),
  build: (answer) => el("div", { class: "rules-editor" },
    el("p", { class: "accent-picker-label", id: "rules-label", text: t("admin.rulesLabel") }),
    el("textarea", { class: "css-editor-input", id: "rules-input", rows: 10, maxlength: LONGEST_RULES, "aria-labelledby": "rules-label", value: answer.rules ?? "" }),
    actionButton("save-forum-rules", t("admin.saveRules"), { icon: "save" })),
};

const FILTER_SOURCES = Object.freeze({ database: "desk.filter.sourceDatabase", secret: "desk.filter.sourceSecret" });

export const filter = {
  load: (ask) => ask("/api/admin/filter"),
  build: ({ source, totalEntries, updatedAt, words }) => el("div", { class: "filter-editor" },
    muted(t(FILTER_SOURCES[source] ?? "desk.filter.sourceNone")),
    muted(tn("desk.filter.stats", totalEntries) + (updatedAt ? t("desk.filter.lastSaved", { when: dateTime(updatedAt) }) : "")),
    // This box is the whole list: saving it empty switches the filter off.
    form("filter-save", [textareaField({
      id: "filter-list", name: "words", label: t("desk.filter.listLabel"), rows: 14, maxlength: LONGEST_FILTER, counter: true,
      value: words, description: t("desk.filter.listHelp"),
    })], t("desk.filter.saveButton")),
    form("filter-bulk-add", [textareaField({
      id: "filter-bulk", name: "entries", label: t("desk.filter.bulkLabel"), rows: 6, maxlength: LONGEST_FILTER, counter: true,
      description: t("desk.filter.bulkHelp"),
    })], t("desk.filter.bulkButton"))),
};

const tagField = (name, label, attributes = {}) => [
  el("label", { class: "tag-manager-field-label", for: `tag-manager-${name}`, text: t(label) }),
  el("input", { class: "tag-manager-input", id: `tag-manager-${name}`, name, maxlength: TAG_LENGTH, required: true, ...attributes }),
];

export const tags = {
  load: (ask) => ask("/api/tags"),
  build: ({ tags: all }) => el("div", { class: "tag-manager" },
    el("form", { class: "tag-manager-form quick-form", data: { form: "tag-create" } },
      tagField("slug", "tags.slugLabel", { pattern: "[a-z0-9\\-]{2,24}" }), tagField("label", "tags.labelField"),
      el("button", { type: "submit", class: "button button-primary", icon: "plus", text: t("tags.create") })),
    list(all).length ? el("ul", { class: "tag-manager-list" }, all.map(({ id, slug, label }) => el("li", { class: "tag-manager-item" },
      el("a", { class: "tag-manager-label", href: `/tag/${slug}`, text: label }),
      actionButton("tag-delete", t("common.delete"), { icon: "trash", tagId: id }, "button button-quiet")))) : empty("tags.none")),
};

const LINKS = "/api/sidebar-links";
const MOST_LINKS = 20;

export const sidebarLinks = {
  load: (ask) => ask(LINKS),
  build: (first) => {
    const field = (key, maxlength, placeholder) => el("input", { type: "text", maxlength, required: true, "aria-label": t(key), placeholder });
    const label = field("sidebarLinks.label", LINK_NAME_LENGTH, t("sidebarLinks.label"));
    const href = field("sidebarLinks.href", LINK_LENGTH, "/c/general");
    const total = el("p", { class: "muted menu-links-count" });
    const editor = listEditor({
      asForm: true, listFirst: true,
      name: { panel: "menu-links-manager", form: "menu-links-form", status: "menu-links-status", list: "menu-links-list" },
      intro: [total],
      fields: [label, href],
      addLabel: t("sidebarLinks.add"),
      add: async () => {
        const link = { label: label.value.trim(), href: href.value.trim() };
        if (!link.label || !safeMenuHref(link.href)) throw new Error(t("sidebarLinks.invalid"));
        await api(LINKS, { method: "POST", body: { scope: "community", ...link } });
        forgetMenuLinks();
        label.value = href.value = "";
        return t("sidebarLinks.saved");
      },
      load: () => api(LINKS),
      rows: ({ community, max }, { change }) => {
        const links = readMenuLinks(community);
        total.textContent = t("sidebarLinks.count", { count: links.length, max: max?.community || MOST_LINKS });
        return links.map((link) => {
          const remove = button(t("sidebarLinks.remove"), "trash", change(async () => {
            await api(`${LINKS}/${link.id}`, { method: "DELETE" });
            forgetMenuLinks();
            editor.status.textContent = t("sidebarLinks.saved");
          }), "button button-quiet");
          remove.setAttribute("aria-label", t("sidebarLinks.removeNamed", { label: link.label }));
          return el("li", { class: "menu-links-item" }, el("span", { class: "menu-links-label", text: link.label }),
            el("span", { class: "muted menu-links-href", text: link.href }), remove);
        });
      },
      none: t("sidebarLinks.none"),
      failed: "sidebarLinks.failed",
      first,
    });
    return editor.node;
  },
};

const fromSeconds = (seconds, style) => new Intl.DateTimeFormat(currentLocale(), style).format(new Date(seconds * 1000));

// Did the quiet boards get livelier since the day we started counting?
function boardCounts({ boards, since }) {
  const known = list(boards).filter(({ board }) => Object.hasOwn(BOARDS, board));
  if (!known.length || !(since > 0)) return null;
  const date = fromSeconds(since, { dateStyle: "medium" });
  const heads = [t("nav.boards"), t("quietStats.new"), t("feed.peopleTitle"), t("render.replies"), t("quietStats.before", { date })];
  return el("table", { class: "board-stats" }, el("caption", { text: t("quietStats.title", { date }) }),
    el("thead", {}, el("tr", {}, heads.map((text) => el("th", { scope: "col", text })))),
    el("tbody", {}, known.map(({ board, newPosts, authors, replies, baseline }) => el("tr", {}, el("th", { scope: "row", text: boardLabel(board) }),
      [newPosts, authors, replies, baseline].map((number) => el("td", { text: count(number) }))))));
}

export const boardMoves = {
  load: (ask) => ask("/api/admin/move-board"),
  build: (answer) => el("div", { class: "board-moves" }, boardCounts(answer),
    list(answer.moves).length ? el("ul", {}, answer.moves.map(({ postId, actor, from, to, at }) => el("li", {}, el("a", {
      href: `/posts/${postId}`,
      text: t("moveBoard.logLine", { who: actor || "?", from: boardLabel(from), to: boardLabel(to), at: fromSeconds(at, { dateStyle: "medium", timeStyle: "short" }) }),
    })))) : empty("moveBoard.logEmpty")),
};

async function addToFilter(form, text) {
  const { added, skipped } = await api("/api/admin/filter/entries", { method: "POST", body: { entries: text("entries") } });
  await refreshed(tn("admin.msg.filterAdded", added) + (skipped ? tn("admin.msg.filterSkipped", skipped) : "."));
}

export const FORMS = {
  "branding-save": async (form, text) => {
    await api("/api/admin/branding", { method: "POST", body: { name: text("name"), tagline: text("tagline"), footer: text("footer") } });
    setMessage(t("admin.msg.brandingSaved"));
  },
  "saturday-fools-save": async (form, text) => {
    await api(FOOLS, { method: "POST", body: { forcedOff: text("forcedOff") !== "" } });
    setMessage(t("admin.msg.foolsSaved"));
  },
  "filter-save": async (form, text) => {
    await api("/api/admin/filter", { method: "PUT", body: { words: text("words") } });
    await refreshed(t("admin.msg.filterSaved"));
  },
  "filter-bulk-add": addToFilter,
  "tag-create": async (form, text) => {
    await api("/api/admin/tags", { method: "POST", body: { slug: text("slug").trim(), label: text("label") } });
    await refreshed(t("tags.created"));
  },
};

export const ACTIONS = {
  "tag-delete": async ({ dataset }) => {
    await api(`/api/admin/tags/${dataset.tagId}`, { method: "DELETE" });
    await refreshed(t("tags.deleted"));
  },
  "save-forum-rules": async () => {
    await api("/api/rules", { method: "POST", body: document.querySelector("#rules-input").value });
    // From the admin panel's own host that's a whole new page load, and the
    // message below would never be seen.
    if (!otherHostUrl("rules")) await navigate("/rules");
    setMessage(t("pages.rulesSaved"));
  },
};
