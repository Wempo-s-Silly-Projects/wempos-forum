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

// The CAPTCHA (owner order, Dec 16): stock Anubis is the only check, and it
// decides everything (api/core/anubis.ts asks it). This file only answers
// "is the CAPTCHA on?".
import { CAPTCHA_MODES, DEFAULT_CAPTCHA_MODE } from "../../constants.ts";

const KNOWN_MODES: ReadonlySet<string> = new Set<string>(Object.values(CAPTCHA_MODES));

// The ONE mode resolver: env CAPTCHA, trimmed and case-folded; unset, empty
// or unrecognised (the retired "altcha" included) falls back to the default
// (anubis). Every captcha decision reads this.
export function captchaMode(env: { readonly CAPTCHA?: unknown } | null | undefined): string {
  const raw = env && typeof env.CAPTCHA === "string" ? env.CAPTCHA.trim().toLowerCase() : "";
  return KNOWN_MODES.has(raw) ? raw : DEFAULT_CAPTCHA_MODE;
}

// True when Anubis really runs: anubis mode AND its Durable Object binding
// (ANUBIS in wrangler.toml). Without the binding (tests, a self-hosted forum
// that left it out) there is no CAPTCHA.
export function captchaConfigured(
  env: { readonly CAPTCHA?: unknown; readonly ANUBIS?: unknown } | null | undefined,
): boolean {
  return captchaMode(env) === CAPTCHA_MODES.ANUBIS && Boolean(env && env.ANUBIS);
}
