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

// "bring your community in", part 1: the setup steps an owner who has
// never used a command line can follow on one page. Pick the source (an
// old forum swaps in community-import-upload.ts's steps). Discord: make
// your own bot (exact clicks), paste its token, pick the server, tell the
// members (ready-made notice), tick the three agreements, start.
import type { ApiOptions } from "../api.ts";
import { copyText } from "../copy-code.ts";
import { t } from "../i18n.ts";

export type ImportRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;

/** permissions=66560: View Channels (1024) + Read Message History (65536). */
export const BOT_PERMISSIONS = "66560";
const PORTAL_URL = "https://discord.com/developers/applications";
const APP_ID = /^\d{15,25}$/;
const NOTICE_DAYS = 14;
const NOOPENER = "noopener noreferrer"; // i18n-ignore: rel value, never painted

export function inviteLink(applicationId: string): string | null {
  const id = applicationId.trim();
  return APP_ID.test(id) ? `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot&permissions=${BOT_PERMISSIONS}` : null;
}

export function el<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export function button(document: Document, text: string, className = "button"): HTMLButtonElement {
  const b = el(document, "button", text, className);
  b.type = "button";
  return b;
}

function labelled(document: Document, text: string, control: HTMLElement): HTMLLabelElement {
  const label = el(document, "label", undefined, "import-field");
  label.append(el(document, "span", text), control);
  return label;
}

/** The notice members read in Discord before anything moves. */
export function memberNotice(forumUrl: string, optOutBy: Date): string {
  return t("import.notice.text", { url: forumUrl, date: optOutBy.toLocaleDateString() });
}

/** Brand names for the source buttons: the same in every language. */
const FORUM_NAMES: readonly (readonly [string, string])[] = [
  ["phpbb", "phpBB"], ["xenforo", "XenForo"], ["discourse", "Discourse"], ["mybb", "MyBB"], ["flarum", "Flarum"], ["nodebb", "NodeBB"], // i18n-ignore: brand names
];

/** Old-forum steps for a picked source (community-import-upload.ts). */
export type ForumSteps = (source: string) => HTMLElement;

function sourceStep(document: Document, choose: (source: string) => void, forums: boolean): HTMLElement {
  const section = el(document, "section", undefined, "import-step");
  section.append(el(document, "h3", t("import.source.title")));
  const list = el(document, "div", undefined, "import-sources");
  const choices: [string, string][] = [["discord", t("import.source.discord")], ...(forums ? FORUM_NAMES.map(([id, name]) => [id, name] as [string, string]) : [])];
  const buttons = choices.map(([id, label]) => {
    const b = button(document, label);
    b.setAttribute("aria-pressed", id === "discord" ? "true" : "false");
    b.addEventListener("click", () => {
      for (const other of buttons) other.setAttribute("aria-pressed", other === b ? "true" : "false");
      choose(id);
    });
    return b;
  });
  list.append(...buttons);
  section.append(list);
  return section;
}

function botStep(document: Document): HTMLElement {
  const section = el(document, "section", undefined, "import-step");
  section.append(el(document, "h3", t("import.bot.title")), el(document, "p", t("import.bot.why"), "muted"));
  const portal = el(document, "a", t("import.bot.portal"));
  portal.href = PORTAL_URL;
  portal.target = "_blank";
  portal.rel = NOOPENER;
  const portalLine = el(document, "p");
  portalLine.append(portal);
  section.append(portalLine);
  const steps = el(document, "ol", undefined, "import-bot-steps");
  // One translated block: "1) ... 2) ..." becomes one list item per step.
  for (const line of t("import.bot.steps").split(/\s*\d+\)\s+/)) if (line.trim()) steps.append(el(document, "li", line.trim()));
  section.append(steps);
  const appId = el(document, "input");
  appId.inputMode = "numeric";
  appId.autocomplete = "off";
  const link = el(document, "a", t("import.bot.invite"));
  link.target = "_blank";
  link.rel = NOOPENER;
  link.hidden = true;
  appId.addEventListener("input", () => {
    const url = inviteLink(appId.value);
    link.hidden = url === null;
    if (url) link.href = url;
  });
  const linkLine = el(document, "p");
  linkLine.append(link);
  section.append(labelled(document, t("import.bot.appId"), appId), linkLine);
  return section;
}

interface Server { id: string; name: string }
interface CheckResult { bot?: { name?: string }; servers?: Server[] }

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : t("import.error.generic");
}

/** Steps (c) to (e): token, server, notice, agreements, start. */
function connectStep(document: Document, request: ImportRequest, forumUrl: string, onStarted: () => void): HTMLElement {
  const section = el(document, "section", undefined, "import-step");
  section.append(el(document, "h3", t("import.token.title")), el(document, "p", t("import.token.help"), "muted"));
  const token = el(document, "input");
  token.type = "password";
  token.autocomplete = "off";
  token.spellcheck = false;
  const check = button(document, t("import.token.check"));
  const checkStatus = el(document, "p", undefined, "import-status");
  checkStatus.setAttribute("role", "status");
  const server = el(document, "select");
  const rest = el(document, "div", undefined, "import-rest");
  rest.hidden = true;
  check.addEventListener("click", async () => {
    check.disabled = true;
    checkStatus.textContent = "";
    try {
      const out = await request<CheckResult>("/api/admin/import/discord/check", { method: "POST", body: { token: token.value } });
      const servers = out?.servers ?? [];
      server.replaceChildren(...servers.map((s) => { const o = el(document, "option", s.name); o.value = s.id; return o; }));
      checkStatus.textContent = servers.length
        ? t("import.token.ok", { bot: out?.bot?.name ?? "" })
        : t("import.token.noServers", { bot: out?.bot?.name ?? "" });
      rest.hidden = servers.length === 0;
    } catch (error) {
      checkStatus.textContent = errorText(error);
      rest.hidden = true;
    } finally {
      check.disabled = false;
    }
  });
  section.append(labelled(document, t("import.token.label"), token), check, checkStatus);
  rest.append(labelled(document, t("import.server.label"), server), ...agreeParts(document, request, forumUrl, () => ({ token: token.value, guildId: server.value }), onStarted));
  section.append(rest);
  return section;
}

function agreeParts(
  document: Document, request: ImportRequest, forumUrl: string, picked: () => { token: string; guildId: string }, onStarted: () => void,
): HTMLElement[] {
  const optOutBy = new Date(Date.now() + NOTICE_DAYS * 86_400_000);
  const notice = el(document, "textarea", undefined, "import-notice");
  notice.readOnly = true;
  notice.rows = 8;
  notice.value = memberNotice(forumUrl, optOutBy);
  const copy = button(document, t("import.notice.copy"), "button-link");
  copy.addEventListener("click", async () => {
    copy.textContent = (await copyText(globalThis.navigator?.clipboard, notice.value)) ? t("import.notice.copied") : t("import.error.generic");
  });
  const noticeBox = el(document, "div", undefined, "import-notice-box");
  noticeBox.append(el(document, "h3", t("import.notice.title")), el(document, "p", t("import.notice.help"), "muted"), notice, copy);
  const optOut = el(document, "textarea");
  optOut.rows = 4;
  const policy = el(document, "select");
  for (const [value, key] of [["anonymise", "import.optOut.anonymise"], ["skip", "import.optOut.skip"]] as const) {
    const option = el(document, "option", t(key));
    option.value = value;
    policy.append(option);
  }
  const gap = el(document, "input");
  Object.assign(gap, { type: "number", min: "1", max: "72", step: "1", value: "6" });
  const ticks = ([
    ["ownerOfServer", "import.consent.ownerOfServer"], ["membersTold", "import.consent.membersTold"], ["noPrivate", "import.consent.noPrivate"],
  ] as const).map(([name, key]) => {
    const box = el(document, "input");
    box.type = "checkbox";
    box.name = name;
    const label = el(document, "label", undefined, "import-consent");
    label.append(box, el(document, "span", t(key)));
    return { name, box, label };
  });
  const start = button(document, t("import.start"));
  const status = el(document, "p", undefined, "import-status");
  status.setAttribute("role", "status");
  start.addEventListener("click", async () => {
    start.disabled = true;
    try {
      const consent = Object.fromEntries(ticks.map((tick) => [tick.name, tick.box.checked]));
      await request("/api/admin/import/discord/start", {
        method: "POST",
        body: { ...picked(), optOut: optOut.value, optOutPolicy: policy.value, gapHours: Number(gap.value), consent },
      });
      onStarted();
    } catch (error) {
      status.textContent = errorText(error);
      start.disabled = false;
    }
  });
  const consentBox = el(document, "fieldset", undefined, "import-consents");
  consentBox.append(el(document, "legend", t("import.consent.title")), ...ticks.map((tick) => tick.label));
  return [
    noticeBox,
    labelled(document, t("import.optOut.label"), optOut),
    labelled(document, t("import.optOut.policy"), policy),
    labelled(document, t("import.gap.label"), gap),
    consentBox,
    start,
    status,
  ];
}

export function createImportSetup(
  document: Document, request: ImportRequest, forumUrl: string, onStarted: () => void, forumSteps?: ForumSteps,
): HTMLElement {
  const setup = el(document, "div", undefined, "import-setup");
  const rest = el(document, "div");
  const discord = (): HTMLElement[] => [botStep(document), connectStep(document, request, forumUrl, onStarted)];
  rest.append(...discord());
  const choose = (source: string): void => {
    rest.replaceChildren(...(source === "discord" || !forumSteps ? discord() : [forumSteps(source)]));
  };
  setup.append(sourceStep(document, choose, Boolean(forumSteps)), rest);
  return setup;
}
