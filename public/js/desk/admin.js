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

// The staff's desk: a menu of pages and, first, how much is waiting where.
import { api, apiAll } from "../core/api.js";
import { el, heading } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { handoffHref, onAdminHost } from "../core/site.js";
import { isStaff } from "../core/state.js";
import { count, muted } from "./parts.js";
import { DASHBOARD, MOVED, sectionsFor } from "./sections.js";

const QUEUES = Object.freeze({
  reports: [["reports", "reports"], ["profile-reports", "profileReports"]],
  appeals: [["appeals", "appeals"]],
  media: [["attachments", "attachments"], ["avatars", "avatars"], ["gifs", "gifs"], ["emoji", "emoji"]],
  flashing: [["flash-checks", "pictures"]],
  css: [["css", "cssSubmissions"]],
  hidden: [["hidden", "hidden"]],
});

const hrefOf = ({ slug }) => (slug === DASHBOARD.slug ? "/admin" : `/admin/${slug}`);

function guestDoor(main) {
  main.append(heading({ icon: "lock", text: t("admin.staffOnlyTitle") }), muted(t("admin.staffOnly")));
  // Signing in happens on the forum's own address; it sends staff back here.
  if (onAdminHost()) main.append(el("a", { class: "button button-primary", icon: "log-in", href: handoffHref(), text: t("common.signIn") }));
}

// The server keeps staff tools shut until then, for a brand-new owner too.
const twoStepDoor = (main) => main.append(heading({ icon: "lock", text: t("admin.staffOnlyTitle") }),
  el("a", { class: "button button-primary desk-two-step", icon: "shield-check", href: "/?settings=twofactor", text: t("ownership.setUpTwoStep") }));

const deskMenu = (user, open, pages) => el("nav", { class: "desk-nav", "aria-label": t("admin.navLabel") },
  el("p", { class: "desk-signin", text: t("admin.signedInAs", { username: user.username }) }),
  el("ul", { class: "desk-nav-list" }, pages.map((page) => el("li", {}, el("a", {
    class: page === open ? "desk-nav-link desk-nav-active" : "desk-nav-link", href: hrefOf(page), "aria-current": page === open ? "page" : null, icon: page.icon, text: t(page.label),
  })))));

const waitingIn = (rows) => rows.filter(({ status }) => status === undefined || status === "pending").length;

const tile = (page, waiting) => el("a", { class: waiting > 0 ? "desk-tile desk-tile-waiting" : "desk-tile", href: hrefOf(page) },
  el("span", { class: "desk-tile-count", text: count(waiting) }), el("span", { class: "desk-tile-label", icon: page.icon, text: t(page.label) }));

async function overview(pages, signal) {
  const asked = Object.entries(QUEUES).flatMap(([slug, queues]) => queues.map(([path, field]) => ({ slug, path, field })));
  const answers = await apiAll(asked.map(({ path }) => [`/api/admin/${path}`, { signal }]));
  const waiting = {};
  for (const [index, { slug, field }] of asked.entries()) {
    const { value, reason } = answers[index];
    if (reason) throw reason;
    const rows = value[field];
    waiting[slug] = (waiting[slug] ?? 0) + (slug === "appeals" ? waitingIn(rows) : rows.length);
  }
  return [el("p", { class: "page-lede", text: t("admin.overviewLede") }),
    el("div", {}, el("div", { class: "desk-tiles" }, pages.filter(({ slug }) => slug in waiting).map((page) => tile(page, waiting[page.slug]))))];
}

async function sectionBody(page, view, user, signal) {
  const { [page.part]: section } = await page.from();
  const data = await section.load((path) => api(path, { signal }), view, user);
  return [page.lede && el("p", { class: "page-lede", text: t(page.lede) }), section.build(data, user)];
}

export const PAGES = {
  admin: async ({ main, route, user, signal, navigate }) => {
    if (Object.hasOwn(MOVED, route.section)) return navigate(MOVED[route.section], { replace: true });
    if (!isStaff(user)) return guestDoor(main);
    if (!user.totpEnabled) return twoStepDoor(main);
    const pages = sectionsFor(user);
    // One that isn't there, or isn't for them, opens the overview.
    const open = pages.find(({ slug }) => slug === route.section) ?? DASHBOARD;
    const content = el("div", { class: "desk-content" });
    main.append(el("div", { class: "desk-shell" }, deskMenu(user, open, pages), content));
    const parts = open === DASHBOARD ? await overview(pages, signal) : await sectionBody(open, route.view, user, signal);
    if (signal.aborted) return undefined;
    content.append(heading({ icon: open.icon, text: t(open.label) }), ...parts.flat().filter(Boolean));
    return undefined;
  },
};
