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

// Browser side of the site settings (docs/site-settings.md). The worker
// stamps the PUBLIC settings the owner changed into
// <meta name="site-settings" content='{"global_notice":"..."}'>. No meta (or
// a broken one) means every setting is at its default. Nothing here fetches.

export const SITE_SETTINGS_META = "site-settings";

// Mirrors the public entries of SETTINGS in api/core/site-settings.ts
// (pinned equal by tests/site-settings.test.ts).
export const PUBLIC_SETTING_DEFAULTS = Object.freeze({
  global_notice: "",
  enable_markdown_typographer: false,
  login_required: false,
  invite_only: false,
  kid_accounts_enabled: false,
  allow_users_to_hide_profile: false,
  topic_views_heat_low: 0,
  topic_views_heat_medium: 0,
  topic_views_heat_high: 0,
  topic_post_like_heat_low: 0,
  topic_post_like_heat_medium: 0,
  topic_post_like_heat_high: 0,
  tos_url: "/terms",
  privacy_policy_url: "/privacy",
  faq_url: "",
  min_password_length: 12,
  min_username_length: 3,
  max_username_length: 24,
  password_unique_characters: 0,
  top_menu: "latest|new|unread|hot|categories",
  default_homepage: "",
  default_locale: "",
  default_text_size: "normal",
  canned_replies_groups: "staff",
  edit_wiki_post_allowed_groups: "members",
  self_wiki_allowed_groups: "staff",
  discourse_reactions_enabled_reactions: "❤️ 👍 😆 😮 👏 🎊 🤗",
  discourse_reactions_reaction_for_like: "❤️",
});

// Discourse-parity G15: default_text_size (Discourse's names) -> the
// data-text-size value the worker stamps on <html> for devices that never
// picked a size; "" for normal or anything unknown. Lives here because
// worker.ts already shares this file (text-size.js imports i18n).
const SITE_DEFAULT_SIZES = Object.freeze({ larger: "large", largest: "larger" });
export const textSizeAttribute = (setting        )         => (Object.hasOwn(SITE_DEFAULT_SIZES, setting) ? SITE_DEFAULT_SIZES[setting                                   ] : "");

// Legal links (Discourse-parity G16): tos_url, privacy_policy_url, faq_url.
// safeLegalUrl(raw) -> the link to use, or "" when it isn't one: an https://
// URL without credentials, or a same-site path ("/terms"). Never javascript:,
// data:, protocol-relative ("//host") or backslash tricks. The server runs the
// same check before saving and the footer runs it again before painting.
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const URL_CONTROL = /[\u0000-\u0020\u007f\\]/;
export function safeLegalUrl(raw         )         {
  if (typeof raw !== "string") return "";
  const text = raw.trim();
  if (!text || URL_CONTROL.test(text)) return "";
  if (text.startsWith("/")) return text.startsWith("//") ? "" : text;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

export const COPYRIGHT_PATH = "/copyright";
export const TAKE_IT_DOWN_PATH = "/take-it-down";
export const ILLEGAL_REPORT_PATH = "/report-illegal";
// The illegal-content form, with this post named when there is one.
export function illegalReportHref(postId         )         {
  const id = Number(postId);
  return Number.isSafeInteger(id) && id > 0 ? ILLEGAL_REPORT_PATH + "?post=" + id : ILLEGAL_REPORT_PATH;
}

export const LEGAL_LINKS = Object.freeze([
  Object.freeze({ key: "tos_url", labelKey: "shell.terms" }),
  Object.freeze({ key: "privacy_policy_url", labelKey: "shell.privacy" }),
  Object.freeze({ key: "faq_url", labelKey: "shell.faq" }),
]);

// paintLegalLinks(doc, label) adds " · terms · privacy · faq" (only the ones
// set) plus " · copyright · report an intimate image · report illegal content" (always) to the footer line; label(key) translates. Safe to call again.
export function paintLegalLinks(doc           = globalThis.document, label                          = (key) => key)                         {
  const line = doc?.querySelector?.(".site-footer")?.querySelector?.("p");
  if (!line) return null;
  const old = line.querySelector(".legal-links");
  if (old) old.remove();
  const holder = doc.createElement("span");
  holder.className = "legal-links";
  for (const link of LEGAL_LINKS) {
    const href = safeLegalUrl(siteSetting(link.key, doc));
    if (!href) continue;
    holder.append(doc.createTextNode(" · "));
    const anchor = doc.createElement("a");
    anchor.setAttribute("href", href);
    if (!href.startsWith("/")) anchor.setAttribute("rel", "noopener noreferrer"); // i18n-ignore: link relation tokens
    anchor.textContent = label(link.labelKey);
    holder.append(anchor);
  }
  // The copyright/DMCA page is always linked: the law wants the agent's
  // details reachable by the public, so it isn't an owner setting.
  holder.append(doc.createTextNode(" · "));
  const copyright = doc.createElement("a");
  copyright.setAttribute("href", COPYRIGHT_PATH);
  copyright.textContent = label("shell.copyright");
  holder.append(copyright);
  // TAKE IT DOWN (47 USC 223a(a)(2)): a clear and conspicuous link to the
  // intimate-image removal process, on every page, never an owner setting.
  holder.append(doc.createTextNode(" · "));
  const takeItDown = doc.createElement("a");
  takeItDown.setAttribute("href", TAKE_IT_DOWN_PATH);
  takeItDown.textContent = label("shell.takeItDown");
  holder.append(takeItDown);
  // Illegal content (DSA Art. 16, UK Online Safety Act s. 20): anyone can
  // report it from any page, so this link isn't an owner setting either.
  holder.append(doc.createTextNode(" · "));
  const illegal = doc.createElement("a");
  illegal.setAttribute("href", ILLEGAL_REPORT_PATH);
  illegal.textContent = label("shell.reportIllegal");
  holder.append(illegal);
  line.append(holder);
  return holder;
}

export function readSiteSettings(doc                       = globalThis.document)                          {
  try {
    const raw = doc?.querySelector?.(`meta[name="${SITE_SETTINGS_META}"]`)?.getAttribute("content");
    const parsed          = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed                            : {};
  } catch {
    return {};
  }
}

                                                                                                        
                                                                                                                         
                                                    

export function siteSetting                            (key   , doc                       = globalThis.document)                    {
  if (!Object.hasOwn(PUBLIC_SETTING_DEFAULTS, key)) throw new RangeError(`site-settings:unknown:${key}`);
  const stored = readSiteSettings(doc);
  const fallback = PUBLIC_SETTING_DEFAULTS[key]                     ;
  return Object.hasOwn(stored, key) && typeof stored[key] === typeof fallback ? stored[key]                      : fallback;
}

// Discourse's global notice (A3): the owner's one line, on top of every page,
// right under the header. Plain text only (textContent).
// login_required (docs/site-settings.md): pages a guest may still open; any
// other route sends a guest to /signin. The terms, privacy and copyright pages
// stay open: someone signing up must be able to read what they agree to, and
// a copyright owner must be able to find our agent (17 U.S.C. § 512(c)(2)). The worker does the same for a full
// page load, so this only covers in-app navigation.
export const GUEST_ROUTES = Object.freeze(["signin", "setup", "join", "terms", "privacy", "copyright", "take-it-down", "report-illegal",
  "kids-consent", "kids-setup", "kids-parent"]);

export function guestMustSignIn(routeName        , session                                       , doc                       = globalThis.document)          {
  return siteSetting("login_required", doc) === true && !session?.user && !GUEST_ROUTES.includes(routeName);
}

export function paintGlobalNotice(doc           = globalThis.document)                        {
  const text = siteSetting("global_notice", doc).trim();
  const old = doc?.querySelector?.(".global-notice");
  if (old) old.remove();
  const header = doc?.querySelector?.(".site-header");
  if (!text || !header) return null;
  const notice = doc.createElement("div");
  notice.className = "global-notice";
  notice.setAttribute("role", "note");
  notice.textContent = text;
  header.after(notice);
  return notice;
}
