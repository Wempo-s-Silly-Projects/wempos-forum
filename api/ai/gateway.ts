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

// Every Workers AI call goes through Cloudflare AI Gateway so we get usage
// counts in the dashboard. Prompts here are members' posts, so logging is
// pinned OFF on every request (the gateway itself is set to collect_logs
// false too; this is the second lock). Caching is opt-in per call: only
// work where the same input always deserves the same answer (translations)
// asks for it. Billing stays standard Workers AI (free allocation), never
// gateway credits.

import { sha256Hex } from "../core/crypto.ts";

export const AI_GATEWAY_ID = "default";

// Gateway options for an uncached call (moderation, replies, sorting).
export function gatewayOptions(): AiOptions {
  return { gateway: { id: AI_GATEWAY_ID, collectLog: false, skipCache: true } };
}

// Gateway options for a cacheable call. The key is a hash, so no post text
// ends up in the key itself; identical inputs share one cached answer.
export async function cachedGatewayOptions(parts: unknown[], ttlSeconds: number): Promise<AiOptions> {
  const cacheKey = await sha256Hex(JSON.stringify(parts));
  return {
    gateway: { id: AI_GATEWAY_ID, collectLog: false, cacheKey, cacheTtl: ttlSeconds },
  };
}
