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

// The TAKE IT DOWN notice (47 USC 223a(a)(2)): the plain-language page at
// /take-it-down that explains how to ask for removal and what we promise.
// Served by api/legal.ts as legal document "take-it-down"; the form under it
// posts to api/take-it-down.ts. Kept in its own file so legal.ts edits from
// other work don't collide with it. DRAFT, not legal advice: if the 48-hour
// promise, what we collect or how long we keep it changes, change this text,
// api/take-it-down.ts and the privacy policy together, and bump LEGAL_UPDATED.
export function takeItDownMarkdown(contact: string): string {
  return `if someone posted an intimate picture or video of you on Wempo's Forum without your consent, you can ask us to take it down. you don't need an account, and please don't send us the image itself. this page says how, and what we promise to do. it's our process under the US TAKE IT DOWN Act (47 U.S.C. § 223a).

## 1. what this is for

intimate images of you, or of someone you have permission to act for, that were shared here without that person's consent. that means nude or sexual pictures or videos, including fake or AI-made images that look like a real person.

for anything else, use a post's report button. for copyright, see the [copyright page](/copyright).

## 2. how to ask

fill in the form below. we need five things to process your request:

1. **where it is**: a link to each post, or enough detail for us to find it.
2. **who it shows**: you, or someone you have permission to act for.
3. **a statement**: that you believe in good faith the image was shared without consent. you can add anything that helps us see that.
4. **your signature**: type your full name.
5. **how to reach you**: an email address or another way we can contact you.

can't use the form? email ${contact} with the same five things and put "take it down" in the subject.

## 3. what we do

- we remove the image within **48 hours** of receiving a valid request.
- we also remove identical copies we can find on the forum (the same file, wherever it was posted), and we take steps to prevent the same file from being posted again.
- we may contact you if we need more information to find it.
- we don't tell the person who posted it who made the request.

## 4. what we keep

we keep your request so we can act on it and keep a record of what we did. your signature, contact details and anything you added in the optional box are deleted one year after we decide on the request (while it's still open, we keep them so we can reach you). the rest (where the image was, what we did and when) stays as our record. some information may need to be kept longer if the law requires it. see the [privacy policy](/privacy).

## 5. if it shows a child

tell us right away by email. we report suspected child sexual abuse material to the National Center for Missing & Exploited Children (NCMEC), as US law requires. you can also report it to them directly at report.cybertip.org.`;
}
