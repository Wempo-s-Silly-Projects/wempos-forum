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

// Which phase of the Multiverse ledger a path belongs to, so the scoreboard
// can say "identity 98%, posts 91%". First matching rule wins.
const RULES = [
  ["analytics", /^\/api\/(analytics|vitals|client-errors|admin\/client-errors|experiments|admin\/experiments|leaderboard|top-lists|rewind)/],
  ["AI", /^\/api\/(automod|admin\/automod|ai|wempogpt|wemposclaude|posts\/[^/]+\/translat|translat|admin\/clef|lookout|link-preview)/],
  ["chat", /^\/api\/(chat|dm|conversations|relay\/chat|wempo-chat|admin\/wempo-chat|chat-link)/],
  ["notifications", /^\/api\/(notifications|me\/notifications|subscriptions|push|board-watch|me\/board-watch|follows|bookmark-reminders)/],
  ["moderation", /^\/api\/(admin\/(reports|cases|bans|silence|threads|appeals|modlog|mod-log|dm-reports|profile-reports|post-approvals|member-approvals|take-it-down|legal-holds|watched-words|screened-urls|filter|bulk|move|post-notices|assignments|whispers|canned|avatars|css|gifs|attachments|emoji|members)|moderation|modlogs|reports|appeals|cases|me\/cases|dsa|take-it-down|posts\/[^/]+\/(report|flag|lock|unlist|hide|restore))/],
  ["admin", /^\/(api\/(admin|site-settings|modules|branding|banner|maintenance|sidebar-links|site-texts|user-fields|invite-codes|about|policy|rules|legal|welcome|composer-messages|board-templates|api-keys|tutorial)|admin|admin-handoff|setup)/],
  ["media", /^\/api\/(attachments|gifs|images|avatars|users\/[^/]+\/avatar|emoji|community-emoji|dm-images|uploads)/],
  ["identity", /^\/(api\/(auth|session|me(\/|$)|account|accounts|passkeys|twofa|totp|recovery|kid|kids|member-facts|users|profiles|u\/|blocks|relay|invites|signup|login|logout|user-cards|user-summary|user-directory)|signin|join|login|register|kids|u\/|users)/],
  ["posts", /^\/(api\/(posts|threads|replies|boards|feed|search|full-search|tags|polls|bookmarks|bookmark-folders|drafts|shared-drafts|wall|permalinks|solved|wiki|published|suggested|list-filter|traditions|saturday-fools)|post\/|c\/|t\/|p\/|tags|search|filter|top|mine|bookmarks|suggestions)/],
];

export const PHASES = ["identity", "posts", "moderation", "media", "admin", "notifications", "chat", "AI", "analytics", "pages and agents"];

export function phaseOf(path) {
  for (const [phase, re] of RULES) if (re.test(path)) return phase;
  return "pages and agents";
}
