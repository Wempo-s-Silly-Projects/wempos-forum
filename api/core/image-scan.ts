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

// The picture scanner: asks Shield by Project Arachnid (a free service for
// sites) whether an uploaded picture is on its list of known abuse pictures.
// Client reference: https://github.com/cdncentreforchildprotection/arachnid-shield-sdk-python
// API: https://shield.projectarachnid.com/openapi.json (1.1.0, both read
// 2026-12-26). Setup and limits: docs/image-scanner.md.
//
// Off unless IMAGE_SCAN is "on", and then every step fails closed: with
// anything missing, broken or unclear the upload is refused and nothing is
// stored. It only knows pictures that are already on the provider's list.
import { nowSeconds, sha256Hex } from "./crypto.ts";
import { forumDb, type ForumDb, type ForumDbEnv, type ForumStatement } from "./forum-db.ts";
import { HttpError } from "./http.ts";
import { mailConfigured, sendMail } from "./mailer.ts";
import { mediaBucket } from "./media-store.ts";
import { REMOVED_IMAGE_MESSAGE, removeCopiesStatements } from "./removed-images.ts";

const SHIELD_ENDPOINT = "https://shield.projectarachnid.com/v1/media";
const SCAN_TIMEOUT_MS = 10_000;
const HOLD_CHUNK_BYTES = 1_000_000;
const MAX_ALERTS_PER_RUN = 5;
// D1 takes values up to 2 MB; no profile picture is bigger than this.
const MAX_COMPARED_BYTES = 1_900_000;
// The provider is refusing us or is busy, which says nothing about the picture.
const PROVIDER_TROUBLE_STATUSES: ReadonlySet<number> = new Set([401, 403, 404, 408, 429]);
export const SCAN_UNAVAILABLE_MESSAGE = "we couldn't check that picture just now, so it wasn't uploaded. try again in a few minutes.";

export type ImageScanEnv = ForumDbEnv & Partial<Pick<Env,
  "IMAGE_SCAN" | "IMAGE_SCAN_USERNAME" | "IMAGE_SCAN_PASSWORD" | "IMAGE_SCAN_ALERT_EMAILS" | "IMAGE_SCAN_FETCH" |
  "RESEND_API_KEY" | "MAIL_FROM" | "MAIL_REPLY_TO" | "MAIL_FETCH">>;

export type ImageSource = "attachment" | "gif" | "emoji" | "dm" | "avatar" | "pending_avatar" | "import";

export interface ScannableImage {
  readonly bytes: Uint8Array;
  readonly mime: string;
}

export interface ImageOrigin {
  readonly source: ImageSource;
  readonly uploaderId: number | null;
  readonly ref?: string | null;
  readonly postId?: number | null;
}

// "down" = no answer about this picture; ask again later.
export type ScanAnswer =
  | { readonly verdict: "clear" | "unsure" | "down" }
  | { readonly verdict: "match"; readonly classification: string; readonly matchType: string | null };

export const imageScanOn = (env: ImageScanEnv): boolean => env.IMAGE_SCAN === "on";

const alertAddresses = (env: ImageScanEnv): string[] =>
  (env.IMAGE_SCAN_ALERT_EMAILS ?? "").split(",").map((address) => address.trim()).filter((address) => address.includes("@"));

// A match nobody hears about helps no one, so the scanner won't work without
// an adult's address and working email.
export const imageScanReady = (env: ImageScanEnv): boolean =>
  Boolean(env.IMAGE_SCAN_USERNAME && env.IMAGE_SCAN_PASSWORD) && alertAddresses(env).length > 0 && mailConfigured(env);

function basicAuth(username: string, password: string): string {
  const raw = new TextEncoder().encode(username + ":" + password);
  return "Basic " + btoa(Array.from(raw, (byte) => String.fromCharCode(byte)).join(""));
}

function readAnswer(body: unknown, hash: string): ScanAnswer {
  const reply = (body && typeof body === "object" ? body : {}) as Readonly<Record<string, unknown>>;
  const { classification } = reply;
  if (classification === "csam" || classification === "harmful-abusive-material") {
    return { verdict: "match", classification, matchType: typeof reply.match_type === "string" ? reply.match_type : null };
  }
  // The answer has to be about the bytes we sent. The provider's "test" class
  // ends up as "unsure": refused, without a false alarm to the adults.
  const aboutOurs = typeof reply.sha256_hex === "string" && reply.sha256_hex.toLowerCase() === hash;
  return { verdict: classification === "no-known-match" && aboutOurs ? "clear" : "unsure" };
}

// Never throws and never logs anything about the picture.
export async function askScanner(env: ImageScanEnv, image: ScannableImage, hash: string): Promise<ScanAnswer> {
  if (!imageScanReady(env)) {
    console.error("image scan: switched on, but not fully set up (docs/image-scanner.md)");
    return { verdict: "down" };
  }
  const ask = env.IMAGE_SCAN_FETCH ?? fetch;
  try {
    const response = await ask(SHIELD_ENDPOINT, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: basicAuth(env.IMAGE_SCAN_USERNAME ?? "", env.IMAGE_SCAN_PASSWORD ?? ""),
        "Content-Type": image.mime,
      },
      body: image.bytes as BodyInit,
      redirect: "manual",
      signal: AbortSignal.timeout(SCAN_TIMEOUT_MS),
    });
    if (response.ok) return readAnswer(await response.json(), hash);
    console.error("image scan: provider answered", response.status);
    const aboutThisPicture = response.status >= 400 && response.status < 500 && !PROVIDER_TROUBLE_STATUSES.has(response.status);
    return { verdict: aboutThisPicture ? "unsure" : "down" };
  } catch (error) {
    console.error("image scan: provider unreachable:", error instanceof Error ? error.name : "unknown");
    return { verdict: "down" };
  }
}

export function verdictStatement(db: ForumDb, hash: string, verdict: "clear" | "match" | "unsure", now: number): ForumStatement {
  return db.prepare("INSERT OR REPLACE INTO image_scans (hash, verdict, checked_at) VALUES (?, ?, ?)").bind(hash, verdict, now);
}

const NEWEST_HOLD_SQL = "(SELECT MAX(id) FROM image_scan_holds WHERE hash = ?)";

// The one row the match was found in. Old rows can carry no hash (or another
// one), so the row is named directly: uploads and private pictures get the
// right hash, which stops them being served even when a legal hold keeps them.
function foundRowStatements(db: ForumDb, hash: string, { source, ref }: ImageOrigin): ForumStatement[] {
  if (!ref) return [];
  if (source === "attachment") return [db.prepare("UPDATE attachments SET hash = ? WHERE id = ?").bind(hash, ref)];
  if (source === "dm") return [db.prepare("UPDATE dm_images SET hash = ? WHERE id = ?").bind(hash, ref)];
  if (source === "gif") return [db.prepare("DELETE FROM gifs WHERE id = ?").bind(ref)];
  if (source === "emoji") return [db.prepare("DELETE FROM community_emoji WHERE id = ?").bind(ref)];
  return [];
}

// Profile pictures live on the account row without a hash, so they are found
// by their bytes, or by R2's list of hashes when the bytes live there and the
// row holds only a marker (that table exists only where R2 is bound). An old
// approved one comes back when only the waiting one matched (the same rule as
// rejecting it).
function clearAvatarStatements(
  env: ImageScanEnv, db: ForumDb, image: ScannableImage, hash: string, { source, ref }: ImageOrigin,
): ForumStatement[] {
  if (image.bytes.length > MAX_COMPARED_BYTES) return [];
  const rowFor = (wanted: ImageSource) => source === wanted && ref ? Number(ref) : null;
  const inR2 = mediaBucket(env) !== null;
  const orInR2 = (version: string) => inR2 ? ` OR (id, ${version}) IN (SELECT user_id, version FROM r2_avatar_objects WHERE sha256 = ?)` : "";
  const hashes = inR2 ? [hash] : [];
  return [
    db.prepare(
      "UPDATE users SET avatar_mime = NULL, avatar_data = NULL, avatar_updated_at = NULL, avatar_version = NULL, " +
        "avatar_status = CASE WHEN pending_avatar_mime IS NOT NULL THEN 'pending' ELSE NULL END WHERE avatar_data = ? OR id = ?" +
        orInR2("avatar_version"),
    ).bind(image.bytes, rowFor("avatar"), ...hashes),
    db.prepare(
      "UPDATE users SET pending_avatar_mime = NULL, pending_avatar_data = NULL, pending_avatar_updated_at = NULL, pending_avatar_version = NULL, " +
        "avatar_status = CASE WHEN avatar_mime IS NOT NULL THEN 'approved' ELSE NULL END WHERE pending_avatar_data = ? OR id = ?" +
        orInR2("pending_avatar_version"),
    ).bind(image.bytes, rowFor("pending_avatar"), ...hashes),
  ];
}

// The locked copy first, then the verdict, the block that keeps the same file
// out of every upload door, and the end of every copy already on the forum.
// One batch: all of it or none of it.
export function matchStatements(
  env: ImageScanEnv, db: ForumDb, image: ScannableImage, hash: string, origin: ImageOrigin,
  match: { readonly classification: string; readonly matchType: string | null }, now: number,
): ForumStatement[] {
  const chunks: ForumStatement[] = [];
  for (let seq = 0, offset = 0; offset < image.bytes.length; seq += 1, offset += HOLD_CHUNK_BYTES) {
    chunks.push(db.prepare(`INSERT INTO image_scan_hold_chunks (hold_id, seq, data) VALUES (${NEWEST_HOLD_SQL}, ?, ?)`)
      .bind(hash, seq, image.bytes.subarray(offset, offset + HOLD_CHUNK_BYTES)));
  }
  return [
    db.prepare(
      "INSERT INTO image_scan_holds (hash, mime, source, source_ref, post_id, uploader_id, uploader_name, classification, match_type, held_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, (SELECT username FROM users WHERE id = ?), ?, ?, ?)",
    ).bind(hash, image.mime, origin.source, origin.ref ?? null, origin.postId ?? null, origin.uploaderId, origin.uploaderId,
      match.classification, match.matchType, now),
    ...chunks,
    verdictStatement(db, hash, "match", now),
    ...foundRowStatements(db, hash, origin),
    ...removeCopiesStatements(db, [hash], null, null, now),
    ...clearAvatarStatements(env, db, image, hash, origin),
  ];
}

const alertText = (holdId: number): string => [
  "The picture scanner on the forum found a picture that is on the list of known child abuse pictures.",
  "",
  `It is locked as number ${holdId}. Nobody can see it on the forum, and a copy is kept as evidence.`,
  "",
  "What to do now:",
  "1. Don't open, copy or forward the picture, and don't delete anything.",
  "2. Report it at https://report.cybertip.org (NCMEC). In the US a site has to report this as soon as reasonably possible.",
  "3. The steps are in docs/image-scanner.md in the forum's code.",
].join("\n");

// Emails the adults about every hold nobody has been told about yet. Runs
// right after a match and again every hour until one email has gone out.
export async function sendHoldAlerts(env: ImageScanEnv, now: number = nowSeconds()): Promise<number> {
  const db = forumDb(env);
  const { results = [] } = await db.prepare(
    `SELECT id FROM image_scan_holds WHERE alerted_at IS NULL ORDER BY id LIMIT ${MAX_ALERTS_PER_RUN}`,
  ).all<{ id: number }>();
  let told = 0;
  for (const { id } of results) {
    const sent = await Promise.all(alertAddresses(env).map((to) =>
      sendMail(env, { to, subject: "Urgent: the forum's picture scanner found something", text: alertText(Number(id)) })));
    if (!sent.some(Boolean)) continue;
    await db.prepare("UPDATE image_scan_holds SET alerted_at = ? WHERE id = ?").bind(now, id).run();
    told += 1;
  }
  return told;
}

export async function tryHoldAlerts(env: ImageScanEnv): Promise<void> {
  try {
    await sendHoldAlerts(env);
  } catch (error) {
    console.error("image scan: alert failed, will retry:", error instanceof Error ? error.name : "unknown");
  }
}

// The scanner's say about one upload ("clear", always, while it is off).
// Only "clear" may be stored; "down" means asking again later can help.
export async function checkUpload(env: ImageScanEnv, image: ScannableImage, origin: ImageOrigin): Promise<ScanAnswer["verdict"]> {
  if (!imageScanOn(env)) return "clear";
  try {
    const db = forumDb(env);
    const hash = await sha256Hex(image.bytes);
    const answer = await askScanner(env, image, hash);
    if (answer.verdict === "match") {
      await db.batch(matchStatements(env, db, image, hash, origin, answer, nowSeconds()));
      await tryHoldAlerts(env);
      return "match";
    }
    if (answer.verdict === "clear") await verdictStatement(db, hash, "clear", nowSeconds()).run();
    return answer.verdict;
  } catch (error) {
    console.error("image scan: upload check failed:", error instanceof Error ? error.name : "unknown");
    return "down";
  }
}

// Every upload route calls this before it stores anything, staff included.
export async function assertUploadScanned(env: ImageScanEnv, image: ScannableImage, origin: ImageOrigin): Promise<void> {
  const outcome = await checkUpload(env, image, origin);
  if (outcome === "match") throw new HttpError(400, REMOVED_IMAGE_MESSAGE);
  if (outcome !== "clear") throw new HttpError(503, SCAN_UNAVAILABLE_MESSAGE);
}
