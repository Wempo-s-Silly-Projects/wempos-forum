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

// Illegal-content reports (Discourse-parity F9; EU Digital Services Act,
// Art. 16 notices). Rebuilt for this forum (no Discourse code); off by
// default (module "dsa-reporting", Discourse's dsa_reporting_enabled).
// A signed-in member picks "it's illegal" in the normal report dialog,
// optionally names the law or country, and ticks the accuracy statement;
// the report's own reason is the explanation. Nothing is hidden on report:
// these sort first on the desk and wait for an admin. Details and the audit
// trail live in site_settings as "dsa_report.<reportId>" ({ law, goodFaith,
// at, postId, decision?, decidedAt?, decidedBy? }), staff-only, no table.
// Notices: the reporter gets a receipt and the outcome; the author hears
// only when their post is hidden for it (never just because of a report),
// with the law named and the appeal route. Guests can't use this form yet
// (they're pointed at the About contact): whether Art. 16 needs a guest
// route before this goes on in production is the owner's legal call.
import { forumDb } from "./core/forum-db.ts";
import { HttpError, json } from "./core/http.ts";
import { requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { isModuleOn } from "./core/modules.ts";
import { notifyStatement } from "./notifications.ts";

export const DSA_MODULE = "dsa-reporting";
export const DSA_PREFIX = "dsa_report.";
export const MAX_LAW_TEXT = 200;
// Label-only notification rows; the client paints them in the reader's
// language. "dsa:hidden:<postId>:<law>" carries what the author needs.
export const DSA_LABELS = Object.freeze({
  received: "dsa:received",
  hide_post: "dsa:actioned",
  dismiss: "dsa:dismissed",
  hidden: "dsa:hidden:",
});
const DECISIONS = Object.freeze({ hide_post: "action_taken", dismiss: "no_action" });
type Decision = keyof typeof DECISIONS;
const isDecision = (action: unknown): action is Decision =>
  typeof action === "string" && Object.hasOwn(DECISIONS, action);
// The audit row's JSON: always a law string, plus what was recorded.
interface DsaData { law: string; [field: string]: unknown }

// SQL fragment for the queue: joins a report's details row as `d`.
export const DSA_JOIN_SQL = "LEFT JOIN site_settings d ON d.key = 'dsa_report.' || r.id";

const flatten = (raw: unknown): string => (typeof raw === "string"
  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  ? raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()
  : "");

// cleanIllegalDetails(raw) -> { law } or throws 400. The accuracy box must
// be ticked (true, not just truthy); the law/country text is optional.
export function cleanIllegalDetails(raw: unknown): { law: string } {
  if (!raw || typeof raw !== "object") throw new HttpError(400, "fill in the illegal-content details.");
  if (Reflect.get(raw, "goodFaith") !== true) throw new HttpError(400, "tick the confirmation box to send an illegal-content report.");
  const law = flatten(Reflect.get(raw, "law"));
  if (law.length > MAX_LAW_TEXT) throw new HttpError(400, `keep the law or country under ${MAX_LAW_TEXT} characters.`);
  return { law };
}

// The details a create request carries, or null when it isn't an illegal
// report or the module is off (then it's an ordinary report).
export async function illegalDetailsFrom(
  env: Env, body: Record<string, unknown> | null | undefined, request: Request | null = null,
): Promise<{ law: string } | null> {
  if (body?.illegal === undefined || body?.illegal === null) return null;
  if (!(await isModuleOn(env, DSA_MODULE, request))) return null;
  return cleanIllegalDetails(body.illegal);
}

const readRow = async (env: Env, reportId: unknown): Promise<DsaData | null> => {
  const row = await forumDb(env).prepare("SELECT value FROM site_settings WHERE key = ? LIMIT 1")
    .bind(DSA_PREFIX + Number(reportId)).first();
  return row ? parseRow(row.value) : null;
};
const parseRow = (value: unknown): DsaData | null => {
  try {
    const data = JSON.parse(String(value));
    return data && typeof data === "object" && typeof data.law === "string" ? data : null;
  } catch {
    return null;
  }
};

// After the report row exists: the details/audit row and the reporter's receipt.
export async function recordIllegalReport(
  env: Env, { reportId, postId, reporterId }: { reportId: unknown; postId: unknown; reporterId: unknown },
  details: { law: string },
): Promise<void> {
  const at = nowSeconds();
  const data = { law: details.law, goodFaith: true, at, postId: Number(postId) };
  await forumDb(env).batch([
    forumDb(env).prepare("INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
      .bind(DSA_PREFIX + Number(reportId), JSON.stringify(data), at),
    notifyStatement(forumDb(env), Number(reporterId), DSA_LABELS.received),
  ]);
}

// The queue payload's `illegal` field from the joined row's value, or null.
export function illegalFromRow(value: unknown): { law: string } | null {
  if (value === null || value === undefined) return null;
  const data = parseRow(value);
  return data ? { law: data.law } : null;
}

// The author's notice label: which post, and the law when one was named.
export const hiddenLabel = (postId: unknown, law: unknown): string => (DSA_LABELS.hidden + Number(postId) + ":" + String(law ?? "")).slice(0, 200);

// After a resolve: record the decision on the audit row, tell the reporter,
// and, when the post was hidden, tell its author. Safety notices (no
// mutable kind), so they always land. Never reveals the reporter.
export async function finishIllegalReport(
  env: Env, report: Record<string, unknown> | null | undefined, action: unknown, staffId: unknown, authorId: unknown,
): Promise<boolean> {
  if (!report || !isDecision(action)) return false;
  const data = await readRow(env, report.id);
  if (!data) return false;
  const now = nowSeconds();
  const decided = { ...data, decision: DECISIONS[action], decidedAt: now, decidedBy: Number(staffId) };
  const statements = [
    forumDb(env).prepare("UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ?")
      .bind(JSON.stringify(decided), now, DSA_PREFIX + Number(report.id)),
    notifyStatement(forumDb(env), Number(report.reporter_id), DSA_LABELS[action]),
  ];
  if (action === "hide_post" && Number(authorId) > 0) {
    statements.push(notifyStatement(forumDb(env), Number(authorId), hiddenLabel(report.post_id, data.law)));
  }
  await forumDb(env).batch(statements);
  return true;
}

// GET /api/admin/dsa-reports: the staff-only audit trail, newest first.
export async function handleDsaReportRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== "/api/admin/dsa-reports") return null;
  if (method !== "GET") throw new HttpError(405, "that method isn't supported here.");
  await requireStaff(request, env, false);
  const { results = [] } = await forumDb(env).prepare(
    "SELECT d.key, d.value, r.status, r.created_at, reporter.username AS reporter, decider.username AS decider " +
      "FROM site_settings d JOIN reports r ON r.id = CAST(substr(d.key, " + (DSA_PREFIX.length + 1) + ") AS INTEGER) " +
      "JOIN users reporter ON reporter.id = r.reporter_id " +
      "LEFT JOIN users decider ON decider.id = r.resolved_by " +
      "WHERE d.key LIKE 'dsa\\_report.%' ESCAPE '\\' ORDER BY r.created_at DESC LIMIT 100",
  ).all<Record<string, unknown>>();
  const iso = (seconds: unknown) => (Number(seconds) > 0 ? new Date(Number(seconds) * 1000).toISOString() : null);
  return json({
    reports: results.map((row) => {
      const data: Readonly<Record<string, unknown>> = parseRow(row.value) || {};
      return {
        reportId: Number(String(row.key).slice(DSA_PREFIX.length)),
        postId: Number(data.postId) || null,
        law: data.law ?? "",
        submittedAt: iso(data.at ?? row.created_at),
        reporter: row.reporter,
        status: row.status,
        decision: data.decision ?? null,
        decidedAt: iso(data.decidedAt),
        decidedBy: row.decider ?? null,
      };
    }),
  });
}
