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

// Terms of service and privacy policy (built-in): GET /api/legal/terms and
// GET /api/legal/privacy answer { body, updated } with markdown the client
// renders through the post-body subset (render.ts), same as /rules. They are
// the defaults behind the tos_url / privacy_policy_url site settings, so the
// footer and the sign-up consent boxes (api/core/signup-consent.ts) link here
// unless the owner points them somewhere else.
//
// DRAFT: written by us from what the code actually does, not by a lawyer.
// Every fact below was checked against the code on 2026-12-20; when one of
// them changes (a new cookie, a new third party, a new retention window),
// change the text here and bump LEGAL_UPDATED. If the KR/CN consent items
// change, bump CONSENT_NOTICE_VERSION in api/core/signup-consent.ts too.
import { HttpError, json } from "./core/http.ts";
import { ERROR_CODES } from "./core/error-codes.ts";

export const LEGAL_UPDATED = "2026-12-20";
export const LEGAL_CONTACT = "itswempo@wempos-forum.com";

export const TERMS_MARKDOWN = `hey, thanks for being here :3 these are the rules of the road for using Wempo's Forum. by making an account or posting, you agree to them.

## 1. who runs this

Wempo's Forum (wempos-forum.com and its beta and admin hosts) is run by Wempo (GitHub: ItsWempo), "we" below. contact: ${LEGAL_CONTACT}.

## 2. who can use it

- you must be at least 13 years old to make an account. if you live in South Korea or China, you must be at least 14. (the law there lets under-14s join with a guardian's consent; we don't collect that consent, so we ask for 14 instead. that's our own stricter choice.)
- sign-up asks for the month and year you were born to check this. please answer honestly: if we find out an account belongs to someone under the minimum age, we erase it.
- if the law where you live sets a higher age for using a service like this, you must meet that age.
- one person can't keep using the forum to get around a ban.

## 3. your account

- keep your password, passkeys and 2FA recovery codes safe. you're responsible for what happens under your account.
- we never ask for your password outside the sign-in form.
- you can delete your account at any time from settings. what that removes is in the [privacy policy](/privacy).

## 4. what you post

- you keep ownership of what you post.
- when you post something, you give us permission to store, display, copy and process it so the forum can work. this permission applies worldwide, is non-exclusive (you can still share your posts anywhere else), and doesn't require us to pay royalties.
- this includes showing your posts to other members, including them in feeds and search results, making them available through the forum's agent endpoints (like /mcp and llms.txt), and automatically translating them.
- that licence ends when you delete the post or your account, except for copies other people already quoted, short-lived caches, and the private moderation archive and backups described in the [privacy policy](/privacy).
- only post things you have the right to post.

## 5. the rules

follow the [forum rules](/rules) and the law. on top of those, don't:

- harass, threaten or dox anyone;
- post anything sexual involving minors, or anything illegal;
- spam, scam, phish or post malware;
- try to break into accounts, the forum or the servers, or get around the bot check, rate limits or bans;
- scrape or flood the forum in a way that harms it. bots should use the agent endpoints and follow their limits.

## 6. moderation

- admins (and the owner) can hide, edit, lock, move or remove content, and warn, silence or ban accounts, when they think the rules were broken.
- the forum has automatic helpers (word filters, spam checks and AI moderation helpers). they can flag content or temporarily hold it for a person to review, but people make decisions about your account, including bans.
- you can appeal a moderation decision from the place it's shown to you.
- you can report a post with its report button. to report illegal content, use the report button or email ${LEGAL_CONTACT}.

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

export const PRIVACY_MARKDOWN = `this page says what we collect, why, how long we keep it and what you can do about it. short version: we don't ask for your real name, show ads or use third-party analytics, and we never store your IP address. an email address is optional, and we only use it to help you get back into your account.

## 1. who's responsible

the controller (in South Korea and China: the personal information handler) is Wempo (GitHub: ItsWempo), who runs Wempo's Forum. contact for anything about your data, including requests and complaints: ${LEGAL_CONTACT}.

## 2. what we collect, and why

**your account** (to run your account and keep it secure):

- your username and display name;
- your password, stored as a salted and peppered hash. this means we can't turn the stored version back into your original password;
- 2FA secrets (stored encrypted), recovery code hashes and passkey public keys, if you set them up;
- if you sign in with Wempo Accounts, the account id that links the two;
- your sign-up consent record: the country you picked, the country we detected, which boxes you ticked, the notice version and the time.

**a recovery email address, only if you add one** (to reset a forgotten password and to tell you about security changes to your account): you can add it in settings, it's never required, and you tick a separate box to say it's ok. we keep the address, when you confirmed it and which version of that box you agreed to. we only use it to send password reset links, the link that confirms the address, and a short notice when your password is reset or the address is changed or removed. it's never shown on the forum, never used for news or marketing, and never sold or shared, except with the delivery provider in section 5 that sends those emails. links in those emails are stored only as one-way hashes. we also keep a count of emails sent to your account for 2 days, so nobody can flood your inbox.

**your birth month and year, at sign-up only** (to check you're old enough to join): the server checks them once while it handles the sign-up, then throws them away. they aren't stored with your account or anywhere else, and they aren't logged. we never keep your age.

**what you put on the forum** (because that's what a forum is):

- posts, replies, edits and their history, reactions, polls and votes, bookmarks, uploads (like avatars and attachments), profile fields, your wall, follows, blocks, messages to other members and your settings;
- reports you file, appeals, and moderation records about your account (warnings, bans, cases).

**technical data** (for security and to keep the forum working):

- your IP address is used while a request is being handled (rate limits, the bot check, and estimating your country for the sign-up consent form). we don't store the IP address itself. to enforce bans and the new-accounts-per-network limit, we store a one-way keyed hash of your network address. it can't be turned back into the address. the per-network sign-up count is deleted the next day.
- your browser's User-Agent ties the bot check's pass to your browser.
- anonymous daily counts: how many times each kind of page was viewed, which sites linked here (host name only), page speed numbers and error counts. none of it says who you are. we keep it 90 days.
- Cloudflare, our host, keeps its own request logs for security and operations, under its own policy.

we don't collect your real name, phone number or precise location, we don't keep your birthday, and we don't ask for an email address unless you choose to add one for recovery. we don't sell data, show ads or use third-party analytics.

## 3. legal bases (EU, UK and similar laws)

- **contract**: running your account and the features you use;
- **legitimate interests**: security, spam and abuse prevention, moderation, and the anonymous statistics above;
- **consent**: where the law asks for it (for example the sign-up consent in South Korea and China). you can withdraw it any time by deleting your account;
- **legal obligation**: when the law requires us to keep or hand over something.

## 4. cookies and local storage

- \`__Host-wempo_session\`: keeps you signed in. it lasts up to 30 days, or until you sign out.
- \`__Host-wempo_admin_handoff\`: only for admins, for 5 minutes while signing in to the admin site.
- a cookie from Anubis, our bot check, that remembers you passed it (about a week).
- your browser's local storage keeps your own preferences, like theme and text size, on your device.
- if sign-up turns someone away because of their age, the browser remembers that for one day (only the time it ends, in its own storage, never sent to us), so the question can't just be answered again straight away.

all of these are needed for the forum to work, so there's no cookie banner. no advertising or tracking cookies.

## 5. who else handles data

- **Cloudflare, Inc.** (USA) hosts everything: the website, the database (D1), file storage (R2) and the AI models (Workers AI, through AI Gateway with logging turned off). it processes data for us as our processor.
- **jsDelivr** delivers some of the files the forum needs to run. when your browser downloads those files, jsDelivr can see your IP address and User-Agent.
- **Plus Five Five, Inc. (Resend)** (USA), a US-based email delivery provider, sends recovery emails for us, only if you added a recovery address. it gets the address and the email itself (which can hold a reset link and your username), processes them for us as our processor, stores them in the United States and keeps its own copy and delivery logs for about 30 days. no tracking pixels.
- **Wempo Accounts** and **Wempo Chat** are separate services we run. they only get data from the forum if you link them.
- AI features (translation, moderation helpers) send post text to models on Cloudflare. translations can be cached for up to 6 hours. AI moderation helpers only flag things for a human.

we only hand data to anyone else if the law requires it.

## 6. international transfers

your data is stored and processed by Cloudflare in the United States and in its data centres around the world, wherever the request is handled. for people in South Korea and China, this is the overseas transfer you agree to at sign-up:

- **recipient**: Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, USA (contact: privacyquestions@cloudflare.com);
- **what**: everything in section 2;
- **when and how**: continuously over an encrypted network connection, whenever you use the forum;
- **why**: hosting, storage and running the forum's features;
- **how long**: as long as section 7 says.

if you add a recovery email address, it also goes to Plus Five Five, Inc. (Resend), 2261 Market Street #5039, San Francisco, CA 94114, USA (contact: privacy@resend.com): the address and each recovery email, sent over an encrypted connection only when an email goes out, to deliver it, kept by them for about 30 days. for people in South Korea and China, that's part of the separate box you tick when you add the address.

for EU and UK users, Cloudflare's and Resend's data processing terms include the standard contractual clauses.

## 7. how long we keep it

- **account and content**: until you delete them. deleting a post takes it off the forum; deleting your account removes your account, posts and replies, reactions, uploads, notifications, reports you filed, moderation records, network hashes, sessions, your consent record and your recovery email address.
- **deleted posts archive**: when a post is deleted (by you, by an admin, or with your account), a copy of it (text, board, your username and the dates) goes into a private archive. it isn't shown anywhere on the forum; it exists so abuse can't be wiped to dodge moderation. there isn't an automatic deletion time for this archive yet. you can ask us to delete your archived posts by emailing ${LEGAL_CONTACT}. we'll delete them unless we need to keep a copy for an open moderation case or because the law requires it.
- **sessions**: up to 30 days.
- **recovery email address**: until you remove it in settings or delete your account. a confirm link works for 24 hours and a password reset link for 30 minutes, and each works only once. the count of emails sent to your account is kept 2 days. Resend keeps its copy of sent emails for about 30 days.
- **per-network sign-up counts**: one day.
- **anonymous statistics**: 90 days.
- **AI translation cache**: up to 6 hours.
- **age check at sign-up**: not kept at all.
- **children's information**: we don't collect it on purpose (see section 9), and we don't keep it longer than reasonably necessary. if we confirm an account belongs to a child under the minimum age, we only keep it long enough to erase it: it's gone from the live forum and the private archive within 30 days, and from backups within 90 days, when those backups expire. if we ever restore a backup, we apply those erasures again before it goes live.
- **backups**: we sometimes take a database backup. copies are kept privately and deleted when they're no longer needed, so deleted data can stay in an old backup for a while.

## 8. your rights

- **see and take your data**: settings has an export that downloads what we hold about your account.
- **fix it**: edit your profile and posts at any time.
- **delete it**: delete posts, or your whole account, from settings. for the archived copies, see section 7.
- **object, restrict or ask anything else**: have an objection, want to restrict how your data is used, or have another privacy request? email ${LEGAL_CONTACT}. we'll answer within 30 days.
- **refuse**: in South Korea and China you can refuse the consent items at sign-up. they're needed to run an account, so without them you can still read the forum as a guest but can't sign up.
- **complain**: you can complain to your data protection authority (for example the PIPC in South Korea).

## 9. kids, and notice for parents (COPPA)

Wempo's Forum is for a general audience and isn't made for children. you need to be at least 13 to make an account (14 in South Korea and China). sign-up asks for your birth month and year in a neutral way, uses the answer only for that check and doesn't keep it. if you're under the minimum age, you can't make an account. you can still read public pages as a guest. guests aren't asked for anything that identifies them; the technical data in section 2 is only used to run and protect the site.

we don't run a parental consent process, so we don't knowingly collect personal information from children under 13 (or under 14 in South Korea and China), and we never sell it, use it for ads or share it with anyone except Cloudflare, our host, and Resend, which only sends recovery emails if a recovery address was added (section 5). both only process it for us.

**if a child has an account anyway** (for parents and guardians):

- **ask us to erase it**: email ${LEGAL_CONTACT} with the username. we don't ask for ID documents, but we'll do a simple check that the request really comes from the child's parent or guardian (for example, asking about details of the account), so nobody can get someone else's account wiped just by knowing a username. then we erase the whole account: the account, posts and replies, uploads, messages, reactions, follows, settings, sessions, network hashes, the consent record, any recovery email address, and the private archived copies of their deleted posts that we'd normally keep. we don't keep a note saying why. section 7 says how fast.
- **see what it holds first**: if you'd like a copy before it's erased, say so. before we show anything, we'll check more carefully that you really are the child's parent or legal guardian, so a stranger can't get a child's information by asking.
- **no child accounts**: we don't allow accounts for children under the minimum age, so when we confirm one, we close it and delete its data. that also stops any further collection.
- **existing accounts**: we don't re-check the age of people who joined before the age question existed. if an account is reported and we confirm it belongs to a child under the minimum age, a person on our side closes and erases it as above. nothing does this automatically.
- **who to contact**: Wempo, at ${LEGAL_CONTACT}. the forum's address is wempos-forum.com.

## 10. security

passwords are hashed, 2FA secrets are encrypted, sessions are random tokens stored only as hashes, the site is HTTPS-only, and admin tools live on their own host. no system is perfect. found a security problem? see the security policy in the code repository.

## 11. changes

if we change this policy, the date at the top changes, and for big changes we'll post in forum news. if a change affects what you agreed to at sign-up in South Korea or China, we'll ask for your consent again.`;

export const LEGAL_DOCUMENTS = Object.freeze({ terms: TERMS_MARKDOWN, privacy: PRIVACY_MARKDOWN });
export type LegalDocumentId = keyof typeof LEGAL_DOCUMENTS;

const LEGAL_PREFIX = "/api/legal/";

export async function handleLegalRoutes(
  _request: Request, _env: Env, _url: URL, path: string, method: string,
): Promise<Response | null> {
  if (!path.startsWith(LEGAL_PREFIX)) return null;
  const id = path.slice(LEGAL_PREFIX.length);
  if (!Object.hasOwn(LEGAL_DOCUMENTS, id)) throw new HttpError(404, ERROR_CODES.not_found);
  if (method !== "GET") return null;
  return json(
    { body: LEGAL_DOCUMENTS[id as LegalDocumentId], updated: LEGAL_UPDATED },
    200,
    { "Cache-Control": "public, max-age=300" },
  );
}
