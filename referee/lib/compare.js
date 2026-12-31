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

// Turns two recordings of the same case into a list of differences, each
// with a path a person can read ("status", "header content-security-policy
// script-src", "body.posts[0].title", "db posts +1 row"). Triage entries
// (triage.json) mark reviewed, intended differences so they stop counting.

const IGNORED_HEADERS = new Set(["date"]);

function cspParts(value) {
  const out = {};
  for (const part of String(value).split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    out[tokens[0].toLowerCase()] = tokens.slice(1).sort().join(" ");
  }
  return out;
}

function listParts(value) {
  return String(value).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).sort().join(", ");
}

function cookieParts(value) {
  const [pair, ...attrs] = String(value).split(";").map((s) => s.trim());
  const eq = pair.indexOf("=");
  const name = eq < 0 ? pair : pair.slice(0, eq);
  const cookieValue = eq < 0 ? "" : pair.slice(eq + 1);
  return { name, value: cookieValue === "" ? "(empty)" : "(set)", attrs: attrs.map((a) => a.toLowerCase()).sort().join("; ") };
}

// Header map -> flat comparable entries: CSP by directive, lists as sets.
export function headerEntries(headers) {
  const out = {};
  for (const [name, value] of Object.entries(headers ?? {})) {
    const key = name.toLowerCase();
    if (IGNORED_HEADERS.has(key)) continue;
    if (key === "content-security-policy" || key === "content-security-policy-report-only") {
      for (const [directive, sources] of Object.entries(cspParts(value))) out[`${key} ${directive}`] = sources;
    } else if (key === "vary" || key === "allow" || key === "access-control-allow-methods" || key === "access-control-allow-headers") {
      out[key] = listParts(value);
    } else if (key === "set-cookie") {
      const cookies = Array.isArray(value) ? value : [value];
      for (const cookie of cookies) {
        const parsed = cookieParts(cookie);
        out[`set-cookie ${parsed.name}`] = `${parsed.value}; ${parsed.attrs}`;
      }
    } else {
      out[key] = String(value);
    }
  }
  return out;
}

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

// Deep JSON diff; object key order is ignored, array order is not.
export function jsonDiff(a, b, path, out, cap = 40) {
  if (out.length >= cap) return;
  const ta = typeOf(a);
  const tb = typeOf(b);
  if (ta !== tb) {
    out.push({ path, kind: "type", before: short(a), after: short(b) });
    return;
  }
  if (ta === "array") {
    if (a.length !== b.length) out.push({ path: `${path}.length`, kind: "value", before: a.length, after: b.length });
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) jsonDiff(a[i], b[i], `${path}[${i}]`, out, cap);
    return;
  }
  if (ta === "object") {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of [...keys].sort()) {
      if (!(key in b)) out.push({ path: `${path}.${key}`, kind: "field removed", before: short(a[key]) });
      else if (!(key in a)) out.push({ path: `${path}.${key}`, kind: "field added", after: short(b[key]) });
      else jsonDiff(a[key], b[key], `${path}.${key}`, out, cap);
    }
    return;
  }
  if (a !== b) out.push({ path, kind: "value", before: short(a), after: short(b) });
}

function short(value) {
  const text = JSON.stringify(value);
  if (text === undefined) return undefined;
  return text.length > 160 ? text.slice(0, 157) + "..." : JSON.parse(text);
}

function firstTextDifference(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return { at: i, before: a.slice(Math.max(0, i - 40), i + 80), after: b.slice(Math.max(0, i - 40), i + 80) };
}

// A page in two parts: what is on it, and the scripts it asks for. Comments
// and spacing are neither, and a rebuilt page may load its code differently.
export function pageParts(html) {
  const lower = html.toLowerCase();
  const past = (text, from) => { const at = lower.indexOf(text, from); return at < 0 ? html.length : at + text.length; };
  const content = [];
  const scripts = [];
  let done = 0;
  while (done < html.length) {
    const at = html.indexOf("<", done);
    if (at < 0) break;
    content.push(html.slice(done, at));
    if (lower.startsWith("<!--", at)) {
      done = past("-->", at + 4);
      continue;
    }
    const opening = lower.slice(at, past(">", at));
    const isScript = opening.startsWith("<script") && " \n\t>".includes(opening[7]);
    done = isScript ? past(">", past("</script", at)) : at + opening.length;
    // Data for the page and structured data are content, not code.
    const isCode = isScript ? !/type="application\/(ld\+json|json)"/.test(opening) : opening.startsWith("<link") && opening.includes('rel="modulepreload"');
    (isCode ? scripts : content).push(html.slice(at, done));
  }
  content.push(html.slice(done));
  const oneSpaced = (text) => text.replace(/\s+/g, " ").trim();
  return { content: oneSpaced(content.join("")), scripts: scripts.map(oneSpaced).sort().join("\n") };
}
const isPage = (text) => /^\s*<!doctype html/i.test(text);

function diffTexts(before, after, path, out) {
  if (before === after) return;
  if (!isPage(before) || !isPage(after)) {
    out.push({ path, kind: "text", ...firstTextDifference(before, after) });
    return;
  }
  const a = pageParts(before);
  const b = pageParts(after);
  if (a.content !== b.content) out.push({ path, kind: "text", ...firstTextDifference(a.content, b.content) });
  if (a.scripts !== b.scripts) out.push({ path: `${path} scripts`, kind: "text", ...firstTextDifference(a.scripts, b.scripts) });
}

function diffBodies(before, after, path, out) {
  const ba = before ?? { kind: "none" };
  const bb = after ?? { kind: "none" };
  if (ba.kind !== bb.kind) {
    out.push({ path, kind: "type", before: ba.kind, after: bb.kind });
  } else if (ba.kind === "json") {
    jsonDiff(ba.value, bb.value, path, out);
  } else if (ba.kind === "text") {
    diffTexts(ba.value, bb.value, path, out);
  } else if (ba.kind === "bytes") {
    if (ba.sha256 !== bb.sha256) out.push({ path, kind: "bytes", before: `${ba.length} bytes`, after: `${bb.length} bytes` });
  }
}

export function diffRecordings(before, after) {
  const out = [];
  if (!before || !after) {
    out.push({ path: "recording", kind: before ? "missing in candidate" : "missing in baseline" });
    return out;
  }
  if (before.threw || after.threw) {
    if (before.threw !== after.threw) out.push({ path: "threw", kind: "value", before: before.threw ?? null, after: after.threw ?? null });
  }
  if (before.status !== after.status) out.push({ path: "status", kind: "value", before: before.status, after: after.status });
  const ha = headerEntries(before.headers);
  const hb = headerEntries(after.headers);
  for (const key of [...new Set([...Object.keys(ha), ...Object.keys(hb)])].sort()) {
    if (ha[key] !== hb[key]) out.push({ path: `header ${key}`, kind: key in ha ? (key in hb ? "value" : "header removed") : "header added", before: ha[key], after: hb[key] });
  }
  diffBodies(before.body, after.body, "body", out);
  if (before.next || after.next) {
    if (before.next?.path !== after.next?.path) out.push({ path: "next page", kind: "value", before: before.next?.path, after: after.next?.path });
    if (before.next?.status !== after.next?.status) out.push({ path: "next page status", kind: "value", before: before.next?.status, after: after.next?.status });
    diffBodies(before.next?.body, after.next?.body, "next page body", out);
  }
  const hops = Math.max(before.follow?.length ?? 0, after.follow?.length ?? 0);
  for (let i = 0; i < hops; i += 1) {
    for (const diff of diffRecordings(before.follow?.[i], after.follow?.[i])) out.push({ ...diff, path: `redirect ${i + 1} ${diff.path}` });
  }
  const da = before.db ?? {};
  const db = after.db ?? {};
  for (const table of [...new Set([...Object.keys(da), ...Object.keys(db)])].sort()) {
    const x = JSON.stringify(da[table] ?? null);
    const y = JSON.stringify(db[table] ?? null);
    if (x === y) continue;
    const count = (side) => side ? `+${side.addedCount ?? side.added.length} -${side.removedCount ?? side.removed.length}` : "no change";
    const sub = [];
    if (da[table] && db[table]) jsonDiff(da[table], db[table], `db ${table}`, sub, 12);
    out.push({ path: `db ${table}`, kind: "write", before: count(da[table]), after: count(db[table]), detail: sub.slice(0, 6) });
  }
  // Which limiter was asked, and with whose key: a dropped limiter, or one
  // whole site sharing a bucket, is a change members would feel.
  // The AI jobs behind one request run side by side, so their order says nothing.
  for (const [field, path] of [["rateLimits", "rate limits"], ["ai", "AI calls"]]) {
    const inOrder = (calls = []) => (field === "ai" ? calls.map((call) => JSON.stringify(call)).sort() : calls);
    const x = inOrder(before[field]);
    const y = inOrder(after[field]);
    if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ path, kind: "value", before: x, after: y });
  }
  const oa = JSON.stringify(before.outbound ?? []);
  const ob = JSON.stringify(after.outbound ?? []);
  if (oa !== ob) out.push({ path: "outbound fetches", kind: "value", before: before.outbound ?? [], after: after.outbound ?? [] });
  return out;
}

// triage.json entries: `case` and `path` are regexes on the case id and the
// difference's path. Optional, to accept no more than was reviewed: `kind`
// (exact), `before` and `after` (regexes on the value as JSON) and `code`, the
// error code the candidate answers with.
function accepts(entry, caseId, diff, code) {
  const fits = (pattern, value) => pattern === undefined || new RegExp(pattern).test(JSON.stringify(value) ?? "");
  return new RegExp(entry.case).test(caseId) && new RegExp(entry.path).test(diff.path) &&
    (entry.kind === undefined || entry.kind === diff.kind) && (entry.code === undefined || entry.code === code) &&
    fits(entry.before, diff.before) && fits(entry.after, diff.after);
}

export function applyTriage(caseId, diffs, triage, code) {
  const open = [];
  const accepted = [];
  for (const diff of diffs) {
    const rule = triage.find((entry) => accepts(entry, caseId, diff, code));
    if (rule) accepted.push({ ...diff, reason: rule.reason });
    else open.push(diff);
  }
  return { open, accepted };
}
