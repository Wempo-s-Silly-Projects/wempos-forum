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

// Fixed values the worker and the API share: limiter bindings, the CDN the
// browser libraries load from, and the hashes the page's CSP admits.

// Rate-limit scope -> the binding name in wrangler.toml.
export const RATE_LIMIT_BINDINGS = Object.freeze({
  read: "READ_RATE_LIMITER",
  write: "WRITE_RATE_LIMITER",
  "guest-session": "GUEST_SESSION_RATE_LIMITER",
  register: "REGISTER_RATE_LIMITER",
  login: "LOGIN_RATE_LIMITER",
  // The steps after the first of one sign-in with an old forum's password.
  "login-step": "READ_RATE_LIMITER",
  appeal: "LOGIN_RATE_LIMITER",
  totp: "TOTP_RATE_LIMITER",
  setup: "SETUP_RATE_LIMITER",
  "post-write": "POST_WRITE_RATE_LIMITER",
  "password-change": "PASSWORD_CHANGE_RATE_LIMITER",
  report: "REPORT_RATE_LIMITER",
  "avatar-upload": "AVATAR_UPLOAD_RATE_LIMITER",
  "image-upload": "IMAGE_UPLOAD_RATE_LIMITER",
  reaction: "REACTION_RATE_LIMITER",
  // Posts and members of an imported forum becoming ordinary ones (api/packed/wake.js).
  wake: "WRITE_RATE_LIMITER",
  vitals: "READ_RATE_LIMITER",
  "link-preview": "WRITE_RATE_LIMITER",
  "fediverse-lookup": "POST_WRITE_RATE_LIMITER",
  "full-search": "READ_RATE_LIMITER",
  wemposclaude: "WRITE_RATE_LIMITER",
});

// An account younger than this (strictly) wears the new-member chip.
export const NEW_MEMBER_WINDOW_SECONDS = 7 * 24 * 60 * 60;

// Browser libraries come from jsDelivr, pinned with SRI
// (public/js/vendor-cdn.js). Only its /npm/ path is admitted.
export const VENDOR_CDN_SOURCE = "https://cdn.jsdelivr.net/npm/";
// The inline import map in public/index.html, by its exact hash.
export const VENDOR_IMPORT_MAP_HASH = "sha256-P5MXjYLNq0xwX0NLNbEqaCSaY8QnIX4iIvyb7SQR8xU=";
// WaveSurfer's static shadow <style>.
export const WAVESURFER_STYLE_HASH = "sha256-x/KmdM/SGREoWmRNaCGscEMcg0v66RABBc4c26fxqKA=";
// Video embeds load only after the reader presses play.
export const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";

// Real HTML files served as they are (never the app shell).
export const STATIC_HTML_PAGES = Object.freeze(["/offline.html", "/maintenance.html"]);

// The biggest JSON body a route reads unless it asks for more.
export const MAX_JSON_BYTES = 16 * 1024;
