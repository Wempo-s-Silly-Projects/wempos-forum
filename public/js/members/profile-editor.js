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

// Changing your own profile, on the settings page: about you, colours, your
// own CSS, a status and a picture.
import { api } from "../core/api.js";
import { el, panel, setMessage } from "../core/dom.js";
import { form, inputField, selectField, submitButton, textareaField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { rerender } from "../core/router.js";
import { AVATAR_MAX_MB, prepareImageUpload } from "../core/upload-prep.js";
import { canCrop, cropPicture } from "./avatar-crop.js";
import { actionButton } from "./bits.js";
import { LAST_PAYMENT, SOCIALS, cleanHandle, inputPattern } from "./socials.js";

const PICTURE_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp"]);
const HEX_PATTERN = "#[0-9a-fA-F]{6}";
const PRONOUNS_PATTERN = "[A-Za-z][A-Za-z \\/\\-]{0,23}";
const EXPIRY = Object.freeze({ never: "expiryNever", "1h": "expiryHour", "4h": "expiryFourHours", today: "expiryToday", week: "expiryWeek" });
const HEADERS = Object.freeze([["", "headerNone"], ["tint", "headerTint"], ["dots", "headerDots"], ["stripes", "headerStripes"], ["grid", "headerGrid"]]);
export const ACCENTS = Object.freeze([
  ["default", "", "colorDefault"], ["forest", "#3f8a63", "colorForest"], ["coral", "#d05f4c", "colorCoral"], ["gold", "#d9a627", "colorGold"],
  ["sky", "#4d8fc4", "colorSky"], ["violet", "#8b6cc4", "colorViolet"], ["rose", "#c95f86", "colorRose"], ["teal", "#3d9aa0", "colorTeal"],
]);

const saveAccent = async (hex) => {
  await api("/api/me", { method: "PATCH", body: { profileAccent: hex } });
  await rerender();
};

// A choice that saves itself has no form around it to say what went wrong.
const saving = (work) => async (event) => {
  try {
    await work(event.target.value);
  } catch (error) {
    setMessage(error.message, true);
  }
};

// ---- drawing it -------------------------------------------------------------------------

const socialField = (social, socials) => {
  const { key, name } = social;
  const field = inputField({
    id: `profile-social-${key}`, name: key, label: name, maxlength: 120, pattern: inputPattern(social), value: socials?.[key] ?? "",
    description: key === "polytoria" ? t("profileEditor.polytoriaHelp") : t("profileEditor.handleHelp", { platform: name }),
  });
  return key === LAST_PAYMENT ? [field, el("p", { class: "muted form-note social-payment-note", text: t("profileEditor.paymentNote") })] : field;
};

const short = (id, name, value, maxlength, more = {}) =>
  inputField({ id, name, label: t(`profileEditor.${name}`), description: t(`profileEditor.${name}Help`), value: value ?? "", maxlength, ...more });

function mainForm({ bio, socials, bannerColor, bannerText, flair, pronouns }) {
  const box = form("profile-editor", [
    textareaField({ id: "profile-bio", name: "bio", label: t("profileEditor.bio"), description: t("profileEditor.bioHelp"), rows: 4, maxlength: 10_000, value: bio ?? "" }),
    ...SOCIALS.flatMap((social) => socialField(social, socials)),
    short("profile-banner-color", "bannerColor", bannerColor, 7),
    short("profile-banner-text", "bannerText", bannerText, 80),
    short("profile-flair", "flair", flair, 32),
    short("profile-pronouns", "pronouns", pronouns, 24, { pattern: PRONOUNS_PATTERN }),
  ], t("profileEditor.save"));
  box.dataset.pronouns = pronouns ?? "";
  return box;
}

const cssEditor = (css) => el("div", { class: "css-editor" },
  el("label", { class: "css-editor-label", for: "profile-css-input", text: t("profileEditor.cssLabel") }),
  el("textarea", { id: "profile-css-input", class: "css-editor-input", data: { cssInput: "true" }, maxlength: 20_000, rows: 6, placeholder: t("profileEditor.cssPlaceholder"), value: css ?? "" }),
  el("p", { class: "form-note", text: t("profileEditor.cssNote") }),
  actionButton("save-profile-css", t("profileEditor.cssSave"), "button button-primary", { icon: "save" }),
  actionButton("clear-profile-css", t("profileEditor.cssRemove"), "button button-quiet", { icon: "trash" }));

function accentPicker(now) {
  const swatch = ([name, hex, key]) => {
    const label = t(`profileEditor.${key}`);
    return el("button", {
      type: "button", class: `accent-swatch accent-${name}`, data: { action: "set-profile-accent", accent: hex },
      "aria-label": t("profileEditor.colorNamed", { name: label }), title: label, "aria-pressed": String(hex === now),
    });
  };
  return el("div", { class: "accent-picker" },
    el("p", { class: "accent-picker-label", text: t("profileEditor.colorTitle") }),
    ACCENTS.map(swatch),
    el("input", {
      type: "text", class: "accent-color-input", maxlength: 7, pattern: HEX_PATTERN, autocomplete: "off", spellcheck: "false", value: now,
      "aria-label": t("profileEditor.customColor"), title: t("profileEditor.customColorTitle"), on: { change: saving(saveAccent) },
    }));
}

const headerPicker = (now) => el("div", { class: "profile2-header-picker" },
  el("label", { for: "profile2-header-style", text: t("profile2.headerLabel") }),
  el("select", {
    id: "profile2-header-style", value: now, on: {
      change: saving(async (style) => {
        await api("/api/me/profile-header", { method: "PUT", body: { style } });
        await rerender();
      }),
    },
  }, HEADERS.map(([value, key]) => el("option", { value, text: t(`profile2.${key}`) }))));

export function editorPanel(profile) {
  const box = panel({ icon: "pen", text: t("profileEditor.title") }, "", mainForm(profile), cssEditor(profile.customCssRaw),
    accentPicker((profile.profileAccent ?? "").toLowerCase()), headerPicker(profile.profileHeader ?? ""));
  box.classList.add("profile-editor-panel");
  import("./profile-colours.js").then(({ improveColours }) => improveColours(box)).catch((error) => console.warn("No colour picker:", error));
  return box;
}

export function statusPanel({ status }) {
  const box = form("profile-status", [
    inputField({ id: "status-emoji", name: "statusEmoji", label: t("status.emojiLabel"), maxlength: 16, value: status?.emoji ?? "" }),
    inputField({ id: "status-text", name: "statusText", label: t("status.textLabel"), maxlength: 60, value: status?.text ?? "" }),
    selectField({ id: "status-expiry", name: "statusExpiry", label: t("status.expiryLabel"), options: Object.entries(EXPIRY).map(([value, key]) => ({ value, label: t(`status.${key}`) })) }),
    el("div", { class: "form-actions" }, submitButton(t("status.save")),
      status && actionButton("profile-status-clear", t("status.clear"), "button button-quiet status-clear", { icon: "x" })),
  ]);
  box.classList.add("profile-status-form");
  return panel({ icon: "smile", text: t("status.label") }, "", box);
}

export const picturePanel = () => panel({ icon: "image", text: t("profile.pictureTitle") }, t("profile.pictureNote"), form("avatar", [
  inputField({ id: "profile-avatar", name: "avatar", label: t("profile.pictureLabel"), type: "file", accept: PICTURE_TYPES.join(","), required: true }),
], t("profile.uploadPicture")));

// ---- saving it ----------------------------------------------------------------------------

async function saveProfile(sent, text) {
  const socials = {};
  for (const { key, name, pattern } of SOCIALS) {
    const handle = cleanHandle(key, text(key));
    if (handle && !pattern.test(handle)) throw new Error(t("profile.invalidHandle", { platform: name }));
    socials[key] = handle || null;
  }
  // Pronouns go first: when the server doesn't take them, nothing is saved.
  const pronouns = text("pronouns").trim();
  if (pronouns !== sent.dataset.pronouns) await api("/api/me/pronouns", { method: "PUT", body: { pronouns } });
  await api("/api/me", {
    method: "PATCH",
    body: { bio: text("bio"), socials, bannerColor: text("bannerColor").trim().toLowerCase(), bannerText: text("bannerText").trim(), flair: text("flair").trim() },
  });
  await rerender();
  setMessage(t("profile.updated"));
}

async function saveStatus(_sent, text) {
  await api("/api/me/status", {
    method: "PUT",
    // "Today" ends at the member's midnight, not the server's.
    body: { text: text("statusText").trim(), emoji: text("statusEmoji").trim(), expiry: text("statusExpiry"), tzOffset: new Date().getTimezoneOffset() },
  });
  await rerender();
  setMessage();
}

async function clearStatus() {
  await api("/api/me/status", { method: "DELETE" });
  await rerender();
}

async function savePicture(_sent, _text, values) {
  const picked = values.get("avatar");
  const square = canCrop(picked) ? await cropPicture(picked) : picked;
  if (!square) {
    setMessage();
    return;
  }
  const name = picked.name || "avatar";
  const ready = await prepareImageUpload(new File([square], name, { type: square.type }), {
    accept: PICTURE_TYPES, maxSizeMB: AVATAR_MAX_MB, wrongType: () => t("errors.imageTypeUpload"),
  });
  const upload = new FormData();
  upload.append("avatar", ready, name);
  await api("/api/me/avatar", { method: "POST", body: upload });
  await rerender();
  setMessage(t("profile.pictureUpdated"));
}

async function saveCss(button) {
  const { value } = button.closest(".css-editor").querySelector("[data-css-input]");
  if (!value.trim()) {
    setMessage(t("profile.cssEmpty"), true);
    return;
  }
  const answer = await api("/api/me/css", { method: "POST", body: value });
  // Staff don't wait for a review.
  if (answer?.approved) await rerender();
  setMessage(t(answer?.approved ? "profile.cssLive" : "profile.cssSaved"));
}

async function clearCss() {
  await api("/api/me/css", { method: "DELETE" });
  await rerender();
  setMessage(t("profile.cssRemoved"));
}

export const ACTIONS = {
  "profile-status-clear": clearStatus,
  "save-profile-css": saveCss,
  "clear-profile-css": clearCss,
  "set-profile-accent": ({ dataset: { accent } }) => saveAccent(accent),
};
export const FORMS = { "profile-editor": saveProfile, "profile-status": saveStatus, avatar: savePicture };
