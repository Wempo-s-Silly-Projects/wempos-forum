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

// The account itself: moving it to Accounts v2, taking your data with you and
// deleting it.
import { api, apiAll, setCsrfToken } from "../core/api.js";
import { askFirst, closeQuestion } from "../core/dialogs.js";
import { el, panel, setMessage } from "../core/dom.js";
import { form, inputField } from "../core/forms.js";
import { currentLocale, t } from "../core/i18n.js";
import { navigate, rerender } from "../core/router.js";
import { setting } from "../core/site.js";

// ---- Accounts v2 ----------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const isOld = (status) => Number(status?.version) === 1;

/** Whole days until the deadline, rounded up, so the last afternoon still says 1. */
export const daysLeft = (deadline, now = Date.now()) => Math.max(0, Math.ceil((deadline * 1000 - now) / DAY_MS)) || 0;

/** The last whole day to upgrade: the second before the deadline, the same day for every reader. */
export const lastDay = (deadline, locale = currentLocale()) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "America/New_York" }).format(deadline * 1000 - 1000);

const isLate = (status) => Boolean(status.deadlinePassed) || daysLeft(status.deadline) === 0;

function whatsNew(status) {
  const perk = (text, extra = "") => el("li", { class: `accounts-v2-perk${extra}`, text });
  return el("details", { class: "accounts-v2-whats-new" }, el("summary", { text: t("accountsV2.whatsNew") }), el("ul", {},
    // Only while it can still be earned.
    !status.deadlinePassed && perk(t("accountsV2.perkBadge", { date: lastDay(status.deadline) }), " accounts-v2-perk-badge"),
    perk(t("accountsV2.perkPassword")), perk(t("accountsV2.perkFirst"))));
}

/** On top of the page, once per page load, while the account is still on the old system. */
export function showUpgradeBanner(status) {
  if (!isOld(status) || document.querySelector(".accounts-v2-banner")) return;
  const text = isLate(status)
    ? t("accountsV2.bannerLimited")
    : t("accountsV2.bannerCountdown", { date: lastDay(status.deadline), count: daysLeft(status.deadline) });
  const bar = el("div", { class: "accounts-v2-banner", role: "status" },
    el("span", { text }),
    el("a", { class: "button button-primary", icon: "sparkles", href: "/?settings", text: t("accountsV2.upgradeButton") }),
    el("button", { type: "button", class: "button button-secondary", icon: "x", text: t("accountsV2.dismiss"), on: { click: () => bar.remove() } }),
    whatsNew(status));
  document.body.prepend(bar);
}

export function upgradePanel(status) {
  if (!status) return null;
  const old = isOld(status);
  const note = old ? (isLate(status) ? t("accountsV2.panelNoteLate") : t("accountsV2.panelNote", { date: lastDay(status.deadline) })) : t("accountsV2.panelDone");
  const password = { type: "password", required: true, maxlength: 128 };
  const box = panel({ icon: "sparkles", text: t("accountsV2.panelTitle") }, note, whatsNew(status), old && form("accounts-v2-upgrade", [
    inputField({ id: "accounts-v2-current", name: "currentPassword", label: t("feed.currentPassword"), autocomplete: "current-password", ...password }),
    inputField({
      id: "accounts-v2-new", name: "newPassword", label: t("feed.newPassword"), autocomplete: "new-password", minlength: setting("min_password_length"), ...password,
    }),
  ], t("accountsV2.upgradeButton")));
  box.classList.add("accounts-v2-panel");
  return box;
}

async function upgrade(_sent, text) {
  await api("/api/me/accounts-v2/upgrade", { method: "POST", body: { currentPassword: text("currentPassword"), newPassword: text("newPassword") } });
  document.querySelector(".accounts-v2-banner")?.remove();
  await rerender();
  setMessage(t("accountsV2.upgraded"));
}

// ---- taking your data with you ------------------------------------------------------------

const FILE_NAME = "wempos-forum-data.zip";
// Some browsers read the file a moment after the click.
const KEEP_FILE_MS = 1000;
const UPLOAD_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const EXTENSIONS = Object.freeze({ "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "application/x-poly-world": ".poly" });
const extension = (type) => EXTENSIONS[type] ?? ".img";

/** Everything in data.json, and the parts people look for in files of their own. */
export function exportFiles(data) {
  const posts = data?.posts ?? [];
  const isReply = ({ parentId }) => parentId !== null && parentId !== undefined;
  const files = {
    data, profile: { profile: data?.profile ?? null, settings: data?.settings ?? null },
    posts: posts.filter((post) => !isReply(post)), replies: posts.filter(isReply), "chat-messages": data?.chatMessages ?? [], "direct-messages": data?.directMessages ?? [],
  };
  return Object.entries(files).map(([name, content]) => ({ name: `${name}.json`, input: JSON.stringify(content, null, 2) }));
}

/** The member's own pictures and nothing else: [{ path, name }]. */
export function exportPictures(data) {
  const uploads = (data?.uploads ?? []).filter(({ id }) => UPLOAD_ID.test(id))
    .map(({ id, mime }) => ({ path: `/api/attachments/${id}?raw=1`, name: `images/uploads/${id}${extension(mime)}` }));
  const { id, avatarStatus } = data?.profile ?? {};
  return Number.isSafeInteger(id) && id > 0 && avatarStatus ? [...uploads, { path: `/api/avatars/${id}?raw=1`, name: "images/avatar" }] : uploads;
}

export function exportPanel() {
  const box = panel({ icon: "download", text: t("settings.dataTitle") }, t("data.zipNote"),
    el("button", { type: "button", class: "button button-secondary", icon: "download", data: { action: "download-my-data" }, text: t("settings.dataDownload") }),
    el("p", { class: "muted", text: t("settings.vitalsNote") }));
  box.classList.add("data-export-panel");
  return box;
}

async function pictureFiles(plan) {
  const answers = await apiAll(plan.map(({ path }) => [path, { as: "blob" }]));
  return plan.flatMap(({ name }, index) => {
    const { value: blob } = answers[index];
    // One that's gone by now is left out.
    if (!blob) return [];
    return [{ name: name.endsWith("/avatar") ? name + extension(blob.type) : name, input: blob }];
  });
}

function save(blob) {
  const url = URL.createObjectURL(blob);
  const link = el("a", { href: url, download: FILE_NAME, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_FILE_MS);
}

async function takeData(button) {
  button.disabled = true;
  setMessage(t("settings.dataPreparing"));
  try {
    const data = await api("/api/me/export");
    const plan = exportPictures(data);
    const [{ downloadZip }, pictures] = await Promise.all([import("/js/vendor/client-zip.js"), pictureFiles(plan)]);
    save(await downloadZip([...exportFiles(data), ...pictures]).blob());
    const missing = plan.length - pictures.length;
    setMessage(missing > 0 ? t("data.imagesMissing", { count: missing }) : t("data.zipReady"));
  } finally {
    button.disabled = false;
  }
}

// ---- deleting it ------------------------------------------------------------------------------

export const deletePanel = () => panel({ icon: "trash", text: t("feed.deleteAccountTitle") }, t("feed.deleteAccountNote"),
  form("delete-account", [inputField({
    id: "delete-account-password", name: "currentPassword", label: t("feed.currentPassword"), type: "password", autocomplete: "current-password", required: true, maxlength: 128,
  }), el("button", { type: "submit", class: "button button-danger", icon: "trash", text: t("feed.deleteAccount") })]));

const askToDelete = (_sent, text) => askFirst(t("profile.deleteAccountTitle"), t("profile.deleteAccountBody"), "delete", async () => {
  await api("/api/me/delete", { method: "POST", body: { currentPassword: text("currentPassword") } });
  setCsrfToken("");
  closeQuestion();
  await navigate("/");
  setMessage(t("profile.accountDeleted"));
});

export const ACTIONS = { "download-my-data": takeData };
export const FORMS = { "accounts-v2-upgrade": upgrade, "delete-account": askToDelete };
