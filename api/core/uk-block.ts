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

// The UK block (uk_block_enabled, owner switch, OFF by default; docs/site-settings.md).
//
// The UK's Online Safety Act 2023 covers any forum people in the UK can use,
// however small, and wants written risk assessments and a named person behind
// them (https://www.legislation.gov.uk/ukpga/2023/50). If that file can't be
// signed, the honest fallback is not to offer the forum there. While this is
// on, a request whose Cloudflare country is GB gets HTTP 451 (RFC 7725)
// everywhere except the short list below. Not legal advice.
//
// GB is England, Scotland, Wales and Northern Ireland. The Isle of Man (IM),
// Jersey (JE) and Guernsey (GG) have their own country codes and their own
// laws, and the Act doesn't extend to them, so they aren't blocked. Neither is
// a request whose country Cloudflare doesn't know (missing, XX, T1).
//
// Deny by default: worker.ts asks this once, before anything that can answer
// with forum content (and so before every edge cache), and only paths named
// here get through. A new route is blocked without anyone remembering to add
// it; tests/uk-block.test.ts sweeps every path in the source.
//
// Cost: the country and the path are checked first, so nobody outside GB, and
// no allowed path, reads anything. A GB request reads the settings through the
// per-request cache every other gate shares (settingStates in
// site-settings.ts), so it's the same one read the request makes anyway.
//
// Signing in opens nothing to read. Ofcom fined a forum partly because its
// existing UK members could still log in and use it, so a UK session only
// unlocks the export, the delete button and signing out: GET /api/session
// leaves out everything that comes from other members (closedToUkMember()).
import { isAdminHost, adminOrigin } from "../admin-host.ts";
import { LEGAL_CONTACT } from "../legal.ts";
import { readSession } from "./auth.ts";
import { ERROR_CODES } from "./error-codes.ts";
import { HttpError, json, securityHeaders } from "./http.ts";
import { negotiateApiError } from "./problem-details.ts";
import { isAdminOrOwner } from "./roles.ts";
import { visitorCountry } from "./signup-consent.ts";
import { siteOrigin } from "./site.ts";
import { getSetting } from "./site-settings.ts";
import { routeForPath } from "../../src/client/router.ts";

export const UK_BLOCK_SETTING = "uk_block_enabled";
export const UK_COUNTRY = "GB";
const UNAVAILABLE_FOR_LEGAL_REASONS = 451;
const NOINDEX = "noindex, nofollow";
const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": NOINDEX };

const ALLOWED_PATHS: ReadonlySet<string> = new Set([
  // Signing in (password, 2FA, passkey, a password reset). Making an account
  // (/api/auth/register, /consent, /kid-*) is left out on purpose.
  "/signin",
  "/api/session",
  // The page asks this before it draws the form: three yes/no answers.
  "/api/setup/status",
  "/api/branding",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/totp",
  "/api/auth/passkey",
  "/api/auth/passkey/options",
  "/api/auth/sso/redeem",
  "/api/auth/recovery",
  "/api/auth/password/forgot",
  "/api/auth/password/reset",
  // Getting your data and leaving (UK GDPR articles 15, 17 and 20). The
  // buttons live on /?settings, which allowedInUk() checks by route.
  "/api/me/export",
  "/api/me/delete",
  // The rules, copyright notices, TAKE IT DOWN requests and illegal-content reports.
  "/privacy",
  "/terms",
  "/api/legal/privacy",
  "/api/legal/terms",
  "/api/legal/take-it-down",
  "/copyright",
  "/api/legal/copyright",
  "/take-it-down",
  "/api/take-it-down",
  "/report-illegal",
  "/api/illegal-reports",
  "/api/illegal-reports/page",
  "/api/illegal-reports/status",
  "/api/illegal-reports/complaint",
  // The admin host's sign-in trip (api/admin-host.ts): staff only, by its own
  // checks, and it never shows forum content.
  "/admin-handoff/start",
  "/admin-handoff/issue",
  "/admin-handoff/redeem",
  // Wempo Accounts' servers calling this one with the relay token. The
  // country is the data centre's, not a visitor's, and "sign out everywhere"
  // has to keep working. No forum content comes back.
  "/api/relay/password-verify",
  "/api/relay/password-set",
  "/api/relay/session-revoke-all",
  "/api/relay/totp-verify",
  // Static files the pages above load.
  "/styles.css",
  "/responsive.css",
  "/fun.css",
  "/emoji.css",
  "/maintenance.css",
  "/favicon.ico",
  "/og-image.png",
  "/og-image.svg",
  "/sw.js",
  "/offline.html",
]);
const ALLOWED_PREFIXES: readonly string[] = [
  "/js/", "/locales/", "/icons/", "/img/", "/fonts/",
  // The CAPTCHA in front of /signin (api/core/anubis.ts).
  "/.within.website/",
];

// markdown: an agent asking for the text of "/" gets the feed, whatever the
// query says, so /?settings only counts as the settings page without it.
function allowedInUk(url: URL, markdown: boolean): boolean {
  const { pathname } = url;
  if (ALLOWED_PATHS.has(pathname) || ALLOWED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  return pathname === "/" && !markdown && routeForPath(pathname, url.search).name === "settings";
}

// The one call the desk still gets from the UK: the switches themselves.
const SETTINGS_API = "/api/admin/settings";

// The way back in for the owner, and only that: the desk's empty page and the
// site settings call. Posts, reports and members stay closed to staff in the
// UK too. On the admin host the empty page loads for anyone (that's how the
// sign-in trip starts); a forum with no admin host keeps its desk at /admin
// and needs a staff session for it.
async function staffAtTheDesk(request: Request, env: Env, url: URL): Promise<boolean> {
  const onAdminHost = isAdminHost(env, url);
  if (!onAdminHost && adminOrigin(env)) return false;
  const desk = url.pathname === "/admin" || url.pathname.startsWith("/admin/");
  if (onAdminHost && desk) return true;
  if (!desk && url.pathname !== SETTINGS_API) return false;
  try {
    return isAdminOrOwner((await readSession(request, env))?.user?.role);
  } catch {
    return false; // can't tell who this is: blocked like anyone else
  }
}

// The switch, for a request or a sign-up that already named GB.
export async function ukBlockOn(env: Env, request: Request): Promise<boolean> {
  return (await getSetting(env, UK_BLOCK_SETTING, request)) === true;
}

// For GET /api/session, which has to answer a UK member: true when nothing
// from other members may ride along. Only a GB request reads the setting.
export async function closedToUkMember(env: Env, request: Request): Promise<boolean> {
  return visitorCountry(request) === UK_COUNTRY && await ukBlockOn(env, request);
}

// Sign-up with the UK picked as the country, from anywhere.
export async function assertSignupCountryOpen(env: Env, request: Request, country: string): Promise<void> {
  if (country !== UK_COUNTRY || !(await ukBlockOn(env, request))) return;
  throw new HttpError(UNAVAILABLE_FOR_LEGAL_REASONS, ERROR_CODES.uk_unavailable);
}

// English only, like the reason itself: it's shown to people in the UK. The
// API's message is translated (errors.ukUnavailable).
const PAGE = `<!doctype html>
<html lang="en-GB">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="color-scheme" content="light dark">
    <meta name="robots" content="noindex">
    <title>not available in the UK · Wempo's Forum</title>
    <link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
    <link rel="stylesheet" href="/maintenance.css">
  </head>
  <body>
    <main id="main" class="panel offline-page">
      <h1>wempo's forum isn't available in the UK right now</h1>
      <p>sorry:( the UK's Online Safety Act asks every forum people there can use, even tiny ones, to finish a set of safety checks and paperwork. ours isn't finished, so for now the forum is closed to visitors from the UK. it's not about anything you did.</p>
      <p><strong>already have an account?</strong> it's still yours. <a href="/signin">sign in</a>, then go to <a href="/?settings">your settings</a> to download your data or delete your account.</p>
      <p><strong>need to report something?</strong> you can still <a href="/report-illegal">report illegal content</a> or <a href="/take-it-down">ask us to take down an intimate image</a>, no account needed.</p>
      <p>you can also read the <a href="/privacy">privacy policy</a> and the <a href="/terms">terms</a>. for anything else, email <a href="mailto:${LEGAL_CONTACT}">${LEGAL_CONTACT}</a>.</p>
    </main>
  </body>
</html>
`;

function blockedPage(request: Request, headers: Readonly<Record<string, string>>): Response {
  const pageHeaders = securityHeaders(new Headers({ ...headers, "Content-Type": "text/html; charset=utf-8" }));
  return new Response(request.method === "HEAD" ? null : PAGE, {
    status: UNAVAILABLE_FOR_LEGAL_REASONS, statusText: "Unavailable For Legal Reasons", headers: pageHeaders,
  });
}

// ukBlockResponse(request, env, url, markdown) -> the 451, or null to carry on.
export async function ukBlockResponse(request: Request, env: Env, url: URL, markdown: boolean): Promise<Response | null> {
  if (visitorCountry(request) !== UK_COUNTRY || allowedInUk(url, markdown)) return null;
  if (!(await ukBlockOn(env, request)) || await staffAtTheDesk(request, env, url)) return null;
  // RFC 7725 section 4: name who is blocking. It's the forum, not a network.
  const headers = { ...NO_STORE, Link: `<${siteOrigin(env, request)}>; rel="blocked-by"` };
  const machine = url.pathname.startsWith("/api/") || url.pathname === "/mcp" || url.pathname === "/a2a";
  if (!machine) return blockedPage(request, headers);
  const reply = json({ error: ERROR_CODES.uk_unavailable, code: "uk_unavailable" }, UNAVAILABLE_FOR_LEGAL_REASONS, headers);
  return negotiateApiError(request, reply);
}
