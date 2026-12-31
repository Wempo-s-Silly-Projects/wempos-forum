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

// `pnpm import:run <backup file> <forum address>`: bring an old forum's
// backup in with one command instead of the owner page (handy for a big
// file). It asks for the one-time key from the import page, reads the backup
// on this computer, sends the converted public posts and names (never the
// file itself), shows what will come over, and opens it. Run it
// again with the same file to carry on after a cut-off. The key is asked
// for, never an argument, so it stays out of the shell history.
import { openAsBlob } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { UnknownAddonsError } from "../public/js/import-readers/addons.js";
import { withRetry } from "../public/js/import-readers/retry.js";
import { SampleNeededError } from "../public/js/import-readers/sample.js";
import { BackupUnreadableError, runPackedUpload } from "../public/js/import-readers/upload-run.js";
import { IMPORT_KEY_HEADER } from "../api/import/upload-key.js";

const USAGE = "usage: pnpm import:run <backup file> <forum address, like https://admin.example.com>";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The forum's origin. Plain http only on this computer: the key is a secret. */
export function forumOrigin(address) {
  const url = new URL(address);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) {
    throw new Error("the forum's address has to start with https://");
  }
  return url.origin;
}

function keyedIo(origin, key, fetchImpl) {
  const send = async (method, path, type, body) => {
    // A redirect could carry the key to another host, so it's an error.
    const response = await fetchImpl(origin + path, {
      method, body, redirect: "error", headers: { "Content-Type": type, [IMPORT_KEY_HEADER]: key },
    });
    const answer = await response.json().catch(() => null);
    if (response.ok) return answer;
    const why = typeof answer?.error === "string" ? answer.error : `the forum answered ${response.status}`;
    throw Object.assign(new Error(why), { status: response.status, retryAfter: Number(response.headers.get("Retry-After")) });
  };
  return {
    json: (path, body) => send("POST", path, "application/json", JSON.stringify(body)),
    put: (path, bytes) => send("PUT", path, "application/json", bytes),
  };
}

/** Uploads, asking the owner what the backup can't say. Null when they aren't sure. */
async function answered(upload, { say, hidNothing, looksTheSame }) {
  const answers = {};
  for (;;) {
    try {
      return await upload(answers);
    } catch (error) {
      if (error instanceof UnknownAddonsError) {
        say("one check first. a backup doesn't say what an add-on kept from visitors, and anything it hid would show on your new forum.");
        for (const addon of error.addons) if (!(await hidNothing(addon))) return null;
        answers.harmlessAddons = error.addons.map(({ id }) => id);
      } else if (error instanceof SampleNeededError) {
        say("now compare a few posts. open each link on your old forum while signed out (a private window works), and check it shows the same text to a visitor.");
        say("this is only a sample, so it can miss something. if you know of a hidden place that isn't here, look there too.");
        for (const line of sampleLines(error.sample)) say(line);
        if (!(await looksTheSame())) return null;
        answers.sampleMatches = true;
      } else throw error;
    }
  }
}

export const sampleLines = (sample) => sample.flatMap(({ board, posts }) => ["", `${board}:`, ...posts.flatMap(({ url, text, replies, reply }) => [
  `  ${url || "(no old address)"}${reply ? "" : ` (${replies} ${replies === 1 ? "reply" : "replies"})`}`, `    ${text.replace(/\s+/g, " ")}`])]);

/** Sends the backup and opens it. False when the person said no. */
export async function runImport(options) {
  const { file, say } = options;
  const io = keyedIo(forumOrigin(options.forum), options.key.trim(), options.fetchImpl ?? ((url, init) => fetch(url, init)));
  // Right after a cut-off run the minute may still be full.
  const begun = await withRetry(io, () => io.json("/api/admin/import/packed/attach", { fileBytes: file.size }));
  say(`reading ${begun.communityName} (${begun.source})...`);
  const approve = (summary) => {
    const lost = Object.values(summary.missing).reduce((sum, n) => sum + n, 0);
    say(`everything is up, and nobody can see it yet: ${summary.posts} posts and ${summary.members} members. ${lost} things can't come, they're listed on the import page.`);
    return options.confirm();
  };
  const sent = await answered((answers) => runPackedUpload(file, {
    source: begun.source, communityName: begun.communityName, oldSiteUrl: begun.oldSiteUrl, packedId: begun.id,
    consent: { ownerOfForum: true, membersTold: true }, approve, ...answers,
  }, io, options.onProgress), options);
  if (!sent) {
    say("ok, then this backup can't come over: hidden things could turn public. nothing was sent. you can cancel it on the import page.");
    return false;
  }
  if (!sent.isOpen) {
    say("ok, it stays closed. run the same command again to open it, or cancel it on the import page.");
    return false;
  }
  say("it's open! have a look at your forum.");
  return true;
}

/** One reader for every question, so piped answers aren't lost between
 *  them. A `hidden` answer isn't echoed. */
function openPrompt() {
  let hiding = false;
  const output = new Writable({
    write: (chunk, _encoding, next) => { if (!hiding) process.stdout.write(chunk); next(); },
  });
  const lines = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY === true });
  const typed = lines[Symbol.asyncIterator]();
  return {
    ask: async (question, hidden = false) => {
      process.stdout.write(question);
      hiding = hidden;
      const answer = await typed.next();
      hiding = false;
      if (hidden) process.stdout.write("\n");
      return answer.done ? "" : answer.value;
    },
    close: () => { lines.close(); },
  };
}

async function main() {
  const [path, forum, extra] = process.argv.slice(2);
  if (!path || !forum || extra !== undefined) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  const prompt = openPrompt();
  try {
    forumOrigin(forum);
    const file = await openAsBlob(path);
    const key = await prompt.ask("paste the key from the import page (it won't show): ", true);
    await runImport({
      file, forum, key,
      say: (line) => { process.stdout.write(line + "\n"); },
      hidNothing: async ({ name }) => /^y(es)?$/i.test((await prompt.ask(name
        ? `are you sure "${name}" never hid posts, links or pictures from visitors? (y/n) `
        : "this backup has no list of its add-ons. are you sure none of them hid posts, links or pictures from visitors? (y/n) ")).trim()),
      looksTheSame: async () => /^y(es)?$/i.test((await prompt.ask("does a signed-out visitor see all of that on the old forum? if you're not sure, say n. (y/n) ")).trim()),
      confirm: async () => /^y(es)?$/i.test((await prompt.ask("bring it in? (y/n) ")).trim()),
    });
    return 0;
  } catch (error) {
    const cause = error instanceof BackupUnreadableError ? error.cause : error;
    process.stderr.write(`it stopped: ${cause instanceof Error ? cause.message : "unknown problem"}\nrun the same command again to carry on.\n`);
    return 1;
  } finally {
    prompt.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
