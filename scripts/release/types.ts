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

// Release train: the shapes its parts agree on. No code here.
//   train.ts        the order of steps; knows nothing about Cloudflare or HTTP
//   platform-cf.ts  Platform on the Cloudflare API and wrangler
//   smoke.ts        Smoke: black-box HTTP checks, no imports from the app
//   gate.ts         Gate: what has to be true before anything is uploaded
// tests/release/local-cloud.ts is a second Platform that runs real builds on
// this machine behind a local traffic splitter, for rehearsals and tests.

export type AppName = "forum" | "accounts";

export interface Share {
  readonly versionId: string;
  readonly percentage: number;
}

// One uploaded version, with what the API says about it. Secrets are names
// only; no secret value ever enters the train.
export interface VersionInfo {
  readonly versionId: string;
  readonly createdOn: string;
  readonly vars: Readonly<Record<string, string>>;
  readonly secretNames: readonly string[];
  // "type:name" for every binding that isn't a plain var or a secret.
  readonly bindings: readonly string[];
}

export interface UploadOptions {
  readonly commit: string;
  readonly message: string;
  readonly vars: Readonly<Record<string, string>>;
}

export interface ErrorRate {
  readonly requests: number;
  readonly errors: number;
}

export interface Platform {
  // What visitors get right now: one version, or two during a split.
  live(): Promise<readonly Share[]>;
  version(versionId: string): Promise<VersionInfo>;
  // Uploads without sending anyone to it. Returns the version id.
  upload(options: UploadOptions): Promise<string>;
  // Shares must add up to 100; one or two versions; 0 is allowed.
  deploy(shares: readonly Share[], message: string): Promise<void>;
  // Cron and route changes, which a version upload leaves out.
  applyTriggers(): Promise<void>;
  // Durable Object class changes can't be split or rolled back past.
  // Returns why this build can't go through the train, or null.
  blockedBy(): Promise<string | null>;
  // Request header that sends a request to one version of the deployment.
  overrideHeaders(versionId: string): Readonly<Record<string, string>>;
  // Server-side errors for one version since `since`; null when they can't be
  // read (never 0 errors: unknown and fine are not the same).
  errorRate(versionId: string, since: Date): Promise<ErrorRate | null>;
}

export interface SmokeTarget {
  readonly app: AppName;
  readonly origin: string;
  // Sent with every request, e.g. the version override.
  readonly headers: Readonly<Record<string, string>>;
  // /api/version has to say exactly this commit.
  readonly commit: string;
  // Migration names in this build; the live database must have them all.
  readonly migrations: readonly string[];
  // "full" once per stage, "light" for the repeated checks while watching.
  readonly depth: "full" | "light";
  // Beta only: a forum with nothing in it yet is fine. Production has members,
  // so there an empty forum means the wrong database or a broken build.
  readonly mayBeEmpty?: boolean;
  // Beta only: the owner may have put the whole site behind a code
  // (api/site-lock.js). On the live site a lock is a failure.
  readonly mayBeLocked?: boolean;
}

export interface CheckResult {
  readonly name: string;
  readonly ok: boolean;
  readonly ms: number;
  // Safe to print: a status, a path, a reason. Never a body or a token.
  readonly detail: string;
  // The answer came from another build than the one being tested.
  readonly otherBuild?: boolean;
  // Nothing was there to look at, and that was allowed (see mayBeEmpty, mayBeLocked).
  readonly skipped?: boolean;
}

export type Smoke = (target: SmokeTarget) => Promise<readonly CheckResult[]>;

export interface GateInput {
  readonly app: AppName;
  readonly root: string;
  readonly commit: string;
  readonly liveCommit: string;
}

export type Gate = (input: GateInput) => Promise<readonly CheckResult[]>;

export type Outcome =
  | "shipped" // 100% and healthy
  | "stopped" // never reached a visitor
  | "rolled-back" // reached some visitors; the old version is back
  | "stuck"; // could not confirm the old version is back: a person must look

export interface TrainEvent {
  readonly at: string;
  readonly stage: string;
  readonly text: string;
}

export interface TrainReport {
  readonly app: AppName;
  readonly commit: string;
  readonly outcome: Outcome;
  readonly reason: string;
  readonly stable: string;
  readonly candidate: string | null;
  // The most visitors, in percent, the candidate ever got.
  readonly peakPercentage: number;
  // Things a person should look at although the outcome stands.
  // Shipped, but the crons, routes and log settings are still the old ones.
  readonly triggersBehind?: boolean;
  readonly warnings: readonly string[];
  readonly events: readonly TrainEvent[];
}
