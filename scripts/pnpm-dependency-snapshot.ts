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

// Turns pnpm's CycloneDX SBOM into a GitHub dependency-graph snapshot.
// GitHub reads only the first YAML document of pnpm-lock.yaml, and pnpm 12
// writes two, so .github/workflows/dependency-submission.yml submits the
// whole tree this way to keep Dependabot alerts complete.
// Adapted from Discourse's dependency submission workflow
// (https://github.com/discourse/discourse, GPL-2.0-or-later).
//
//   node scripts/pnpm-dependency-snapshot.ts sbom.json > snapshot.json
// Reads GITHUB_SHA, GITHUB_REF and GITHUB_RUN_ID; MIN_PACKAGES (default 200)
// guards against submitting a truncated tree.

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DEV_PROPERTY = "cdx:npm:package:development";

// The CycloneDX fields `pnpm sbom` writes that the snapshot needs.
interface SbomComponent {
  purl?: string;
  "bom-ref"?: string;
  properties?: { name?: string; value?: string }[];
}
export interface Sbom {
  metadata?: { component?: { "bom-ref"?: string } };
  dependencies?: { ref?: string; dependsOn?: string[] }[];
  components?: SbomComponent[];
}
export interface SnapshotRun { sha: string | undefined; ref: string | undefined; runId: string | number | undefined; scanned: string }
interface ResolvedDependency { package_url: string; relationship: "direct" | "indirect"; scope: "development" | "runtime"; dependencies: string[] }

export function toSnapshot(sbom: Sbom, { sha, ref, runId, scanned }: SnapshotRun) {
  const rootRef = sbom.metadata?.component?.["bom-ref"];
  const dependsOn = new Map((sbom.dependencies ?? []).map((entry) => [entry.ref, entry.dependsOn ?? []]));
  const direct = new Set<string | undefined>(dependsOn.get(rootRef) ?? []);
  const resolved: Record<string, ResolvedDependency> = {};
  for (const component of sbom.components ?? []) {
    if (!component.purl) continue;
    const isDev = (component.properties ?? []).some((p) => p.name === DEV_PROPERTY && p.value === "true");
    resolved[component.purl] = {
      package_url: component.purl,
      relationship: direct.has(component["bom-ref"]) ? "direct" : "indirect",
      scope: isDev ? "development" : "runtime",
      dependencies: dependsOn.get(component["bom-ref"]) ?? [],
    };
  }
  return {
    version: 0,
    sha,
    ref,
    job: { correlator: "dependency-submission", id: String(runId) },
    detector: { name: "pnpm sbom", version: "1", url: "https://pnpm.io/cli/sbom" },
    scanned,
    manifests: {
      "pnpm-lock.yaml": { name: "pnpm-lock.yaml", file: { source_location: "pnpm-lock.yaml" }, resolved },
    },
  };
}

function main([sbomPath]: readonly string[]): void {
  if (!sbomPath) {
    console.error("usage: node scripts/pnpm-dependency-snapshot.ts sbom.json");
    process.exit(1);
  }
  const sbom = JSON.parse(readFileSync(sbomPath, "utf8")) as Sbom;
  const snapshot = toSnapshot(sbom, {
    sha: process.env.GITHUB_SHA,
    ref: process.env.GITHUB_REF,
    runId: process.env.GITHUB_RUN_ID,
    scanned: new Date().toISOString(),
  });
  const count = Object.keys(snapshot.manifests["pnpm-lock.yaml"].resolved).length;
  const min = Number(process.env.MIN_PACKAGES ?? 200);
  if (count < min) {
    console.error(`only ${count} packages in the SBOM (expected at least ${min}); not submitting`);
    process.exit(1);
  }
  process.stdout.write(JSON.stringify(snapshot));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
