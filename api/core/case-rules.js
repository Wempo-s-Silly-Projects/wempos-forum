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

// What a moderation case may say: the reasons, how many points an infraction
// is worth, and the outcome that is suggested for a total. It is a suggestion
// only; staff pick, and say why when they pick something else.
import { HttpError } from "./http.js";
import { applyWordFilter } from "../filter.js";
import { filterWords } from "../filterstore.js";

export const OUTCOMES = Object.freeze(["removal", "warning", "ban", "permanent_ban"]);
export const MAX_BAN_HOURS = 366 * 24;
export const POINTS_WINDOW_SECONDS = 90 * 24 * 60 * 60;

/** From this many points on, this is suggested. Highest first. */
export const LADDER = Object.freeze([
  { min: 15, outcome: "permanent_ban", hours: null },
  { min: 10, outcome: "ban", hours: 30 * 24 },
  { min: 7, outcome: "ban", hours: 7 * 24 },
  { min: 5, outcome: "ban", hours: 3 * 24 },
  { min: 3, outcome: "ban", hours: 24 },
  { min: 1, outcome: "warning", hours: null },
]);

export const REASONS = Object.freeze(["spam", "advertising", "harassment", "hate", "nsfw", "personal_info", "ban_evasion", "impersonation", "other"]);
const POINTS = Object.freeze({ light: 1, moderate: 3, severe: 6 });
export const SEVERITIES = Object.freeze(Object.keys(POINTS));
const CONTENT_KINDS = Object.freeze(["post", "reply", "lobby", "dm", "group_dm", "wall", "profile"]);
const PROFILE_FIELDS = Object.freeze(["bio", "status", "custom_css"]);
const MAX_INFRACTIONS = 10;
const MAX_DETAILS = 500;
const MAX_NOTE = 1000;

const bad = (message) => new HttpError(400, message);
const isLeftOut = (value) => value === undefined || value === null;

export function suggestedOutcome(points) {
  const { outcome, hours } = LADDER.find(({ min }) => points >= min) ?? LADDER.at(-1);
  return { outcome, hours };
}

export const isBan = (outcome) => outcome === "ban" || outcome === "permanent_ban";

export const pointsOf = (infractions) => infractions.reduce((sum, { points }) => sum + points, 0);

export function validOutcome(value) {
  if (!OUTCOMES.includes(value)) throw bad("pick removal, warning, ban or permanent ban.");
  return value;
}

export function banHours(value) {
  const hours = Number(value);
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_BAN_HOURS) throw bad(`Choose a ban length between 1 and ${MAX_BAN_HOURS} hours.`);
  return hours;
}

/** A note on a case, or null when it's empty. */
export function caseNote(env, value, name) {
  if (isLeftOut(value) || value === "") return null;
  if (typeof value !== "string") throw bad(`enter a valid ${name}.`);
  const text = value.trim();
  if (text.length > MAX_NOTE) throw bad(`The ${name} must be ${MAX_NOTE} characters or fewer.`);
  return text ? applyWordFilter(text, filterWords(env)) : null;
}

function infractionDetails(env, value) {
  if (isLeftOut(value) || String(value).trim() === "") return null;
  if (typeof value !== "string") throw bad("those details don't look right.");
  return applyWordFilter(value.trim().slice(0, MAX_DETAILS), filterWords(env));
}

// What the infraction is about, if it names something.
function contentOf({ contentKind, contentId, field = "bio" }) {
  if (isLeftOut(contentKind)) return { contentKind: null, contentId: null, field: null };
  if (!CONTENT_KINDS.includes(contentKind)) throw bad("pick a valid content type.");
  if (!Number.isSafeInteger(contentId) || contentId < 1) throw bad("that content id doesn't look right.");
  if (contentKind !== "profile") return { contentKind, contentId, field: null };
  if (!PROFILE_FIELDS.includes(field)) throw bad("choose bio, status or custom_css.");
  return { contentKind, contentId, field };
}

export function validInfractions(env, value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_INFRACTIONS) throw bad(`Add between 1 and ${MAX_INFRACTIONS} infractions.`);
  return value.map((item) => {
    if (!item || typeof item !== "object") throw bad("each infraction needs a reason and a severity.");
    const { reason, severity } = item;
    if (!REASONS.includes(reason)) throw bad("pick a valid infraction reason.");
    if (typeof severity !== "string" || !Object.hasOwn(POINTS, severity)) throw bad("pick light, moderate or severe.");
    const details = infractionDetails(env, item.details);
    if (reason === "other" && !details) throw bad("explain the infraction when the reason is Other.");
    return { reason, severity, points: POINTS[severity], details, ...contentOf(item) };
  });
}
