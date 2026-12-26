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

// `pnpm handover:seal`: Wempo makes the sealed envelope, on his own computer,
// in his own terminal. It asks for each owner-held secret without showing
// it, then seals everything with age for the keys in
// handover/envelope-recipients.txt (the trustee's and his own), or with a
// passphrase (--passphrase). The plaintext never touches the disk.
//
// It refuses to run inside an AI agent's shell or any shell that isn't a real
// terminal, so no agent can ever be the one typing or reading these values.
//   --out FILE              default ~/wempos-forum-envelope-YYYYMMDD.age
//   --passphrase            seal with a passphrase instead of public keys
//   --recipients FILE       default handover/envelope-recipients.txt
//   --rehearsal FROM.json   drills only: seal FAKE values from a JSON file
//                           that says "rehearsal": true; output must end in
//                           .rehearsal.age. Allowed inside an agent.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { readRecipients } from "./backup.ts";
import { SECRETS, ageEncrypt, askHidden, isRehearsalPath, makeEnvelope, type Envelope } from "./envelope.ts";
import { KIT, fail, flag, has, insideAgent, isMain, main, parseArgs, say } from "./lib.ts";

async function askAll(): Promise<Envelope> {
  say("For each secret, paste the value and press Enter. Nothing shows while you type.");
  say("Press Enter on an empty line to skip one you don't use.\n");
  const secrets: Record<string, string> = {};
  for (const spec of SECRETS) {
    say(spec.name + ": " + spec.what);
    const value = await askHidden("  value: ");
    if (value && spec.confirm) {
      const again = await askHidden("  once more, to catch typos: ");
      if (again !== value) fail("the two " + spec.name + " values didn't match; nothing was saved. Run it again.");
    }
    secrets[spec.name] = value.trim();
    say(value ? "  got it (" + value.length + " characters)" : "  skipped");
  }
  say("\nAccount recovery notes: Cloudflare login + 2FA recovery codes, GitHub recovery codes,");
  say("domain registrar login, the email account those use. One line at a time, empty line to finish.");
  const lines: string[] = [];
  for (;;) {
    const line = await askHidden("  note line: ");
    if (!line) break;
    lines.push(line);
  }
  return makeEnvelope(secrets, lines.join("\n"), false);
}

function rehearsalEnvelope(from: string): Envelope {
  const raw = JSON.parse(readFileSync(from, "utf8")) as { rehearsal?: unknown; secrets?: Record<string, string>; notes?: string };
  if (raw.rehearsal !== true) fail(from + " must say \"rehearsal\": true; real secrets are only ever typed in by hand");
  return makeEnvelope(raw.secrets ?? {}, String(raw.notes ?? ""), true);
}

export async function seal(argv: readonly string[]): Promise<string> {
  const args = parseArgs(argv);
  const rehearsalFrom = flag(args, "rehearsal");
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const out = resolve(flag(args, "out") ?? join(homedir(), "wempos-forum-envelope-" + day + (rehearsalFrom ? ".rehearsal" : "") + ".age"));
  if (rehearsalFrom) {
    if (!isRehearsalPath(out)) fail("a rehearsal envelope's name must end in .rehearsal.age");
  } else {
    const where = insideAgent();
    if (where) fail("refusing to run in " + where + ". Open Terminal yourself and run: pnpm handover:seal");
    if (isRehearsalPath(out)) fail("a real envelope can't be named .rehearsal.age");
  }
  if (!has("age")) fail("age isn't installed (macOS: brew install age)");
  if (existsSync(out)) fail(out + " already exists; pick another --out or move the old one");
  const passphrase = args.flags.get("passphrase") === true;
  const recipientsFile = resolve(flag(args, "recipients") ?? join(KIT, "envelope-recipients.txt"));
  if (!passphrase && readRecipients(recipientsFile).length === 0) fail("no age public keys in " + recipientsFile + " (SECRETS.md step 1), or use --passphrase");
  const envelope = rehearsalFrom ? rehearsalEnvelope(resolve(rehearsalFrom)) : await askAll();
  ageEncrypt(JSON.stringify(envelope), out, passphrase ? { passphrase: true } : { recipientsFile });
  const sum = createHash("sha256").update(readFileSync(out)).digest("hex");
  // The label holds no secret: names only, so anyone can see what's inside.
  const label = [
    "Wempo's Forum sealed envelope" + (envelope.rehearsal ? " (REHEARSAL, fake values)" : ""),
    "Sealed: " + envelope.created,
    "File: " + out,
    "SHA-256: " + sum,
    "Opens with: " + (passphrase ? "the passphrase" : "a key listed in " + recipientsFile),
    "Holds: " + Object.keys(envelope.secrets).join(", ") + (envelope.notes ? ", account recovery notes" : ""),
    "Open with: pnpm handover:unseal <file> (see handover/SECRETS.md)",
  ].join("\n") + "\n";
  writeFileSync(out.replace(/\.age$/, ".label.txt"), label);
  say("\nSealed " + Object.keys(envelope.secrets).length + " secret(s) into " + out);
  say("Label (safe to print and tape to the USB stick): " + out.replace(/\.age$/, ".label.txt"));
  return out;
}

if (isMain(import.meta.url)) {
  await main(async () => { await seal(process.argv.slice(2)); });
  process.exit(0);
}
