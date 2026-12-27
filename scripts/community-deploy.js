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

// `pnpm run deploy` in a community copy (deploy/community). Cloudflare's build
// runs it, so nobody types it. In order: bring the newest forum in, unpack the
// bot check, find or make the database, migrate it, make the password pepper
// on a brand-new forum, deploy with a build stamp.
//
// Anything that could hurt a running forum stops the build before the deploy,
// so the old version keeps serving. Secret values are never printed.
//
// Build variables (all optional):
//   FORUM_VERSION=<commit>  stay on this version (every build prints its own)
//   FORUM_UPSTREAM=<url>    take updates from somewhere else
//
// An update lives only in the build: nothing is written back to the owner's
// repository. So "no updates" can't mean "deploy what's in the repository",
// which may be much older than what is running; it means a named version.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { experimental_readRawConfig } from "wrangler";
import {
  CONFIG, EMPTY_DATABASE_ID, MANIFEST, mergeConfig, parseManifest, pepperStep, planUpdate, SETTINGS_FILES, unknownMigrations,
} from "./community-rules.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const UPSTREAM = process.env.FORUM_UPSTREAM || "https://github.com/Wempo-s-Silly-Projects/wempos-forum";
// Set for the second run, which deploys the version just brought in.
const UPDATED = "FORUM_JUST_UPDATED";

const say = (text) => { console.log("\n> " + text); };
// A failure with words for the owner; anything else prints its stack.
class Stop extends Error {}

function run(command, args, { quiet = false, env = {} } = {}) {
  const output = quiet ? "pipe" : "inherit";
  const result = spawnSync(command, args, {
    cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, ...env }, stdio: ["ignore", output, output],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Stop(`${command} ${args.slice(0, 4).join(" ")} failed.\n${result.stderr ?? ""}${result.stdout ?? ""}`.trim());
  }
  return result.stdout ?? "";
}

const wrangler = (args, quiet = false) => run("pnpm", ["exec", "wrangler", ...args], { quiet });

// Wrangler can print a banner before its JSON.
function parseJson(text) {
  const start = text.search(/^[[{]\s*$|^\[\]|^[[{]["{]/m);
  if (start < 0) throw new Stop("wrangler didn't answer with JSON:\n" + text.slice(0, 500));
  return JSON.parse(text.slice(start));
}

const readConfig = (root) =>
  ({ ...experimental_readRawConfig({ config: join(root, CONFIG) }).rawConfig });
const readSettings = (root, path) =>
  path === CONFIG ? readConfig(root) : JSON.parse(readFileSync(join(root, path), "utf8"));
const readManifest = (root) => parseManifest(readFileSync(join(root, MANIFEST), "utf8"));
const hashFile = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

function hashesOf(root, paths) {
  return Object.fromEntries([...paths].filter((path) => existsSync(join(root, path)))
    .map((path) => [path, hashFile(join(root, path))]));
}

// ---- 1. the newest forum -----------------------------------------------------

function fetchTemplate() {
  const pinned = process.env.FORUM_VERSION?.trim();
  if (pinned && !/^[0-9a-f]{40}$/.test(pinned)) {
    throw new Stop("FORUM_VERSION has to be a version's full 40-character code, as printed in the build log. Nothing was deployed.");
  }
  const folder = mkdtempSync(join(tmpdir(), "forum-update-"));
  const git = (...args) => run("git", ["-C", folder, ...args], { quiet: true });
  try {
    git("init", "--quiet");
    git("fetch", "--quiet", "--depth", "1", UPSTREAM, pinned || "refs/heads/" + readManifest(ROOT).branch);
    git("checkout", "--quiet", "--detach", "FETCH_HEAD");
    say(pinned
      ? "Staying on the version set in FORUM_VERSION."
      : `To stay on exactly this version later, add a build variable named FORUM_VERSION with the value ${git("rev-parse", "HEAD").trim()}`);
    return folder;
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw new Stop("Couldn't check for a newer version. If your forum was running, it still is. Try the build again in a bit.\n" +
      (error instanceof Error ? error.message : ""));
  }
}

// Turns the copy at `root` into the template at `incoming`, keeping the
// owner's settings and edits. Changes nothing when a file clashes.
export function applyUpdate(root, incoming) {
  const base = readManifest(root);
  const next = readManifest(incoming);
  if (base.commit === next.commit) return null;
  const paths = new Set([...Object.keys(base.files), ...Object.keys(next.files)]);
  const plan = planUpdate(hashesOf(root, paths), base.files, next.files);
  if (plan.clashes.length > 0) {
    throw new Stop("You changed files that the new version changes too, so the update stopped. Your forum is still running as it was.\n" +
      "Put these files back how they were, then run the build again:\n  " + plan.clashes.join("\n  "));
  }
  const merged = SETTINGS_FILES.map((path) =>
    [path, mergeConfig(readSettings(root, path), base.settings[path], next.settings[path])]);
  for (const path of plan.remove) rmSync(join(root, path));
  for (const path of plan.write) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    cpSync(join(incoming, path), join(root, path));
  }
  cpSync(join(incoming, MANIFEST), join(root, MANIFEST));
  for (const [path, settings] of merged) writeFileSync(join(root, path), JSON.stringify(settings, null, 2) + "\n");
  return { from: base.version, to: next.version, kept: plan.kept };
}

// `community-deploy.js --update <copy>`: turn that copy into this version.
function updateInto(copy) {
  const update = applyUpdate(copy, ROOT);
  say(update ? `Updated the forum from ${update.from} to ${update.to}.` : "Your repository already has this version.");
  if (update && update.kept.length > 0) say("Kept your own changes to: " + update.kept.join(", "));
}

// Returns true when another version took over and already deployed.
function updateFirst() {
  if (process.env[UPDATED]) return false;
  const before = readManifest(ROOT).commit;
  const incoming = fetchTemplate();
  try {
    // A version from before --update would deploy itself from here, with a
    // new empty database. Only versions that know --update write a branch.
    const next = readManifest(incoming);
    if (!next.branch) throw new Stop("That version is too old for this forum to switch to. Nothing was deployed.");
    // The new version's own script does the merge: the one in this repository
    // is as old as the copy, so a mistake in it could never be fixed. It runs
    // with this copy's node_modules, so it (and community-rules.js) may only
    // import wrangler and what Node has built in.
    symlinkSync(join(ROOT, "node_modules"), join(incoming, "node_modules"), "dir");
    run("node", [join(incoming, "scripts", "community-deploy.js"), "--update", ROOT]);
    if (readManifest(ROOT).commit !== next.commit) throw new Stop("The new version didn't get in. Nothing was deployed.");
  } finally {
    rmSync(incoming, { recursive: true, force: true });
  }
  if (readManifest(ROOT).commit === before) return false;
  run("pnpm", ["install", "--frozen-lockfile"]);
  run("node", ["scripts/community-deploy.js"], { env: { [UPDATED]: "1" } });
  return true;
}

// ---- 2. the bot check --------------------------------------------------------

function unpackBotCheck() {
  const packed = join(ROOT, "anubis", "prebuilt");
  const build = join(ROOT, "anubis", "build");
  if (existsSync(packed)) {
    mkdirSync(build, { recursive: true });
    for (const name of readdirSync(packed)) {
      const bytes = readFileSync(join(packed, name));
      writeFileSync(join(build, name.replace(/\.gz$/, "")), name.endsWith(".gz") ? gunzipSync(bytes) : bytes);
    }
  }
  // Checks the stamp, and compiles with Go only when the prebuilt one is stale.
  run("node", ["scripts/build-anubis.js"]);
}

// ---- 3. the database ---------------------------------------------------------

// The button fills the ID in. A copy that came another way (a fork) still has
// the placeholder: use the database with that name, or make it.
function ensureDatabase() {
  const text = readFileSync(join(ROOT, CONFIG), "utf8");
  if (!text.includes(EMPTY_DATABASE_ID)) return;
  const [entry] = readConfig(ROOT).d1_databases;
  if (!entry) throw new Stop(`${CONFIG} has no database.`);
  const name = entry.database_name;
  const find = () => (parseJson(wrangler(["d1", "list", "--json"], true)))
    .find((database) => database.name === name);
  let database = find();
  if (!database) {
    say(`Making your database, ${name}.`);
    wrangler(["d1", "create", name], true);
    database = find();
  }
  if (!database) throw new Stop("The new database didn't show up yet. Run the build again.");
  writeFileSync(join(ROOT, CONFIG), text.replaceAll(EMPTY_DATABASE_ID, database.uuid));
}

function query(sql) {
  const reply = parseJson(wrangler(["d1", "execute", "FORUM_DB", "--remote", "--json", "--command", sql], true));
  return reply[0]?.results ?? [];
}

function assertNotOlderThanDatabase() {
  if (query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'").length === 0) return;
  const applied = query("SELECT name FROM d1_migrations").map((row) => String(row.name));
  const ahead = unknownMigrations(applied, readdirSync(join(ROOT, "migrations")));
  if (ahead.length === 0) return;
  throw new Stop("Your database was already updated by a newer version of the forum than this one, so nothing was deployed. " +
    "Your forum is still running as it was. Remove FORUM_VERSION (if you set it) and run the build again.\n" +
    "Unknown here: " + ahead.join(", "));
}

// ---- 4. deploy ---------------------------------------------------------------

function secretNames() {
  // Cloudflare's build sets this when the Worker was named on the setup page.
  const worker = process.env.WRANGLER_CI_OVERRIDE_NAME || String(readConfig(ROOT).name);
  try {
    return (parseJson(wrangler(["secret", "list", "--format", "json", "--name", worker], true)))
      .map((secret) => secret.name);
  } catch (error) {
    // Wrangler's words for "this Worker doesn't exist yet", so no secrets. Any
    // other failure must stop: guessing "none" could replace the pepper.
    if (error instanceof Stop && error.message.includes(`Worker "${worker}" not found.`)) return [];
    throw error;
  }
}

function deployWithPepper(args) {
  const folder = mkdtempSync(join(tmpdir(), "forum-secrets-"));
  try {
    const file = join(folder, "secrets.json");
    writeFileSync(file, JSON.stringify({ PASSWORD_PEPPER: randomBytes(32).toString("hex") }), { mode: 0o600 });
    say("Making the secret that protects your members' passwords.");
    wrangler([...args, "--secrets-file", file]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function countMembers() {
  if (query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'").length === 0) return 0;
  return Number(query("SELECT COUNT(*) AS members FROM users")[0]?.members);
}

// Runs before the database is migrated, so a stop here changes nothing.
function checkSecrets() {
  const members = countMembers();
  const step = pepperStep(secretNames(), members);
  if (step === "stop") {
    throw new Stop("PASSWORD_PEPPER is missing but your forum already has members. A new one would lock everybody out, " +
      "so nothing was deployed. Put your PASSWORD_PEPPER back in the Worker's settings, then run the build again.");
  }
  return { members, step };
}

// Browsers fetch the site's files again when the version or commit changes.
// The commit is ours, so an owner's own edits show in the version instead,
// as 5.1.0+my.1a2b3c4d.
function versionStamp() {
  const { files, version } = readManifest(ROOT);
  const now = hashesOf(ROOT, Object.keys(files));
  const edits = Object.keys(files).filter((path) => now[path] !== files[path]);
  if (edits.length === 0) return [];
  const mark = createHash("sha256").update(edits.map((path) => `${path}:${now[path] ?? ""}`).join("\n")).digest("hex");
  return ["--var", `VERSION:${version}+my.${mark.slice(0, 8)}`];
}

function deploy({ members, step }) {
  const args = ["deploy", "--keep-vars", "--var", "COMMIT_SHA:" + readManifest(ROOT).commit.slice(0, 7), ...versionStamp()];
  if (step === "make") deployWithPepper(args);
  else wrangler(args);
  // A SETUP_SECRET typed on the setup page may be saved only after the first
  // build, so the page itself says whether one is missing, not this log.
  say(members > 0
    ? "Done! Your forum is up to date."
    : "Done! Open your forum's address to finish setting it up. If it says setup is locked, add a SETUP_SECRET " +
      "(32 characters or more) in the Worker's settings, under Variables and Secrets.");
}

function main() {
  if (updateFirst()) return;
  unpackBotCheck();
  ensureDatabase();
  assertNotOlderThanDatabase();
  const secrets = checkSecrets();
  say("Getting your database ready.");
  wrangler(["d1", "migrations", "apply", "FORUM_DB", "--remote"]);
  // Paid Cloudflare accounts can run two builds at once. Look again, so this
  // one never replaces a pepper or a version that arrived while it migrated.
  assertNotOlderThanDatabase();
  deploy(secrets.step === "make" ? checkSecrets() : secrets);
}

/** Runs the command line; scripts/community-deploy.ts in a copy starts it too. */
export function start([option, folder]) {
  try {
    if (option === "--update" && folder) updateInto(resolve(folder));
    else main();
  } catch (error) {
    console.error("\n! " + (error instanceof Stop ? error.message : error instanceof Error ? error.stack : String(error)));
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start(process.argv.slice(2));
