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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-client.json (docs/typescript.md)
// Beta warning (owner ask 2026-12-17): beta.wempos-forum.com is built from
// main and can break at any time, so every page there wears a red strip with
// dark-red diagonal stripes sliding across it. It keys on the hostname, so
// production (wempos-forum.com, built from release) never paints it. Not
// dismissible on purpose. Text rides textContent, never HTML.
import { t } from "./i18n.ts";

export const BETA_HOST = "beta.wempos-forum.com";

export const isBetaHost = (host) => String(host ?? "").toLowerCase() === BETA_HOST;

// paintBetaBanner(doc, host) -> the strip, or null off beta.
export function paintBetaBanner(doc = globalThis.document, host = globalThis.location?.hostname) {
  if (!doc?.body || !isBetaHost(host)) return null;
  const existing = doc.querySelector(".beta-banner");
  if (existing) return existing;
  const bar = doc.createElement("div");
  bar.className = "beta-banner";
  bar.setAttribute("role", "note");
  const text = doc.createElement("strong");
  text.className = "beta-banner-text";
  text.textContent = t("app.betaBanner");
  bar.append(text);
  doc.body.prepend(bar);
  return bar;
}
