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

// Cloudflare on this machine, for rehearsing a release: a Platform that keeps
// uploaded versions, splits traffic between them, and runs the real builds on
// workerd (or, in cheap mode, plain functions). See cloud/ for the parts.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ErrorRate, Platform, Share, UploadOptions, VersionInfo } from "../../scripts/release/types.ts";
import { type Backend, FunctionBackend, WranglerBackend } from "./cloud/backends.ts";
import { type LocalRules, readSettings, type Source, takeBuild } from "./cloud/builds.ts";
import { type MigrateOptions, migrate, migrateFresh, queryDatabase, type SeededWorld, seedForum } from "./cloud/database.ts";
import { type Fault, Faults, lostAnswer } from "./cloud/faults.ts";
import { listen } from "./cloud/http.ts";
import {
  changed, type Deployment, type LocalCloudOptions, randomSecret, type SettingsChange, STAMP, stampOf, type Text, type Triggers,
  type Version, without,
} from "./cloud/options.ts";
import { removeOnExit } from "./cloud/processes.ts";
import type { StackVersion } from "./cloud/stack.ts";
import { AFFINITY_HEADER, deploymentProblem, OVERRIDE_HEADER, pickVersion, startsWorker } from "./cloud/routing.ts";
import { Traffic, type VersionTraffic } from "./cloud/traffic.ts";
import { type Crowd, type CrowdOptions, reportOf, startCrowd, visit, VISIT_HEADER, type VisitOptions, type VisitorReport } from "./cloud/visitors.ts";

export type { Fault } from "./cloud/faults.ts";
export type { FunctionBuild, HandlerEnv, Source } from "./cloud/builds.ts";
export type { Deployment, LocalCloudOptions, SettingsChange } from "./cloud/options.ts";
export type { Crowd, Sighting, VisitorReport } from "./cloud/visitors.ts";

export class LocalCloud implements Platform {
  readonly #options: LocalCloudOptions;
  readonly #traffic = new Traffic();
  readonly #faults = new Faults();
  readonly #versions = new Map<string, Version>();
  readonly #setupSecret = randomSecret();
  readonly #relayToken = randomSecret();
  #deployments: readonly Deployment[] = [];
  #source: Source;
  #worker: string;
  #appliedTag: string | null = null;
  #triggers: Triggers = { crons: [], routes: [] };
  #triggerRuns = 0;
  #server: Server | null = null;
  #port = 0;
  #workDir = "";
  #forgetWorkDir = (): void => undefined;
  #backend: Backend | null = null;

  constructor(options: LocalCloudOptions) {
    this.#options = options;
    this.#source = options.source;
    this.#worker = options.worker ?? "wempos-forum";
  }

  // Life cycle -----------------------------------------------------------

  // Brings up the live site: migrations of the first source, then its version
  // at 100%. Stops everything again when that fails.
  async start(): Promise<this> {
    try {
      this.#workDir = await mkdtemp(join(tmpdir(), "wempos-cloud-"));
      this.#forgetWorkDir = removeOnExit(this.#workDir);
      await this.#listen();
      const settings = await readSettings(this.#source);
      this.#worker = this.#options.worker ?? settings.worker ?? this.#worker;
      const { beside } = this.#options;
      if (beside !== undefined && typeof this.#source !== "string") throw new Error("cheap mode runs nothing beside the source");
      const neighbors = beside === undefined ? [] : [await this.#neighbor(beside)];
      const rules: LocalRules = {
        origins: this.#localOrigins(neighbors[0]?.vars ?? settings.vars), captcha: this.#options.captcha ?? false,
        raiseRateLimits: this.#options.raiseRateLimits ?? true,
      };
      this.#backend = typeof this.#source === "string" ? new WranglerBackend(this.#workDir, rules, neighbors) : new FunctionBackend(rules);
      if (typeof this.#source === "string") await migrateFresh(beside ?? this.#source, this.#workDir);
      if (typeof this.#source === "string" && beside !== undefined) await migrate(this.#source, this.#workDir);
      const vars = { ...this.#options.dashboardVars, [STAMP]: this.#options.commit ?? stampOf(this.#source) };
      await this.deployDirectly({ commit: vars[STAMP], message: "first version", vars });
      return this;
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async stop(): Promise<void> {
    const server = this.#server;
    this.#server = null;
    server?.closeAllConnections();
    if (server) await new Promise((done) => server.close(done));
    await this.#backend?.stop();
    if (this.#workDir) await rm(this.#workDir, { recursive: true, force: true, maxRetries: 5 });
    this.#forgetWorkDir();
    this.#workDir = "";
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.stop();
  }

  // Names, not 127.0.0.1: Anubis exits on a redirect domain that starts with
  // a number and has a port, and the forum would then run without it.
  get origin(): string {
    return `http://localhost:${this.#port}`;
  }

  // Same server under the admin panel's own host name. Browsers resolve it;
  // from Node, call `origin` with this one's Host header.
  get adminOrigin(): string {
    return `http://admin.localhost:${this.#port}`;
  }

  // Platform -------------------------------------------------------------

  live(): Promise<readonly Share[]> {
    return this.#answer(() => {
      this.#faults.check("live", "reading the live deployment failed");
      return this.#current().shares;
    });
  }

  version(versionId: string): Promise<VersionInfo> {
    return this.#answer(() => {
      this.#faults.check("version", "reading the version failed");
      const version = this.#known(versionId);
      return {
        versionId, createdOn: version.createdOn, vars: { ...version.vars },
        secretNames: Object.keys(version.secrets).sort(), bindings: version.build.settings.bindings,
      };
    });
  }

  async upload(options: UploadOptions): Promise<string> {
    this.#faults.check("upload", "the upload failed");
    const pending = await this.blockedBy();
    if (pending) throw new Error(`the upload was refused: ${pending}`);
    const version = await this.#build(options, true);
    await this.#running().check(version);
    this.#versions.set(version.versionId, version);
    if (this.#faults.take("upload-answer-lost")) throw lostAnswer("upload");
    return version.versionId;
  }

  async deploy(shares: readonly Share[], message: string): Promise<void> {
    const problem = deploymentProblem(shares, (versionId) => this.#versions.has(versionId));
    if (problem) throw new Error(`the deployment was refused: ${problem}`);
    const back = this.#goesBack(shares);
    if (back) this.#faults.check("rollback", "the rollback failed");
    this.#faults.check("deploy", "the deployment failed");
    const before = this.#deployments.at(-1)?.shares ?? [];
    // Both sides of the switch have to be able to answer.
    const needed = new Set([...before, ...shares].map(({ versionId }) => versionId));
    await this.#running().run([...needed].map((versionId) => this.#known(versionId)));
    this.#deployments = [...this.#deployments, { at: Date.now(), shares: shares.map((share) => ({ ...share })), message }];
    const lost = this.#faults.take("deploy-answer-lost");
    if ((back && this.#faults.take("rollback-answer-lost")) || lost) throw lostAnswer("deploy");
  }

  async applyTriggers(): Promise<void> {
    this.#faults.check("triggers", "updating the triggers failed");
    const { crons, routes } = await readSettings(this.#source);
    this.#triggers = { crons, routes };
    this.#triggerRuns += 1;
  }

  async blockedBy(): Promise<string | null> {
    const { migrationTags: tags } = await readSettings(this.#source);
    const applied = this.#appliedTag === null ? -1 : tags.indexOf(this.#appliedTag);
    if (this.#appliedTag !== null && applied < 0) return `this build doesn't know the Durable Object migration ${this.#appliedTag} that is already applied`;
    const pending = tags.slice(applied + 1);
    return pending.length > 0 ? `Durable Object migration ${pending.join(", ")} isn't applied yet` : null;
  }

  overrideHeaders(versionId: string): Readonly<Record<string, string>> {
    return { [OVERRIDE_HEADER]: `${this.#worker}="${versionId}"` };
  }

  errorRate(versionId: string, since: Date): Promise<ErrorRate | null> {
    if (this.#faults.take("error-rate")) return Promise.resolve(null);
    const until = Date.now() - (this.#options.metricsDelayMs ?? 0);
    return Promise.resolve(this.#traffic.rate(versionId, since.getTime(), until, this.#options.errorsAre ?? "5xx"));
  }

  // Test controls --------------------------------------------------------

  // The checkout the next upload(), blockedBy() and applyTriggers() read.
  setSource(source: Source): void {
    if (typeof source !== typeof this.#options.source) throw new Error("a cloud runs directories or functions, not both");
    this.#source = source;
  }

  // The old way, all at once: upload, Durable Object migrations, 100%,
  // triggers. Without keepVars, dashboard vars and an old stamp are dropped.
  async deployDirectly(options: UploadOptions, { keepVars = true }: { keepVars?: boolean } = {}): Promise<string> {
    const version = await this.#build(options, keepVars);
    if (this.#versions.size > 0) await this.#running().check(version);
    this.#versions.set(version.versionId, version);
    await this.deploy([{ versionId: version.versionId, percentage: 100 }], options.message);
    this.#appliedTag = version.build.settings.migrationTags.at(-1) ?? this.#appliedTag;
    await this.applyTriggers();
    return version.versionId;
  }

  // A change in the dashboard or with `wrangler versions secret put`: a new
  // version with the newest version's code. Later uploads inherit it. With
  // `deploy` it goes live at once, which Cloudflare only allows when the
  // newest version is the live one.
  async changeSettings(change: SettingsChange, { deploy = false }: { deploy?: boolean } = {}): Promise<string> {
    const latest = this.#latest();
    const live = this.#current().shares;
    if (deploy && !(live.length === 1 && live[0]?.versionId === latest.versionId)) {
      throw new Error("the newest version isn't the live one, so its settings can't be changed live");
    }
    const version: Version = {
      ...this.#stamped("settings change"), build: latest.build,
      vars: changed(latest.vars, change.vars), secrets: changed(latest.secrets, change.secrets),
    };
    this.#versions.set(version.versionId, version);
    if (deploy) await this.deploy([{ versionId: version.versionId, percentage: 100 }], version.message);
    return version.versionId;
  }

  inject(fault: Fault, times = 1): void {
    this.#faults.inject(fault, times);
  }

  clearFaults(): void {
    this.#faults.clear();
  }

  // Applies a directory's migrations; an upload never does. Requests wait
  // meanwhile: a second process on the database would make them fail.
  async applyMigrations(source: string, options: MigrateOptions = {}): Promise<void> {
    if (typeof this.#source !== "string") throw new Error("cheap mode has no database");
    await this.#running().offline(() => migrate(source, this.#workDir, options));
  }

  async appliedMigrations(database = "FORUM_DB"): Promise<string[]> {
    return (await this.query("SELECT name FROM d1_migrations ORDER BY id", database)).map((row) => String(row.name));
  }

  query(sql: string, database = "FORUM_DB"): Promise<ReadonlyArray<Record<string, unknown>>> {
    return queryDatabase(this.#running(), database, sql);
  }

  // An owner, threads and replies, written by the live version's own routes.
  // Not counted as traffic. The CAPTCHA is off while this runs.
  async seed({ threads = 2, repliesPerThread = 3, kinds = false }: { threads?: number; repliesPerThread?: number; kinds?: boolean } = {}): Promise<SeededWorld> {
    const live = this.#current().shares.find((share) => share.percentage > 0);
    if (!live) throw new Error("nothing is live");
    const setupSecret = this.#known(live.versionId).secrets.SETUP_SECRET;
    if (!setupSecret) throw new Error("seeding needs the SETUP_SECRET secret");
    const work = (): Promise<SeededWorld> => seedForum(this.#running(), {
      versionId: live.versionId, host: `localhost:${this.#port}`, setupSecret, password: randomSecret(), threads, repliesPerThread, kinds,
    });
    return this.#options.captcha ? this.#running().withRules({ captcha: false }, work) : work();
  }

  // Ordinary requests, one after the other.
  async visitor(paths: readonly string[], options: VisitOptions & { times?: number } = {}): Promise<VisitorReport> {
    const { times = 1, ...visitOptions } = options;
    const sightings = [];
    for (let round = 0; round < times; round += 1) {
      for (const path of paths) sightings.push(await visit(this.#port, this.#traffic, path, visitOptions));
    }
    return reportOf(sightings);
  }

  // Visits all through a release; stop() says what was seen.
  crowd(options: CrowdOptions): Crowd {
    return startCrowd(this.#port, this.#traffic, options, () => this.#server === null);
  }

  traffic(versionId: string): VersionTraffic {
    return this.#traffic.of(versionId);
  }

  // Runs one cron tick on a version picked by percentage, like Cloudflare.
  // Nothing ticks by itself.
  async runCron(cron: string): Promise<{ versionId: string; ok: boolean }> {
    const { versionId } = this.#pick({ override: undefined, key: undefined });
    const outcome = await this.#running().cron(this.#known(versionId), cron);
    this.#traffic.add({ at: Date.now(), versionId, kind: "cron", method: "CRON", path: cron, ...outcome, worker: true, visit: null });
    return { versionId, ok: !outcome.exception };
  }

  // The Workers' own log lines since the last restart, secret values hidden.
  log(): string {
    return this.#running().log();
  }

  get deployments(): readonly Deployment[] {
    return this.#deployments;
  }

  get versionIds(): readonly string[] {
    return [...this.#versions.keys()];
  }

  get triggers(): Triggers & { readonly runs: number } {
    return { ...this.#triggers, runs: this.#triggerRuns };
  }

  // Inside ---------------------------------------------------------------

  #answer<T>(work: () => T): Promise<T> {
    return new Promise((resolve) => { resolve(work()); });
  }

  #running(): Backend {
    if (!this.#backend) throw new Error("the local cloud isn't started");
    return this.#backend;
  }

  #known(versionId: string): Version {
    const version = this.#versions.get(versionId);
    if (!version) throw new Error(`there is no version ${versionId}`);
    return version;
  }

  #latest(): Version {
    const latest = [...this.#versions.values()].at(-1);
    if (!latest) throw new Error("nothing was uploaded yet");
    return latest;
  }

  #current(): Deployment {
    const current = this.#deployments.at(-1);
    if (!current) throw new Error("nothing was deployed yet");
    return current;
  }

  #stamped(message: string): Pick<Version, "versionId" | "order" | "createdOn" | "message"> {
    return { versionId: randomUUID(), order: this.#versions.size, createdOn: new Date().toISOString(), message };
  }

  #forumSecrets(): Text {
    return { PASSWORD_PEPPER: randomSecret(), SETUP_SECRET: this.#setupSecret, RELAY_TOKEN: this.#relayToken };
  }

  async #neighbor(source: string): Promise<StackVersion> {
    const build = await takeBuild(source, this.#workDir, this.#options.captcha ?? false);
    const { worker, vars } = build.settings;
    if (!worker) throw new Error("the app beside the source has no name in its wrangler.toml");
    return { versionId: `beside-${worker}`, worker, build, vars: { ...vars, [STAMP]: stampOf(source) }, secrets: this.#forumSecrets() };
  }

  // --keep-vars: the newest version's vars stay unless the source or the
  // upload sets them. Secrets always stay.
  async #build(options: UploadOptions, keepVars: boolean): Promise<Version> {
    const build = await takeBuild(this.#source, this.#workDir, this.#options.captcha ?? false);
    const first = this.#versions.size === 0;
    const secrets = first ? {
      ...(this.#options.beside === undefined ? this.#forumSecrets() : { RELAY_TOKEN: this.#relayToken }), ...this.#options.secrets,
    } : this.#latest().secrets;
    const set = { ...build.settings.vars, ...options.vars };
    const vars = { ...(keepVars && !first ? without(this.#latest().vars, secrets) : {}), ...set };
    return { ...this.#stamped(options.message), build, vars, secrets: without(secrets, set) };
  }

  #goesBack(shares: readonly Share[]): boolean {
    const newest = (list: readonly Share[]): number => Math.max(-1, ...list.map(({ versionId }) => this.#known(versionId).order));
    return newest(shares) < newest(this.#deployments.at(-1)?.shares ?? []);
  }

  // The deployment this request meets. Right after a change some of
  // Cloudflare's locations still use the one before.
  #reaching(): readonly Share[] {
    const spread = this.#options.propagationMs ?? 0;
    const current = this.#current();
    const old = this.#deployments.at(-2);
    if (!old || spread <= 0) return current.shares;
    return (Date.now() - current.at) / spread > this.#random() ? current.shares : old.shares;
  }

  #random(): number {
    return (this.#options.random ?? Math.random)();
  }

  #pick(headers: { override: string | undefined; key: string | undefined }): ReturnType<typeof pickVersion> {
    const newestFirst = [...this.#reaching()].sort((left, right) => this.#known(right.versionId).order - this.#known(left.versionId).order);
    return pickVersion(newestFirst, this.#worker, headers, () => this.#random());
  }

  async #serve(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
    const header = (name: string): string | undefined => [incoming.headers[name.toLowerCase()]].flat().join(",") || undefined;
    const { versionId, kind } = this.#pick({ override: header(OVERRIDE_HEADER), key: header(AFFINITY_HEADER) });
    const version = this.#known(versionId);
    const [path = "/"] = (incoming.url ?? "/").split("?");
    await this.#running().forward(version, incoming, outgoing, (outcome) => this.#traffic.add({
      at: Date.now(), versionId, kind, method: incoming.method ?? "GET", path, ...outcome,
      worker: startsWorker(version.build.settings.workerFirst, path), visit: header(VISIT_HEADER) ?? null,
    }));
  }

  async #listen(): Promise<void> {
    const front = await listen((incoming, outgoing) => this.#serve(incoming, outgoing));
    this.#server = front.server;
    this.#port = front.port;
  }

  #localOrigins(vars: Text): Text {
    return {
      ...(vars.SITE_ORIGIN ? { [vars.SITE_ORIGIN]: this.origin } : {}),
      ...(vars.ADMIN_ORIGIN ? { [vars.ADMIN_ORIGIN]: this.adminOrigin } : {}),
    };
  }
}

export function startLocalCloud(options: LocalCloudOptions): Promise<LocalCloud> {
  return new LocalCloud(options).start();
}
