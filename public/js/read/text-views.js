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

// How the text pages look: the rules, the legal pages, about, published posts,
// and how to connect an AI app. Every page is a list of elements made from the
// API's answer. Shared with the server, which paints them before the app is up
// (api/first-screen.js): nothing here may ask for something or wait. draw makes
// elements of a written text; the app's way can do more than the server's.
import { copyButton } from "../core/copy-button.js";
import { el, heading } from "../core/dom.js";
import { currentLocale, currentZone, t } from "../core/i18n.js";
import { profileHref } from "../core/people.js";

const note = (text) => el("p", { class: "muted", text });

export const RULES_PATH = "/api/rules";
export const rulesPage = ({ rules, updatedAt }, draw) => [heading({ icon: "scroll", text: t("pages.rulesTitle") }, 2),
  ...(rules ? draw(rules) : [el("p", { class: "empty-state", text: t("pages.rulesEmpty") })]),
  ...(rules && updatedAt ? [note(t("pages.rulesUpdated", { date: new Date(updatedAt).toLocaleString(currentLocale(), { timeZone: currentZone() }) }))] : [])];

/** The legal pages and their titles. */
export const LEGAL_PAGES = Object.freeze({
  terms: "pages.termsTitle", privacy: "pages.privacyTitle", copyright: "pages.copyrightTitle", "take-it-down": "takeItDown.title",
});
export const legalPath = (id) => `/api/legal/${id}`;
/** One of the legal texts, as the server wrote it. The body is in English; the note above it isn't. */
export function legalPage(id, { body, updated }, draw) {
  const day = new Date(`${updated}T00:00:00Z`);
  return [heading(t(LEGAL_PAGES[id]), 2), el("p", { class: "notice legal-draft", text: t("pages.legalDraft") }),
    ...(Number.isNaN(day.getTime()) ? [] : [note(t("pages.rulesUpdated", { date: day.toLocaleDateString(currentLocale(), { timeZone: "UTC", dateStyle: "long" }) }))]),
    ...draw(body ?? "")];
}

const STAFF_ROLES = { owner: "profile.roleOwner", admin: "profile.roleAdmin" };
const staffRow = ({ username, role }) => el("li", { class: "about-staff-row" },
  el("a", { class: "about-staff-name", href: profileHref(username), text: username }),
  STAFF_ROLES[role] && el("span", { class: "about-staff-role muted", text: t(STAFF_ROLES[role]) }));

export const ABOUT_PATH = "/api/about";
export function aboutPage({ name, description, staff, stats }) {
  return [el("section", { class: "about-page" },
    heading({ icon: "info", text: t("about.title", { name }) }, 2),
    description?.trim() && el("p", { class: "about-description", text: description.trim() }),
    heading({ icon: "users", text: t("about.staffTitle") }, 3),
    staff.length ? el("ul", { class: "about-staff" }, staff.map(staffRow)) : el("p", { class: "empty-state", text: t("about.staffNone") }),
    heading({ icon: "chart-column", text: t("about.statsTitle") }, 3),
    el("ul", { class: "about-stats" },
      el("li", { text: t("about.statPosts", { total: stats.topics, week: stats.topicsWeek }) }),
      el("li", { text: t("about.statReplies", { total: stats.replies, week: stats.repliesWeek }) }),
      el("li", { text: t("about.statMembers", { total: stats.members }) })))];
}

export const publishedPath = ({ slug }) => `/api/published-pages/${encodeURIComponent(slug)}`;
/** A post staff gave an address of its own. */
export const publishedPage = ({ page }, draw) => [el("article", { class: "published-page" },
  page.author?.username && el("p", { class: "published-page-byline", text: t("publishedPage.byline", { name: page.author.username }) }),
  el("div", { class: "published-page-body post-body" }, draw(page.body)),
  el("a", { class: "published-page-discussion", href: `/posts/${page.postId}`, text: t("publishedPage.discussion") }))];

// ---- Connecting an AI app to the forum

const SERVER_NAME = "wempos-forum";
const TOOLS = [
  ["search_posts", "mcpSetup.tool.searchPosts"], ["recent_posts", "mcpSetup.tool.recentPosts"], ["list_board", "mcpSetup.tool.listBoard"],
  ["get_post", "mcpSetup.tool.getPost"],
];
const LINKS = [
  ["/.well-known/mcp/server-card.json", "mcpSetup.serverCard"], ["/.well-known/agent-card.json", "mcpSetup.agentCard"],
  ["/.well-known/agent-skills/index.json", "mcpSetup.skills"], ["/llms.txt", "mcpSetup.llms"],
];
const EXAMPLES = ["mcpSetup.example1", "mcpSetup.example2", "mcpSetup.example3"];
const TROUBLE = ["mcpSetup.trouble1", "mcpSetup.trouble2", "mcpSetup.trouble3"];

const text = (key, params) => el("p", { text: t(key, params) });
const code = (words) => el("pre", { class: "post-codeblock mcp-setup-code" }, copyButton(() => words), el("code", { text: words }));
const configCode = (value) => code(JSON.stringify(value, null, 2));

export function mcpSetupPage(origin) {
  const url = `${origin}/mcp`;
  return [el("section", { class: "panel mcp-setup-page" },
    el("h2", { class: "page-heading", icon: "plug", text: t("mcpSetup.title") }), el("p", { class: "page-lede", text: t("mcpSetup.intro") }), text("mcpSetup.whatIsMcp"),
    heading({ icon: "link", text: t("mcpSetup.addressTitle") }, 3), text("mcpSetup.addressHelp"), code(url),
    heading({ icon: "wrench", text: t("mcpSetup.setupTitle") }, 3),
    text("mcpSetup.claudeCode"), code(`claude mcp add --transport http ${SERVER_NAME} ${url}`), text("mcpSetup.claudeApp"),
    text("mcpSetup.configFile", { app: "Cursor", file: ".cursor/mcp.json" }), configCode({ mcpServers: { [SERVER_NAME]: { url } } }),
    text("mcpSetup.configFile", { app: "VS Code", file: ".vscode/mcp.json" }), configCode({ servers: { [SERVER_NAME]: { type: "http", url } } }),
    text("mcpSetup.appsDiffer"), text("mcpSetup.remove"),
    heading({ icon: "wrench", text: t("mcpSetup.toolsTitle") }, 3),
    el("ul", { class: "mcp-setup-tools" }, TOOLS.map(([name, key]) => el("li", {}, el("code", { text: name }), " ", el("span", { text: t(key) })))),
    note(t("mcpSetup.publicOnly")), note(t("mcpSetup.agentTokens")),
    heading({ icon: "chat", text: t("mcpSetup.examplesTitle") }, 3), el("ul", { class: "mcp-setup-examples" }, EXAMPLES.map((key) => el("li", { text: t(key) }))),
    heading({ icon: "shield", text: t("mcpSetup.privacyTitle") }, 3), text("mcpSetup.privacy"),
    heading({ icon: "circle-help", text: t("mcpSetup.troubleTitle") }, 3), el("ul", { class: "mcp-setup-trouble" }, TROUBLE.map((key) => el("li", { text: t(key) }))),
    heading({ icon: "terminal", text: t("mcpSetup.robotsTitle") }, 3), text("mcpSetup.robotsHelp"),
    el("ul", { class: "mcp-setup-links" }, LINKS.map(([path, key]) => el("li", {}, el("a", { href: origin + path, text: t(key) }), " ", el("code", { text: path })))))];
}
