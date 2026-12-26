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

// Pages that are mostly text: the rules, the legal pages, about, published
// posts, and how to connect an AI app.
import { api } from "../core/api.js";
import { copyButton } from "../core/copy-button.js";
import { el, heading } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { profileHref } from "../core/people.js";
import { renderText } from "../text/index.js";

const note = (text) => el("p", { class: "muted", text });

async function rules({ main, signal }) {
  const { rules: body, updatedAt } = await api("/api/rules", { signal });
  main.append(heading(t("pages.rulesTitle"), 2));
  if (!body) {
    main.append(el("p", { class: "empty-state", text: t("pages.rulesEmpty") }));
    return;
  }
  main.append(...renderText(body));
  if (updatedAt) main.append(note(t("pages.rulesUpdated", { date: new Date(updatedAt).toLocaleString(currentLocale()) })));
}

/** One of the legal texts, as the server wrote it. The body is in English; the note above it isn't. */
export async function legalText({ main, signal }, id, title) {
  const { body, updated } = await api(`/api/legal/${id}`, { signal });
  main.append(heading(t(title), 2), el("p", { class: "notice legal-draft", text: t("pages.legalDraft") }));
  const day = new Date(`${updated}T00:00:00Z`);
  if (!Number.isNaN(day.getTime())) {
    main.append(note(t("pages.rulesUpdated", { date: day.toLocaleDateString(currentLocale(), { timeZone: "UTC", dateStyle: "long" }) })));
  }
  main.append(...renderText(body ?? ""));
}

const STAFF_ROLES = { owner: "profile.roleOwner", admin: "profile.roleAdmin" };
const staffRow = ({ username, role }) => el("li", { class: "about-staff-row" },
  el("a", { class: "about-staff-name", href: profileHref(username), text: username }),
  STAFF_ROLES[role] && el("span", { class: "about-staff-role muted", text: t(STAFF_ROLES[role]) }));

async function about({ main, signal }) {
  const { name, description, staff, stats } = await api("/api/about", { signal });
  main.append(el("section", { class: "about-page" },
    heading(t("about.title", { name }), 2),
    description?.trim() && el("p", { class: "about-description", text: description.trim() }),
    heading(t("about.staffTitle"), 3),
    staff.length ? el("ul", { class: "about-staff" }, staff.map(staffRow)) : el("p", { class: "empty-state", text: t("about.staffNone") }),
    heading(t("about.statsTitle"), 3),
    el("ul", { class: "about-stats" },
      el("li", { text: t("about.statPosts", { total: stats.topics, week: stats.topicsWeek }) }),
      el("li", { text: t("about.statReplies", { total: stats.replies, week: stats.repliesWeek }) }),
      el("li", { text: t("about.statMembers", { total: stats.members }) }))));
}

/** A post staff gave an address of its own. A 404 is the usual not-found page. */
async function publishedPage({ main, route, signal }) {
  const { page } = await api(`/api/published-pages/${encodeURIComponent(route.slug)}`, { signal });
  main.append(el("article", { class: "published-page" },
    page.author?.username && el("p", { class: "published-page-byline", text: t("publishedPage.byline", { name: page.author.username }) }),
    el("div", { class: "published-page-body post-body" }, renderText(page.body)),
    el("a", { class: "published-page-discussion", href: `/posts/${page.postId}`, text: t("publishedPage.discussion") })));
}

// ---- Connecting an AI app to the forum

const SERVER_NAME = "wempos-forum";
const TOOLS = [
  ["search_posts", "mcpSetup.tool.searchPosts"], ["recent_posts", "mcpSetup.tool.recentPosts"], ["list_board", "mcpSetup.tool.listBoard"],
  ["get_post", "mcpSetup.tool.getPost"], ["lobby_read", "mcpSetup.tool.lobbyRead"],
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

function mcpSetup({ main }) {
  const { origin } = location;
  const url = `${origin}/mcp`;
  main.append(el("section", { class: "panel mcp-setup-page" },
    el("h2", { class: "page-heading", text: t("mcpSetup.title") }), el("p", { class: "page-lede", text: t("mcpSetup.intro") }), text("mcpSetup.whatIsMcp"),
    heading(t("mcpSetup.addressTitle"), 3), text("mcpSetup.addressHelp"), code(url),
    heading(t("mcpSetup.setupTitle"), 3),
    text("mcpSetup.claudeCode"), code(`claude mcp add --transport http ${SERVER_NAME} ${url}`), text("mcpSetup.claudeApp"),
    text("mcpSetup.configFile", { app: "Cursor", file: ".cursor/mcp.json" }), configCode({ mcpServers: { [SERVER_NAME]: { url } } }),
    text("mcpSetup.configFile", { app: "VS Code", file: ".vscode/mcp.json" }), configCode({ servers: { [SERVER_NAME]: { type: "http", url } } }),
    text("mcpSetup.appsDiffer"), text("mcpSetup.remove"),
    heading(t("mcpSetup.toolsTitle"), 3),
    el("ul", { class: "mcp-setup-tools" }, TOOLS.map(([name, key]) => el("li", {}, el("code", { text: name }), " ", el("span", { text: t(key) })))),
    note(t("mcpSetup.publicOnly")), note(t("mcpSetup.agentTokens")),
    heading(t("mcpSetup.examplesTitle"), 3), el("ul", { class: "mcp-setup-examples" }, EXAMPLES.map((key) => el("li", { text: t(key) }))),
    heading(t("mcpSetup.privacyTitle"), 3), text("mcpSetup.privacy"),
    heading(t("mcpSetup.troubleTitle"), 3), el("ul", { class: "mcp-setup-trouble" }, TROUBLE.map((key) => el("li", { text: t(key) }))),
    heading(t("mcpSetup.robotsTitle"), 3), text("mcpSetup.robotsHelp"),
    el("ul", { class: "mcp-setup-links" }, LINKS.map(([path, key]) => el("li", {}, el("a", { href: origin + path, text: t(key) }), " ", el("code", { text: path }))))));
}

export const PAGES = {
  rules, about, "published-page": publishedPage, "mcp-setup": mcpSetup,
  terms: (page) => legalText(page, "terms", "pages.termsTitle"),
  privacy: (page) => legalText(page, "privacy", "pages.privacyTitle"),
  copyright: (page) => legalText(page, "copyright", "pages.copyrightTitle"),
};
