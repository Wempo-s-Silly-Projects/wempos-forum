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

// Env keys the code reads that the generated worker-configuration.d.ts can't
// see: secrets (stored as Worker secrets, never in wrangler.toml) and
// optional vars only some setups provide (COMMIT_SHA is stamped by the
// package.json deploy script). All optional strings: an unset one is
// undefined, and every reader already treats it that way. Merged into both
// Env declarations of the generated file (the global one and
// Cloudflare.Env). No imports or exports here, so the merge stays global.
interface ForumEnvExtras {
  readonly PASSWORD_PEPPER?: string | undefined;
  readonly AGENT_TOKENS?: string | undefined;
  readonly ANUBIS_SECRET?: string | undefined;
  readonly AUTOMOD_KEY?: string | undefined;
  // Service-binding keys (api/core/service-keys.ts). Accepted keys are
  // space-separated lists so a key can rotate with no failed sign-ins:
  // Wempo Accounts' key for the SignInRelay entrypoint and Wempo Chat's key
  // for the ChatLink entrypoint.
  readonly RELAY_KEYS_ACCOUNTS?: string | undefined;
  readonly CHAT_LINK_KEYS_CHAT?: string | undefined;
  // This Worker's own keys: one for Accounts' TicketRedeem entrypoint and
  // one for Wempo Chat's ForumMod entrypoint (separate from linking).
  readonly REDEEM_KEY?: string | undefined;
  readonly CHAT_MOD_KEY?: string | undefined;
  readonly SETUP_SECRET?: string | undefined;
  readonly FILTERED_WORDS?: string | undefined;
  readonly AGENT_SEARCH?: string | undefined;
  readonly EXPERIMENTS?: string | undefined;
  readonly OG_IMAGE_URL?: string | undefined;
  // Manual maintenance switch, set as a dashboard variable: "on"/"true" shows
  // the upkeep scene, "moving" the database-move scene (Blaxel carrying boxes).
  readonly MAINTENANCE_MODE?: string | undefined;
  readonly SOURCE_URL?: string | undefined;
  // "true" on a copy that runs on its own server (deploy/host/server.ts sets it).
  readonly SELF_HOSTED?: string | undefined;
  // Turso (libSQL) database for the 5.x to 6.x move off D1; unset = D1.
  readonly TURSO_DATABASE_URL?: string | undefined;
  readonly TURSO_AUTH_TOKEN?: string | undefined;
  // Turso usage guard (api/core/turso-usage.ts): Platform API token (secret) and org slug.
  readonly TURSO_PLATFORM_TOKEN?: string | undefined;
  readonly TURSO_ORG?: string | undefined;
  readonly COMMIT_SHA?: string | undefined;
  // The daily crawler budget (api/core/crawler-budget.ts): "off" turns it off
  // (the unit tests' default); unset or anything else means on.
  readonly CRAWLER_BUDGET?: string | undefined;
  // Recovery email (api/core/mailer.ts): Resend API key (secret, stdin only),
  // the From line and an optional Reply-To. Unset = email recovery is off.
  readonly RESEND_API_KEY?: string | undefined;
  readonly MAIL_FROM?: string | undefined;
  readonly MAIL_REPLY_TO?: string | undefined;
  // Test-only hook: tests swap the mail provider's fetch for a fake.
  readonly MAIL_FETCH?: typeof fetch | undefined;
  // Web Push (api/push.ts): the owner's VAPID key pair and contact, set as
  // Worker secrets (stdin only). Any one missing = phone notifications off.
  readonly VAPID_PUBLIC_KEY?: string | undefined;
  readonly VAPID_PRIVATE_KEY?: string | undefined;
  readonly VAPID_SUBJECT?: string | undefined;
  // Test-only hook: tests swap the push services' fetch for a fake.
  readonly PUSH_FETCH?: typeof fetch | undefined;
  // The picture scanner (api/core/image-scan.ts, docs/image-scanner.md):
  // "on" turns it on; the login is two secrets (stdin only), the addresses
  // are the adults who hear about a match, comma-separated.
  readonly IMAGE_SCAN?: string | undefined;
  readonly IMAGE_SCAN_USERNAME?: string | undefined;
  readonly IMAGE_SCAN_PASSWORD?: string | undefined;
  readonly IMAGE_SCAN_ALERT_EMAILS?: string | undefined;
  // Test-only hook: tests swap the scanner's fetch for a fake.
  readonly IMAGE_SCAN_FETCH?: typeof fetch | undefined;
  // Removal clock alerts (api/removal-people.ts): the free Email Routing
  // binding and its From address; phone push keys (owner-held secrets).
  readonly ALERT_EMAIL?: SendEmail | undefined;
  readonly ALERT_MAIL_FROM?: string | undefined;
  // "on" on beta only: unannounced drills (api/removal-drill.ts).
  readonly REMOVAL_DRILLS?: string | undefined;
  // Picture decoding for the copy search (api/image-copies.ts).
  readonly IMAGES?: ImagesBinding | undefined;
  // Test-only hook: tests swap the link preview's network fetch for a fake.
  readonly LINK_PREVIEW_FETCH?: typeof fetch | undefined;
  // Fediverse (api/fediverse/*): the delivery queue (optional; without it
  // the minute sweep delivers) and a test-only fetch hook.
  readonly FEDI_QUEUE?: Queue<{ readonly ids: readonly number[] }> | undefined;
  readonly FEDI_FETCH?: typeof fetch | undefined;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- declaration merge
interface Env extends ForumEnvExtras {}

declare namespace Cloudflare {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- declaration merge
  interface Env extends ForumEnvExtras {}
}
