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

// Welcome banner (Discourse-parity D11, docs/modules.md): a dismissible
// banner at the top of home for guests and new members (api/welcome.ts
// decides who). Opt-in module "welcome", off by default. Plain text only:
// Discourse's GHSA-5mm6-j5vq-6884 painted the member's name as HTML, so here
// the name goes through t() and textContent, never markup. Dismissing hides
// this exact text in this browser; new text from staff shows again.
import { api } from "./api.ts";
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const WELCOME_MODULE = "welcome";
export const WELCOME_DISMISS_KEY = "wempo:welcome-banner-dismissed";

export interface WelcomeData { text?: unknown; name?: unknown }
type WelcomeStorage = Pick<Storage, "getItem" | "setItem"> | null | undefined;

function safeStorage(storage: WelcomeStorage): WelcomeStorage {
  try { return storage ?? globalThis.localStorage ?? null; } catch { return null; }
}

function dismissed(store: WelcomeStorage): string | null {
  try { return store?.getItem(WELCOME_DISMISS_KEY) ?? null; } catch { return null; }
}

// welcomeText(banner) -> what the banner says: staff text when set, else our
// own line (with the member's name for members).
export function welcomeText(banner: WelcomeData | null | undefined): string {
  const custom = typeof banner?.text === "string" ? banner.text.trim() : "";
  if (custom) return custom;
  const name = typeof banner?.name === "string" ? banner.name : "";
  return name ? t("welcome.bannerMember", { name }) : t("welcome.bannerGuest");
}

// paintWelcomeBanner(doc, slot, banner, storage) -> the banner, or null when
// there is none or this text was dismissed.
export function paintWelcomeBanner(doc: Document, slot: ParentNode | null | undefined, banner: WelcomeData | null, storage?: WelcomeStorage): HTMLElement | null {
  slot?.querySelector?.(".welcome-banner")?.remove();
  const store = safeStorage(storage);
  if (!banner || !slot) return null;
  const text = welcomeText(banner);
  if (dismissed(store) === text) return null;
  const box = doc.createElement("aside");
  box.className = "welcome-banner";
  box.setAttribute("aria-label", t("welcome.label"));
  const line = doc.createElement("p");
  line.className = "welcome-banner-text";
  line.textContent = text;
  const close = doc.createElement("button");
  close.type = "button";
  close.className = "button button-quiet welcome-banner-dismiss";
  close.textContent = t("banner.dismiss");
  close.addEventListener("click", () => {
    try { store?.setItem(WELCOME_DISMISS_KEY, text); } catch { /* private mode: hide for now */ }
    box.remove();
  });
  box.append(line, close);
  slot.append(box);
  return box;
}

// loadWelcomeBanner({ doc, slot, fetcher, storage }) -> the banner this
// viewer gets. Off module, a 403 on a login-required forum and network
// trouble all mean no banner.
interface LoadWelcomeOptions {
  doc?: Document;
  slot?: ParentNode | null;
  fetcher?: (path: string) => Promise<unknown>;
  storage?: WelcomeStorage;
}

export async function loadWelcomeBanner({ doc = globalThis.document, slot, fetcher = api, storage }: LoadWelcomeOptions = {}): Promise<WelcomeData | null> {
  if (!siteModuleOptedIn(WELCOME_MODULE, doc)) return null;
  let banner: WelcomeData | null;
  try {
    banner = ((await fetcher("/api/welcome")) as { banner?: WelcomeData | null } | null)?.banner ?? null;
  } catch {
    banner = null;
  }
  paintWelcomeBanner(doc, slot, banner, storage);
  return banner;
}
