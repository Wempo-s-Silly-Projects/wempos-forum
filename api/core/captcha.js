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

// Which captcha the forum runs: CAPTCHA = "anubis" (the default) or "off".

export const CAPTCHA_MODES = Object.freeze({ ANUBIS: "anubis", OFF: "off" });
export const DEFAULT_CAPTCHA_MODE = CAPTCHA_MODES.ANUBIS;

const KNOWN = new Set(Object.values(CAPTCHA_MODES));

/** The configured mode; anything unknown reads as the default. */
export function captchaMode(env) {
  const raw = typeof env?.CAPTCHA === "string" ? env.CAPTCHA.trim().toLowerCase() : "";
  return KNOWN.has(raw) ? raw : DEFAULT_CAPTCHA_MODE;
}

/** Anubis is chosen and its Durable Object is bound. */
export function captchaConfigured(env) {
  return captchaMode(env) === CAPTCHA_MODES.ANUBIS && Boolean(env?.ANUBIS);
}
