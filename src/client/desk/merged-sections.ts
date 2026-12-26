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

// v5.92 desk consolidation (owner plan items 7-10): the merged desk tabs.
// Reports = illegal-content + post + profile + DM reports behind a type filter; Chat & DM log =
// the lobby log and the DM log behind a Lobby / DMs switch; Media = images,
// avatars and GIFs as parts of one page; Site health carries Visits as a
// part. Same /api routes and shapes as before — each view only regroups what
// the old tabs fetched. The switches change the URL (?view=), so they are
// links with aria-current, not an ARIA tablist (that pattern is not for page
// navigation). The DM log is still fetched only on its own view.
import { addText } from "../forms.ts";
import { t } from "../i18n.ts";
import { createDmReportQueue } from "./automod.ts";
import { createChatAccounts, createChatMessages, createChatReports } from "./wempo-chat.ts";
import { createAttachmentQueue, createAvatarQueue, createEmojiQueue, createGifQueue } from "./media.ts";
import { createIllegalReportQueue } from "./illegal-reports.ts";
import { createProfileReportQueue, createReportQueue } from "./reports.ts";
import { createSiteHealthPanel } from "./site-health.ts";
import { createPushStats, PUSH_STATS_URL, type PushStats } from "./push-stats.ts";
import { createVisitsPanel, visitsUrl } from "./visits.ts";
import type { ChatAccount, ChatMessage, ChatReport } from "./wempo-chat.ts";
import type { VisitsData } from "./visits.ts";

type DeskFetcher = <T = unknown>(url: string) => Promise<T>;
type DeskUser = { role?: unknown } | null | undefined;
type ReportView = "illegal" | "posts" | "profiles" | "dms";
type ChatView = "reports" | "lobby" | "accounts";
type HealthData = Parameters<typeof createSiteHealthPanel>[0];

interface DeskView<V extends string> {
  view: V;
  labelKey: string;
}

interface ReportPart {
  view: ReportView;
  url: string;
  field: string;
  labelKey: string;
  ledeKey: string;
}

interface MediaPart {
  url: string;
  field: string;
  labelKey: string;
  ledeKey: string;
  build: (items: unknown, document: Document) => HTMLElement;
}

export interface ReportsData {
  view: ReportView | "all";
  parts: (ReportPart & { items: unknown })[];
}

export interface ChatLogData {
  view: ChatView;
  items: unknown;
}

export interface SiteHealthData {
  health: HealthData;
  visits: VisitsData;
  push?: PushStats | null;
}

// The desk payloads are server-shaped lists: this module only regroups them
// (no new validation here, the queue builders read them as before).
const asItems = <T>(value: unknown): readonly T[] => value as readonly T[];

const fieldAt = (payload: unknown, field: string): unknown => Reflect.get(Object(payload), field);

// Old desk slugs → their merged home (client-side redirect, history replaced).
export const LEGACY_DESK_PATHS = Object.freeze({
  "visits": "/admin/site-health",
  "dm-log": "/admin/wempo-chat",
  "chat-log": "/admin/wempo-chat",
  "profile-reports": "/admin/reports?view=profiles",
  "dm-reports": "/admin/reports?view=dms",
  "images": "/admin/media",
  "avatars": "/admin/media",
  "gifs": "/admin/media",
  "modules": "/admin/settings",
});

const LEGACY_PATHS: Readonly<Record<string, string>> = LEGACY_DESK_PATHS;

export const deskRedirectPath = (section: string): string | null =>
  (Object.hasOwn(LEGACY_PATHS, section) ? LEGACY_PATHS[section] ?? null : null);

export const REPORT_VIEWS: readonly [DeskView<"all">, ...DeskView<ReportView>[]] = Object.freeze([
  { view: "all", labelKey: "desk.reports.all" },
  { view: "illegal", labelKey: "admin.section.illegalReports" },
  { view: "posts", labelKey: "admin.section.reports" },
  { view: "profiles", labelKey: "admin.section.profileReports" },
  { view: "dms", labelKey: "admin.section.dmReports" },
]);

export const CHAT_VIEWS: readonly [DeskView<ChatView>, ...DeskView<ChatView>[]] = Object.freeze([
  { view: "reports", labelKey: "desk.wempoChat.reports" },
  { view: "lobby", labelKey: "chat.tabLobby" },
  { view: "accounts", labelKey: "desk.wempoChat.accounts" },
]);

const REPORT_PARTS: readonly ReportPart[] = Object.freeze([
  { view: "illegal", url: "/api/admin/illegal-reports", field: "illegalReports", labelKey: "admin.section.illegalReports", ledeKey: "admin.lede.illegalReports" },
  { view: "posts", url: "/api/admin/reports", field: "reports", labelKey: "admin.section.reports", ledeKey: "admin.lede.reports" },
  { view: "profiles", url: "/api/admin/profile-reports", field: "profileReports", labelKey: "admin.section.profileReports", ledeKey: "admin.lede.profileReports" },
  { view: "dms", url: "/api/admin/dm-reports", field: "dmReports", labelKey: "admin.section.dmReports", ledeKey: "admin.lede.dmReports" },
]);

type ReportItems<F extends (items: never, ...rest: never[]) => unknown> = Parameters<F>[0];

const REPORT_BUILDERS = Object.freeze({
  illegal: (items: ReportItems<typeof createIllegalReportQueue>, document: Document) => createIllegalReportQueue(items, document),
  posts: (items: ReportItems<typeof createReportQueue>, document: Document, user: { role?: unknown } | null) =>
    createReportQueue(items, document, user),
  profiles: (items: ReportItems<typeof createProfileReportQueue>, document: Document, user: { role?: unknown } | null) =>
    createProfileReportQueue(items, document, user),
  dms: (items: ReportItems<typeof createDmReportQueue>, document: Document) => createDmReportQueue(items, document),
});

// Wempo Chat (chat.wempos-forum.com), moderated through api/wempo-chat-mod.ts.
const CHAT_PARTS: Readonly<Record<ChatView, { url: string; field: string; build: (items: unknown, document: Document) => HTMLElement }>> = Object.freeze({
  reports: { url: "/api/admin/wempo-chat/reports", field: "reports", build: (items: unknown, document: Document) => createChatReports(asItems<ChatReport>(items), document) },
  lobby: { url: "/api/admin/wempo-chat/lobby", field: "messages", build: (items: unknown, document: Document) => createChatMessages(asItems<ChatMessage>(items), document, true) },
  accounts: { url: "/api/admin/wempo-chat/accounts", field: "accounts", build: (items: unknown, document: Document) => createChatAccounts(asItems<ChatAccount>(items), document) },
});

const MEDIA_PARTS: readonly MediaPart[] = Object.freeze([
  { url: "/api/admin/attachments", field: "attachments", labelKey: "admin.section.images", ledeKey: "admin.lede.images", build: (items: unknown, document: Document) => createAttachmentQueue(asItems(items), document) },
  { url: "/api/admin/avatars", field: "avatars", labelKey: "admin.section.avatars", ledeKey: "admin.lede.avatars", build: (items: unknown, document: Document) => createAvatarQueue(asItems(items), document) },
  { url: "/api/admin/gifs", field: "gifs", labelKey: "admin.section.gifs", ledeKey: "admin.lede.gifs", build: (items: unknown, document: Document) => createGifQueue(asItems(items), document) },
  { url: "/api/admin/emoji", field: "emoji", labelKey: "communityEmoji.title", ledeKey: "admin.lede.emoji", build: (items: unknown, document: Document) => createEmojiQueue(asItems(items), document) },
]);

// An unknown or missing ?view= opens the first (default) view.
const pickView = <V extends string>(views: readonly [DeskView<V>, ...DeskView<V>[]], requested: unknown): V =>
  views.find((v) => v.view === requested)?.view ?? views[0].view;

// The view switch: one link per view; the first view's link is the bare path.
function createViewSwitch(document: Document, basePath: string, views: readonly DeskView<string>[], active: string): HTMLElement {
  const nav = document.createElement("nav");
  nav.className = "desk-switch visits-window";
  nav.setAttribute("aria-label", t("desk.switch.label"));
  views.forEach(({ view, labelKey }, index) => {
    const link = document.createElement("a");
    const current = view === active;
    link.className = current ? "button" : "button button-quiet";
    link.href = index === 0 ? basePath : basePath + "?view=" + view;
    link.setAttribute("data-app-link", "");
    if (current) link.setAttribute("aria-current", "page");
    link.textContent = t(labelKey);
    nav.append(link);
  });
  return nav;
}

// One part of a merged page: its own heading, a one-line lede, then the body.
function createDeskPart(document: Document, labelKey: string, ledeKey: string, body: Node): HTMLElement {
  const part = document.createElement("section");
  part.className = "desk-part";
  addText(document, part, "h2", t(labelKey));
  addText(document, part, "p", t(ledeKey), "muted");
  part.append(body);
  return part;
}

export async function loadReports(view: unknown, fetcher: DeskFetcher): Promise<ReportsData> {
  const active = pickView(REPORT_VIEWS, view);
  const parts = REPORT_PARTS.filter((part) => active === "all" || part.view === active);
  const payloads = await Promise.all(parts.map((part) => fetcher(part.url)));
  return { view: active, parts: parts.map((part, index) => ({ ...part, items: fieldAt(payloads[index], part.field) })) };
}

export function buildReports(data: ReportsData, document: Document, user?: DeskUser): HTMLElement[] {
  return [
    createViewSwitch(document, "/admin/reports", REPORT_VIEWS, data.view),
    ...data.parts.map((part) =>
      createDeskPart(document, part.labelKey, part.ledeKey, REPORT_BUILDERS[part.view](asItems<never>(part.items), document, user ?? null))),
  ];
}

export async function loadChatLog(view: unknown, fetcher: DeskFetcher): Promise<ChatLogData> {
  const active = pickView(CHAT_VIEWS, view);
  const data = await fetcher(CHAT_PARTS[active].url);
  return { view: active, items: fieldAt(data, CHAT_PARTS[active].field) };
}

export function buildChatLog(data: ChatLogData, document: Document): HTMLElement[] {
  return [createViewSwitch(document, "/admin/wempo-chat", CHAT_VIEWS, data.view), CHAT_PARTS[data.view].build(data.items, document)];
}

export async function loadMedia(fetcher: DeskFetcher): Promise<(MediaPart & { items: unknown })[]> {
  const payloads = await Promise.all(MEDIA_PARTS.map((part) => fetcher(part.url)));
  return MEDIA_PARTS.map((part, index) => ({ ...part, items: fieldAt(payloads[index], part.field) }));
}

export function buildMedia(parts: readonly (MediaPart & { items: unknown })[], document: Document): HTMLElement[] {
  return parts.map((part) => createDeskPart(document, part.labelKey, part.ledeKey, part.build(part.items, document)));
}

export async function loadSiteHealth(fetcher: DeskFetcher): Promise<SiteHealthData> {
  const [health, visits, push] = await Promise.all([
    fetcher("/api/admin/site-health"), fetcher(visitsUrl(7)),
    // Its tables are newer than the rest: without them this part is left out.
    fetcher<PushStats>(PUSH_STATS_URL).catch(() => null),
  ]);
  // Server-shaped payloads, read by the panels as before.
  return { health: health as HealthData, visits: visits as VisitsData, push };
}

export function buildSiteHealth(data: SiteHealthData, document: Document): HTMLElement[] {
  return [
    createSiteHealthPanel(data.health, document),
    createDeskPart(document, "admin.section.visits", "admin.lede.visits", createVisitsPanel(data.visits, document)),
    ...(data.push ? [createDeskPart(document, "push.title", "desk.push.lede", createPushStats(document, data.push))] : []),
  ];
}
