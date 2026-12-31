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

// Asks the person things: a line, a hidden password, a yes, or a long text in
// their own editor. Piped input works too, one line for each question.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { Oops } from "./oops.js";
import { confirmWith, writerHere } from "./tools.js";

const { stdin, stderr } = process;
export const isAtKeyboard = () => Boolean(stdin.isTTY && stderr.isTTY);

let piped = null;
/** Everything that was piped in, read once. */
async function pipedText() {
  if (piped === null) {
    const parts = [];
    for await (const part of stdin) parts.push(part);
    piped = Buffer.concat(parts).toString("utf8");
  }
  return piped;
}

async function pipedLine(question) {
  const [line, ...rest] = (await pipedText()).split("\n");
  if (line === "" && !rest.length) throw new Oops(`${question} (nobody's here to answer that)`);
  piped = rest.join("\n");
  return line.replace(/\r$/, "");
}

/** One line. With `isHidden` nothing shows while you type. */
export async function askLine(question, { isHidden = false } = {}) {
  if (isHidden && stdin.isTTY && !stderr.isTTY) throw new Oops("i can't ask for that without it showing on your screen. run it again without the 2>.");
  if (!isAtKeyboard()) return pipedLine(question);
  stderr.write(`${question} `);
  const silent = new Writable({ write: (_part, _encoding, done) => done() });
  const lines = createInterface({ input: stdin, output: isHidden ? silent : stderr, terminal: true });
  try {
    return await new Promise((resolve, reject) => {
      lines.once("line", resolve);
      lines.once("SIGINT", () => reject(new Oops("okay, stopped.")));
      lines.once("close", () => reject(new Oops("okay, stopped.")));
    });
  } finally {
    lines.close();
    if (isHidden) stderr.write("\n");
  }
}

export async function askSecret(question, { isTwice = false } = {}) {
  const secret = await askLine(question, { isHidden: true });
  if (isTwice && isAtKeyboard() && (await askLine("once more:", { isHidden: true })) !== secret) throw new Oops("those two aren't the same, so nothing was changed.");
  return secret;
}

export async function askSure(question) {
  if (!isAtKeyboard()) throw new Oops(`${question} add --yes if you're sure.`);
  const said = confirmWith(question);
  if (said !== undefined) return said;
  return /^y(?:es)?$/i.test((await askLine(`${question} [y/N]`)).trim());
}

let draft = null;
/** Throws away what was written in the editor. After trouble it stays, and this gives { file, text }. */
export function endDraft({ isLost = false } = {}) {
  const kept = draft;
  draft = null;
  if (!kept) return undefined;
  const text = readFileSync(kept.file, "utf8");
  if (isLost && text.trim()) return { file: kept.file, text };
  rmSync(kept.folder, { recursive: true, force: true });
  return undefined;
}

/** A long text: from what was piped in, or from $VISUAL or $EDITOR, which opens with `start` in it. */
export async function askLongText(name, { fromPipe = false, start = "" } = {}) {
  if (fromPipe || !isAtKeyboard()) {
    const text = await pipedText();
    // It's all the text: a password asked for later must not come from it too.
    piped = "";
    return start + text.replace(/\n$/, "");
  }
  const chosen = process.env.VISUAL || process.env.EDITOR;
  // gum's box is for something new: what's there already needs a real editor.
  const box = chosen || start ? null : writerHere();
  const editor = chosen || (process.platform === "win32" ? "notepad" : "vi");
  const folder = mkdtempSync(join(tmpdir(), "wempos-forum-"));
  const file = join(folder, `${name}.md`);
  writeFileSync(file, start, { mode: 0o600 });
  draft = { folder, file };
  if (box) {
    const { status, stdout, error } = spawnSync(box.file, box.args, { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" });
    if (error || status !== 0) throw new Oops(status === 130 || status === 1 ? "okay, stopped." : "gum didn't work. do without it: tools set ask off");
    writeFileSync(file, stdout, { mode: 0o600 });
    return stdout.replace(/\n$/, "");
  }
  // $EDITOR may hold options, like "code --wait".
  const [program, ...options] = editor.split(" ").filter(Boolean);
  const { status, error } = spawnSync(program, [...options, file], { stdio: "inherit" });
  if (error || status !== 0) throw new Oops(`${editor} didn't work. set EDITOR, or type the text after the command.`);
  return readFileSync(file, "utf8").replace(/\n$/, "");
}
