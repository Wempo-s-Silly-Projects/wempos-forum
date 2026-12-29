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

// The terms of service (/terms), as markdown.
// Written by us from what the code really does, not by a lawyer. When one of
// these facts changes, change the text here and LEGAL_UPDATED in api/legal.js.
import { LEGAL_CONTACT } from "./contact.js";

export const TERMS = `hey, thanks for being here :3 these are the rules of the road for using Wempo's Forum. by making an account or posting, you agree to them.

## 1. who runs this

Wempo's Forum (wempos-forum.com and its beta and admin hosts) is run by Wempo (GitHub: ItsWempo), "we" below. contact: ${LEGAL_CONTACT}.

## 2. who can use it

- you must be at least 13 years old to make an account. if you live in South Korea or China, you must be at least 14. (the law there lets under-14s join with a guardian's consent; we don't collect that consent, so we ask for 14 instead. that's our own stricter choice.)
- sign-up asks for the month and year you were born to check this, and members who joined earlier are asked once. please answer honestly: if we find out an account belongs to someone under the minimum age, we erase it.
- if the law where you live sets a higher age for using a service like this, you must meet that age.
- one person can't keep using the forum to get around a ban.
- parental control tools (filters and controls built into phones, computers, routers and apps) are available from many companies and can help limit what a child sees online. the US FTC lists some on its [parental controls page](https://consumer.ftc.gov/articles/how-use-parental-controls-keep-your-kid-safer-online).

## 3. your account

- keep your password, passkeys and 2FA recovery codes safe. you're responsible for what happens under your account.
- we never ask for your password outside the sign-in form.
- you can delete your account at any time from settings. what that removes is in the [privacy policy](/privacy).

## 4. what you post

- you keep ownership of what you post.
- when you post something, you give us permission to store, display, copy and process it so the forum can work. this permission applies worldwide, is non-exclusive (you can still share your posts anywhere else), and doesn't require us to pay royalties.
- this includes showing your posts to other members, including them in feeds and search results, making them available through the forum's agent endpoints (like /mcp and llms.txt), and automatically translating them.
- that licence ends when you delete the post or your account, except for copies other people already quoted, short-lived caches, and the private moderation archive and backups described in the [privacy policy](/privacy).
- only post things you have the right to post. if someone says a post uses their work without permission, the [copyright and DMCA page](/copyright) says how that works.

## 5. the rules

follow the [forum rules](/rules) and the law. on top of those, don't:

- harass, threaten or dox anyone;
- post anything sexual involving minors, or anything illegal;
- post intimate pictures or videos of anyone without their consent;
- spam, scam, phish or post malware;
- try to break into accounts, the forum or the servers, or get around the bot check, rate limits or bans;
- scrape or flood the forum in a way that harms it. bots should use the agent endpoints and follow their limits.

## 6. moderation

- admins (and the owner) can hide, edit, lock, move or remove content, and warn, silence or ban accounts, when they think the rules were broken.
- the forum has automatic helpers (word filters, spam checks and AI moderation helpers). they can flag content or temporarily hold it for a person to review, but people make decisions about your account, including bans.
- you can appeal a moderation decision from the place it's shown to you.
- accounts that keep posting other people's work without permission get closed. see the repeat-infringer policy on the [copyright page](/copyright).
- you can report a post with its report button. to report illegal content, use the report button or email ${LEGAL_CONTACT}.
- intimate images shared without consent: anyone can ask us to remove them on the [take it down page](/take-it-down), account or not. we remove them within 48 hours of a valid request.

## 7. AI features

some features use AI models run on Cloudflare, like automatic translation of posts. AI output can be wrong; don't rely on it for anything important.

## 8. the code

the forum's code is free software under the GNU Affero General Public License v3 or later. you can get it at https://github.com/Wempo-s-Silly-Projects/wempos-forum. these terms are about using this forum; they don't limit your rights under that licence.

## 9. no warranty

the forum is a hobby project, given to you "as is" and "as available". to the extent the law allows, we make no promises that it will always be up, error-free or keep your content forever. keep your own copies of anything you care about (settings has an export).

## 10. limits on liability

to the extent the law allows, we aren't liable for indirect or consequential losses, or for losses caused by other members' content. nothing here limits liability that the law says can't be limited, or any rights you have as a consumer where you live.

## 11. ending things

you can stop using the forum and delete your account whenever you want. we can suspend or close an account that breaks these terms, or shut the forum down. if we shut it down, we'll try to give notice first so people can export their data.

## 12. changes

we may update these terms. when we do, the date at the top changes, and for big changes we'll post in forum news. if you keep using the forum after a change, the new terms apply. if the change affects what you agreed to at sign-up in South Korea or China, we'll ask again.

## 13. contact

questions about these terms: ${LEGAL_CONTACT}.`;
