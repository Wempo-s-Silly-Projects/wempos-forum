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

// Which captcha the forum runs. CAPTCHA = "anubis" (the default) serves
// upstream's browser challenge to everyone; "altcha" keeps Anubis for
// browsers and gives native clients that declare themselves the Altcha
// proof-of-work instead (docs/native-clients.md); "off" is for local dev and
// self-hosting. Altcha was retired with the custom captcha (Dec 16) and came
// back only as the native-client gate.

export const CAPTCHA_MODES = Object.freeze({ ANUBIS: "anubis", ALTCHA: "altcha", OFF: "off" });
export const DEFAULT_CAPTCHA_MODE = CAPTCHA_MODES.ANUBIS;

const KNOWN = new Set(Object.values(CAPTCHA_MODES));

/** The configured mode; anything unknown reads as the default. */
export function captchaMode(env) {
  const raw = typeof env?.CAPTCHA === "string" ? env.CAPTCHA.trim().toLowerCase() : "";
  return KNOWN.has(raw) ? raw : DEFAULT_CAPTCHA_MODE;
}

/**
 * Anubis is usable and its Durable Object is bound. In altcha mode Anubis
 * still guards browsers and undeclared callers; only a declared native
 * client's gate switches to Altcha (api/core/altcha.js), so both must be
 * running for the mode to mean what the docs say.
 */
export function captchaConfigured(env) {
  const mode = captchaMode(env);
  return (mode === CAPTCHA_MODES.ANUBIS || mode === CAPTCHA_MODES.ALTCHA) && Boolean(env?.ANUBIS);
}

/**
 * The altcha mode is on and its HMAC secret is set. Without the secret the
 * gate stays quietly off and declared clients fall back to Anubis's own
 * answer — the same place they were before this mode existed.
 */
export function altchaConfigured(env) {
  return captchaMode(env) === CAPTCHA_MODES.ALTCHA && typeof env?.ALTCHA_SECRET === "string" && Boolean(env.ALTCHA_SECRET);
}
