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

// The copyright and DMCA page (/copyright), as markdown.
//
// Written by us from what the code really does, not by a lawyer. When one of
// these facts changes, change the text here and LEGAL_UPDATED in api/legal.js.
import { LEGAL_CONTACT } from "./contact.js";

// An adult has to register the agent with the US Copyright Office first
// (17 U.S.C. § 512(c)(2), 37 CFR 201.38; docs/copyright-agent.md). Until then
// the page says it isn't done. Then: fill in AGENT, set AGENT_REGISTERED and
// change LEGAL_UPDATED. Never a home address.
const AGENT_REGISTERED = false;
const NOT_SET = "not filled in yet";
const AGENT = Object.freeze({
  provider: NOT_SET, // the full legal name of whoever provides the service
  providerAddress: NOT_SET, // a street address; a PO box needs a Copyright Office waiver
  agent: "copyright agent, Wempo's Forum",
  mailingAddress: NOT_SET, // the agent's own; a PO box is fine
  phone: NOT_SET,
  email: LEGAL_CONTACT,
});
const STRIKES_TO_A_BAN = 3; // counted per incident, not per notice
const RECORD_YEARS = 3;

const AGENT_STATUS = AGENT_REGISTERED
  ? "this is the agent we registered with the US Copyright Office."
  : `**heads up: our agent isn't registered with the US Copyright Office yet**, so some details below say "${NOT_SET}". that matters: until it's registered, the DMCA's "safe harbor" for sites with a designated agent (17 U.S.C. § 512(c)) doesn't apply to us yet. we still read every notice sent to the email address below and act on it the same way.`;

export const COPYRIGHT = `if you think something on Wempo's Forum uses your work without permission, this page says how to tell us and what happens next. it follows the US Digital Millennium Copyright Act (17 U.S.C. § 512). you don't have to live in the US to use it.

## 1. our copyright agent

${AGENT_STATUS}

- **service provider:** Wempo's Forum (also known as wempos-forum.com)
- **service provider's legal name:** ${AGENT.provider}
- **service provider's address:** ${AGENT.providerAddress}
- **designated agent:** ${AGENT.agent}
- **email:** ${AGENT.email}
- **mailing address:** ${AGENT.mailingAddress}
- **phone:** ${AGENT.phone}

email is the fastest way to reach us. please put "copyright notice" or "counter-notice" in the subject.

## 2. sending a takedown notice

before you send one, think about whether the use might be allowed anyway, for example as fair use. a notice has to be in writing and include all of this (17 U.S.C. § 512(c)(3)):

1. your physical or electronic signature (typing your full name works), as the copyright owner or someone allowed to act for them;
2. which work you own that you think was copied. if it's several works, a list of them;
3. the link to each post, reply or file on the forum you want removed, so we can find it;
4. your name, mailing address, phone number and email address;
5. a statement that you believe in good faith that the use isn't allowed by the copyright owner, their agent or the law;
6. a statement that the information in your notice is accurate, and, under penalty of perjury, that you're the owner or allowed to act for them.

if something's missing, we'll write back and ask for it. sending a notice you know is false can make you pay for the damage it causes (17 U.S.C. § 512(f)).

## 3. what we do with a notice

a notice is someone's claim that their copyright is being infringed. it isn't a ruling, and we don't decide who's right in a copyright dispute. what we do:

- we remove or hide the material quickly.
- we tell the member who posted it what was removed and why, and send them a copy of the notice (see section 6 for what's left out).
- we keep the notice and a record of what we did.

## 4. removed by mistake?

if your post was removed and you think we got it wrong (say the notice was about a different post, or it was missing something), you can just email us and say why. we'll take another look. that's informal, though: only a counter-notice (below) starts the legal process for putting material back.

## 5. sending a counter-notice

if your post was removed and you believe that was a mistake, or the material was misidentified, you can send a counter-notice to the same email address. it has to include (17 U.S.C. § 512(g)(3)):

1. your physical or electronic signature;
2. what was removed and where it was before (the link is enough);
3. a statement, under penalty of perjury, that you believe in good faith the material was removed or disabled by mistake or because it was misidentified;
4. your name, address and phone number, and a statement that you consent to the jurisdiction of the US federal district court for the judicial district where your address is (or, if you live outside the US, any judicial district where we can be found), and that you'll accept service of process from the person who sent the notice or their agent.

what happens next:

- we send a copy of your counter-notice, **including your name, address and phone number**, to whoever sent the notice. the law requires that, so they can take it to court if they want to.
- we tell them the material comes back in 10 business days.
- we restore it no sooner than 10 and no later than 14 business days after we got your counter-notice, unless they tell us first that they've gone to court to stop you. that 10 to 14 business days is a waiting period the law sets, not us deciding you're wrong.

only send one if you really believe it was a mistake: false counter-notices can cost you too (17 U.S.C. § 512(f)).

## 6. what gets shared, and how long we keep it

- **the member who posted** gets a copy of the notice with the sender's name and the details about the work, but **without the sender's phone number or address**.
- **the person who sent the notice** gets the full counter-notice, including the member's name, address and phone number, because the law requires it.
- a court can order us to hand over information that identifies an account (17 U.S.C. § 512(h)). we don't collect emails or real names, so there's usually little to give.
- we keep notices, counter-notices and a record of what we did for ${RECORD_YEARS} years after the case is closed, then delete them. we don't publish them or share them with anyone else.

## 7. repeat infringers

we close the accounts of members who repeatedly post other people's work without permission (17 U.S.C. § 512(i)).

- a strike is counted per substantiated incident, not per notice: we removed the material because of a valid notice, and the notice wasn't withdrawn and the material didn't come back after a counter-notice. several notices about the same posting count once.
- each strike is recorded on the account as a warning that says what was removed and why.
- an account with ${STRIKES_TO_A_BAN} strikes is banned, and banned members can't just make a new account to carry on.
- a clear piracy account can be banned sooner. that means an account that mostly exists to share full copies of other people's movies, shows, music, games, software, books or similar without permission.
- you can appeal a strike or a ban like any other moderation decision.

## 8. good to know

- we're not lawyers and can't tell you whether something is fair use.
- the forum's code being free software (AGPL) is about the code. posts belong to the people who wrote them (see the [terms](/terms)).
- for anything that isn't about copyright, use a post's report button or see the [terms](/terms).

## 9. contact

copyright questions: ${LEGAL_CONTACT}.`;
