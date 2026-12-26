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
import { api, fieldOf, setCsrfToken } from "../api.js";
import { addHeading, mainContent, setMessage } from "../dom.js";
import { addText } from "../forms.js";
import { state } from "../state.js";
import { renderBodyBlocks } from "../render.js";
import { t, currentLocale } from "../i18n.js";
import { GAMIFICATION_MODULE, createLeaderboardTable, createPeriodTabs, createPointsLine, leaderboardApiPath, readLeaderboardReply } from "../leaderboard-table.js";
import { createLoadMoreTag, createTagIndex, createTagPage, createTagThreadRows, tagListingPath } from "../tags.js";
import { rememberSearch } from "../recent-searches.js";
import { fullSearchPagePath, searchPagePath } from "../search-filters.js";
import { siteModuleOn, siteModuleOptedIn } from "../site-modules.js";
import { HASHTAGS_MODULE } from "../markdown.js";
import { createAboutPage } from "../about.js";
import { createMcpSetupPage } from "../mcp-setup.js";
import { USER_DIRECTORY_MODULE, createAllMembersLink, createUserDirectory, directoryApiPath, directoryPagePath } from "../user-directory.js";
import { cleanFilterQuery, createFilterPage, filterApiPath, filterPagePath } from "../list-filter.js";
import { cleanTopPeriod, createTopPage, topApiPath } from "../top-lists.js";
import { createPublishedPage, publishedPageApiPath, readPublishedPage } from "../published-pages.js";
                                             
import { renderKidConsentPage, renderKidParentPage, renderKidReviewPage, renderKidSetupPage } from "../kid-pages.js";
import { createTakeItDownForm, prefilledLocation, takeItDownBody, takeItDownReceipt } from "../safety-notices.js";
import {
  createIllegalReportForm, createIllegalResultBox, createIllegalStatusForm, illegalReportBody, illegalReportReceipt, illegalStatusBody, illegalStatusView,
} from "../illegal-report.js";

                                          
                                                                

                     
                 
 

                      
                  
                   
                 
                  
 

                      
                                                   
                    
                       
 

async function renderRulesRoute(context         , version        )                {
  const data = await api                                                               ("/api/rules");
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
                                                                                     
const LEGAL_TITLE_KEYS                                    = Object.freeze({ terms: "pages.termsTitle", privacy: "pages.privacyTitle", copyright: "pages.copyrightTitle", "take-it-down": "takeItDown.title", "report-illegal": "shell.reportIllegal" });

async function renderLegalRoute(id         , version        , path = "/api/legal/" + id)                {
  const data = await api                                                   (path);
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
// the request form for anyone (guests too), and under it the removal desk for
// the owner and second responders (admins; the server says which ones).
async function renderTakeItDownRoute(version        )                {
  await renderLegalRoute("take-it-down", version);
  if (version !== state.renderVersion) return;
  const main = mainContent();
  main.append(createTakeItDownForm(document, prefilledLocation(location.search, location.origin)));
  const role = state.currentUser?.role;
  if (role !== "owner" && role !== "admin") return;
  const { openRemovalDesk } = await import("../removal-desk.js");
  const desk = await openRemovalDesk(document, role);
  if (desk && version === state.renderVersion) main.append(desk);
}

// Illegal content (DSA Art. 16, UK Online Safety Act): the page's text
// (api/illegal-reports.ts), the report form for anyone, and "check a report".
async function renderIllegalReportRoute(version        )                {
  await renderLegalRoute("report-illegal", version, "/api/illegal-reports/page");
  if (version !== state.renderVersion) return;
  mainContent().append(
    createIllegalReportForm(document, prefilledLocation(location.search, location.origin)),
    createIllegalStatusForm(document),
    createIllegalResultBox(document),
  );
}

                                                             

async function submitIllegalReport(form                 , values            )                {
  if (!values) return;
  const reply = await api("/api/illegal-reports", { method: "POST", body: illegalReportBody(values) });
  const receipt = illegalReportReceipt(document, reply);
  form.replaceWith(receipt);
  receipt.focus();
}

async function showIllegalStatus(code        )                {
  const reply = await api("/api/illegal-reports/status", { method: "POST", body: illegalStatusBody(code) });
  document.querySelector(".illegal-report-result")?.replaceChildren(illegalStatusView(document, reply, code));
}

async function submitIllegalComplaint(text           )                {
  await api("/api/illegal-reports/complaint", { method: "POST", body: { ref: text("ref"), text: text("text") } });
  await showIllegalStatus(text("ref"));
}

// Kid accounts with a parent's ok (docs/kid-accounts.md). The token rides the
// URL fragment, so these read location.hash.
async function renderKidRoute(name        , version        )                {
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

async function submitTakeItDown(form                 , values                                            )                {
  if (!values) return;
  const reply = await api("/api/take-it-down", { method: "POST", body: takeItDownBody(values) });
  form.replaceWith(takeItDownReceipt(document, reply));
  setMessage(t("takeItDown.sentShort"));
}

// About page (Discourse-parity D12): only reachable while the about module
// is on (router.js MODULE_ROUTES); the body is built in about.js.
async function renderAboutRoute(context         , version        )                {
  const data = await api           ("/api/about");
  if (version !== state.renderVersion) return;
  mainContent().append(createAboutPage(document, data));
}

// Published page (/pub/<slug>, A27). The server checks the post is still
// public on every read; a 404 there becomes the usual not-found page.
async function renderPublishedPageRoute(route           , version        )                {
  const page = readPublishedPage(await api(publishedPageApiPath(String(route.slug))));
  if (version !== state.renderVersion) return;
  if (!page) throw new Error(t("publishedPage.failed"));
  mainContent().append(createPublishedPage(document, page, renderBodyBlocks));
}

// Member directory (/users, D4). The route carries the clean query; the
// worker already 404s the page while the module is off.
async function renderUsersRoute(route            , context         , version        )                {
  const query = { order: route.order, period: route.period, page: route.page, name: route.query };
  const data = await api                (directoryApiPath(query));
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("app.pageUsers"), 2);
  main.append(createUserDirectory(document, data, currentLocale()));
}

// Filter query language (/filter, A28): the worker already 404s the page
// while the module is off.
async function renderFilterRoute(route                                     , context         , version        )                {
  const query = { q: cleanFilterQuery(route.query), page: Number(route.page) || 0 };
  const data = await api         (filterApiPath(query));
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("app.pageFilter"), 2);
  main.append(createFilterPage(document, query, data, currentLocale()));
}

// Top lists (/top, A16): the worker already 404s the page while the module is off.
async function renderTopRoute(route                                      , context         , version        )                {
  const query = { period: cleanTopPeriod(route.period), page: Number(route.page) || 0 };
  const data = await api         (topApiPath(query));
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("app.pageTop"), 2);
  main.append(createTopPage(document, query, data, currentLocale()));
}

// MCP setup (/.well-known/mcp-setup): static, nothing to fetch.
function renderMcpSetupRoute()       {
  mainContent().append(createMcpSetupPage(document, location.origin));
}

async function renderLeaderboardRoute(context         , version        )                {
  // Points and leaderboards (C10): with the module on there are month / year /
  // all-time tabs and the owner's point values; off, it is the plain board.
  const gamified = siteModuleOptedIn(GAMIFICATION_MODULE, document);
  const first = readLeaderboardReply(await api         (gamified ? leaderboardApiPath("all") : "/api/leaderboard"));
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("pages.leaderboardTitle"), 2);
  const paint = (into             , reply                                         )       => {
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
      api         (leaderboardApiPath(period)).then((data) => {
        if (version === state.renderVersion) paint(body, readLeaderboardReply(data));
      }).catch(() => {});
    }), body);
    paint(body, first);
  }
  if (siteModuleOptedIn(USER_DIRECTORY_MODULE, document)) main.append(createAllMembersLink(document));
}

// Thread tags (v5.44): /tag/<slug> — the tagged threads, newest first, for
// guests too. An unknown tag is the server's 404, painted as the 404 page by
// app.js.
// With hashtags on (A20), a #tag nobody has made yet lands on the empty tag
// page, not the 404: hashtag links are blind (the parser can't know the tags).
async function renderTagRoute(route           , context         , version        )                {
  const data = await api            (tagListingPath(route.slug)).catch((error                                         )             => {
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
async function renderTagsRoute(context         , version        )                {
  const data = await api("/api/tags");
  if (version !== state.renderVersion) return;
  const main = mainContent();
  addHeading(main, t("nav.tags"), 2);
  main.append(createTagIndex(document, fieldOf(data, "tags")));
}

async function loadMoreTag(button             )                {
  const older = await api            (tagListingPath(button.dataset.slug, button.dataset.before));
  const threads                                            = Array.isArray(older.threads) ? older.threads : [];
  if (threads.length) button.before(createTagThreadRows(document, threads));
  if (older.nextBefore) button.replaceWith(createLoadMoreTag(document, button.dataset.slug, older.nextBefore));
  else button.remove();
}

async function submitSiteSearch(text           )                {
  const query = text("q").trim();
  // Wave 5.36: remembered in this browser only (account-scoped, never sent).
  rememberSearch(undefined, state.currentUser?.id ?? null, query);
  // The search module on: the header box opens the full-text page, which
  // links back to the classic people-and-threads search.
  state.router?.navigate(siteModuleOn("search") ? fullSearchPagePath(query) : searchPagePath(query));
}
export const FORM_HANDLERS = {
  "take-it-down": (form                 , _text           , values                                 ) => submitTakeItDown(form, values),
  "report-illegal": (form                 , _text           , values                                 ) => submitIllegalReport(form, values),
  "report-illegal-status": (_form                 , text           ) => showIllegalStatus(text("ref")),
  "report-illegal-complaint": (_form                 , text           ) => submitIllegalComplaint(text),
  "list-filter": (form                 , text           ) => state.router?.navigate(filterPagePath({ q: cleanFilterQuery(text("q")), page: 0 })),
  "site-search": (form                 , text           ) => submitSiteSearch(text),
  "user-directory-search": (form                 , text           ) => state.router?.navigate(directoryPagePath({
    order: text("order"), period: text("period"), page: 0, name: text("name"),
  })),
};

export const ACTIONS = {
    "save-forum-rules": async () => {
      const input = document.querySelector                     ("#rules-input");
      if (!input) return;
      await api("/api/rules", { method: "POST", body: input.value });
      state.router?.navigate("/rules");
      setMessage(t("pages.rulesSaved"));
    },
    "load-more-tag": (button             ) => loadMoreTag(button),
};

export { renderRulesRoute, renderLegalRoute, renderTakeItDownRoute, renderIllegalReportRoute, renderKidRoute, renderAboutRoute, renderUsersRoute, renderFilterRoute, renderTopRoute, renderPublishedPageRoute, renderMcpSetupRoute, renderLeaderboardRoute, renderTagsRoute, renderTagRoute };
