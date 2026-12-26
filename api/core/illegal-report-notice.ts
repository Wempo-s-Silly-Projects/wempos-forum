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

// The illegal-content report page's text (/report-illegal): the EU Digital
// Services Act's notice route (Regulation (EU) 2022/2065, Art. 16) and the UK
// Online Safety Act's reporting and complaints duties (2023 c. 50, ss. 20, 21).
// Served by api/illegal-reports.ts (GET /api/illegal-reports/page), which the
// forms under it post to. DRAFT, not legal advice: if what we
// collect, how long we keep it or how a report is handled changes, change this
// text, api/illegal-reports.ts and the privacy policy together, and bump
// ILLEGAL_PAGE_UPDATED. No firm deadline here: "usually within a few days" is
// what a small volunteer team can keep.
export const ILLEGAL_PAGE_UPDATED = "2026-12-26";

export function illegalReportMarkdown(contact: string): string {
  return `if something on Wempo's Forum is illegal, you can report it here. you don't need an account. this page is for illegal content; for anything else that breaks our rules, use a post's report button if you have an account.

if someone is in danger right now, call your local emergency number first. we're a small forum and nobody watches reports around the clock.

## 1. child sexual abuse material

please read this part first if that's what you found.

- **don't copy, save, share or send** the picture, video or file to anyone, including us. in many countries that's a crime even when you're trying to help.
- give us only **where it is**: the link or the post number.
- you don't have to give your name or email.
- you can also report it to an official hotline: [NCMEC CyberTipline](https://report.cybertip.org) (US), [Internet Watch Foundation](https://report.iwf.org.uk) (UK), or [INHOPE](https://www.inhope.org/), which lists hotlines in other countries.

we look at these reports before anything else.

## 2. what to tell us

- **where it is**: the exact link (or the number) of each post. you can put several in one report, one per line.
- **why it's illegal**: a sentence or two is fine.
- **the kind and the law or country**, if you know them. both are optional.
- **the statement** that you believe in good faith that what you're telling us is accurate and complete.
- **your name and email**: optional. without an email address we can't write back to you, but we'll look at it just the same. if you give one, we use it to confirm that we got your report and to send you the decision, whenever the forum's email is working.

for intimate images of you or someone you act for, the [take it down page](/take-it-down) is faster and has a 48-hour limit. for copyright, see the [copyright page](/copyright).

## 3. what happens next

- you get a **code** as soon as you send the report. save it: we only keep a scrambled version, so we can't show it to you again or look it up for you.
- a person reads the report and decides, usually within a few days. we're a small volunteer team, so it can take longer.
- there are two possible outcomes: we take action (we remove the post, or do something else about it), or we don't. nothing is hidden just because it was reported, and no automatic tool makes the decision.
- type the code under "check a report" to see whether the report is still open, whether we took action, and the date and reason.
- we don't tell the person who posted it who reported it. they only hear from us if we remove their post.

## 4. if you think we got it wrong

- if we decided not to act, you can ask us to look again with your code, once, up to a year after the decision. it's free.
- you can also email ${contact}, complain to the regulator where you live (in the EU, your country's digital services coordinator), or go to court. asking us first isn't required.

## 5. what we keep

your report is only shown to our admins. your name, email and everything you typed are deleted one year after we decide on the report. the post number, the kind, the decision and the dates stay as our record. we don't store which account sent it. some information may need to be kept longer if the law requires it. see the [privacy policy](/privacy).`;
}
