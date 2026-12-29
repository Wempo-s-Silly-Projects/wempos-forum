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

// The forum's AI agents (MCP agent writes, api/core/agent-auth.ts):
// WemposClaude and WempoGPT share the same powers (owner, 2026-12-20). The
// renderer chips these usernames with an "AI" badge (post cards, user cards,
// profiles), and the staff desk chips the flags they file, so nobody mistakes
// an agent for a person. Exact, case-sensitive stored usernames.
import { t } from "./i18n.ts";

export const BOT_USERNAMES = Object.freeze(["WemposClaude", "WempoGPT"]);

export const isBotUsername = (username: unknown): boolean =>
  typeof username === "string" && BOT_USERNAMES.includes(username);

// Which agent filed an AutoMod row: their reasons start with the agent's name
// ("WempoGPT first pass ...", "WemposClaude review ..."; api/automod.ts,
// api/ai/clef-sorter.ts). Null for the rule-based AutoMod.
const AI_REASON = /^(WemposClaude|WempoGPT)\b/;
export const aiAgentForReason = (reason: unknown): string | null =>
  typeof reason === "string" ? AI_REASON.exec(reason)?.[1] ?? null : null;

/** The "AI" chip, with a tooltip saying it's an agent, not a person. */
export function createAiBadge(doc: Document): HTMLElement {
  const badge = doc.createElement("span");
  badge.className = "role-badge role-badge-bot";
  badge.textContent = t("render.roleAi");
  badge.title = t("render.roleAiTitle");
  return badge;
}
