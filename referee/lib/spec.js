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

// The recordings as a plain-words spec, one page per ledger phase: for each
// route and method, what each kind of viewer gets back (status, error code,
// the shape of the JSON, the cache rule, whether the database changed).
// Meant for a person rewriting the forum by hand.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PHASES } from "./phases.js";
import { recordingsOf } from "./record.js";

function shape(value, depth = 0) {
  if (value === null) return "null";
  if (Array.isArray(value)) return value.length ? `[${shape(value[0], depth + 1)}, …${value.length}]` : "[]";
  if (typeof value === "object") {
    if (depth >= 2) return "{…}";
    const keys = Object.keys(value).sort();
    return "{" + keys.slice(0, 14).map((k) => `${k}: ${shape(value[k], depth + 1)}`).join(", ") + (keys.length > 14 ? ", …" : "") + "}";
  }
  return typeof value;
}

function summary(rec) {
  if (!rec) return "(not recorded)";
  if (rec.threw) return `throws ${rec.threw}`;
  const parts = [String(rec.status)];
  const body = rec.body ?? {};
  if (body.kind === "json") {
    const v = body.value;
    if (v && typeof v === "object" && !Array.isArray(v) && (v.code || v.error)) parts.push(v.code ? `code ${v.code}` : `"${String(v.error).slice(0, 60)}"`);
    else parts.push(shape(v));
  } else if (body.kind === "text") parts.push(`${(rec.headers?.["content-type"] ?? "text").split(";")[0]}, ${body.value.length} chars`);
  else if (body.kind === "bytes") parts.push(`${body.length} bytes`);
  const cache = rec.headers?.["cache-control"];
  if (cache) parts.push(`cache: ${cache}`);
  if (rec.headers?.location) parts.push(`→ ${rec.headers.location}`);
  if (rec.db) parts.push(`writes ${Object.keys(rec.db).join(", ")}`);
  if (rec.rateLimits) parts.push(`limits ${[...new Set(rec.rateLimits.map((l) => l.split(" ")[0].replace("_RATE_LIMITER", "").toLowerCase()))].join("+")}`);
  return parts.join(" · ");
}

export function writeSpec(preparedDir, runDir, outDir) {
  const cases = readFileSync(join(preparedDir, "cases.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const recordings = recordingsOf(runDir);
  mkdirSync(outDir, { recursive: true });
  const byPhase = new Map(PHASES.map((p) => [p, new Map()]));
  for (const c of cases) {
    const recording = recordings.next().value;
    if (recording?.id !== c.id) throw new Error(`the run is out of step with the case list at ${c.id}: record it again`);
    if (c.world !== "default") continue;
    const route = `${c.method} ${c.path.split("?")[0].replace(/\/(\d+|[0-9A-F]{10})(?=\/|$)/g, "/:id")}`;
    const routes = byPhase.get(c.phase) ?? byPhase.get("pages and agents");
    if (!routes.has(route)) routes.set(route, new Map());
    const viewers = routes.get(route);
    const line = summary(recording);
    if (!viewers.has(c.viewer)) viewers.set(c.viewer, new Set());
    if (viewers.get(c.viewer).size < 3) viewers.get(c.viewer).add(line);
  }
  const index = ["# Wempo's Forum: behaviour spec (recorded)", "", "One page per phase of the Multiverse ledger. Each route lists what each kind of viewer got back in the referee's seeded world.", ""];
  for (const [phase, routes] of byPhase) {
    const file = phase.replace(/\W+/g, "-") + ".md";
    index.push(`- [${phase}](${file}): ${routes.size} route+method entries`);
    const md = [`# ${phase}`, ""];
    for (const route of [...routes.keys()].sort()) {
      md.push(`## ${route}`, "");
      for (const [viewer, lines] of routes.get(route)) md.push(`- **${viewer}**: ${[...lines].join(" | ")}`);
      md.push("");
    }
    writeFileSync(join(outDir, file), md.join("\n"));
  }
  writeFileSync(join(outDir, "README.md"), index.join("\n") + "\n");
  return join(outDir, "README.md");
}
