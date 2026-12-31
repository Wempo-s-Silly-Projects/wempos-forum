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

// Everything a parent gets to read about a kid account: the notice, the form
// they sign and our two other emails. Plain text, in English only for now.

const text = (...lines) => lines.join("\n");
const box = (ticked) => (ticked ? "[x]" : "[ ]");
const STEPS_HEADING = "to say yes:";

// The direct notice. 16 CFR 312.4(c)(1)(i)-(vi) lists what has to be in it.
export const noticeLetter = ({ site, origin, code, link, inbox }) => text(
  `hi! someone using ${site} (${origin}) gave us this email address and said you're their parent or guardian.`,
  "they'd like to make a kid account. the law (the U.S. COPPA Rule) says we need your ok first, and we won't make the account or collect anything else from them unless you give it.",
  "",
  `what we have right now: only this email address, the U.S. state they picked, and the request code ${code}. we got your email from your child so we could ask you.`,
  "",
  "what a kid account would hold, if you say yes:",
  "- a username and password (the password is stored scrambled, never readable)",
  "- the posts and replies they write, and their reactions and votes",
  `- their U.S. state and the age group "9-12" (never a birthday)`,
  "- technical bits the site needs to work: a sign-in cookie, a bot-check pass, a scrambled network code for rate limits and bans, and their IP address while a request is handled (not kept)",
  "- moderation records if a post is reported or removed",
  "we use these only to run the forum and keep it safe. no ads, no selling, no profiling, no AI training.",
  "",
  "who sees it:",
  "- the public: posts, replies and the username can be seen by anyone, found by search engines, and copied. that's how the forum works, so it's part of the ok.",
  "- services that run the site for us: Cloudflare (hosting), jsDelivr (page scripts, sees IP addresses) and Resend (sends these emails to you, not to your child).",
  "- direct messages are OFF unless you turn them on. kid accounts also can't upload photos or fill in a bio, links or a location.",
  "",
  STEPS_HEADING,
  `1. open this link, read the details and tick what you agree to: ${link}`,
  `2. print the form it gives you, sign it, and email a photo or scan of it to ${inbox} with the code ${code}.`,
  "3. a person checks it. then you get a setup link for your child.",
  "",
  `if you don't do anything, this request, your email address and everything with it are deleted after 14 days. you can see, pause or delete the account any time, and the full children's privacy notice is at ${origin}/privacy#children.`,
  "",
  "if this wasn't you, ignore this email and it all goes away.",
);

/** The part of the notice the consent page shows: everything above the steps. */
export const noticeWithoutSteps = (about) => noticeLetter({ ...about, link: "" }).split(`\n\n${STEPS_HEADING}`)[0];

export const consentForm = ({ site, code, inbox, publicPosts, dms }) => text(
  `${site}: parent or guardian consent for a kid account`,
  `request code: ${code}`,
  "",
  "I am the parent or legal guardian of the child who asked for this account, and I have read the notice.",
  "",
  `${box(true)} I agree that ${site} may collect and use my child's information as the notice describes.`,
  `${box(publicPosts)} I agree that my child's posts, replies and username are public: anyone can see them, search engines can find them, and they can be copied.`,
  `${box(dms)} I agree that my child may send and get direct messages from other members (optional).`,
  "",
  "I know I can see, pause or delete my child's account and information at any time.",
  "",
  "parent or guardian full name: ______________________________",
  "",
  "signature: ______________________________   date: ______________",
  "",
  `email a photo or scan of this signed page to ${inbox} with the code ${code} in the subject.`,
);

export const approvedLetter = ({ site, link }) => text(
  "good news: your signed form was checked and the kid account is approved.",
  `give this link to your child so they can pick a username and password (it works for 14 days, once): ${link}`,
  "",
  `to see, pause or delete the account later, use "i'm a parent" on ${site}'s sign-in page and we'll email you a link.`,
);

export const parentPageLetter = ({ site, username, link }) => text(
  `here's your link to the parent page for ${username} on ${site}. it works for 30 minutes: ${link}`,
  "",
  "if you didn't ask for this, you can ignore it.",
);

/** "Forgot password?" on a kid account: the link goes to the parent, who hands it on. */
export const kidResetLetter = ({ site, username, link }) => ({
  subject: `reset the password for ${username} on ${site}`,
  text: text(
    `someone asked to reset the password for your child's account ${username} on ${site}.`,
    `if your child forgot it, open this link together and pick a new one. it works once, for 30 minutes: ${link}`,
    "",
    "a reset signs the account out everywhere.",
    "",
    "if nobody asked for this, ignore this email and the password stays the same.",
  ),
});

export const kidResetDoneLetter = ({ site, username }) => ({
  subject: `security notice for ${username} on ${site}`,
  text: text(
    `the password for your child's account ${username} on ${site} was just reset with a link sent to this address, and the account was signed out everywhere.`,
    "",
    `if that wasn't you or your child, use "i'm a parent" on ${site}'s sign-in page to pause the account.`,
  ),
});
