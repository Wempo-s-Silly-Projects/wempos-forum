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

// Puts members, places and missing items from an old community in the
// database, inside the daily write budget (budget.js). Posts are in
// write-posts.js.
//
// A source reader (Discord, NodeBB, or a backup read in the owner's browser)
// never writes. It answers a bundle: { members, places, posts, missing }.
// Whatever it can't carry over is a missing item, so the owner's report adds
// up: imported + listed as missing = what the source had.
//
// Nothing here goes through the post routes, so history sends no
// notifications, mentions or follows. Running it again never doubles
// anything: everything is looked up in its import_* map first. Members become
// placeholder accounts nobody can sign in to (their password hash is "!",
// which no password makes) until the person claims theirs (claim.js).
import { db, nowSeconds } from "../core/db.js";
import { ROWS, Run, lookup, writeAll } from "./budget.js";
import { baseUsername, tagLabel, tagSlug, usernameCandidate, withSuffix } from "./names.js";

const MAX_TAGS = 50;
const MAX_NAME_TRIES = 500;
export const FORMER_MEMBER = "~former-member";
/** No password makes this hash, so nobody can sign in before claiming the account (claim.js). */
export const NO_PASSWORD = "!";
export const DETAIL_MAX = 200;

const short = (value) => String(value ?? "").slice(0, DETAIL_MAX);

/** Makes the job row everything below works against. Returns its id. */
export async function createImportJob(env, { source, communityName, settings = {} }, now = nowSeconds()) {
  const made = await db(env).prepare(
    "INSERT INTO import_jobs (source, status, community_name, settings_json, created_at, updated_at) VALUES (?, 'scanned', ?, ?, ?, ?) RETURNING id",
  ).bind(source, short(communityName), JSON.stringify(settings), now, now).first();
  return Number(made.id);
}

export const missingStatement = (database, jobId, { kind, reason, sourceId, place, detail }) => database.prepare(
  "INSERT INTO import_missing (job_id, kind, reason, source_id, place, detail) VALUES (?, ?, ?, ?, ?, ?)",
).bind(jobId, kind, reason, String(sourceId ?? ""), short(place), short(detail));

/** Lists what a reader couldn't bring. `items` are { kind, reason, sourceId, place, detail }. */
export async function recordMissing(env, jobId, items, { startIndex = 0, nowMs } = {}) {
  const run = await Run.start(env, jobId, nowMs);
  return writeAll(run, "missing", items, startIndex,
    (item) => ({ statements: [missingStatement(run.db, jobId, item)], estimate: ROWS.missing }));
}

/** The source ids among `ids` that `table` already maps. */
const mapped = async (run, table, ids) => new Set((await lookup(run.db,
  `SELECT source_id FROM ${table} WHERE job_id = ? AND source_id IN (SELECT value FROM json_each(?))`, run.jobId, ids,
)).map((row) => row.source_id));

// ---- members ----

async function freeUsername(database, base, claimed) {
  for (let attempt = 1; attempt <= MAX_NAME_TRIES; attempt += 1) {
    const name = usernameCandidate(base, attempt);
    const key = name.toLowerCase();
    if (!claimed.has(key) && !(await database.prepare("SELECT 1 FROM users WHERE username_key = ? LIMIT 1").bind(key).first())) return name;
  }
  return withSuffix(base, "_" + crypto.getRandomValues(new Uint32Array(1))[0]);
}

const placeholderStatements = (run, { sourceId, name, joinedAt, isBot }) => [
  run.db.prepare(
    "INSERT INTO users (username, username_key, password_salt, password_hash, role, bio, created_at, account_version, accounts_v2_at) " +
      `VALUES (?, ?, '${NO_PASSWORD}', '${NO_PASSWORD}', 'member', '', ?, 2, ?)`,
  ).bind(name, name.toLowerCase(), joinedAt, joinedAt),
  run.db.prepare(
    "INSERT OR IGNORE INTO import_members (job_id, source_id, user_id, is_bot) SELECT ?, ?, id, ? FROM users WHERE username_key = ?",
  ).bind(run.jobId, sourceId, isBot ? 1 : 0, name.toLowerCase()),
];

/**
 * Old members -> placeholder accounts. Members to anonymise all share one
 * "former_member" account, and their names are never stored.
 * A member: { sourceId, displayName, sourceUsername, joinedAt, isBot, anonymise }.
 */
export async function writeMembers(env, jobId, members, { startIndex = 0, nowMs } = {}) {
  const run = await Run.start(env, jobId, nowMs);
  const known = await mapped(run, "import_members", [FORMER_MEMBER, ...members.slice(startIndex).map((member) => String(member.sourceId))]);
  const claimed = new Set();
  const counts = { created: 0, alreadyThere: 0, anonymised: 0, bots: 0 };

  async function unitFor(member) {
    const sourceId = String(member.sourceId);
    if (known.has(sourceId)) {
      counts.alreadyThere += 1;
      return null;
    }
    if (!member.anonymise) {
      const name = await freeUsername(run.db, baseUsername(member.displayName, member.sourceUsername), claimed);
      const joinedAt = Number.isSafeInteger(member.joinedAt) && member.joinedAt > 0 ? member.joinedAt : run.now;
      return { member, sources: [sourceId], name, statements: placeholderStatements(run, { sourceId, name, joinedAt, isBot: member.isBot }), estimate: ROWS.user + ROWS.member };
    }
    const share = run.db.prepare(
      "INSERT OR IGNORE INTO import_members (job_id, source_id, user_id, is_bot) SELECT ?, ?, user_id, ? FROM import_members WHERE job_id = ? AND source_id = ?",
    ).bind(jobId, sourceId, member.isBot ? 1 : 0, jobId, FORMER_MEMBER);
    if (known.has(FORMER_MEMBER)) return { member, sources: [sourceId], statements: [share], estimate: ROWS.member };
    const name = await freeUsername(run.db, "former_member", claimed);
    const former = placeholderStatements(run, { sourceId: FORMER_MEMBER, name, joinedAt: run.now });
    return { member, sources: [sourceId, FORMER_MEMBER], name, statements: [...former, share], estimate: ROWS.user + 2 * ROWS.member };
  }

  function added({ member, sources, name }) {
    for (const source of sources) known.add(source);
    if (name) claimed.add(name.toLowerCase());
    if (member.anonymise) counts.anonymised += 1;
    else counts.created += 1;
    if (member.isBot) counts.bots += 1;
  }

  return { ...await writeAll(run, "members", members, startIndex, unitFor, added), counts };
}

// ---- places ----

/**
 * Old channels and forums -> a tag and a board each. Places with the same
 * slug share a tag, also with one the forum already has. Past the forum's tag
 * limit a place gets no tag: its posts still come, and it is listed.
 * A place: { sourceId, name, kind: "chat" | "announcements" | "forum" }.
 */
export async function writePlaces(env, jobId, places, creatorId, { startIndex = 0, nowMs } = {}) {
  const run = await Run.start(env, jobId, nowMs);
  const known = await mapped(run, "import_places", places.slice(startIndex).map((place) => String(place.sourceId)));
  const counts = { places: 0, alreadyThere: 0 };

  function unitFor(place) {
    const sourceId = String(place.sourceId);
    if (known.has(sourceId)) {
      counts.alreadyThere += 1;
      return null;
    }
    const slug = tagSlug(place.name);
    const board = place.kind === "announcements" ? "updates" : "general";
    const statements = [
      run.db.prepare(
        `INSERT INTO forum_tags (slug, label, created_by, created_at) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM forum_tags) < ${MAX_TAGS} ` +
          "ON CONFLICT(slug) DO NOTHING",
      ).bind(slug, tagLabel(place.name), creatorId, run.now),
      run.db.prepare(
        "INSERT OR IGNORE INTO import_places (job_id, source_id, name, board, tag_id) VALUES (?, ?, ?, ?, (SELECT id FROM forum_tags WHERE slug = ?))",
      ).bind(jobId, sourceId, short(place.name), board, slug),
      run.db.prepare(
        "INSERT INTO import_missing (job_id, kind, reason, source_id, place, detail) " +
          "SELECT ?, 'place', 'unsupported', ?, ?, 'no tag: the forum tag limit was reached' WHERE NOT EXISTS (SELECT 1 FROM forum_tags WHERE slug = ?)",
      ).bind(jobId, sourceId, short(place.name), slug),
    ];
    return { sourceId, statements, estimate: ROWS.tag + ROWS.place + ROWS.missing };
  }

  function added({ sourceId }) {
    known.add(sourceId);
    counts.places += 1;
  }

  return { ...await writeAll(run, "places", places, startIndex, unitFor, added), counts };
}
