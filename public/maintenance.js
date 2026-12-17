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
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo


// The maintenance page (served by worker.ts maintenanceResponse). Two scenes:
// "moving" while the database moves house, "upkeep" for any other downtime.
// English shows at once; the visitor's language follows from /locales.
const LOCALES = ["aa","ab","af","ak","am","an","ar","as","av","ay","az","ba","be","bg","bi","bm","bn","br","bs","ca","ce","ch","co","cr","cs","cv","da","de","dv","dz","ee","el","en","eo","es","et","eu","fa","fi","fil","fr","he","hi","hr","hu","hy","id","it","ja","ko","kw","ms","my","nb","nl","ny","pl","pt","ro","ru","sk","sq","sr-Latn","sr","sv","sw","ta","th","tr","uk","ur","vi","zh-Hans","zh-Hant"];
const SITE_NAME = "Wempo's Forum";
const ENGLISH = {
  "maintenance.movingTitle": "{siteName} is moving your data to a fresh new home:3",
  "maintenance.movingBody": "i'm carefully moving posts, accounts, and data to our new data provider. {siteName} will be back shortly:3",
  "maintenance.checkBack": "Check back soon.",
  "maintenance.upkeepTitle": "we're down for maintenance:(",
  "maintenance.upkeepBody": "the site is temporarily unavailable as we are making things more awesome. we'll be back soon:3",
  "app.reload": "reload",
};

export function pickLocale(wanted, available = LOCALES) {
  for (const tag of wanted) {
    const lower = String(tag).toLowerCase();
    if (lower.startsWith("zh")) return /-(tw|hk|mo|hant)/.test(lower) ? "zh-Hant" : "zh-Hans";
    // sr-Latn-RS -> sr-Latn -> sr
    const parts = lower.split("-");
    for (let size = parts.length; size > 0; size -= 1) {
      const prefix = parts.slice(0, size).join("-");
      const match = available.find((code) => code.toLowerCase() === prefix);
      if (match) return match;
    }
  }
  return "en";
}

export function render(copy, scene, strings) {
  const text = (key) => ((typeof strings[key] === "string" && strings[key]) || ENGLISH[key]).replaceAll("{siteName}", SITE_NAME);
  const moving = scene === "moving";
  const heading = document.createElement("h1");
  heading.textContent = text(moving ? "maintenance.movingTitle" : "maintenance.upkeepTitle");
  const message = document.createElement("p");
  message.textContent = text(moving ? "maintenance.movingBody" : "maintenance.upkeepBody");
  const later = document.createElement("p");
  later.textContent = text("maintenance.checkBack") + " ";
  const retry = document.createElement("a");
  retry.href = "/";
  retry.textContent = text("app.reload");
  later.append(retry);
  copy.replaceChildren(heading, message, later);
}

const copy = typeof document === "undefined" ? null : document.getElementById("copy");
if (copy) {
  const scene = document.body.dataset.scene === "moving" ? "moving" : "upkeep";
  render(copy, scene, ENGLISH);
  const locale = pickLocale(navigator.languages?.length ? navigator.languages : [navigator.language || "en"]);
  if (locale !== "en") {
    fetch("/locales/" + locale + ".json")
      .then((response) => (response.ok ? response.json() : null))
      .then((strings) => {
        if (!strings || typeof strings !== "object") return;
        document.documentElement.lang = locale;
        if (["ar", "fa", "he", "ur", "dv"].includes(locale)) document.documentElement.dir = "rtl";
        render(copy, scene, strings);
      })
      .catch(() => { /* English stays up */ });
  }

  const audio = new Audio("/Gentle%20Stories.mp3");
  audio.loop = true;
  // Browsers block autoplay until the visitor interacts; start on first tap.
  audio.play().catch(() => {
    document.addEventListener("pointerdown", () => { audio.play().catch(() => {}); }, { once: true });
  });
}
