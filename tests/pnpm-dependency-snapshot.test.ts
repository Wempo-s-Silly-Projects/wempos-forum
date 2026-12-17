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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
import { test } from "node:test";
import assert from "node:assert/strict";
import { toSnapshot } from "../scripts/pnpm-dependency-snapshot.mjs";

const SBOM = {
  metadata: { component: { "bom-ref": "pkg:npm/wempos-forum@6.0.0" } },
  components: [
    { purl: "pkg:npm/escape-html@1.0.3", "bom-ref": "pkg:npm/escape-html@1.0.3" },
    {
      purl: "pkg:npm/eslint@10.17.0",
      "bom-ref": "pkg:npm/eslint@10.17.0",
      properties: [{ name: "cdx:npm:package:development", value: "true" }],
    },
    { purl: "pkg:npm/ajv@6.12.6", "bom-ref": "pkg:npm/ajv@6.12.6", properties: [{ name: "cdx:npm:package:development", value: "true" }] },
    { name: "no-purl" },
  ],
  dependencies: [
    { ref: "pkg:npm/wempos-forum@6.0.0", dependsOn: ["pkg:npm/escape-html@1.0.3", "pkg:npm/eslint@10.17.0"] },
    { ref: "pkg:npm/eslint@10.17.0", dependsOn: ["pkg:npm/ajv@6.12.6"] },
  ],
};

const META = { sha: "abc123", ref: "refs/heads/main", runId: 42, scanned: "2026-12-16T00:00:00.000Z" };

test("direct, indirect, runtime and development are told apart", () => {
  const { resolved } = toSnapshot(SBOM, META).manifests["pnpm-lock.yaml"];
  assert.deepEqual(resolved["pkg:npm/escape-html@1.0.3"], {
    package_url: "pkg:npm/escape-html@1.0.3", relationship: "direct", scope: "runtime", dependencies: [],
  });
  assert.equal(resolved["pkg:npm/eslint@10.17.0"].scope, "development");
  assert.deepEqual(resolved["pkg:npm/eslint@10.17.0"].dependencies, ["pkg:npm/ajv@6.12.6"]);
  assert.equal(resolved["pkg:npm/ajv@6.12.6"].relationship, "indirect");
});

test("components without a purl are skipped", () => {
  assert.equal(Object.keys(toSnapshot(SBOM, META).manifests["pnpm-lock.yaml"].resolved).length, 3);
});

test("the snapshot carries the commit, ref and run", () => {
  const snapshot = toSnapshot(SBOM, META);
  assert.equal(snapshot.version, 0);
  assert.equal(snapshot.sha, "abc123");
  assert.equal(snapshot.ref, "refs/heads/main");
  assert.deepEqual(snapshot.job, { correlator: "dependency-submission", id: "42" });
});
