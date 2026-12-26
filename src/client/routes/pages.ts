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

// v4.0 plan 4 Task 6: the standalone content pages — the rules page (site
// copy through the markdown subset) and the all-time leaderboard, plus the
// site-search submit and the rules save action. Bodies moved verbatim out of
// app.js.
import { api, fieldOf, setCsrfToken } from "../api.ts";
import { addHeading, mainContent, setMessage } from "../dom.ts";
import { addText } from "../forms.ts";
import { state } from "../state.ts";
import { renderBodyBlocks } from "../render.ts";
import { t, currentLocale } from "../i18n.ts";
import { createLoadMoreTag, createTagIndex, createTagPage, createTagThreadRows, tagListingPath } from "../tags.ts";
import { rememberSearch } from "../recent-searches.ts";
import { fullSearchPagePath, searchPagePath } from "../search-filters.ts";
import { siteModuleOn, siteModuleOptedIn } from "../site-modules.ts";
import { HASHTAGS_MODULE } from "../markdown.ts";
import { createPublishedPage, publishedPageApiPath, readPublishedPage } from "../published-pages.ts";
import type { AboutData } from "../about.ts";
import { renderKidConsentPage, renderKidParentPage, renderKidReviewPage, renderKidSetupPage } from "../kid-pages.ts";
import { createTakeItDownForm, createTakeItDownOwnerPanel, prefilledLocation, takeItDownBody, takeItDownReceipt } from "../safety-notices.ts";

// Each of these serves one page, so it loads with that page: a phone opening
// the rules doesn't also fetch the member directory.
const aboutModule = () => import("../about.ts");
const directoryModule = () => import("../user-directory.ts");
const filterModule = () => import("../list-filter.ts");
const illegalReportModule = () => import("../illegal-report.ts");
const leaderboardModule = () => import("../leaderboard-table.ts");
const mcpSetupModule = () => import("../mcp-setup.ts");
const topModule = () => import("../top-lists.ts");

type FieldText = (name: string) => string;
type DirectoryReply = Parameters<Awaited<ReturnType<typeof directoryModule>>["createUserDirectory"]>[1];
type LeaderboardReply = ReturnType<Awaited<ReturnType<typeof leaderboardModule>>["readLeaderboardReply"]>;

interface SlugRoute {
  slug?: unknown;
}

interface UsersRoute {
  order?: unknown;
  period?: unknown;
  page?: unknown;
  query?: unknown;
}

interface TagListing {
  tag?: { slug?: unknown; label?: unknown } | null;
  threads?: unknown;
  nextBefore?: unknown;
}

async function renderRulesRoute(context: unknown, version: number): Promise<void> {
  const data = await api<{ rules?: string | null; updatedAt?: string | number | null }>("/api/rules");
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("pages.rulesTitle"), 2);
  if (!data.rules) {
    addText(document, main, "p", t("pages.rulesEmpty"), "empty-state");
    return;
  }
  renderBodyBlocks({ body: data.rules }, document, main);
  if (data.updatedAt) {
    addText(document, main, "p", t("pages.rulesUpdated", { date: new Date(data.updatedAt).toLocaleString(currentLocale()) }), "muted");
  }
}

// Terms of service, privacy policy and copyright page: built-in markdown from api/legal.ts,
// rendered through the same safe subset as the rules page. The body is
// English-only for now; the draft note (translated) says so.
type LegalId = "terms" | "privacy" | "copyright" | "take-it-down" | "report-illegal";
const LEGAL_TITLE_KEYS: Readonly<Record<LegalId, string>> = Object.freeze({ terms: "pages.termsTitle", privacy: "pages.privacyTitle", copyright: "pages.copyrightTitle", "take-it-down": "takeItDown.title", "report-illegal": "shell.reportIllegal" });

async function renderLegalRoute(id: LegalId, version: number, path = "/api/legal/" + id): Promise<void> {
  const data = await api<{ body?: string | null; updated?: string | null }>(path);
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t(LEGAL_TITLE_KEYS[id] ?? LEGAL_TITLE_KEYS.terms), 2);
  addText(document, main, "p", t("pages.legalDraft"), "notice legal-draft");
  if (data.updated) {
    const date = new Date(data.updated + "T00:00:00Z");
    if (!Number.isNaN(date.getTime())) {
      addText(document, main, "p", t("pages.rulesUpdated", { date: date.toLocaleDateString(currentLocale(), { timeZone: "UTC", dateStyle: "long" }) }), "muted");
    }
  }
  renderBodyBlocks({ body: data.body || "" }, document, main);
}

// TAKE IT DOWN (47 USC 223a): the notice (legal document "take-it-down"),
// the request form for anyone (guests too), and the owner's panel under it.
async function renderTakeItDownRoute(version: number): Promise<void> {
  await renderLegalRoute("take-it-down", version);
  if (version !== state.renderVersion) return;
  const main = mainContent();
  main.append(createTakeItDownForm(document, prefilledLocation(location.search, location.origin)));
  if (state.currentUser?.role === "owner") main.append(createTakeItDownOwnerPanel(document));
}

// Illegal content (DSA Art. 16, UK Online Safety Act): the page's text
// (api/illegal-reports.ts), the report form for anyone, and "check a report".
async function renderIllegalReportRoute(version: number): Promise<void> {
  const [{ createIllegalReportForm, createIllegalStatusForm, createIllegalResultBox }] = await Promise.all([
    illegalReportModule(), renderLegalRoute("report-illegal", version, "/api/illegal-reports/page"),
  ]);
  if (version !== state.renderVersion) return;
  mainContent().append(
    createIllegalReportForm(document, prefilledLocation(location.search, location.origin)),
    createIllegalStatusForm(document),
    createIllegalResultBox(document),
  );
}

type FormValues = { get(name: string): unknown } | undefined;

async function submitIllegalReport(form: HTMLFormElement, values: FormValues): Promise<void> {
  if (!values) return;
  const { illegalReportBody, illegalReportReceipt } = await illegalReportModule();
  const reply = await api("/api/illegal-reports", { method: "POST", body: illegalReportBody(values) });
  const receipt = illegalReportReceipt(document, reply);
  form.replaceWith(receipt);
  receipt.focus();
}

async function showIllegalStatus(code: string): Promise<void> {
  const { illegalStatusBody, illegalStatusView } = await illegalReportModule();
  const reply = await api("/api/illegal-reports/status", { method: "POST", body: illegalStatusBody(code) });
  document.querySelector(".illegal-report-result")?.replaceChildren(illegalStatusView(document, reply, code));
}

async function submitIllegalComplaint(text: FieldText): Promise<void> {
  await api("/api/illegal-reports/complaint", { method: "POST", body: { ref: text("ref"), text: text("text") } });
  await showIllegalStatus(text("ref"));
}

// Kid accounts with a parent's ok (docs/kid-accounts.md). The token rides the
// URL fragment, so these read location.hash.
async function renderKidRoute(name: string, version: number): Promise<void> {
  if (version !== state.renderVersion) return;
  if (name === "kids-consent") return renderKidConsentPage(document, location.hash);
  if (name === "kids-parent") return renderKidParentPage(document, location.hash);
  if (name === "kids-review") return renderKidReviewPage(document);
  renderKidSetupPage(document, location.hash, (reply) => {
    const token = fieldOf(reply, "csrfToken");
    if (typeof token === "string") setCsrfToken(token);
    window.location.assign("/");
  });
}

async function submitTakeItDown(form: HTMLFormElement, values: { get(name: string): unknown } | undefined): Promise<void> {
  if (!values) return;
  const reply = await api("/api/take-it-down", { method: "POST", body: takeItDownBody(values) });
  form.replaceWith(takeItDownReceipt(document, reply));
  setMessage(t("takeItDown.sentShort"));
}

// About page (Discourse-parity D12): only reachable while the about module
// is on (router.js MODULE_ROUTES); the body is built in about.js.
async function renderAboutRoute(context: unknown, version: number): Promise<void> {
  const [data, { createAboutPage }] = await Promise.all([api<AboutData>("/api/about"), aboutModule()]);
  if (version !== state.renderVersion) return;
  mainContent().append(createAboutPage(document, data));
}

// Published page (/pub/<slug>, A27). The server checks the post is still
// public on every read; a 404 there becomes the usual not-found page.
async function renderPublishedPageRoute(route: SlugRoute, version: number): Promise<void> {
  const page = readPublishedPage(await api(publishedPageApiPath(String(route.slug))));
  if (version !== state.renderVersion) return;
  if (!page) throw new Error(t("publishedPage.failed"));
  mainContent().append(createPublishedPage(document, page, renderBodyBlocks));
}

// Member directory (/users, D4). The route carries the clean query; the
// worker already 404s the page while the module is off.
async function renderUsersRoute(route: UsersRoute, context: unknown, version: number): Promise<void> {
  const query = { order: route.order, period: route.period, page: route.page, name: route.query };
  const { createUserDirectory, directoryApiPath } = await directoryModule();
  const data = await api<DirectoryReply>(directoryApiPath(query));
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("app.pageUsers"), 2);
  main.append(createUserDirectory(document, data, currentLocale()));
}

// Filter query language (/filter, A28): the worker already 404s the page
// while the module is off.
async function renderFilterRoute(route: { query?: unknown; page?: unknown }, context: unknown, version: number): Promise<void> {
  const { cleanFilterQuery, createFilterPage, filterApiPath } = await filterModule();
  const query = { q: cleanFilterQuery(route.query), page: Number(route.page) || 0 };
  const data = await api<unknown>(filterApiPath(query));
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("app.pageFilter"), 2);
  main.append(createFilterPage(document, query, data, currentLocale()));
}

// Top lists (/top, A16): the worker already 404s the page while the module is off.
async function renderTopRoute(route: { period?: unknown; page?: unknown }, context: unknown, version: number): Promise<void> {
  const { cleanTopPeriod, createTopPage, topApiPath } = await topModule();
  const query = { period: cleanTopPeriod(route.period), page: Number(route.page) || 0 };
  const data = await api<unknown>(topApiPath(query));
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("app.pageTop"), 2);
  main.append(createTopPage(document, query, data, currentLocale()));
}

// MCP setup (/.well-known/mcp-setup): static, nothing to fetch.
async function renderMcpSetupRoute(version: number): Promise<void> {
  const { createMcpSetupPage } = await mcpSetupModule();
  if (version !== state.renderVersion) return;
  mainContent().append(createMcpSetupPage(document, location.origin));
}

async function renderLeaderboardRoute(context: unknown, version: number): Promise<void> {
  // Points and leaderboards (C10): with the module on there are month / year /
  // all-time tabs and the owner's point values; off, it is the plain board.
  const { GAMIFICATION_MODULE, createLeaderboardTable, createPeriodTabs, createPointsLine, leaderboardApiPath, readLeaderboardReply } = await leaderboardModule();
  const gamified = siteModuleOptedIn(GAMIFICATION_MODULE, document);
  const first = readLeaderboardReply(await api<unknown>(gamified ? leaderboardApiPath("all") : "/api/leaderboard"));
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("pages.leaderboardTitle"), 2);
  const paint = (into: HTMLElement, reply: LeaderboardReply): void => {
    into.replaceChildren();
    if (reply.weights) into.append(createPointsLine(document, reply.weights));
    const { rows } = reply;
    if (!rows.length) {
      addText(document, into, "p", t("pages.leaderboardEmpty"), "empty-state");
      return;
    }
    // Batch J: a sortable table (route-enhance.js) with counting scores.
    into.append(createLeaderboardTable(document, rows));
  };
  if (!gamified) {
    paint(main, first);
  } else {
    const body = document.createElement("div");
    body.className = "leaderboard-body";
    main.append(createPeriodTabs(document, "all", (period) => {
      api<unknown>(leaderboardApiPath(period)).then((data) => {
        if (version === state.renderVersion) paint(body, readLeaderboardReply(data));
      }).catch(() => {});
    }), body);
    paint(body, first);
  }
  if (!siteModuleOptedIn("user-directory", document)) return;
  const { createAllMembersLink } = await directoryModule();
  if (version === state.renderVersion) main.append(createAllMembersLink(document));
}

// Thread tags (v5.44): /tag/<slug> — the tagged threads, newest first, for
// guests too. An unknown tag is the server's 404, painted as the 404 page by
// app.js.
// With hashtags on (A20), a #tag nobody has made yet lands on the empty tag
// page, not the 404: hashtag links are blind (the parser can't know the tags).
async function renderTagRoute(route: SlugRoute, context: unknown, version: number): Promise<void> {
  const data = await api<TagListing>(tagListingPath(route.slug)).catch((error: { status?: unknown } | null | undefined): TagListing => {
    if (error?.status !== 404 || !siteModuleOptedIn(HASHTAGS_MODULE, document)) throw error;
    return { tag: { slug: route.slug, label: "#" + String(route.slug) }, threads: [] };
  });
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("tags.pageTitle", { label: String(data.tag?.label ?? "") }), 2);
  main.append(createTagPage(document, data));
}

// The tag index (/tags): every tag, from the same public list the tag picker
// reads.
async function renderTagsRoute(context: unknown, version: number): Promise<void> {
  const data = await api("/api/tags");
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("nav.tags"), 2);
  main.append(createTagIndex(document, fieldOf(data, "tags")));
}

async function loadMoreTag(button: HTMLElement): Promise<void> {
  const older = await api<TagListing>(tagListingPath(button.dataset.slug, button.dataset.before));
  const threads: Parameters<typeof createTagThreadRows>[1] = Array.isArray(older.threads) ? older.threads : [];
  if (threads.length) button.before(createTagThreadRows(document, threads));
  if (older.nextBefore) button.replaceWith(createLoadMoreTag(document, button.dataset.slug, older.nextBefore));
  else button.remove();
}

async function submitSiteSearch(text: FieldText): Promise<void> {
  const query = text("q").trim();
  // Wave 5.36: remembered in this browser only (account-scoped, never sent).
  rememberSearch(undefined, state.currentUser?.id ?? null, query);
  // The search module on: the header box opens the full-text page, which
  // links back to the classic people-and-threads search.
  state.router?.navigate(siteModuleOn("search") ? fullSearchPagePath(query) : searchPagePath(query));
}

async function openFilter(typed: string): Promise<void> {
  const { cleanFilterQuery, filterPagePath } = await filterModule();
  state.router?.navigate(filterPagePath({ q: cleanFilterQuery(typed), page: 0 }));
}

async function openDirectory(query: { order: string; period: string; page: number; name: string }): Promise<void> {
  const { directoryPagePath } = await directoryModule();
  state.router?.navigate(directoryPagePath(query));
}

export const FORM_HANDLERS = {
  "take-it-down": (form: HTMLFormElement, _text: FieldText, values?: { get(name: string): unknown }) => submitTakeItDown(form, values),
  "report-illegal": (form: HTMLFormElement, _text: FieldText, values?: { get(name: string): unknown }) => submitIllegalReport(form, values),
  "report-illegal-status": (_form: HTMLFormElement, text: FieldText) => showIllegalStatus(text("ref")),
  "report-illegal-complaint": (_form: HTMLFormElement, text: FieldText) => submitIllegalComplaint(text),
  "list-filter": (form: HTMLFormElement, text: FieldText) => openFilter(text("q")),
  "site-search": (form: HTMLFormElement, text: FieldText) => submitSiteSearch(text),
  "user-directory-search": (form: HTMLFormElement, text: FieldText) => openDirectory({
    order: text("order"), period: text("period"), page: 0, name: text("name"),
  }),
};

export const ACTIONS = {
    "save-forum-rules": async () => {
      const input = document.querySelector<HTMLTextAreaElement>("#rules-input");
      if (!input) return;
      await api("/api/rules", { method: "POST", body: input.value });
      state.router?.navigate("/rules");
      setMessage(t("pages.rulesSaved"));
    },
    "load-more-tag": (button: HTMLElement) => loadMoreTag(button),
};

export { renderRulesRoute, renderLegalRoute, renderTakeItDownRoute, renderIllegalReportRoute, renderKidRoute, renderAboutRoute, renderUsersRoute, renderFilterRoute, renderTopRoute, renderPublishedPageRoute, renderMcpSetupRoute, renderLeaderboardRoute, renderTagsRoute, renderTagRoute };
