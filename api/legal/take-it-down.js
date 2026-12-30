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

// The TAKE IT DOWN notice (/take-it-down; 47 U.S.C. § 223a(a)(2)), as markdown.
// The form under it posts to api/take-it-down.js. The 48 hours, what we ask
// for and how long we keep it are promises: change them here, there and in the
// privacy policy together.
//
// Written by us from what the code really does, not by a lawyer. When one of
// these facts changes, change the text here and LEGAL_UPDATED in api/legal.js.
import { LEGAL_CONTACT } from "./contact.js";

export const TAKE_IT_DOWN = `if someone posted an intimate picture or video of you on Wempo's Forum without your consent, you can ask us to take it down. you don't need an account, and please don't send us the image itself. this page says how, and what we promise to do. it's our process under the US TAKE IT DOWN Act (47 U.S.C. § 223a).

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

the form is the fastest way: it starts our 48-hour clock right away. can't use it? email ${LEGAL_CONTACT} with the same five things and put "take it down" in the subject. if something is missing, we'll write back and ask.

## 3. what we do

- we remove the image within **48 hours** of receiving a valid request.
- if nobody has decided after 24 hours, the forum hides what you reported by itself until a person has looked.
- we also remove the copies we can find on the forum: the same file wherever it was posted, and changed copies (smaller, cropped, re-saved or screenshotted) once a person has checked them. no search finds every copy, so tell us if you see another one.
- we take steps to prevent the same file from being posted again, and new uploads are compared with what we removed.
- we may contact you if we need more information to find it.
- we don't tell the person who posted it who made the request.

## 4. what we keep

we keep your request so we can act on it and keep a record of what we did. your signature, contact details and anything you added in the optional box are deleted one year after we decide on the request (while it's still open, we keep them so we can reach you). the rest (where the image was, what we did and when) stays as our record, with a fingerprint of the removed image (numbers about its shapes, not a picture anyone can look at) so copies can be recognised. some information may need to be kept longer if the law requires it. see the [privacy policy](/privacy).

## 5. if it shows a child

tell us right away by email. we report suspected child sexual abuse material to the National Center for Missing & Exploited Children (NCMEC), as US law requires. you can also report it to them directly at report.cybertip.org.`;
