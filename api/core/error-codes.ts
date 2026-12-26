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

// Wave 2026-11-21-3 F1a: stable error codes. Route modules keep throwing
// HttpError with English text (318 sites); this ONE table maps the exact text
// of member-facing messages to a stable snake_case code. The /api catch in
// worker.ts answers through codedErrorReply, which adds `code` beside the
// unchanged `error` text — additive, so existing clients keep working. The
// client paints t("errors.<code>") and falls back to the English text.
// Ops-only messages (503 "not configured", relay) stay uncoded on purpose.
// tests/i18n-gaps.test.ts pins every message to the api/ source verbatim.
import { HttpError, errorReply, json } from "./http.ts";

export const ERROR_CODES = Object.freeze({
  not_found: "couldn't find that.",
  post_not_found: "couldn't find that post.",
  member_not_found: "couldn't find that member.",
  thread_not_found: "that post doesn't seem to exist anymore.",
  message_not_found: "couldn't find that message.",
  attachment_not_found: "couldn't find that attachment.",
  gif_not_found: "couldn't find that GIF.",
  // Community emoji (api/community-emoji.ts, 2026-12-18).
  emoji_not_found: "couldn't find that emoji.",
  emoji_name_invalid: "emoji names use 2 to 32 lowercase letters, numbers or underscores.",
  emoji_name_taken: "that emoji name is already taken.",
  emoji_too_large: "emoji have to be 128 KiB or smaller.",
  emoji_type: "emoji have to be PNG, WebP or GIF images.",
  emoji_too_wide: "emoji can be at most 256 by 256 pixels.",
  emoji_pending_full: "you've got 5 emoji waiting for review already. hang tight!",
  emoji_list_full: "the forum's emoji list is full right now.",
  picture_not_found: "couldn't find that picture.",
  appeal_not_found: "couldn't find that appeal.",
  method_not_supported: "that method isn't supported.",
  conversation_unavailable: "that conversation isn't available.",
  conversation_missing: "that conversation doesn't exist.",
  member_missing: "that member doesn't exist.",
  invalid_cursor: "that page link is broken. go back and try again.",
  account_banned: "this account is banned right now.",
  network_banned: "this network is banned from the forum.",
  upload_too_large: "that upload is too big.",
  upload_unreadable: "couldn't read that upload.",
  image_unreadable: "couldn't read that image. try saving it again and re-uploading?",
  image_too_large: "each image has to be 10 MiB or smaller.",
  images_too_large: "images have to be 10 MiB or smaller.",
  avatar_too_large: "profile pictures have to be 1 MiB or smaller.",
  image_type_upload: "upload a JPEG, PNG or WebP image.",
  image_type_unsupported: "only JPEG, PNG and WebP images work here.",
  rate_limited: "whoa, slow down a little! wait a sec and try again.",
  consent_required: "you need to tick everything marked required to join.",
  // Sign-up age screen (api/core/age-check.ts, 2026-12-20).
  age_required: "tell us the month and year you were born to join.",
  age_blocked: "sorry, you can't make an account on wempo's forum.",
  // The UK block (api/core/uk-block.ts, owner switch, off by default).
  uk_unavailable: "wempo's forum isn't available in the UK right now. you can still sign in to download your data or delete your account.",
  // Member facts (0131): country / U.S. state / age group quick check.
  country_required: "pick the country you live in.",
  state_required: "pick the U.S. state you live in.",
  facts_required: "finish the quick check at the top of the page before you post.",
  age_hold: "an admin needs to check your account before you can post. you can still read.",
  // TAKE IT DOWN requests and legal holds (api/take-it-down.ts, 2026-12-20).
  tid_locations: "tell us where the image is: a link to the post, or enough detail for us to find it.",
  tid_acting_for: "tell us whether the image shows you or someone you have permission to act for.",
  tid_good_faith: "tick the statement box to send the request.",
  tid_signature: "type your full name as your signature.",
  tid_contact: "tell us how we can reach you about this request.",
  tid_too_long: "one of the boxes is too long. shorten it and try again.",
  // Illegal-content reports from anyone (api/illegal-reports.ts, 2026-12-26).
  illegal_location: "tell us where it is: a link to the post, or its number.",
  illegal_reason: "tell us why you think it's illegal.",
  illegal_ref_unknown: "couldn't find a report with that code.",
  illegal_complaint_closed: "we can't look at this report again.",
  legal_hold: "this can't be deleted right now. email the owner if you need help with it.",
  image_blocked: "this image can't be posted here.",
  // Member approval (E3, api/core/auth.ts createSession).
  account_pending_approval: "your account is waiting for an admin to approve it. check back soon!",
  account_not_approved: "an admin didn't approve this account.",
  newuser_too_many_links: "new members can't add that many links yet. take a few out and try again.",
  newuser_too_much_media: "new members can't add that many images yet. take a few out and try again.",
  newuser_too_many_mentions: "new members can't mention that many people yet. take a few out and try again.",
  newuser_reply_limit: "new members can only reply a few times on each post for now.",
  sign_in_required: "sign in to do that!",
  session_expired: "your session ran out. reload the page and sign in again.",
  csrf_stale: "your security token is out of date. reload the page and try again.",
  origin_unverified: "this request got blocked because we couldn't check where it came from. reload the page and try again.",
  bad_credentials: "that username or password isn't right.",
  password_incorrect: "your current password isn't right.",
  // Recovery email (api/recovery-email.ts, 2026-12-20).
  email_invalid: "that doesn't look like an email address.",
  email_consent_required: "tick the box to say we can use this address for resets and security notices.",
  email_link_invalid: "that link expired or was already used. ask for a new one.",
  email_unavailable: "email recovery isn't switched on here yet.",
  email_send_failed: "couldn't send the email right now. try again in a bit.",
  email_daily_limit: "that's a lot of emails for one day. try again tomorrow.",
  forgot_identity_required: "type your username or your recovery email.",
  code_incorrect: "that code isn't right.",
  code_incorrect_unchanged: "that code isn't right, so nothing was changed.",
  code_required: "type the 6-digit code from your authenticator app, or a backup code.",
  verification_expired: "this verification ran out. sign in again.",
  username_taken: "that username's already taken. try another one!",
  username_not_allowed: "that username isn't allowed.",
  write_something: "write something first!",
  write_message: "write a message first!",
  replies_one_level: "replies only go one level deep.",
  replies_closed_banned: "replies are closed while this post's author is banned.",
  // v5.43: a non-staff reply inside a thread's slow-mode cooldown (429).
  slow_mode: "slow mode is on for this post. wait a little before replying again.",
  // v5.51: a non-staff reply into a staff-locked thread (423 Locked).
  thread_locked: "this post is locked. only admins can reply.",
  poll_closed: "this poll is closed.",
  poll_choose_option: "pick one of the poll options first!",
  report_duplicate: "you already have an open report on this post.",
  report_own_post: "you can't report your own post.",
  message_self: "you can't message yourself, silly.",
  block_self: "you can't block yourself, silly.",
  only_author_edit: "only the author can edit this post.",
  only_author_delete: "only the author can delete this post.",
  bio_too_long: "your bio can be 10000 characters max.",
  post_publish_failed: "your post didn't go up. try again?",
  post_processing: "your post is still being processed. try again in a sec.",
  reply_conversation_changed: "the conversation changed while your reply was going up. try again?",
  gif_no_longer_available: "one of the GIFs you picked isn't around anymore.",
  gif_unavailable: "one of the GIFs you picked isn't available.",
  wall_unavailable: "that wall isn't available.",
  wall_blocked: "wall posts aren't available between you two.",
  pronouns_invalid: "pronouns can use letters, spaces, / and - only, up to 24 characters.",
  pronouns_not_allowed: "those pronouns can't be used here.",
  // Moderation v4: an unacknowledged warning blocks publishing and contacting others.
  warning_unacknowledged: "you've got a warning to read first. open it and tap \"i understand\" to keep posting.",
  // Accounts v2: a legacy account past the deadline asks for a v2-only feature.
  accounts_v2_required: "this needs Accounts v2. upgrade your account in settings to use it!",
  accounts_v2_same_password: "pick a new password that's different from your current one.",
  // Watched words (F6): the English reply also names the word (payload).
  watched_word_blocked: "that has a word this forum doesn't allow. take it out and try again.",
  watched_word_too_long: "that's a bit too long once the forum's word swaps go in. trim it a little?",
});

const CODE_BY_MESSAGE: ReadonlyMap<string, string> = new Map(Object.entries(ERROR_CODES).map(([code, message]) => [message, code]));

export function errorCodeFor(message: unknown): string | null {
  return typeof message === "string" ? CODE_BY_MESSAGE.get(message) ?? null : null;
}

// Coded HttpErrors answer { error, code } with their own status and headers;
// payload replies (the ban screen), uncoded messages and crashes go through
// the vendor classifier unchanged.
// The legal-hold triggers (migration 0129) abort a delete with this text in
// the database error. It isn't the caller's fault, so it's a plain 409.
export const LEGAL_HOLD_SIGNAL = "legal_hold_active";
const isLegalHoldAbort = (error: unknown): boolean =>
  !(error instanceof HttpError) && error instanceof Error && String(error.message).includes(LEGAL_HOLD_SIGNAL);

export function codedErrorReply(error: unknown, consoleLabel?: string): Response {
  if (isLegalHoldAbort(error)) return json({ error: ERROR_CODES.legal_hold, code: "legal_hold" }, 409);
  if (error instanceof HttpError && !error.payload) {
    const code = errorCodeFor(error.message);
    if (code) return json({ error: error.message, code }, error.status, error.headers);
  }
  return errorReply(error, consoleLabel);
}
