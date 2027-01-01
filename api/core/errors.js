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

// Errors the API can answer with. Routes throw HttpError; the worker turns
// it into one JSON shape: { error, code? } plus any payload extras.
//
// A message that members can see has a stable snake_case code, so the
// client can show a translated line (t("errors.<code>")) and fall back to
// the English text. Throw those with fail(status, code).

export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {{ headers?: HeadersInit, payload?: object | null, code?: string | null }} [options]
   */
  constructor(status, message, options = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.headers = options.headers ?? {};
    this.payload = options.payload ?? null;
    this.code = options.code ?? codeFor(message);
  }
}

// The English text behind every member-facing code. The client's locale
// files carry the same keys under "errors".
export const ERROR_MESSAGES = Object.freeze({
  not_found: "couldn't find that.",
  api_not_found: "that API endpoint doesn't exist!",
  post_not_found: "couldn't find that post.",
  member_not_found: "couldn't find that member.",
  owner_must_stay: "you own this forum, so hand it over to an admin first. then you can delete your account.",
  ownership_offer_missing: "there's no offer to take over the forum right now.",
  thread_not_found: "that post doesn't seem to exist anymore.",
  attachment_not_found: "couldn't find that attachment.",
  gif_not_found: "couldn't find that GIF.",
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
  member_missing: "that member doesn't exist.",
  invalid_cursor: "that page link is broken. go back and try again.",
  account_banned: "this account is banned right now.",
  network_banned: "this network is banned from the forum.",
  upload_too_large: "that upload is too big.",
  upload_unreadable: "couldn't read that upload.",
  image_unreadable: "couldn't read that image. try saving it again and re-uploading?",
  image_too_large: "each image has to be 10 MiB or smaller.",
  images_too_large: "images have to be 10 MiB or smaller.",
  // `.poly` world attachments (api/core/poly-world.js).
  poly_world_too_large: "each world file has to be 2 MB or smaller.",
  poly_world_invalid: "that .poly file doesn't look like a world.",
  avatar_too_large: "profile pictures have to be 1 MiB or smaller.",
  image_type_upload: "upload a JPEG, PNG or WebP image.",
  image_type_unsupported: "only JPEG, PNG and WebP images work here.",
  rate_limited: "whoa, slow down a little! wait a sec and try again.",
  username_shape: "usernames are 3 to 24 characters: a to z, numbers and _. no spaces!",
  username_length: "that username is too short or too long for this forum. the rule is right under the box.",
  password_length: "passwords are 12 to 128 characters long. a few random words work great!",
  password_short: "that password is too short for this forum. the rule is right under the box.",
  password_variety: "that password uses the same few characters over and over. mix in some more.",
  signups_full: "too many new accounts from your network today. try again tomorrow.",
  invite_needed: "you need a working invite code to join right now.",
  consent_required: "you need to tick everything marked required to join.",
  age_required: "tell us the month and year you were born to join.",
  age_blocked: "sorry, you can't make an account on wempo's forum.",
  country_required: "pick the country you live in.",
  state_required: "pick the U.S. state you live in.",
  facts_required: "finish the quick check at the top of the page before you post.",
  age_hold: "an admin needs to check your account before you can post. you can still read.",
  tid_locations: "tell us where the image is: a link to the post, or enough detail for us to find it.",
  tid_acting_for: "tell us whether the image shows you or someone you have permission to act for.",
  tid_good_faith: "tick the statement box to send the request.",
  tid_signature: "type your full name as your signature.",
  tid_contact: "tell us how we can reach you about this request.",
  tid_too_long: "one of the boxes is too long. shorten it and try again.",
  legal_hold: "this can't be deleted right now. email the owner if you need help with it.",
  image_blocked: "this image can't be posted here.",
  image_check_down: "we couldn't check that picture just now, so it wasn't uploaded. try again in a few minutes.",
  account_pending_approval: "your account is waiting for an admin to approve it. check back soon!",
  account_not_approved: "an admin didn't approve this account.",
  newuser_too_many_links: "new members can't add that many links yet. take a few out and try again.",
  newuser_too_much_media: "new members can't add that many images yet. take a few out and try again.",
  newuser_too_many_mentions: "new members can't mention that many people yet. take a few out and try again.",
  newuser_reply_limit: "new members can only reply a few times on each post for now.",
  sign_in_required: "sign in to do that!",
  session_expired: "your session ran out. reload the page and sign in again.",
  signed_in_elsewhere: "this sign-in finished in another tab. reload to keep going.",
  csrf_stale: "your security token is out of date. reload the page and try again.",
  origin_unverified: "this request got blocked because we couldn't check where it came from. reload the page and try again.",
  bad_credentials: "that username or password isn't right.",
  password_incorrect: "your current password isn't right.",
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
  replies_one_level: "replies only go one level deep.",
  slow_mode: "slow mode is on for this post. wait a little before replying again.",
  thread_locked: "this post is locked. only admins can reply.",
  poll_closed: "this poll is closed.",
  poll_choose_option: "pick one of the poll options first!",
  report_duplicate: "you already have an open report on this post.",
  report_own_post: "you can't report your own post.",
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
  warning_unacknowledged: "you've got a warning to read first. open it and tap \"i understand\" to keep posting.",
  accounts_v2_required: "this needs Accounts v2. upgrade your account in settings to use it!",
  accounts_v2_same_password: "pick a new password that's different from your current one.",
  staff_2fa_required: "turn on two-factor sign-in in settings first. admins and the owner need it to use admin tools.",
  watched_word_blocked: "that has a word this forum doesn't allow. take it out and try again.",
  watched_word_too_long: "that's a bit too long once the forum's word swaps go in. trim it a little?",
  write_something: "write something first!",
});

const CODE_BY_MESSAGE = new Map(Object.entries(ERROR_MESSAGES).map(([code, text]) => [text, code]));

/** @param {unknown} message @returns {string | null} */
export function codeFor(message) {
  return typeof message === "string" ? CODE_BY_MESSAGE.get(message) ?? null : null;
}

/**
 * Throws the member-facing error for a code.
 * @param {number} status
 * @param {keyof typeof ERROR_MESSAGES} code
 * @param {{ headers?: HeadersInit, payload?: object | null }} [options]
 * @returns {never}
 */
export function fail(status, code, options = {}) {
  const message = ERROR_MESSAGES[code];
  if (!message) throw new Error("unknown error code: " + code);
  throw new HttpError(status, message, { ...options, code });
}

// Deletes the database itself refuses: a trigger, or a statement in the batch,
// aborts them with this text.
// It isn't the caller's fault, so the answer is a plain 409 with the code.
const DATABASE_REFUSALS = Object.freeze({
  legal_hold_active: "legal_hold", // migration 0129
  owner_must_stay: "owner_must_stay", // core/account-deletion.js
});

/** The error code for a delete the database refused, or null for any other error. */
export function databaseRefusal(error) {
  if (error instanceof HttpError || !(error instanceof Error)) return null;
  const signal = Object.keys(DATABASE_REFUSALS).find((text) => String(error.message).includes(text));
  return signal ? DATABASE_REFUSALS[signal] : null;
}
