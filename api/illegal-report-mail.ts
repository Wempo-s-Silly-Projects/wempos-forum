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

// The mails for an illegal-content report whose sender left an email (DSA
// Art. 16(4) and 16(5)): a receipt when it arrives, and the decision with the
// ways to challenge it. Nothing goes out while mail isn't configured
// (api/core/mailer.ts); the reference code shows the same things.
//
// Nobody checks that the address belongs to the sender, so a mail never
// repeats anything typed into the form, never holds the reference code (only
// its hash is stored) or the staff note, and receipts are capped: a few a day
// per address, and a daily total so reports can't use up the free mail quota
// that password resets need.
import { forumDb } from "./core/forum-db.ts";
import { nowSeconds } from "./core/crypto.ts";
import { sendMail } from "./core/mailer.ts";
import { siteName } from "./branding.ts";
import { LEGAL_CONTACT } from "./legal.ts";
import { executionContextFor } from "./search-index.ts";

const RECEIPTS_PER_ADDRESS_DAY = 3;
const RECEIPTS_PER_DAY = 30;
const DAY_SECONDS = 24 * 60 * 60;

interface MailText { readonly subject: string; readonly text: string }

const page = (origin: string): string => origin + "/report-illegal";

export function receiptMailText(site: string, origin: string): MailText {
  return {
    subject: `we got your report on ${site}`,
    text: [
      "hi,",
      "",
      `someone (hopefully you) sent us a report about illegal content on ${site} and gave this address. we got it.`,
      "",
      "a person will read it, usually within a few days. we're a small team and not here around the clock. we'll either take action or not, and we'll email you the decision.",
      "",
      `you can also check it with the code you got when you sent it: ${page(origin)}`,
      "",
      "wasn't you? you can ignore this email.",
      "",
      `- ${site}`,
    ].join("\n"),
  };
}

export function decisionMailText(site: string, origin: string, decision: "actioned" | "dismissed", canComplain: boolean): MailText {
  return {
    subject: `our decision on your report on ${site}`,
    text: [
      "hi,",
      "",
      decision === "actioned"
        ? `a person read your report about illegal content on ${site}, and we took action on it.`
        : `a person read your report about illegal content on ${site}, and we decided not to take action.`,
      "",
      `the date and any reason we gave are here, with the code you got when you sent it: ${page(origin)}`,
      "",
      "if you think we got it wrong:",
      ...(canComplain ? ["- ask us to look again on that page with your code. it's free, and you can do it once."] : []),
      `- email us: ${LEGAL_CONTACT}`,
      "- complain to the regulator where you live (in the EU, your country's digital services coordinator).",
      "- go to court. you don't have to ask us first.",
      "",
      `- ${site}`,
    ].join("\n"),
  };
}

async function underReceiptCaps(env: Env, email: string): Promise<boolean> {
  // This report is already stored, so the counts include it.
  const row = await forumDb(env).prepare(
    "SELECT COUNT(*) AS total, SUM(email = ?) AS same FROM illegal_notices WHERE email IS NOT NULL AND created_at > ? LIMIT 1",
  ).bind(email, nowSeconds() - DAY_SECONDS).first();
  return Number(row?.total) <= RECEIPTS_PER_DAY && Number(row?.same) <= RECEIPTS_PER_ADDRESS_DAY;
}

// After the reply when the worker gave us a context; tests wait for it.
async function afterReply(request: Request, task: Promise<unknown>): Promise<void> {
  const context = executionContextFor(request);
  if (context?.waitUntil) context.waitUntil(task);
  else await task;
}

export function mailReceipt(request: Request, env: Env, email: string): Promise<void> {
  const send = async (): Promise<void> => {
    if (!(await underReceiptCaps(env, email))) return;
    await sendMail(env, { to: email, ...receiptMailText(await siteName(env), new URL(request.url).origin) });
  };
  return afterReply(request, send());
}

export function mailDecision(request: Request, env: Env, email: string, decision: "actioned" | "dismissed", canComplain: boolean): Promise<void> {
  const send = async (): Promise<void> => {
    await sendMail(env, { to: email, ...decisionMailText(await siteName(env), new URL(request.url).origin, decision, canComplain) });
  };
  return afterReply(request, send());
}
