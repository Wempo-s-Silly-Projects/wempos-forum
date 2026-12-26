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

// Where the forum starts in the browser.
import chat from "./chat/index.js";
import { startServiceWorker, watchBuild } from "./core/build.js";
import { on } from "./core/bus.js";
import { ACTIONS as questionActions } from "./core/dialogs.js";
import { main } from "./core/dom.js";
import { forgetCustomEmoji, loadCustomEmoji, onCustomEmoji, upgradeEmoji } from "./core/emoji.js";
import { i18nReady } from "./core/i18n.js";
import { forgetInvite } from "./core/invite.js";
import { startKeys } from "./core/keys.js";
import { onLive, startLive } from "./core/live.js";
import { setUnread, signOut, startNav } from "./core/nav.js";
import { createRegistry } from "./core/pages.js";
import { startHidingHeader } from "./core/polish.js";
import { forgetPolls } from "./core/poll.js";
import { navigate, showAlone, showStartFailure, startHandlers, startPages } from "./core/router.js";
import { loadBanner, paintBetaStrip, paintLegalLinks, paintNotice, paintSourceLink, startSkipLink } from "./core/shell.js";
import { redeemTicket, refusedPanel } from "./core/sign-in-ticket.js";
import { state } from "./core/state.js";
import { startIconBadge, startTabSync } from "./core/tabs.js";
import { reportError, startVitals, watchErrors } from "./core/telemetry.js";
import { startTheme } from "./core/theme.js";
import { startTooltips } from "./core/tooltips.js";
import desk from "./desk/index.js";
import fun from "./fun/index.js";
import members from "./members/index.js";
import read from "./read/index.js";
import text from "./text/index.js";
import write from "./write/index.js";

const areas = createRegistry([read, write, members, desk, chat, fun, text], {
  onHookError(hook, error) {
    console.error(`${hook}:`, error);
    reportError("unhandled-rejection", error);
  },
});

// Drafts, read marks, picks: they leave with the member. How the device looks stays.
async function forgetMember() {
  for (const forget of [forgetPolls, forgetCustomEmoji, forgetInvite]) forget();
  await areas.tell("onSignOut");
}

// Nice to have: the forum works without them.
const quietly = (work) => work.catch((error) => console.warn("Skipped:", error));

function followUnread() {
  const show = (count) => { if (state.user && count !== state.unread) setUnread(count); };
  on("remote-unread", (source, count) => { if (source === "notifications") show(count); });
  onLive("unread", ({ count }) => show(count));
  // Signed out in another tab: this one has nothing left to show.
  on("remote-signout", () => location.reload());
}

async function start() {
  paintSourceLink();
  paintNotice();
  startSkipLink();
  await i18nReady();
  paintBetaStrip();
  paintLegalLinks();
  startHandlers(areas, { ...questionActions, logout: () => signOut(forgetMember) });
  startTheme();
  startIconBadge();
  startTabSync();
  startLive();
  startNav();
  followUnread();
  quietly(loadBanner());
  quietly(watchBuild());
  quietly(startServiceWorker());
  areas.tell("onStart");
  const { outcome, error } = await redeemTicket();
  if (outcome === "banned") {
    const { reason, expiresAt, caseId } = error;
    await showAlone("banned", { reason, expiresAt, caseId });
    return;
  }
  if (outcome === "refused") {
    main().replaceChildren(refusedPanel());
    return;
  }
  onCustomEmoji(() => upgradeEmoji(document));
  loadCustomEmoji();
  startPages();
  quietly(startVitals());
  startKeys({ navigate });
  startHidingHeader();
  startTooltips();
}

watchErrors();
start().catch(showStartFailure);
