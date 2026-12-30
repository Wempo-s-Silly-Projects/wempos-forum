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

// The privacy policy (/privacy), as markdown. New cookies, outside services and
// retention times belong in here. If the South Korea or China consent items
// change, CONSENT_NOTICE_VERSION in api/core/signup-consent.js goes up too.
//
// Written by us from what the code really does, not by a lawyer. When one of
// these facts changes, change the text here and LEGAL_UPDATED in api/legal.js.
import { LEGAL_CONTACT } from "./contact.js";

export const PRIVACY = `this page says what we collect, why, how long we keep it and what you can do about it. short version: we don't ask for your real name, show ads or use third-party analytics, and we never store your IP address. an email address is optional, and we only use it to help you get back into your account.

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

**your birth month and year** (to check you're old enough to join, and to work out your age group): asked at sign-up, and once from members who joined before we asked. the server uses them once while it handles that request, then throws them away. they aren't stored with your account or anywhere else, and they aren't logged. we never keep your birthday or your exact age.

**your country, your U.S. state if you live in the U.S., and your age group** (to follow laws that depend on where you live or how old you are, like turning a feature off in one state or country): asked at sign-up, and once from members who joined before we asked. we keep the country, the state and an age group: 13–15, 16–17 or 18+. they're never shown on the forum or to other members, they aren't used for ads or to pick what you see, and we only use them to switch things on or off where a law asks. you can see them in your data download.

**what you put on the forum** (because that's what a forum is):

- posts, replies, edits and their history, reactions, polls and votes, bookmarks, uploads (like avatars and attachments), profile fields, your wall, follows, blocks, messages to other members and your settings;
- reports you file, appeals, and moderation records about your account (warnings, bans, cases).

**copyright notices and counter-notices** (to handle them, and because the law asks us to): if you email us one, we keep it with a record of what we did about it. a counter-notice, including the name, address and phone number in it, is passed on to whoever sent the original notice, because US copyright law (17 U.S.C. § 512(g)) requires that. see the [copyright page](/copyright).

**take it down requests** (to remove intimate images shared without consent, because US law asks us to): where the image is, whether it shows you or someone you act for, your good-faith statement and any details you add (which can include other things that identify you or the person in the image), your typed signature and how to reach you. you don't need an account. we don't share your request with whoever posted the image. the owner and the adults they picked to help with these requests can read it. if you email it instead, the message reaches us through our email and Cloudflare's email routing. see the [take it down page](/take-it-down).

**picture fingerprints** (to find copies of images someone asked us to take down): for every picture uploaded here, private messages included, we work out a small fingerprint and compare it only with pictures from removal requests. Cloudflare (our host) scales the picture down for this. we don't use fingerprints for anything else: no face recognition, no profiles, no ads. a possible copy in a private message is only named as one; nobody is shown the message or the picture.

**technical data** (for security and to keep the forum working):

- your IP address is used while a request is being handled (rate limits, the bot check, and estimating your country for the sign-up consent form). we don't store the IP address itself. to enforce bans and the new-accounts-per-network limit, we store a one-way keyed hash of your network address. it can't be turned back into the address. the per-network sign-up count is deleted the next day.
- your browser's User-Agent ties the bot check's pass to your browser.
- anonymous daily counts: how many times each kind of page was viewed, which sites linked here (host name only), page speed numbers and error counts. none of it says who you are. we keep it 90 days.
- Cloudflare, our host, keeps its own request logs for security and operations, under its own policy.

we don't collect your real name, phone number or precise location, we don't keep your birthday or exact age, and we don't ask for an email address unless you choose to add one for recovery. we don't sell data, show ads or use third-party analytics.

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

we only hand data to anyone else if the law requires it, like passing a copyright counter-notice on to the person who sent the notice.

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
- **birth month and year**: not kept at all.
- **country, U.S. state and age group**: until you delete your account (or we erase it).
- **take it down requests**: your signature, contact details and any details you added are deleted one year after we decide on the request. while a request is still open we keep them, so we can reach you. the rest of the request (where the image was, what we did and when) stays as our record, with a fingerprint of the removed image so copies can be recognised. the fingerprint of any other picture is deleted within a day of the picture itself.
- **legal holds**: if the law makes us keep something (for example material we report to NCMEC, which US law says to keep for a year after the report, or a legally valid preservation requirement), we keep that part, hidden from the forum, until the duty ends, even if you or we try to delete it. then it goes like everything else.
- **copyright notices and counter-notices**: 3 years after the case is closed (see the [copyright page](/copyright)).
- **children's information**: we don't collect it on purpose (see section 9), so there's no purpose we keep it for, and our only business need is to hold it long enough to find it and erase it. we don't keep it longer than reasonably necessary, and never indefinitely. if we confirm an account belongs to a child under the minimum age, we only keep it long enough to erase it: it's gone from the live forum and the private archive within 30 days, and from backups within 90 days, when those backups expire. if we ever restore a backup, we apply those erasures again before it goes live.
- **backups**: we sometimes take a database backup. copies are kept privately and deleted when they're no longer needed, so deleted data can stay in an old backup for a while.

## 8. your rights

- **see and take your data**: settings has an export that downloads what we hold about your account.
- **fix it**: edit your profile and posts at any time.
- **delete it**: delete posts, or your whole account, from settings. for the archived copies, see section 7.
- **object, restrict or ask anything else**: have an objection, want to restrict how your data is used, or have another privacy request? email ${LEGAL_CONTACT}. we'll answer within 30 days.
- **refuse**: in South Korea and China you can refuse the consent items at sign-up. they're needed to run an account, so without them you can still read the forum as a guest but can't sign up.
- **complain**: you can complain to your data protection authority (for example the PIPC in South Korea).

## 9. kids, and notice for parents (COPPA)

Wempo's Forum is for a general audience and isn't made for children. you need to be at least 13 to make an account (14 in South Korea and China). sign-up asks for your birth month and year in a neutral way, uses the answer only for that check and to work out an age group (13–15, 16–17 or 18+), and doesn't keep the answer itself. if you're under the minimum age, you can't make an account. you can still read public pages as a guest. guests aren't asked for anything that identifies them; the technical data in section 2 is only used to run and protect the site.

we don't run a parental consent process, so we don't knowingly collect personal information from children under 13 (or under 14 in South Korea and China), and we never sell it, use it for ads or share it with anyone except Cloudflare, our host, and Resend, which only sends recovery emails if a recovery address was added (section 5). both only process it for us.

**what a child's account would hold, if one slipped through**: the same things as any account (section 2): a username and display name, a password hash, sign-in security settings, the sign-up consent record, their country, U.S. state and age group, whatever they post or upload, messages, settings, and the technical data. posts, replies, profile fields, the display name and uploads are public, so a child could make personal information public there. we use all of it only to run the account and the forum. Cloudflare (our host, section 5) processes it for us to run the site, and jsDelivr sees the IP address and User-Agent of any browser that downloads the forum's files from it. we don't use any of it for ads, and nothing else is shared.

**identifiers we use to run the site**: the sign-in cookie, the bot check's pass, the keyed hash of a network address (for bans and the sign-up limit) and the IP address while a request is handled. these are only used to keep you signed in, protect the forum and make it work. we never use them to contact a specific person, to build a profile of anyone, or for ads.

**if a child has an account anyway** (for parents and guardians):

- **ask us to erase it**: email ${LEGAL_CONTACT} with the username. we don't ask for ID documents, but we'll do a simple check that the request really comes from the child's parent or guardian (for example, asking about details of the account), so nobody can get someone else's account wiped just by knowing a username. then we erase the whole account: the account, posts and replies, uploads, messages, reactions, follows, settings, sessions, network hashes, the consent record, the country, state and age group, any recovery email address, and the private archived copies of their deleted posts that we'd normally keep. we don't keep a note saying why. section 7 says how fast.
- **see what it holds first**: if you'd like a copy before it's erased, say so. before we show anything, we'll check more carefully that you really are the child's parent or legal guardian, so a stranger can't get a child's information by asking.
- **no child accounts**: we don't allow accounts for children under the minimum age, so when we confirm one, we close it and delete its data. that also stops any further collection.
- **existing accounts**: people who joined before the age question existed are asked once, the same neutral way. if the answer is under the minimum age, posting is locked and a person on our side checks the account. if an account is reported, or that check confirms it belongs to a child under the minimum age, a person closes and erases it as above. nothing deletes an account automatically.
- **who to contact**: Wempo, at ${LEGAL_CONTACT}. the forum's website is wempos-forum.com.

## 10. security

passwords are hashed, 2FA secrets are encrypted, sessions are random tokens stored only as hashes, the site is HTTPS-only, and admin tools live on their own host. no system is perfect. found a security problem? see the security policy in the code repository.

## 11. changes

if we change this policy, the date at the top changes, and for big changes we'll post in forum news. if a change affects what you agreed to at sign-up in South Korea or China, we'll ask for your consent again.`;
