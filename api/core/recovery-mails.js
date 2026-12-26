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

// What the recovery-email mails say: { subject, text }. English for now,
// plain text, and never a link or a token in a subject line.

export const verifyMail = (site, username, link) => ({
  subject: `confirm your recovery email for ${site}`,
  text: `hi ${username}!

someone (hopefully you) added this address as the recovery email for the account "${username}" on ${site}.

to confirm it, open this link in the next 24 hours:
${link}

once it's confirmed, we'll only use this address to send password reset links and important account security notices. never marketing.

didn't do this? just ignore this email and nothing changes.

- ${site}`,
});

/** One link per account: the same address may sit on several. */
export const resetMail = (site, entries) => ({
  subject: `reset your password on ${site}`,
  text: `hi!

someone asked to reset the password on ${site} for ${entries.length === 1 ? "the account" : "the accounts"} below. each link works once, for 30 minutes:

${entries.map(({ username, link }) => `${username}:\n${link}\n\n`).join("")}a reset signs that account out everywhere. if it uses two-factor sign-in, you'll still need your code.

didn't ask for this? ignore this email and your password stays the same.

- ${site}`,
});

const NOTICES = Object.freeze({
  changed: "the recovery email for your account was changed to a different address, so this one won't get reset links anymore.",
  removed: "the recovery email was removed from your account, so this address won't get reset links anymore.",
  reset: "the password for your account was just reset with a link sent to this address, and the account was signed out everywhere.",
});

/** @param {"changed" | "removed" | "reset"} notice */
export const noticeMail = (site, username, notice) => ({
  subject: `security notice for your ${site} account`,
  text: `hi ${username}!

${NOTICES[notice]}

if that was you, you're all set. if it wasn't, sign in and change your password, or email the forum's contact address from the privacy page.

- ${site}`,
});
