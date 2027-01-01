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

// Members: signing in, profiles, settings, notifications and kid accounts.
import { api } from "../core/api.js";
import { rememberPlace } from "../core/arrive.js";
import { on } from "../core/bus.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn, setting } from "../core/site.js";
import { state } from "../core/state.js";

const modules = [
  [() => import("./sign-in.js"), {
    pages: ["signin", "setup"], forms: ["signin", "signin-totp", "password-forgot", "password-reset", "setup"],
  }],
  [() => import("./sign-up.js"), { pages: ["register"], forms: ["signup"] }],
  [() => import("./app-signin.js"), { pages: ["app-signin"], actions: ["app-signin-yes", "app-signin-no"], forms: ["app-signin-desk"] }],
  [() => import("./kids.js"), { pages: ["kids-consent", "kids-setup", "kids-parent", "kids-review"] }],
  [() => import("./banned.js"), { pages: ["banned"], forms: ["ban-appeal"] }],
  [() => import("./settings.js"), { pages: ["settings"] }],
  [() => import("./account.js"), { actions: ["download-my-data"], forms: ["accounts-v2-upgrade", "delete-account"] }],
  [() => import("./security.js"), {
    actions: ["sessions-sign-out-others"], forms: ["password", "recovery-email", "recovery-email-remove"],
  }],
  [() => import("./two-step.js"), {
    actions: ["backup-generate-ask"], forms: ["totp-setup", "totp-confirm", "totp-disable", "totp-backups-generate"],
  }],
  [() => import("./passkeys.js"), { actions: ["passkey-sign-in", "passkey-remove"], forms: ["passkey-add"] }],
  [() => import("./privacy.js"), { actions: ["presence-invisible"] }],
  [() => import("./ownership.js"), {
    pages: ["recover-owner"], actions: ["ownership-cancel"], forms: ["ownership-offer", "ownership-accept", "owner-recovery"],
  }],
  [() => import("./mod-notices.js"), { forms: ["case-appeal"] }],
  [() => import("./profile.js"), { pages: ["profile"], actions: ["profile-pin", "profile-unpin"] }],
  [() => import("./profile-editor.js"), {
    actions: ["profile-status-clear", "save-profile-css", "clear-profile-css", "set-profile-accent"], forms: ["profile-editor", "profile-status", "avatar"],
  }],
  [() => import("./people.js"), { actions: ["toggle-follow", "unfollow-user", "block-user", "unblock-user"] }],
  [() => import("./wall.js"), { actions: ["wall-pin", "wall-unpin"], forms: ["wall-post"] }],
  [() => import("./notifications.js"), {
    pages: ["notifications"], actions: ["open-notification", "open-notification-thread", "mark-notifications-read"],
  }],
];

// Spots on other areas' pages that are ours to fill.
const PLACES = {
  async "home-access"(box) {
    const [{ homeAccess }, setup] = await Promise.all([import("./sign-in.js"), api("/api/setup/status")]);
    const door = homeAccess(setup, state.user);
    if (door) box.replaceChildren(door);
  },
  async newcomer(box) {
    if (state.user) (await import("./newcomer.js")).fillNewcomer(box, state.user);
  },
  async "showcase-gallery"(box) {
    await (await import("./showcase.js")).fillGallery(box);
  },
  "settings-link"(box) {
    if (state.user) box.replaceChildren(el("p", { class: "settings-home-link" }, el("a", { href: "/?settings", "data-app-link": "", text: t("settings.title") })));
  },
};

const showNotices = async () => (await import("./mod-notices.js")).showNotices();

let cards = null;
let greeted = false;
let checkedFor = null; // whose phone notifications were looked at, 0 for a guest

function onStart() {
  on("place", (name, box) => {
    if (Object.hasOwn(PLACES, name)) Promise.resolve(PLACES[name](box)).catch((error) => console.error("Members:", error));
  });
  on("post-opened", () => { if (!state.user) rememberPlace(location.pathname); });
  // The server won't take posts until the warning is read.
  on("warning", showNotices);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cards?.closeCard();
  });
  if (setting("android_app_url") || setting("ios_app_url")) {
    import("./app-banner.js").then(({ showAppBanner }) => showAppBanner()).catch((error) => console.warn("App banner:", error));
  }
}

// Only a browser that once said yes can have notifications on.
async function checkPush(id) {
  if (checkedFor === id || globalThis.Notification?.permission !== "granted") return;
  checkedFor = id;
  await (await import("./push-device.js")).keepFresh();
}

/** What waits for a member is shown once per visit, on top of whatever page they came in on. */
async function onSession(user) {
  checkPush(user?.id ?? 0).catch((error) => console.warn("Phone notifications:", error));
  if (!user || greeted) return;
  greeted = true;
  await Promise.all([
    showNotices(),
    // Only an account still on the old system has anything to see there.
    user.accountsV2?.version === 1 && import("./account.js").then(({ showUpgradeBanner }) => showUpgradeBanner(user.accountsV2)),
    user.facts && import("./about-you.js").then(({ showFactsBar }) => showFactsBar(user.facts)),
    user.askFediverse && import("./privacy.js").then(({ showFediverseAsk }) => showFediverseAsk()),
  ]);
}

async function onSignOut() {
  greeted = false;
  document.querySelector(".fediverse-ask")?.remove();
  cards?.closeCard({ focus: false });
  cards?.forgetCards();
  (await import("./newcomer.js")).forgetNewcomer();
  (await import("./mod-notices.js")).clearNotices();
  if (globalThis.Notification?.permission === "granted") await (await import("./push-device.js")).forgetDevice();
}

const plain = (event) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.defaultPrevented;

/** A name or picture on a post opens a small card instead of the profile (module user-card). */
function onClick(event) {
  cards?.closeIfOutside(event.target);
  if (!plain(event) || !moduleOptedIn("user-card")) return false;
  const trigger = event.target.closest(".post-author a.author-name, .post-author img");
  const username = trigger?.closest(".post-author").querySelector(".author-name")?.textContent.trim();
  if (!username) return false;
  event.preventDefault();
  import("./user-card.js").then((module) => {
    cards = module;
    return module.toggleCard(trigger, username);
  });
  return true;
}

/** Signing in or up brings a guest back here. A post has to be there first (post-opened), and so does a board. */
function afterPage() {
  if (!state.user && !["post", "not-found"].includes(state.page?.name)) rememberPlace(location.pathname);
}

export default { modules, onStart, onSession, onSignOut, onClick, afterPage };
