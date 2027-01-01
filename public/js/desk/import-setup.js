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

// Before an import runs: where the community is now. For Discord: whose bot,
// which server, what the members were told. Old forums: import-upload.js.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { BACKUPS } from "../import-readers/sources.js";
import { pagesSetup } from "./import-pages.js";
import { nodebbSetup, uploadSetup } from "./import-upload.js";
import { button, copyText, errorText, labelled, muted, picker, statusLine, tick, whileBusy } from "./parts.js";

const PORTAL = "https://discord.com/developers/applications";
// View Channels (1024) and Read Message History (65536): it can only read.
const BOT_PERMISSIONS = 66_560;
const APPLICATION_ID = /^\d{15,25}$/;
const NOTICE_DAYS = 14;
const DAY_MS = 86_400_000;
const ERROR = "import.error.generic";
const NEW_TAB = Object.freeze({ target: "_blank", rel: "noopener noreferrer" });

export function inviteLink(applicationId) {
  const id = applicationId.trim();
  return APPLICATION_ID.test(id) ? `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot&permissions=${BOT_PERMISSIONS}` : null;
}

/** "1) one 2) two" -> ["one", "two"] */
export const numberedSteps = (text) => text.split(/\s*\d+\)\s+/).map((line) => line.trim()).filter(Boolean);

export const tokenField = () => el("input", { type: "password", autocomplete: "off", spellcheck: "false" });

const step = (title, ...body) => el("section", { class: "import-step" }, el("h3", { text: t(title) }), ...body);

/** Ways in that aren't a backup file: { source: { name(), setup(finished, begun) } }, setup being like uploadSetup. */
const OTHER_WAYS = Object.freeze({ pages: { name: () => t("import.pages.source"), setup: pagesSetup } });

/** The steps for one source. `begun` is an import that was cut off. */
export const setupFor = (source, finished, begun) =>
  (Object.hasOwn(OTHER_WAYS, source) ? OTHER_WAYS[source].setup(finished, begun) : uploadSetup(source, finished, begun));

function sourceStep(choose) {
  const buttons = Object.entries({ discord: t("import.source.discord"), ...BACKUPS, ...Object.fromEntries(Object.entries(OTHER_WAYS).map(([source, { name }]) => [source, name()])) }).map(([source, name]) => {
    const one = button(name, "database", () => {
      for (const other of buttons) other.setAttribute("aria-pressed", String(other === one));
      choose(source);
    });
    one.setAttribute("aria-pressed", String(source === "discord"));
    return one;
  });
  return step("import.source.title", el("div", { class: "import-sources" }, buttons));
}

function botStep() {
  const invite = el("a", { ...NEW_TAB, text: t("import.bot.invite"), hidden: true });
  const applicationId = el("input", { inputmode: "numeric", autocomplete: "off", on: { input: ({ target }) => {
    const href = inviteLink(target.value);
    invite.hidden = !href;
    if (href) invite.href = href;
  } } });
  return step("import.bot.title", muted(t("import.bot.why")), el("p", {}, el("a", { ...NEW_TAB, href: PORTAL, text: t("import.bot.portal") })),
    el("ol", { class: "import-bot-steps" }, numberedSteps(t("import.bot.steps")).map((text) => el("li", { text }))),
    labelled("import-field", t("import.bot.appId"), applicationId), el("p", {}, invite));
}

function memberNotice() {
  const words = t("import.notice.text", { url: location.origin, date: new Date(Date.now() + NOTICE_DAYS * DAY_MS).toLocaleDateString() });
  return el("div", { class: "import-notice-box" }, el("h3", { icon: "megaphone", text: t("import.notice.title") }), muted(t("import.notice.help")),
    el("textarea", { class: "import-notice", readOnly: true, rows: 8, "aria-label": t("import.notice.title"), value: words }),
    button(t("import.notice.copy"), "copy", async ({ currentTarget }) => {
      currentTarget.textContent = t(await copyText(words) ? "import.notice.copied" : ERROR);
    }, "button-link"));
}

function agreement(server, started) {
  const optOut = el("textarea", { rows: 4 });
  const optOutPolicy = picker(["anonymise", "skip"].map((choice) => [choice, t(`import.optOut.${choice}`)]));
  const gapHours = el("input", { type: "number", min: 1, max: 72, step: 1, value: "6" });
  const ticks = ["ownerOfServer", "membersTold", "noPrivate"].map((name) => ({ name, ...tick("import-consent", t(`import.consent.${name}`), { name }) }));
  const status = statusLine("import-status");
  const start = button(t("import.start"), "play", () => whileBusy(start, async () => {
    try {
      const consent = Object.fromEntries(ticks.map(({ name, box }) => [name, box.checked]));
      await api("/api/admin/import/discord/start", { method: "POST", body: {
        ...server(), optOut: optOut.value, optOutPolicy: optOutPolicy.value, gapHours: Number(gapHours.value), consent,
      } });
      started();
    } catch (error) {
      status.textContent = errorText(error, ERROR);
    }
  }));
  return [
    memberNotice(),
    labelled("import-field", t("import.optOut.label"), optOut),
    labelled("import-field", t("import.optOut.policy"), optOutPolicy),
    labelled("import-field", t("import.gap.label"), gapHours),
    el("fieldset", { class: "import-consents" }, el("legend", { text: t("import.consent.title") }), ticks.map(({ label }) => label)),
    start, status,
  ];
}

function connectStep(started) {
  const token = tokenField();
  const server = picker([]);
  const status = statusLine("import-status");
  const rest = el("div", { class: "import-rest", hidden: true }, labelled("import-field", t("import.server.label"), server),
    agreement(() => ({ token: token.value, guildId: server.value }), started));
  const check = button(t("import.token.check"), "check", () => whileBusy(check, async () => {
    status.textContent = "";
    rest.hidden = true;
    try {
      const { bot, servers = [] } = await api("/api/admin/import/discord/check", { method: "POST", body: { token: token.value } });
      server.replaceChildren(...servers.map(({ id, name }) => el("option", { value: id, text: name })));
      status.textContent = t(servers.length ? "import.token.ok" : "import.token.noServers", { bot: bot?.name ?? "" });
      rest.hidden = !servers.length;
    } catch (error) {
      status.textContent = errorText(error, ERROR);
    }
  }));
  return step("import.token.title", muted(t("import.token.help")), labelled("import-field", t("import.token.label"), token), check, status, rest);
}

function stepsFor(source, started) {
  if (source === "discord") return [botStep(), connectStep(started)];
  return [setupFor(source, started), ...(source === "nodebb" ? [nodebbSetup(started)] : [])];
}

export function importSetup(started) {
  const steps = el("div", {}, stepsFor("discord", started));
  return el("div", { class: "import-setup" }, sourceStep((source) => steps.replaceChildren(...stepsFor(source, started))), steps);
}
