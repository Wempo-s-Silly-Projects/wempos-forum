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

// v4.0 plan 4 Task 8: the moderation desk — the /admin route and its fourteen
// payloads, the desk section builders that live inside app.js's renderAdmin
// (hidden posts queue, rules editor, CSS queue), and the
// desk submits (resolve, ban/unban, role changes, avatar/attachment
// moderation, member search). Bodies moved verbatim out of app.js; bare
// renderRoute calls inside moved bodies re-read the boot state
// (state.renderRoute). The queue/form section builders moved to the desk/
// modules in plan 6 (spec step 6): appeals, bans, chat-log, media,
// reports — imported below.
import { api } from "../api.ts";
import { handoffStartHref, onAdminHost } from "../admin-host.ts";
import { loadBanner } from "../banner.ts";
import { addHeading, element, mainContent, need, setMessage } from "../dom.ts";
import { addText } from "../forms.ts";
import { state } from "../state.ts";
import type { AppRoute } from "../state.ts";
import { currentLocale, t, tn } from "../i18n.ts";
import { createAppealQueue } from "../desk/appeals.ts";
import {
  createActiveBanList,
  createMemberSearch,
  renderMemberSearchResults,
} from "../desk/bans.ts";
import { createAutoModLog } from "../desk/automod.ts";
import { createMemberPeek } from "../desk/member-tools.ts";
import { createMemberNotes, memberNotesPath } from "../desk/staff-tools.ts";
import { adminTagPath, createTagManager } from "../tags.ts";
import { createFilterEditor } from "../desk/filter.ts";
import { createBrandingEditor, submitBrandingSave } from "../desk/site-look.ts";
import { createFoolsSwitch, isOwner, submitFoolsSave } from "../desk/saturday-fools.ts";
import {
  buildChatLog,
  buildMedia,
  buildReports,
  buildSiteHealth,
  deskRedirectPath,
  loadChatLog,
  loadMedia,
  loadReports,
  loadSiteHealth,
} from "../desk/merged-sections.ts";
import { createChatAccountList, createChatAccountRow, createChatMessages } from "../desk/wempo-chat.ts";
import type { ChatAccount, ChatMessage } from "../desk/wempo-chat.ts";
import { createSettingsPanel } from "../desk/settings.ts";
import { createExperimentsPanel, experimentsPath } from "../desk/experiments.ts";
import { createImportPanel, IMPORT_STATUS_PATH, type ImportStatus } from "../desk/community-import.ts";
import { createCasesPanel, createReleaseHoldsForm } from "../desk/cases.ts";
import type { CasesData, HeldEntry } from "../desk/cases.ts";
import type { MemberPeekData } from "../desk/member-tools.ts";
import type { MemberNote } from "../desk/staff-tools.ts";
import { threadLockPath } from "../thread-lock.ts";
import { askPinOptions, pinOptionsOn } from "../pin-options.ts";
import { focusPageHeading } from "../focus-utils.ts";
import { siteModuleOptedIn } from "../site-modules.ts";
import { createMemberApprovalsPanel, MEMBER_APPROVAL_MODULE, MEMBER_APPROVALS_PATH } from "../desk/member-approvals.ts";
import { createPostApprovalsPanel, POST_APPROVAL_MODULE, POST_APPROVALS_PATH } from "../desk/post-approvals.ts";
import { ASSIGN_MODULE, ASSIGNMENTS_PATH, createAssignmentsPanel } from "../desk/assignments.ts";
import { SITE_TEXTS_MODULE, SITE_TEXTS_ADMIN_PATH, createSiteTextsPanel } from "../desk/site-texts.ts";
import { USER_FIELDS_ADMIN_PATH, createUserFieldsPanel } from "../desk/user-fields.ts";
import { USER_FIELDS_MODULE } from "../user-fields.ts";
import { WATCHED_WORDS_MODULE, WATCHED_WORDS_PATH, createWatchedWordsPanel } from "../desk/watched-words.ts";
import { SIDEBAR_LINKS_MODULE, SIDEBAR_LINKS_PATH, createCommunityLinksPanel } from "../sidebar-links.ts";
import { SHARED_DRAFTS_MODULE, SHARED_DRAFTS_PATH, createSharedDraftsPanel } from "../shared-drafts.ts";
import { BULK_MODULE, MOVE_MODULE, SILENCE_MODULE, SILENCE_PATH, createBulkPanel, createMovePanel, createSilencePanel } from "../staff-tools.ts";
import { planNoticeEdit } from "../post-notices.ts";
import { MOVE_BOARD_PATH, createBoardMovesPanel } from "../move-board.ts";

// The signed-in staff member the desk renders for (session.user).
interface DeskViewer { readonly id?: unknown; readonly username: string; readonly role?: unknown }
interface DeskSection { slug: string; labelKey: string; module?: string; ownerOnly?: boolean }
// One desk page: its lede, its one payload, and what it appends.
interface DeskBuilder {
  ledeKey: string;
  load: (view?: unknown) => Promise<unknown>;
  build: (data: unknown, user: DeskViewer) => unknown;
}
// `section` is absent on plain /admin; every use below tolerates that.
interface AdminRoute extends AppRoute { section: string; view?: unknown }
interface AdminContext { session: { user: DeskViewer | null } }
interface DashboardTile { slug: string; label: string; count: number | null | undefined }
interface HiddenItem {
  id: number;
  threadId: number;
  author: { username: string };
  body: string;
  createdAt: string | number;
  banReason?: string | null;
  banExpiresAt?: string | number | null;
  autoModReason?: string | null;
  visibility?: string;
  staged?: unknown;
}
interface CssSubmission { username: string; bytes: number; css: string; userId: number | string; version?: unknown }
interface RulesData { rules?: unknown }
interface NotesReply { member: { id: unknown; username: string }; notes: MemberNote[] }
type Rows<K extends string> = Record<K, readonly unknown[]>;
type FieldText = (name: string) => string;
type FormHandler = (form: HTMLFormElement, text: FieldText, values: FormData) => Promise<unknown>;
type ButtonHandler = (button: HTMLButtonElement) => Promise<unknown>;
type First<F extends (...args: never[]) => unknown> = Parameters<F>[0];

// A builder whose build() is typed by what its load() returns.
function desk<T>(spec: {
  ledeKey: string;
  load: (view?: unknown) => Promise<T>;
  build: (data: T, user: DeskViewer) => unknown;
}): DeskBuilder {
  return { ledeKey: spec.ledeKey, load: spec.load, build: (data, user) => spec.build(data as T, user) };
}

// The desk (v4.2 redesign): /admin is a section-routed panel — a sidebar rail
// of dedicated pages (each loading exactly one desk payload) plus a dashboard
// overview that counts every queue and shows what actually needs staff eyes.
// The old single page stacked all fourteen payloads fetch-at-once; sections
// keep the same endpoint surface, just one fetch per visit. v5.92 merged
// related tabs (desk/merged-sections.js): Reports, Media, Chat & DM log, and
// Visits inside Site health; the old slugs redirect there.
const DESK_SECTIONS: readonly DeskSection[] = [
  { slug: "dashboard", labelKey: "admin.section.dashboard" },
  { slug: "reports", labelKey: "admin.section.allReports" },
  { slug: "appeals", labelKey: "admin.section.appeals" },
  // Member approval (must-approve-users, Discourse E3): only while it's on.
  { slug: "approvals", labelKey: "admin.section.approvals", module: MEMBER_APPROVAL_MODULE },
  { slug: "held-posts", labelKey: "admin.section.heldPosts", module: POST_APPROVAL_MODULE },
  // Assign (discourse-assign, Discourse C2): posts admins handed each other.
  { slug: "assigned", labelKey: "admin.section.assigned", module: ASSIGN_MODULE },
  { slug: "cases", labelKey: "admin.section.cases" },
  { slug: "media", labelKey: "admin.section.media" },
  { slug: "css", labelKey: "admin.section.css" },
  { slug: "hidden", labelKey: "admin.section.hidden" },
  { slug: "bans", labelKey: "admin.section.bans" },
  { slug: "wempo-chat", labelKey: "admin.section.wempoChat" },
  { slug: "automod", labelKey: "admin.section.automod" },
  { slug: "tags", labelKey: "admin.section.tags" },
  { slug: "rules", labelKey: "admin.section.rules" },
  { slug: "filter", labelKey: "admin.section.filter" },
  // Watched words (Discourse F6): staff, only while the module is on.
  { slug: "watched-words", labelKey: "admin.section.watchedWords", module: WATCHED_WORDS_MODULE },
  { slug: "branding", labelKey: "admin.section.branding" },
  // Community links (custom menu links, Discourse G4): staff, only while it's on.
  { slug: "sidebar-links", labelKey: "admin.section.sidebarLinks", module: SIDEBAR_LINKS_MODULE },
  // Shared drafts (Discourse A8): staff, only while the module is on.
  { slug: "shared-drafts", labelKey: "admin.section.sharedDrafts", module: SHARED_DRAFTS_MODULE },
  // Silence, bulk hide, move reply (Discourse F2/A26/A10): staff, only while each module is on.
  { slug: "silence", labelKey: "modules.label.silence", module: SILENCE_MODULE },
  { slug: "bulk-actions", labelKey: "modules.label.bulkActions", module: BULK_MODULE },
  { slug: "move-reply", labelKey: "modules.label.movePosts", module: MOVE_MODULE },
  { slug: "board-moves", labelKey: "admin.section.boardMoves" },
  // Customise text (site-texts, Discourse G2): owner only, only while it's on.
  { slug: "site-texts", labelKey: "admin.section.siteTexts", ownerOnly: true, module: SITE_TEXTS_MODULE },
  // "About me" fields (Discourse D7 user fields): owner only, only while it's on.
  { slug: "user-fields", labelKey: "admin.section.userFields", ownerOnly: true, module: USER_FIELDS_MODULE },
  { slug: "site-health", labelKey: "admin.section.siteHealth" },
  // A/B experiments (api/experiments.ts): owner only (aggregate results, switches).
  { slug: "experiments", labelKey: "admin.section.experiments", ownerOnly: true },
  // Bring your community in (api/import/routes.ts): owner only.
  { slug: "import", labelKey: "admin.section.import", ownerOnly: true },
  // Owner only (docs/site-settings.md): every module switch and typed
  // setting for this forum, Discourse-style. Replaced the Modules page.
  { slug: "settings", labelKey: "admin.section.siteSettings", ownerOnly: true },
];

// The rail and the routes an owner (stored 'admin') or an admin may open.
const sectionAllowed = (section: DeskSection, user: DeskViewer) =>
  (!section.ownerOnly || user.role === "owner") && (!section.module || siteModuleOptedIn(section.module, document));

// slug → { lede, load(view), build() }. Every build() appends the section's
// body to `main` after the shell; each loads only what it renders.
const DESK_BUILDERS: Record<string, DeskBuilder> = {
  // v5.92: post, profile and DM reports behind one type filter (?view=).
  "reports": desk({
    ledeKey: "admin.lede.allReports",
    load: (view) => loadReports(view, api),
    build: (data, user) => buildReports(data, document, user),
  }),
  // Moderation v4: open, confirm, amend and overturn cases; the mod log.
  "cases": desk({
    ledeKey: "admin.lede.cases",
    load: async () => {
      const [pending, events] = await Promise.all([
        api<{ cases: Exclude<CasesData["pending"], undefined> }>("/api/admin/cases?status=pending_review"),
        api<{ events: Exclude<CasesData["events"], undefined> }>("/api/admin/case-events"),
      ]);
      return { pending: pending.cases, events: events.events };
    },
    build: (data, user) => createCasesPanel(data, document, api, user),
  }),
  "approvals": desk({
    ledeKey: "admin.lede.approvals",
    load: () => api(MEMBER_APPROVALS_PATH),
    build: (data) => createMemberApprovalsPanel(data, document, api),
  }),
  "held-posts": desk({
    ledeKey: "admin.lede.heldPosts",
    load: () => api(POST_APPROVALS_PATH),
    build: (data) => createPostApprovalsPanel(data, document, api),
  }),
  "assigned": desk({
    ledeKey: "admin.lede.assigned",
    load: () => api(ASSIGNMENTS_PATH),
    build: (data) => createAssignmentsPanel(data, document, api),
  }),
  "watched-words": desk({
    ledeKey: "admin.lede.watchedWords",
    load: () => api(WATCHED_WORDS_PATH),
    build: (data) => createWatchedWordsPanel(data, document, api),
  }),
  "sidebar-links": desk({
    ledeKey: "admin.lede.sidebarLinks",
    load: () => api(SIDEBAR_LINKS_PATH),
    build: (data) => createCommunityLinksPanel(data, document, api),
  }),
  "shared-drafts": desk({
    ledeKey: "admin.lede.sharedDrafts",
    load: () => api(SHARED_DRAFTS_PATH),
    build: (data) => createSharedDraftsPanel(data, document, api),
  }),
  "silence": desk({
    ledeKey: "modules.desc.silence",
    load: () => api(SILENCE_PATH),
    build: (data) => createSilencePanel(data, document, api),
  }),
  "bulk-actions": desk({
    ledeKey: "modules.desc.bulkActions",
    load: () => Promise.resolve(null),
    build: () => createBulkPanel(document, api),
  }),
  "board-moves": desk({
    ledeKey: "admin.lede.boardMoves",
    load: () => api(MOVE_BOARD_PATH),
    build: (data) => createBoardMovesPanel(data, document),
  }),
  "move-reply": desk({
    ledeKey: "modules.desc.movePosts",
    load: () => Promise.resolve(null),
    build: () => createMovePanel(document, api),
  }),
  "site-texts": desk({
    ledeKey: "admin.lede.siteTexts",
    load: () => api(SITE_TEXTS_ADMIN_PATH),
    build: (data) => createSiteTextsPanel(data, document, api),
  }),
  "user-fields": desk({
    ledeKey: "admin.lede.userFields",
    load: () => api(USER_FIELDS_ADMIN_PATH),
    build: (data) => createUserFieldsPanel(data, document, api),
  }),
  "appeals": desk({
    ledeKey: "admin.lede.appeals",
    load: () => api<{ appeals: First<typeof createAppealQueue> }>("/api/admin/appeals"),
    build: (data) => createAppealQueue(data.appeals, document),
  }),
  // v5.92: images, avatars and GIFs as parts of one page.
  "media": desk({
    ledeKey: "admin.lede.media",
    load: () => loadMedia(api),
    build: (data) => buildMedia(data, document),
  }),
  "css": desk({
    ledeKey: "admin.lede.css",
    load: () => api<{ cssSubmissions: readonly CssSubmission[] }>("/api/admin/css"),
    build: (data) => createCssQueue(data.cssSubmissions, document),
  }),
  "hidden": desk({
    ledeKey: "admin.lede.hidden",
    load: () => api<{ hidden: readonly HiddenItem[] }>("/api/admin/hidden"),
    build: (data) => createHiddenPostsQueue(data.hidden, document),
  }),
  "bans": desk({
    ledeKey: "admin.lede.bans",
    load: () => api<{ bans: First<typeof createActiveBanList> }>("/api/admin/bans"),
    build: (data) => [
      createActiveBanList(data.bans, document),
      createMemberSearch(document),
    ],
  }),
  // v5.92: the lobby log and the DM log behind a Lobby / DMs switch; the DM
  // log is fetched only on its own view (?view=dms).
  // Wempo Chat (2026-12-19): reports, the lobby and accounts, moderated here.
  "wempo-chat": desk({
    ledeKey: "admin.lede.wempoChat",
    load: (view) => loadChatLog(view, api),
    build: (data) => buildChatLog(data, document),
  }),
  "automod": desk({
    ledeKey: "admin.lede.automod",
    load: () => api<{ actions: First<typeof createAutoModLog> }>("/api/admin/automod"),
    build: (data) => createAutoModLog(data.actions, document),
  }),
  // v5.44: thread tags — create and delete (the thread page applies them).
  "tags": desk({
    ledeKey: "admin.lede.tags",
    load: () => api<{ tags: unknown }>("/api/tags"),
    build: (data) => createTagManager(document, data.tags),
  }),
  "rules": desk({
    ledeKey: "admin.lede.rules",
    load: () => api<RulesData>("/api/rules"),
    // GET /api/rules answers { rules: "text" }; the editor reads .rules itself
    // (passing data.rules here left the box empty, and a save wiped the rules).
    build: (data) => createRulesEditor(data),
  }),
  "filter": desk({
    ledeKey: "admin.lede.filter",
    load: () => api<First<typeof createFilterEditor>>("/api/admin/filter"),
    build: (data) => createFilterEditor(data, document),
  }),
  "branding": desk({
    ledeKey: "admin.lede.branding",
    load: () => api<First<typeof createBrandingEditor>>("/api/branding"),
    // v5.86: plus the owner-only Saturday Fools off switch.
    build: (data, user) => [createBrandingEditor(data, document), isOwner(user) ? createFoolsSwitch(document) : null],
  }),
  // Anonymous Core Web Vitals: p75 per page type, then (v5.92) the
  // aggregate-only Visits counts as a part (both staff-only on the server too).
  "site-health": desk({
    ledeKey: "admin.lede.siteHealth",
    load: () => loadSiteHealth(api),
    build: (data) => buildSiteHealth(data, document),
  }),
  "experiments": desk({
    ledeKey: "admin.lede.experiments",
    load: () => api<First<typeof createExperimentsPanel>>(experimentsPath()),
    build: (data, user) => createExperimentsPanel(data, document, user),
  }),
  "import": desk({
    ledeKey: "admin.lede.import",
    load: () => api<ImportStatus>(IMPORT_STATUS_PATH),
    build: (data) => createImportPanel(data, document),
  }),
  "settings": desk({
    ledeKey: "admin.lede.siteSettings",
    load: () => api("/api/admin/settings"),
    build: (data) => createSettingsPanel(data as First<typeof createSettingsPanel>, document),
  }),
};

async function renderAdminRoute(route: AdminRoute, context: AdminContext, version: number): Promise<void> {
  // v5.92: an old desk tab's URL lands on its merged home (history replaced).
  const redirect = deskRedirectPath(route.section);
  if (redirect) {
    state.router?.navigate(redirect, { replace: true });
    return;
  }
  const user = context.session.user;
  const staff = Boolean(user && (user.role === "owner" || user.role === "admin"));
  if (!staff || !user) {
    const main = mainContent();
    addHeading(main, t("admin.staffOnlyTitle"), 1);
    addText(document, main, "p", t("admin.staffOnly"), "muted");
    // On the admin panel's own host, sign in through the forum (a plain
    // link: the handoff is a server redirect, never an in-app route).
    if (onAdminHost()) {
      const signIn = element("a", "button", t("common.signIn"));
      signIn.href = handoffStartHref();
      main.append(signIn);
    }
    return;
  }
  const requested = DESK_SECTIONS.find((s) => s.slug === route.section) ?? { slug: "dashboard", labelKey: "admin.section.dashboard" };
  const slug = DESK_BUILDERS[route.section] && sectionAllowed(requested, user) ? route.section : "dashboard";
  const content = renderAdminShell(user, slug);
  if (slug !== "dashboard") {
    const section = need(DESK_BUILDERS[slug] ?? null, "deskSection");
    const data = await section.load(route.view);
    if (version !== state.renderVersion) return;
    addHeading(content, t((DESK_SECTIONS.find((s) => s.slug === slug) ?? requested).labelKey), 1);
    addText(document, content, "p", t(section.ledeKey), "page-lede");
    const body = section.build(data, user);
    for (const node of Array.isArray(body) ? body : [body]) {
      if (node) content.append(node);
    }
    return;
  }
  // Dashboard: count every work queue and surface what actually needs eyes —
  // status cards first, then the queue tiles.
  const [reports, appeals, attachments, avatars, gifs, css, profileReports, hidden, dmReports, emoji, illegal] = await Promise.all([
    api("/api/admin/reports"),
    api("/api/admin/appeals"),
    api("/api/admin/attachments"),
    api("/api/admin/avatars"),
    api("/api/admin/gifs"),
    api("/api/admin/css"),
    api("/api/admin/profile-reports"),
    api("/api/admin/hidden"),
    api("/api/admin/dm-reports"),
    api("/api/admin/emoji"),
    api("/api/admin/illegal-reports"),
  ]) as [
    Rows<"reports">, { appeals: readonly { status?: unknown }[] }, Rows<"attachments">, Rows<"avatars">, Rows<"gifs">,
    Rows<"cssSubmissions">, Rows<"profileReports">, Rows<"hidden">, Rows<"dmReports">, Rows<"emoji">,
    { illegalReports: readonly { status?: unknown }[] },
  ];
  if (version !== state.renderVersion) return;
  addHeading(content, t("admin.section.dashboard"), 1);
  addText(document, content, "p",
    t("admin.overviewLede"), "page-lede");
  // v5.92: a merged tab's tile counts every queue it holds.
  const counts: Record<string, number> = {
    "reports": reports.reports.length + profileReports.profileReports.length + dmReports.dmReports.length +
      illegal.illegalReports.filter((report) => report.status === "open").length,
    "appeals": appeals.appeals.filter((a) => a.status === "pending").length,
    "media": attachments.attachments.length + avatars.avatars.length + gifs.gifs.length + emoji.emoji.length,
    "css": css.cssSubmissions.length,
    "hidden": hidden.hidden.length,
  };
  content.append(createDashboardBoard(
    DESK_SECTIONS
      .filter((s) => s.slug !== "dashboard" && DESK_BUILDERS[s.slug] && sectionAllowed(s, user))
      .map((s) => ({ slug: s.slug, label: t(s.labelKey), count: counts[s.slug] })),
    document,
  ));
}

// The desk shell: sidebar rail + content column; the column is returned so
// each section renders INTO it (headings included).
function renderAdminShell(user: DeskViewer, activeSlug: string): HTMLDivElement {
  const main = mainContent();
  const shell = document.createElement("div");
  shell.className = "desk-shell";
  const nav = document.createElement("nav");
  nav.className = "desk-nav";
  nav.setAttribute("aria-label", t("admin.navLabel"));
  const name = document.createElement("p");
  name.className = "desk-signin";
  name.textContent = t("admin.signedInAs", { username: user.username });
  nav.append(name);
  const list = document.createElement("ul");
  list.className = "desk-nav-list";
  for (const section of DESK_SECTIONS.filter((s) => sectionAllowed(s, user))) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.className = "desk-nav-link" + (section.slug === activeSlug ? " desk-nav-active" : "");
    link.href = section.slug === "dashboard" ? "/admin" : "/admin/" + section.slug;
    link.setAttribute("data-app-link", "");
    if (section.slug === activeSlug) link.setAttribute("aria-current", "page");
    link.textContent = t(section.labelKey);
    item.append(link);
    list.append(item);
  }
  nav.append(list);
  const content = document.createElement("div");
  content.className = "desk-content";
  shell.append(nav, content);
  main.append(shell);
  return content;
}

function createDashboardBoard(tiles: readonly DashboardTile[], document: Document): HTMLDivElement {
  const board = document.createElement("div");
  const tilesHost = document.createElement("div");
  tilesHost.className = "desk-tiles";
  for (const tile of tiles) {
    if (tile.count === null || tile.count === undefined) continue;
    const link = document.createElement("a");
    link.className = "desk-tile" + (tile.count > 0 ? " desk-tile-waiting" : "");
    link.href = "/admin/" + tile.slug;
    link.setAttribute("data-app-link", "");
    const count = document.createElement("span");
    count.className = "desk-tile-count";
    count.textContent = String(tile.count);
    const label = document.createElement("span");
    label.className = "desk-tile-label";
    label.textContent = tile.label;
    link.append(count, label);
    tilesHost.append(link);
  }
  board.append(tilesHost);
  return board;
}

// Hidden-post card head: author — ban reason or "hidden post" — expiry.
function hiddenHeadText(item: HiddenItem): string {
  const vars = {
    author: item.author.username,
    reason: item.banReason,
    when: item.banExpiresAt ? new Date(item.banExpiresAt).toLocaleString(currentLocale()) : "",
  };
  if (item.autoModReason && !item.banReason) {
    return t("admin.hiddenByAutoMod", { author: item.author.username, reason: item.autoModReason });
  }
  if (item.banReason) {
    return item.banExpiresAt ? t("admin.hiddenBanUntil", vars) : t("admin.hiddenBanPermanent", vars);
  }
  return item.banExpiresAt ? t("admin.hiddenPostUntil", vars) : t("admin.hiddenPostPermanent", vars);
}

function createHiddenPostsQueue(items: readonly HiddenItem[], document: Document): HTMLDivElement {
  const container = element("div", "hidden-posts-queue");
  if (!items.length) {
    addText(document, container, "p", t("admin.nothingHidden"), "empty-state");
    return container;
  }
  for (const item of items) {
    const card = element("div", "hidden-post-item");
    const head = element("p", "hidden-post-head",
      hiddenHeadText(item));
    const body = element("p", "hidden-post-body");
    body.textContent = item.body;
    const when = element("p", "hidden-post-when", new Date(item.createdAt).toLocaleString(currentLocale()));
    const link = element("a", "button button-quiet", item.threadId === item.id ? t("admin.openPost") : t("admin.openThread"));
    link.href = "/posts/" + item.threadId;
    link.setAttribute("data-app-link", "");
    card.append(head, body, when, link);
    // Wave 2026-11-21-9: moderator-hidden posts can be restored in place
    // (banned-author rows return on unban; staged uploads publish themselves).
    if (item.visibility === "hidden" && !item.staged) {
      const restore = element("button", "button", t("admin.restore"));
      restore.type = "button";
      restore.dataset.action = "post-restore";
      restore.dataset.postId = String(item.id);
      card.append(restore);
    }
    container.append(card);
  }
  return container;
}

function createRulesEditor(rulesData: RulesData): HTMLDivElement {
  const container = element("div", "rules-editor");
  const label = element("p", "accent-picker-label", t("admin.rulesLabel"));
  const textarea = element("textarea", "css-editor-input");
  textarea.id = "rules-input";
  textarea.rows = 10;
  textarea.maxLength = 1000000;
  textarea.value = typeof rulesData.rules === "string" ? rulesData.rules : "";
  const save = element("button", "button", t("admin.saveRules"));
  save.type = "button";
  save.dataset.action = "save-forum-rules";
  container.append(label, textarea, save);
  return container;
}

function createCssQueue(submissions: readonly CssSubmission[], document: Document): HTMLDivElement {
  const container = element("div", "css-queue");
  if (!submissions.length) {
    addText(document, container, "p", t("admin.noCss"), "empty-state");
    return container;
  }
  for (const submission of submissions) {
    const item = element("div", "css-queue-item");
    const head = element("p", "css-queue-head", t("admin.cssHead", { username: submission.username, bytes: submission.bytes }));
    const preview = element("pre", "css-queue-preview");
    preview.textContent = submission.css;
    const approve = element("button", "button", t("admin.approve"));
    approve.type = "button";
    approve.dataset.action = "css-approve";
    approve.dataset.userId = String(submission.userId);
    approve.dataset.version = String(submission.version || "");
    const reject = element("button", "button button-quiet", t("admin.reject"));
    reject.type = "button";
    reject.dataset.action = "css-reject";
    reject.dataset.userId = String(submission.userId);
    reject.dataset.version = String(submission.version || "");
    item.append(head, preview, approve, reject);
    container.append(item);
  }
  return container;
}

// Member search (v3.1): fetch and render into the section's results node.
async function submitMemberSearch(form: HTMLFormElement, text: FieldText): Promise<void> {
  const data = await api<{ members: First<typeof renderMemberSearchResults> }>("/api/admin/users/search?q=" + encodeURIComponent(text("q").trim()));
  const results = form.parentElement?.querySelector("[data-member-search-results]");
  results?.replaceChildren(renderMemberSearchResults(data.members, document));
}

async function submitReportResolution(form: HTMLFormElement): Promise<void> {
  await api("/api/admin/reports/" + form.dataset.reportId + "/resolve", {
    method: "POST",
    body: { action: form.dataset.action },
  });
  await state.renderRoute?.({ name: "admin" });
  setMessage(t("admin.msg.reportUpdated"));
}

// Hide a spam run (wave 2026-11-21-9): destructive, so it confirms first;
// every hidden post can be restored from the Hidden posts page.
async function submitHideRecent(form: HTMLFormElement, text: FieldText): Promise<void> {
  const main = mainContent();
  const count = Number(text("count"));
  if (!window.confirm(tn("desk.hideRecent.confirm", count, { username: form.dataset.username }))) return;
  const data = await api<{ hidden: number }>("/api/admin/users/" + form.dataset.userId + "/hide-recent", {
    method: "POST",
    body: { count },
  });
  await state.renderRoute?.(state.activeRoute);
  focusPageHeading(main);
  setMessage(tn("admin.msg.hidRecent", data.hidden));
}

async function submitBanForm(form: HTMLFormElement, text: FieldText): Promise<void> {
  // Timed bans (v3.0.2): the optional duration select carries hours; 0 or
  // absent = permanent. Hours become an absolute epoch-seconds expiresAt —
  // the server re-validates the window (a minute to a year out).
  const durationSelect = form.querySelector<HTMLSelectElement>("select[name=\"duration\"]");
  const hours = Number(durationSelect && durationSelect.value) || 0;
  const body: { reason: string; expiresAt?: number; ipBan?: boolean } = { reason: text("reason") };
  if (hours > 0) body.expiresAt = Math.floor(Date.now() / 1000) + hours * 3600;
  // IP bans (v3.1): the opt-in checkbox rides the same request.
  if (text("ipBan") === "on") body.ipBan = true;
  await api("/api/admin/users/" + form.dataset.userId + "/bans", {
    method: "POST",
    body,
  });
  await state.renderRoute?.({ name: "admin" });
  setMessage(hours > 0
    ? t("admin.msg.bannedTimed")
    : t("admin.msg.banned"));
}

async function submitUnbanForm(form: HTMLFormElement, text: FieldText): Promise<void> {
  await api("/api/admin/users/" + form.dataset.userId + "/bans", {
    method: "DELETE",
    body: { reason: text("reason") },
  });
  await state.renderRoute?.({ name: "admin" });
  setMessage(t("admin.msg.unbanned"));
}

async function submitRoleChange(form: HTMLFormElement, action: string, text: FieldText): Promise<void> {
  const reason = text("reason").trim();
  await api("/api/admin/users/" + form.dataset.userId + "/" + action, {
    method: "POST",
    body: reason ? { reason } : {},
  });
  // Role-change forms live on the moderation desk and on member profiles;
  // re-rendering the current route refreshes whichever surface is showing.
  await state.renderRoute?.(state.activeRoute);
  setMessage(action === "promote"
    ? t("admin.msg.promoted")
    : t("admin.msg.demoted"));
}

// Full erase (profile owner tool, 2026-12-20): the typed username goes to the
// server, which checks it against the account before erasing anything.
async function submitEraseAccount(form: HTMLFormElement, text: FieldText): Promise<void> {
  await api("/api/admin/users/" + form.dataset.userId + "/erase", {
    method: "POST",
    body: { confirm: text("confirm").trim() },
  });
  state.router?.navigate("/", { replace: true });
  setMessage(t("admin.msg.erased"));
}

// Age check clear (2026-12-21): the owner names the age group they checked;
// the server unlocks posting and closes the age-check report.
async function submitAgeHoldClear(form: HTMLFormElement, text: FieldText): Promise<void> {
  await api("/api/admin/users/" + form.dataset.userId + "/age-hold", {
    method: "POST",
    body: { ageGroup: text("ageGroup") },
  });
  await state.renderRoute?.(state.activeRoute);
  setMessage(t("admin.msg.ageHoldCleared"));
}

async function submitAvatarModeration(form: HTMLFormElement, action: string): Promise<void> {
  await api("/api/admin/avatars/" + form.dataset.userId + "/" + action, {
    method: "POST",
    // pendingVersion (CAS): the server approves only the exact upload the
    // queue showed; a 409 means the member replaced it — rerender re-fetches.
    body: form.dataset.pendingVersion ? { pendingVersion: form.dataset.pendingVersion } : {},
  });
  await state.renderRoute?.({ name: "admin" });
  setMessage(action === "approve" ? t("admin.msg.avatarApproved") : t("admin.msg.avatarRejected"));
}

// Attachment rows are per-post ids, not replaceable profile pairs, and an
// unknown/stale id 404s (never "already handled") — same rerender-and-report
// flow as the avatar desk above.
async function submitAttachmentModeration(form: HTMLFormElement, action: string): Promise<void> {
  await api("/api/admin/attachments/" + form.dataset.attachmentId + "/" + action, {
    method: "POST",
  });
  await state.renderRoute?.({ name: "admin" });
  setMessage(action === "approve" ? t("admin.msg.imageApproved") : t("admin.msg.imageRejected"));
}
export const FORM_HANDLERS = {
  "admin-resolve": (form) => submitReportResolution(form),
  "admin-ban": (form, text) => submitBanForm(form, text),
  "admin-unban": (form, text) => submitUnbanForm(form, text),
  "admin-promote": (form, text) => submitRoleChange(form, "promote", text),
  "admin-demote": (form, text) => submitRoleChange(form, "demote", text),
  "admin-erase": (form, text) => submitEraseAccount(form, text),
  "admin-age-hold": (form, text) => submitAgeHoldClear(form, text),
  "admin-avatar-approve": (form) => submitAvatarModeration(form, "approve"),
  "admin-avatar-reject": (form) => submitAvatarModeration(form, "reject"),
  "admin-attachment-approve": (form) => submitAttachmentModeration(form, "approve"),
  "admin-attachment-reject": (form) => submitAttachmentModeration(form, "reject"),
  "admin-member-search": (form, text) => submitMemberSearch(form, text),
  "admin-hide-recent": (form, text) => submitHideRecent(form, text),
  "member-note-add": (form, text) => submitMemberNote(form, text),
  "tag-create": async (form, text) => {
    await api(adminTagPath(), { method: "POST", body: { slug: text("slug").trim(), label: text("label") } });
    await state.renderRoute?.(state.activeRoute);
    setMessage(t("tags.created"));
  },
  "filter-save": async (form, text) => submitFilterSave(form, text),
  "filter-bulk-add": async (form, text) => submitFilterBulkAdd(form, text),
  "branding-save": async (form, text) => {
    await submitBrandingSave(text);
    setMessage(t("admin.msg.brandingSaved"));
  },
  "saturday-fools-save": async (form, text, values) => {
    await submitFoolsSave(values);
    setMessage(t("admin.msg.foolsSaved"));
  },
} satisfies Record<string, FormHandler>;

// Filter store (v4.3): the desk's two writes. Save replaces the whole list
// (an empty list turns the filter off deliberately); bulk add appends and
// dedupes server-side, and the report counts both directions.
async function submitFilterSave(form: HTMLFormElement, text: FieldText): Promise<void> {
  await api("/api/admin/filter", { method: "PUT", body: { words: text("words") } });
  await state.renderRoute?.(state.activeRoute);
  setMessage(t("admin.msg.filterSaved"));
}

async function submitFilterBulkAdd(form: HTMLFormElement, text: FieldText): Promise<void> {
  const data = await api<{ added: number; skipped: number }>("/api/admin/filter/entries", {
    method: "POST",
    body: { entries: text("entries") },
  });
  await state.renderRoute?.(state.activeRoute);
  setMessage(
    tn("admin.msg.filterAdded", data.added) +
    (data.skipped ? tn("admin.msg.filterSkipped", data.skipped) : "."),
  );
}

// Recent-activity peek (wave 2026-11-21-9): loads once into the card's region,
// then the toggle only shows/hides it.
async function toggleMemberPeek(button: HTMLButtonElement): Promise<void> {
  const region = document.getElementById(button.getAttribute("aria-controls") ?? "");
  if (!region) return;
  const opening = button.getAttribute("aria-expanded") !== "true";
  if (opening && !region.childElementCount) {
    const [data, notes] = await Promise.all([
      api<MemberPeekData>("/api/admin/users/" + encodeURIComponent(String(button.dataset.userId)) + "/recent-posts"),
      api<NotesReply>(memberNotesPath(button.dataset.userId)),
    ]);
    region.replaceChildren(createMemberPeek(document, data),
      createMemberNotes(document, notes.member.id, notes.member.username, notes.notes));
  }
  region.hidden = !opening;
  button.setAttribute("aria-expanded", String(opening));
  button.textContent = t(opening ? "desk.peek.hide" : "desk.peek.show");
}

// Staff notes (v5.43): re-read the member's notes into the same section.
async function refreshMemberNotes(node: Element): Promise<void> {
  const section = node.closest<HTMLElement>(".member-notes");
  if (!section) return;
  const data = await api<NotesReply>(memberNotesPath(section.dataset.memberId));
  section.replaceWith(createMemberNotes(document, data.member.id, data.member.username, data.notes));
}

async function submitMemberNote(form: HTMLFormElement, text: FieldText): Promise<void> {
  await api(memberNotesPath(form.dataset.memberId), { method: "POST", body: { body: text("body") } });
  await refreshMemberNotes(form);
  setMessage(t("desk.notes.added"));
}

// Report claiming (v5.43): claim or release, then re-render the queue.
async function changeReportClaim(button: HTMLButtonElement, method: string): Promise<void> {
  await api("/api/admin/reports/" + encodeURIComponent(String(button.dataset.reportId)) + "/claim", { method });
  await state.renderRoute?.(state.activeRoute);
  setMessage(t(method === "POST" ? "desk.claim.claimed" : "desk.claim.released"));
}

export const ACTIONS = {
    "member-peek": (button) => toggleMemberPeek(button),
    "report-claim": (button) => changeReportClaim(button, "POST"),
    "report-release": (button) => changeReportClaim(button, "DELETE"),
    "tag-delete": async (button) => {
      await api(adminTagPath(button.dataset.tagId), { method: "DELETE" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("tags.deleted"));
    },
    "member-note-delete": async (button) => {
      await api(memberNotesPath(button.dataset.memberId, button.dataset.noteId), { method: "DELETE" });
      await refreshMemberNotes(button);
      setMessage(t("desk.notes.deleted"));
    },
    "post-restore": async (button) => {
      const ids = [Number(button.dataset.postId)];
      const restored = async (data: { restored: number }): Promise<void> => {
        const main = mainContent();
        await state.renderRoute?.(state.activeRoute);
        focusPageHeading(main);
        setMessage(tn("admin.msg.restored", data.restored));
      };
      try {
        await restored(await api<{ restored: number }>("/api/admin/posts/unhide", { method: "POST", body: { ids } }));
      } catch (caught) {
        const error = caught as { stillHeld?: readonly HeldEntry[]; message?: string } | null | undefined;
        // Moderation v4: someone else still holds it. Offer their holds.
        if (!Array.isArray(error?.stillHeld) || button.parentNode?.querySelector(".release-holds")) throw caught;
        button.after(createReleaseHoldsForm(document, error.stillHeld, async ({ release, reason }) => {
          await restored(await api<{ restored: number }>("/api/admin/posts/unhide", { method: "POST", body: { ids, release, reason } }));
        }));
        setMessage(error.message, true);
      }
    },
    // Pinned (C5): the mod desk's pin/unpin — POST to the admin route and
    // re-render; the payload's pinnedAt decides which control each card shows.
    "thread-pin": async (button) => {
      if (pinOptionsOn(document)) {
        // Pin options (A4): an end date and a scope, then one PUT.
        const options = askPinOptions(window);
        if (!options) return;
        if (options.error) return setMessage(options.error, true);
        await api("/api/admin/threads/" + button.dataset.postId + "/pin-options", { method: "PUT", body: options });
        await state.renderRoute?.(state.activeRoute);
        return setMessage(t("admin.msg.threadPinned"));
      }
      await api("/api/admin/threads/" + button.dataset.postId + "/pin", { method: "POST" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("admin.msg.threadPinned"));
    },
    "thread-unpin": async (button) => {
      await api("/api/admin/threads/" + button.dataset.postId + "/unpin", { method: "POST" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("admin.msg.threadUnpinned"));
    },
    // Thread lock (v5.51): the staff menu's Lock asks for an optional,
    // staff-only reason (Cancel aborts); Unlock removes the lock. Re-render so
    // the note, the composer and the label follow.
    "thread-lock": async (button) => {
      const reason = window.prompt(t("threadLock.reasonPrompt"), "");
      if (reason === null) return;
      await api(threadLockPath(button.dataset.postId), { method: "PUT", body: { reason } });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("threadLock.locked"));
    },
    // Banner (opt-in module): make this post the site banner, or take it
    // down; reload the bar and re-render so the toggle's label follows.
    "banner-set": async (button) => {
      await api("/api/admin/banner", { method: "PUT", body: { postId: Number(button.dataset.postId) } });
      await loadBanner({ doc: document });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("banner.made"));
    },
    "banner-clear": async () => {
      await api("/api/admin/banner", { method: "DELETE" });
      await loadBanner({ doc: document });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("banner.removed"));
    },
    // Unlist (opt-in module): hide this post from every list (its link keeps
    // working), or list it again. Re-render so the label follows.
    "thread-unlist": async (button) => {
      await api("/api/admin/threads/" + button.dataset.postId + "/unlist", { method: "PUT" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("unlist.unlisted"));
    },
    "thread-relist": async (button) => {
      await api("/api/admin/threads/" + button.dataset.postId + "/unlist", { method: "DELETE" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("unlist.relisted"));
    },
    // Post notices (A9, opt-in): write, change or clear (empty answer) the
    // custom notice on any post; the server re-checks staff.
    "post-notice-edit": async (button) => {
      const current = button.dataset.noticeText || "";
      const next = planNoticeEdit(current, window.prompt(t("postNotices.prompt"), current));
      if (next === null) return;
      const path = "/api/admin/post-notices/" + button.dataset.postId;
      await api(path, next ? { method: "PUT", body: { text: next } } : { method: "DELETE" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t(next ? "postNotices.saved" : "postNotices.cleared"));
    },
    "thread-unlock": async (button) => {
      await api(threadLockPath(button.dataset.postId), { method: "DELETE" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("threadLock.unlocked"));
    },
    "gif-approve": async (button) => {
      await api("/api/admin/gifs/" + encodeURIComponent(String(button.dataset.gifId)) + "/approve", { method: "POST" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("admin.msg.gifApproved"));
    },
    "emoji-approve": async (button) => {
      await api("/api/admin/emoji/" + encodeURIComponent(String(button.dataset.emojiId)) + "/approve", { method: "POST" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("admin.msg.emojiApproved"));
    },
    "emoji-reject": async (button) => {
      await api("/api/admin/emoji/" + encodeURIComponent(String(button.dataset.emojiId)) + "/reject", { method: "POST" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("admin.msg.emojiRejected"));
    },
    "gif-reject": async (button) => {
      await api("/api/admin/gifs/" + encodeURIComponent(String(button.dataset.gifId)) + "/reject", { method: "POST" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("admin.msg.gifRejected"));
    },
    "resolve-profile-report": async (button) => {
      await api("/api/admin/profile-reports/" + encodeURIComponent(String(button.dataset.reportId)) + "/resolve", { method: "POST" });
      button.closest(".report-queue-item")?.remove();
      setMessage(t("admin.msg.reportResolved"));
    },
    "resolve-dm-report": async (button) => {
      await api("/api/admin/dm-reports/" + encodeURIComponent(String(button.dataset.reportId)) + "/resolve", { method: "POST" });
      button.closest(".report-queue-item")?.remove();
      setMessage(t("admin.msg.reportResolved"));
    },
    "css-approve": async (button) => {
      const version = encodeURIComponent(button.dataset.version || "");
      await api("/api/admin/css/" + encodeURIComponent(String(button.dataset.userId)) + "/approve?version=" + version, { method: "POST" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("admin.msg.cssApproved"));
    },
    "css-reject": async (button) => {
      const version = encodeURIComponent(button.dataset.version || "");
      await api("/api/admin/css/" + encodeURIComponent(String(button.dataset.userId)) + "/reject?version=" + version, { method: "POST" });
      await state.renderRoute?.(state.activeRoute);
      setMessage(t("admin.msg.cssRejected"));
    },
    // Wempo Chat page (desk/wempo-chat.ts): every call goes through
    // api/wempo-chat-mod.ts, which re-checks staff and forwards to chat.
    "wchat-read": async (button) => {
      const data = await api<{ messages: readonly ChatMessage[] }>(
        "/api/admin/wempo-chat/reports/" + encodeURIComponent(String(button.dataset.reportId)) + "/messages");
      button.closest(".report-queue-item")?.querySelector(".wchat-thread")
        ?.replaceChildren(createChatMessages(data.messages, document, false));
    },
    "wchat-resolve": async (button) => {
      await api("/api/admin/wempo-chat/reports/" + encodeURIComponent(String(button.dataset.reportId)) + "/resolve", { method: "POST" });
      button.closest(".report-queue-item")?.remove();
      setMessage(t("admin.msg.reportResolved"));
    },
    "wchat-remove": async (button) => {
      await api("/api/admin/wempo-chat/lobby/" + encodeURIComponent(String(button.dataset.messageId)), { method: "DELETE" });
      button.closest("[data-wchat-message-id]")?.remove();
      setMessage(t("admin.msg.chatDeleted"));
    },
    "wchat-find": async (button) => {
      const section = button.closest("section");
      const query = section?.querySelector<HTMLInputElement>("[data-wchat-query]")?.value.trim() ?? "";
      const data = await api<{ accounts: readonly ChatAccount[] }>("/api/admin/wempo-chat/accounts?q=" + encodeURIComponent(query.slice(0, 32)));
      section?.querySelector(".wchat-accounts")?.replaceChildren(createChatAccountList(data.accounts, document));
    },
    "wchat-toggle": async (button) => {
      const data = await api<{ account: ChatAccount }>("/api/admin/wempo-chat/accounts", {
        method: "POST",
        body: { username: button.dataset.username, disabled: button.dataset.disabled !== "1" },
      });
      button.closest("[data-wchat-username]")?.replaceWith(createChatAccountRow(data.account, document));
      setMessage(t("desk.wempoChat.saved"));
    },
} satisfies Record<string, ButtonHandler>;

export { renderAdminRoute };
