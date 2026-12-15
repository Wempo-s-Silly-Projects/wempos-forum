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

// The CAPTCHA (owner order, Dec 15): Anubis is the only check. ALTCHA, the
// per-form proof of work that ran beside it, is gone. Pages are gated by
// api/core/anubis-gate.mjs; writes that need a CAPTCHA (sign-up, sign-in,
// posts, replies) must carry a valid Anubis pass cookie, checked here.
import { CAPTCHA_MODES, DEFAULT_CAPTCHA_MODE } from "../../constants.mjs";
import { anubisConfigured, hasAnubisPass } from "./anubis-pass.mjs";
import { HttpError } from "./http.mjs";

const KNOWN_MODES = new Set(Object.values(CAPTCHA_MODES));

// The ONE mode resolver: env CAPTCHA, trimmed and case-folded; unset, empty
// or unrecognised (the retired "altcha" included) falls back to the default
// (anubis). Every captcha decision reads this.
export function captchaMode(env) {
  const raw = env && typeof env.CAPTCHA === "string" ? env.CAPTCHA.trim().toLowerCase() : "";
  return KNOWN_MODES.has(raw) ? raw : DEFAULT_CAPTCHA_MODE;
}

// True when Anubis actually runs: anubis mode AND a secret to sign with.
export function captchaConfigured(env) {
  return captchaMode(env) === CAPTCHA_MODES.ANUBIS && anubisConfigured(env);
}

// off mode, or no secret, asks for nothing. Otherwise the request must carry
// a pass cookie bound to its client IP, else 403. The client reloads on this
// code, so the page gate hands the visitor a fresh challenge.
export async function requireCAPTCHA(request, env) {
  if (!captchaConfigured(env)) return;
  if (await hasAnubisPass(request, env)) return;
  throw new HttpError(403, "CAPTCHA is required.");
}
