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

// Outgoing email (2026-12-20, recovery email). One tiny adapter so the
// provider can change without touching the routes. Today: Resend's free
// plan over HTTPS (https://resend.com/docs/api-reference/emails/send-email,
// read 2026-12-20). Cloudflare Email Service was the first choice, but on
// the free Workers plan it only sends to verified addresses in our own
// account (https://developers.cloudflare.com/email-service/platform/pricing/,
// read 2026-12-20), and the forum stays on the free plan.
//
// Inert until both RESEND_API_KEY (secret, stdin only) and MAIL_FROM (var)
// are set: mailConfigured() is false and every recovery route says email
// recovery isn't switched on. A refused or failed send returns false and
// never throws; the address and the body are never logged.
export interface OutgoingMail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

type MailEnv = Pick<Env, "RESEND_API_KEY" | "MAIL_FROM" | "MAIL_REPLY_TO" | "MAIL_FETCH">;

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export function mailConfigured(env: Partial<MailEnv>): boolean {
  return typeof env.RESEND_API_KEY === "string" && env.RESEND_API_KEY !== "" &&
    typeof env.MAIL_FROM === "string" && env.MAIL_FROM !== "";
}

export async function sendMail(env: Partial<MailEnv>, mail: OutgoingMail): Promise<boolean> {
  if (!mailConfigured(env)) return false;
  const send = env.MAIL_FETCH ?? fetch;
  try {
    const response = await send(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      // Plain text only: no HTML, no tracking pixels, no click tracking.
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
        ...(env.MAIL_REPLY_TO ? { reply_to: env.MAIL_REPLY_TO } : {}),
      }),
    });
    if (!response.ok) {
      // 429 = the provider's daily/monthly quota. Status only, no address.
      console.warn("mail send refused", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.warn("mail send failed", error instanceof Error ? error.name : "unknown");
    return false;
  }
}
