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
// Off unless IMAGE_SCAN is "on". Then nothing is stored without a clear
// answer: with anything missing, broken or odd the upload is refused. It only
// knows pictures that are already on the provider's list.
//
// Tests swap the provider for a fake with env.IMAGE_SCAN_FETCH.
import { isTakenDownHash } from "../attachments.js";
import { db, nowSeconds, rows } from "./db.js";
import { fail } from "./http.js";
import { imageChunks } from "./images.js";
import { mailConfigured, sendMail } from "./mailer.js";
import { mediaBucket } from "./media-store.js";
import { removeCopiesStatements } from "./removed-pictures.js";

const PROVIDER = "https://shield.projectarachnid.com/v1/media";
const ANSWER_WITHIN_MS = 10_000;
const ALERTS_PER_RUN = 5;
// D1 takes values up to 2 MB, and no profile picture is bigger than this.
const MAX_COMPARED_BYTES = 1_900_000;
const MATCHES = new Set(["csam", "harmful-abusive-material"]);
// The provider refuses us or is busy, which says nothing about the picture.
const NOT_ABOUT_THE_PICTURE = new Set([401, 403, 404, 408, 429]);

export const scannerOn = (env) => env.IMAGE_SCAN === "on";

const alertAddresses = (env) => (env.IMAGE_SCAN_ALERT_EMAILS ?? "").split(",").map((address) => address.trim()).filter((address) => address.includes("@"));

/** A match nobody hears about helps no one, so it needs an adult's address and working email too. */
export const scannerReady = (env) =>
  Boolean(env.IMAGE_SCAN_USERNAME && env.IMAGE_SCAN_PASSWORD) && alertAddresses(env).length > 0 && mailConfigured(env);

export const logNotReady = () => console.error("image scan: switched on, but not fully set up (docs/image-scanner.md)");

// ---- asking the provider -----------------------------------------------------

function basicAuth(username, password) {
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  return "Basic " + btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}

function readAnswer(answer, hash) {
  const { classification, match_type: matchType, sha256_hex: aboutHash } = answer ?? {};
  if (MATCHES.has(classification)) {
    return { verdict: "match", classification, matchType: typeof matchType === "string" ? matchType : null };
  }
  // It has to be about the bytes we sent. The provider's harmless "test" class
  // ends up as "unsure": refused, without a false alarm to the adults.
  const isOurs = typeof aboutHash === "string" && aboutHash.toLowerCase() === hash;
  return { verdict: classification === "no-known-match" && isOurs ? "clear" : "unsure" };
}

/**
 * What the provider says about { bytes, mime }: { verdict } is "clear",
 * "unsure" (it can't judge this picture), "down" (no answer, ask again later)
 * or "match", with its `classification` and `matchType`. Never throws, and
 * never logs anything about the picture.
 */
export async function askProvider(env, picture, hash) {
  if (!scannerReady(env)) {
    logNotReady();
    return { verdict: "down" };
  }
  try {
    const response = await (env.IMAGE_SCAN_FETCH ?? fetch)(PROVIDER, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: basicAuth(env.IMAGE_SCAN_USERNAME, env.IMAGE_SCAN_PASSWORD),
        "Content-Type": picture.mime,
      },
      body: picture.bytes,
      redirect: "manual",
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    });
    if (response.ok) return readAnswer(await response.json(), hash);
    console.error("image scan: provider answered", response.status);
    const aboutThePicture = response.status >= 400 && response.status < 500 && !NOT_ABOUT_THE_PICTURE.has(response.status);
    return { verdict: aboutThePicture ? "unsure" : "down" };
  } catch (error) {
    console.error("image scan: provider unreachable:", error instanceof Error ? error.name : "unknown");
    return { verdict: "down" };
  }
}

// ---- a match -------------------------------------------------------------------

export const verdictStatement = (database, hash, verdict, now) =>
  database.prepare("INSERT OR REPLACE INTO image_scans (hash, verdict, checked_at) VALUES (?, ?, ?)").bind(hash, verdict, now);

// The one row it was found in. An old row can carry no hash, or another one,
// so it is named directly. A post's picture gets the right hash, which stops
// it being shown even when a legal hold keeps the row.
const FOUND_ROW = {
  attachment: (database, hash, ref) => database.prepare("UPDATE attachments SET hash = ? WHERE id = ?").bind(hash, ref),
  dm: (database, hash, ref) => database.prepare("UPDATE dm_images SET hash = ? WHERE id = ?").bind(hash, ref),
  gif: (database, hash, ref) => database.prepare("DELETE FROM gifs WHERE id = ?").bind(ref),
  emoji: (database, hash, ref) => database.prepare("DELETE FROM community_emoji WHERE id = ?").bind(ref),
};

// Profile pictures sit on the member's row without a hash, so they are found by
// their bytes, or by R2's list of hashes when only an empty marker is on the
// row (that table only has to exist where R2 is bound). An old approved one shows again when only the waiting one matched.
function clearAvatarStatements(env, { bytes }, hash, { source, ref }) {
  if (bytes.length > MAX_COMPARED_BYTES) return [];
  const database = db(env);
  const inR2 = mediaBucket(env) !== null;
  const orInR2 = (version) => (inR2 ? ` OR (id, ${version}) IN (SELECT user_id, version FROM r2_avatar_objects WHERE sha256 = ?)` : "");
  const hashes = inR2 ? [hash] : [];
  const memberFor = (wanted) => (source === wanted && ref ? Number(ref) : null);
  return [
    database.prepare(
      "UPDATE users SET avatar_mime = NULL, avatar_data = NULL, avatar_updated_at = NULL, avatar_version = NULL, " +
        "avatar_status = CASE WHEN pending_avatar_mime IS NOT NULL THEN 'pending' ELSE NULL END WHERE avatar_data = ? OR id = ?" +
        orInR2("avatar_version"),
    ).bind(bytes, memberFor("avatar"), ...hashes),
    database.prepare(
      "UPDATE users SET pending_avatar_mime = NULL, pending_avatar_data = NULL, pending_avatar_updated_at = NULL, pending_avatar_version = NULL, " +
        "avatar_status = CASE WHEN avatar_mime IS NOT NULL THEN 'approved' ELSE NULL END WHERE pending_avatar_data = ? OR id = ?" +
        orInR2("pending_avatar_version"),
    ).bind(bytes, memberFor("pending_avatar"), ...hashes),
  ];
}

/**
 * Everything one match sets off, for one batch: the locked copy first, then the
 * verdict, the block at every upload, and the end of every copy already here.
 * `origin` is { source, uploaderId, ref?, postId? }.
 */
export function matchStatements(env, picture, hash, origin, { classification, matchType }, now) {
  const database = db(env);
  const { source, uploaderId = null, ref = null, postId = null } = origin;
  return [
    database.prepare(
      "INSERT INTO image_scan_holds (hash, mime, source, source_ref, post_id, uploader_id, uploader_name, classification, match_type, held_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, (SELECT username FROM users WHERE id = ?), ?, ?, ?)",
    ).bind(hash, picture.mime, source, ref, postId, uploaderId, uploaderId, classification, matchType, now),
    ...imageChunks(picture.bytes).map((chunk, seq) => database.prepare(
      "INSERT INTO image_scan_hold_chunks (hold_id, seq, data) VALUES ((SELECT MAX(id) FROM image_scan_holds WHERE hash = ?), ?, ?)",
    ).bind(hash, seq, chunk)),
    verdictStatement(database, hash, "match", now),
    ...(ref && FOUND_ROW[source] ? [FOUND_ROW[source](database, hash, ref)] : []),
    ...removeCopiesStatements(database, [hash], { now }),
    ...clearAvatarStatements(env, picture, hash, origin),
  ];
}

const alertText = (holdId) => [
  "The picture scanner on the forum found a picture that is on the list of known child abuse pictures.",
  "",
  `It is locked as number ${holdId}. Nobody can see it on the forum, and a copy is kept as evidence.`,
  "",
  "What to do now:",
  "1. Don't open, copy or forward the picture, and don't delete anything.",
  "2. Report it at https://report.cybertip.org (NCMEC). In the US a site has to report this as soon as reasonably possible.",
  "3. The steps are in docs/image-scanner.md in the forum's code.",
].join("\n");

/** Emails the adults about every match they haven't heard about yet. Right after a match, and every hour until one email went out. Never throws. */
export async function sendAlerts(env) {
  try {
    const unsent = await rows(db(env).prepare(`SELECT id FROM image_scan_holds WHERE alerted_at IS NULL ORDER BY id LIMIT ${ALERTS_PER_RUN}`));
    for (const { id } of unsent) {
      const mail = { subject: "Urgent: the forum's picture scanner found something", text: alertText(Number(id)) };
      const sent = await Promise.all(alertAddresses(env).map((to) => sendMail(env, { ...mail, to })));
      if (sent.some(Boolean)) await db(env).prepare("UPDATE image_scan_holds SET alerted_at = ? WHERE id = ?").bind(nowSeconds(), id).run();
    }
  } catch (error) {
    console.error("image scan: alert failed, will retry:", error instanceof Error ? error.name : "unknown");
  }
}

// ---- uploads ---------------------------------------------------------------------

/** The verdict about one upload: always "clear" while the scanner is off. Only "clear" may be stored; after "down", asking again can help. */
export async function scanUpload(env, picture, hash, origin) {
  if (!scannerOn(env)) return "clear";
  try {
    const answer = await askProvider(env, picture, hash);
    if (answer.verdict === "match") {
      await db(env).batch(matchStatements(env, picture, hash, origin, answer, nowSeconds()));
      await sendAlerts(env);
    } else if (answer.verdict === "clear") {
      await verdictStatement(db(env), hash, "clear", nowSeconds()).run();
    }
    return answer.verdict;
  } catch (error) {
    console.error("image scan: upload check failed:", error instanceof Error ? error.name : "unknown");
    return "down";
  }
}

/**
 * Every upload asks this before anything is stored, staff's too: pictures
 * that were taken down stay down, and the scanner has its say. `picture` is
 * { bytes, mime } without its metadata, `hash` the SHA-256 of those bytes.
 */
export async function assertPictureAllowed(env, picture, hash, origin) {
  if (await isTakenDownHash(env, hash)) fail(400, "image_blocked");
  const verdict = await scanUpload(env, picture, hash, origin);
  if (verdict === "match") fail(400, "image_blocked");
  if (verdict !== "clear") fail(503, "image_check_down");
}
