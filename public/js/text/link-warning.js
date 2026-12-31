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

// "This link may not go where it looks": letters of another alphabet can make
// an address look just like a site you know. The warning shows the real one.
// Honest names in one alphabet (münchen.de, пример.рф, 中国.cn) go straight on.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

const SCRIPTS = [
  "Latin", "Cyrillic", "Greek", "Armenian", "Georgian", "Hebrew", "Arabic", "Thai", "Lao", "Khmer",
  "Devanagari", "Bengali", "Tamil", "Telugu", "Gujarati", "Gurmukhi", "Kannada", "Malayalam", "Sinhala",
  "Ethiopic", "Cherokee", "Han", "Hiragana", "Katakana", "Hangul", "Bopomofo", "Tibetan", "Myanmar",
].map((name) => [name, new RegExp(`\\p{Script=${name}}`, "u")]);
// Chinese, Japanese and Korean really do mix these.
const FINE_TOGETHER = [["Latin", "Han", "Hiragana", "Katakana"], ["Latin", "Han", "Hangul"], ["Latin", "Han", "Bopomofo"]];
// Cyrillic and Greek letters that look Latin, and odd Latin ones that look like plain a to z.
const LOOKS_LATIN = new Set("аеорсухіјѕԁԛԝӏһүɡѵԍοαικνρτυχϲϳ");
const LOOKS_PLAIN = new Set("ɑɡıȷɩʟɪᴀᴄᴅᴇᴊᴋᴍᴏᴘᴛᴜᴠᴡᴢʀʏſƖǀꞵ");

const scriptOf = (letter) => SCRIPTS.find(([, pattern]) => pattern.test(letter))?.[0] ?? "Other";

function isLookalike(label) {
  const letters = label.match(/\p{L}/gu) ?? [];
  const scripts = [...new Set(letters.map(scriptOf))];
  if (scripts.length > 1 && !FINE_TOGETHER.some((set) => scripts.every((name) => set.includes(name)))) return true;
  if (scripts.some((name) => ["Cyrillic", "Greek"].includes(name)) && letters.every((letter) => LOOKS_LATIN.has(letter))) return true;
  return scripts.includes("Latin") && letters.some((letter) => LOOKS_PLAIN.has(letter));
}

/** host: with its real letters, "аррӏе.com", not "xn--80ak6aa92e.com". */
export const looksFake = (host) => host.split(".").some(isLookalike);

/** Whether to warn about "xn--80ak6aa92e.com". When we can't tell, yes. */
export async function isSuspicious(host) {
  try {
    const { toUnicode } = await import("/js/vendor/punycode/punycode.es6.js");
    return looksFake(toUnicode(host));
  } catch {
    return true;
  }
}

async function addDomain(line, host) {
  const { getDomain } = await import("/js/vendor/tldts/index.esm.min.js");
  const domain = getDomain(host);
  if (domain) line.textContent = t("safety.linkWarningDomain", { domain });
}

/** Asks before it goes on; goOn() runs on "continue". Closing it puts the keyboard back on the link. */
export function warn(host, link, goOn) {
  const close = () => {
    warning.remove();
    link.focus();
  };
  const button = (name, picture, label, click) => el("button", { type: "button", class: `button ${name}`, icon: picture, on: { click } }, label);
  const back = button("button-secondary link-warning-back", "arrow-left", t("safety.linkWarningBack"), close);
  const onward = button("button-danger link-warning-continue", "open", t("safety.linkWarningContinue"), () => {
    close();
    goOn();
  });
  const domain = el("p", { class: "link-warning-domain muted" });
  const warning = el("div", {
    class: "link-warning", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "link-warning-title", "aria-describedby": "link-warning-body",
    on: {
      keydown(event) {
        if (event.key === "Escape") close();
        if (event.key !== "Tab") return;
        // There are two buttons; the page behind is out of reach.
        event.preventDefault();
        (document.activeElement === back ? onward : back).focus();
      },
    },
  },
  el("h2", { id: "link-warning-title", class: "link-warning-title" }, t("safety.linkWarningTitle")),
  el("p", { id: "link-warning-body", class: "link-warning-body" }, t("safety.linkWarningBody")),
  el("p", { class: "link-warning-host" }, el("code", { class: "link-warning-ascii" }, host)),
  domain, el("div", { class: "link-warning-actions" }, back, onward));
  document.body.append(warning);
  back.focus();
  // Nice to know; the address above is what counts.
  addDomain(domain, host).catch(() => {});
}
