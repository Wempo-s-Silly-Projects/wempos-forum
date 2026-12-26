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

// `pnpm handover:unseal <envelope>`: the trustee (or Wempo) opens the
// envelope and puts the secrets where they're needed, without showing them.
//   --identity FILE         the age secret key that opens it (else age asks
//                           for the passphrase)
//   --dev-vars              write them into this checkout's .dev.vars, so the
//                           local copy accepts real members' passwords
//   --wrangler [--env beta] send each one to `wrangler secret put` on stdin,
//                           for a redeploy (RUNBOOK step 9). Production needs
//                           Wempo's OK, or the hand-over trigger in SECRETS.md.
//   --only NAME             with --dev-vars or --wrangler: just this secret
//   --names                 list the names inside (never the values)
//   --show-notes            print the account recovery notes (for a human)
// Like seal, it refuses to run inside an AI agent's shell, except on a
// rehearsal envelope (*.rehearsal.age, holding fake values).
import { spawnSync } from "node:child_process";
import { closeSync, constants, existsSync, fchmodSync, ftruncateSync, openSync, readFileSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { ageDecrypt, isRehearsalPath, mergeDevVars, parseEnvelope } from "./envelope.ts";
import { ROOT, fail, flag, has, insideAgent, isMain, main, parseArgs, say, wranglerBin } from "./lib.ts";

/** Merges secrets into a .dev.vars file through one open handle, and makes it owner-only even if it already existed. */
export function writeDevVars(path: string, secrets: Readonly<Record<string, string>>): void {
  const fd = openSync(path, constants.O_RDWR | constants.O_CREAT, 0o600);
  try {
    fchmodSync(fd, 0o600);
    const merged = mergeDevVars(readFileSync(fd, "utf8") || "CAPTCHA=off\n", secrets);
    ftruncateSync(fd, 0);
    writeSync(fd, merged, 0, "utf8");
  } finally {
    closeSync(fd);
  }
}

/** All the envelope's secrets, or just the one named with --only, so fixing one never overwrites the rest. */
export function pickSecrets(secrets: Readonly<Record<string, string>>, only?: string | true): Readonly<Record<string, string>> {
  if (only === undefined) return secrets;
  if (only === true) fail("name a secret after --only, e.g. --only PASSWORD_PEPPER");
  const value = Object.hasOwn(secrets, only) ? secrets[only] : undefined;
  if (value === undefined) fail(only + " isn't in this envelope. --names lists what is.");
  return { [only]: value };
}

export async function unseal(argv: readonly string[]): Promise<void> {
  const args = parseArgs(argv);
  const file = args.rest[0] ? resolve(args.rest[0]) : "";
  if (!file || !existsSync(file)) fail("give the envelope file, e.g. pnpm handover:unseal ~/wempos-forum-envelope-20261226.age --names");
  const rehearsal = isRehearsalPath(file);
  const where = insideAgent();
  if (where && !rehearsal) fail("refusing to open a real envelope in " + where + ". The trustee opens it in their own Terminal.");
  if (!has("age")) fail("age isn't installed (macOS: brew install age)");
  const envelope = parseEnvelope(ageDecrypt(file, flag(args, "identity")));
  if (envelope.rehearsal !== rehearsal) fail("the file name and the contents disagree about being a rehearsal; stopping");
  say("Envelope sealed " + envelope.created + (envelope.rehearsal ? " (REHEARSAL, fake values)" : "") + ", " + Object.keys(envelope.secrets).length + " secret(s).");
  const chosen = pickSecrets(envelope.secrets, args.flags.get("only"));
  if (args.flags.get("names") === true) say("Inside: " + Object.keys(envelope.secrets).join(", ") + (envelope.notes ? " + account recovery notes" : ""));
  if (args.flags.get("show-notes") === true) {
    if (where) fail("recovery notes are for a person's eyes only");
    say("---- account recovery notes ----\n" + envelope.notes + "\n--------------------------------");
  }
  if (args.flags.get("dev-vars") === true) {
    const path = join(ROOT, ".dev.vars");
    writeDevVars(path, chosen);
    say("Wrote " + Object.keys(chosen).length + " secret(s) into .dev.vars (git-ignored). Restart pnpm dev to use them.");
  }
  if (args.flags.get("wrangler") === true) {
    const envName = flag(args, "env");
    for (const [name, value] of Object.entries(chosen)) {
      const result = spawnSync(wranglerBin(), ["secret", "put", name, ...(envName ? ["--env", envName] : [])], { cwd: ROOT, input: value, stdio: ["pipe", "ignore", "pipe"], encoding: "utf8" });
      if (result.status !== 0) fail("wrangler secret put " + name + " failed: " + String(result.stderr).trim().split("\n").slice(-3).join(" "));
      say("  set " + name + (envName ? " on " + envName : " on production"));
    }
  }
}

if (isMain(import.meta.url)) {
  await main(() => unseal(process.argv.slice(2)));
}
