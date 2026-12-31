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

// The sealed envelope: what goes in it, and the pieces seal.js and unseal.js
// share. The envelope is a JSON object encrypted with age. Its plaintext only
// ever lives in memory and in pipes to age or wrangler, never in a file,
// never on screen (unseal --show-notes is the one deliberate exception).
import { spawnSync } from "node:child_process";

export const ENVELOPE_KIND = "wempos-forum-envelope";
export const ENVELOPE_VERSION = 1;

// Every Worker secret the forum reads (grep -o 'env\.[A-Z_]*' api worker.js).
// The kit's tests fail if the code starts reading a secret not listed here.
export const SECRETS = [
  { name: "PASSWORD_PEPPER", confirm: true, what: "mixed into every password hash, IP hash, 2FA seal and admin ticket", ifLost: "no member can sign in with their password; 2FA seals and admin tickets break. Can't be recovered from Cloudflare." },
  { name: "SETUP_SECRET", what: "guards first-time setup", ifLost: "make a new one; only matters on a fresh install" },
  { name: "RELAY_TOKEN", what: "lets Wempo Accounts ask the forum to check passwords", ifLost: "make a new one and set it on both the forum and Accounts" },
  { name: "CHAT_LINK_TOKEN", what: "links forum accounts to Wempo Chat and moderates chat", ifLost: "make a new one and set it on both the forum and chat" },
  { name: "AUTOMOD_KEY", what: "key for the AI moderation helpers", ifLost: "make a new one" },
  { name: "ANUBIS_SECRET", what: "signs the bot-check pass cookies", ifLost: "make a new one; visitors redo the bot check once" },
  { name: "ALTCHA_SECRET", what: "signs the bot check's puzzles", ifLost: "make a new one; visitors redo the bot check once" },
  { name: "AGENT_TOKENS", what: "API keys handed to AI agents", ifLost: "make new ones and hand them out again" },
  { name: "RESEND_API_KEY", what: "sends recovery emails (Resend)", ifLost: "make a new key in the Resend dashboard" },
  { name: "OWNER_RECOVERY_KEY", what: "lets the owner's account be recovered or handed over", ifLost: "make a new one" },
  { name: "IMAGE_SCAN_PASSWORD", what: "the password of the picture scanner's account (if the scanner is in use)", ifLost: "make a new one with the scanner's provider" },
  { name: "FILES_TOKEN", what: "lets the forum put ready-made pages on Cloudflare (if they are in use)", ifLost: "make a new API token that can only edit the files Worker" },
  { name: "TURSO_AUTH_TOKEN", what: "Turso database token (if Turso is in use)", ifLost: "make a new one in Turso" },
  { name: "TURSO_PLATFORM_TOKEN", what: "Turso platform API token (if Turso is in use)", ifLost: "make a new one in Turso" },
  { name: "TENOR_API_KEY", what: "GIF search key (Tenor); the code no longer reads it, keep it only if it is still set on the Worker", ifLost: "nothing today" },
];

export function makeEnvelope(secrets, notes, rehearsal, now = new Date()) {
  const known = new Set(SECRETS.map((s) => s.name));
  const kept = {};
  for (const [name, value] of Object.entries(secrets)) {
    if (!known.has(name)) throw new Error("unknown secret name " + name);
    if (value.length > 0) kept[name] = value;
  }
  return { kind: ENVELOPE_KIND, version: ENVELOPE_VERSION, created: now.toISOString(), rehearsal, secrets: kept, notes };
}

export function parseEnvelope(text) {
  const value = JSON.parse(text);
  if (value.kind !== ENVELOPE_KIND || typeof value.secrets !== "object" || value.secrets === null) throw new Error("that file isn't a forum envelope");
  for (const [name, secret] of Object.entries(value.secrets)) {
    if (typeof secret !== "string") throw new Error("secret " + name + " isn't text");
  }
  return { kind: ENVELOPE_KIND, version: Number(value.version), created: String(value.created), rehearsal: value.rehearsal === true, secrets: value.secrets, notes: String(value.notes ?? "") };
}

export function isRehearsalPath(path) {
  return path.endsWith(".rehearsal.age");
}

// Text for .dev.vars: the envelope's secrets plus whatever else was there
// (other lines kept, same names replaced). Never logged.
export function mergeDevVars(existing, secrets) {
  const names = new Set(Object.keys(secrets));
  const kept = existing.split("\n").filter((line) => line.trim() !== "" && !names.has((line.split("=")[0] ?? "").trim()));
  for (const [name, value] of Object.entries(secrets)) {
    if (/[\r\n]/.test(value)) throw new Error(name + " has a line break, which .dev.vars can't hold");
    kept.push(name + "=" + value);
  }
  return kept.join("\n") + "\n";
}

// Reads one line from the terminal without echoing it.
export async function askHidden(question) {
  const input = process.stdin;
  process.stdout.write(question);
  if (!input.isTTY) throw new Error("needs a real terminal");
  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");
  return await new Promise ((done, reject) => {
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") { finish(); done(value); return; }
        if (ch === "\u0003") { finish(); reject(new Error("cancelled")); return; }
        if (ch === "\u007f" || ch === "\b") { value = value.slice(0, -1); continue; }
        value += ch;
      }
    };
    const finish = () => { input.off("data", onData); input.setRawMode(false); input.pause(); process.stdout.write("\n"); };
    input.on("data", onData);
  });
}

export function ageEncrypt(plaintext, output, how) {
  const args = how.passphrase ? ["--encrypt", "--passphrase", "--output", output] : ["--encrypt", "--recipients-file", String(how.recipientsFile), "--output", output];
  // age reads the passphrase from the terminal itself; the plaintext goes in
  // on stdin and never touches the disk.
  const result = spawnSync("age", args, { input: plaintext, stdio: ["pipe", "inherit", "inherit"], encoding: "utf8" });
  if (result.error || result.status !== 0) throw new Error("age couldn't seal the envelope");
}

export function ageDecrypt(input, identity) {
  const args = ["--decrypt", ...(identity ? ["--identity", identity] : []), input];
  const result = spawnSync("age", args, { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8", maxBuffer: 1 << 24 });
  if (result.error || result.status !== 0) throw new Error("age couldn't open the envelope (wrong key or passphrase?)");
  return result.stdout;
}
