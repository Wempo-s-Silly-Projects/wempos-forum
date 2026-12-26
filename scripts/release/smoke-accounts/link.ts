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

// Would a browser run these modules? Node parses them and links their imports
// and exports, and never evaluates them. One syntax error, or one import of a
// name that isn't exported any more, is a blank page for everyone.
import { spawn } from "node:child_process";
import { jsonValue, record, SmokeFailure } from "../smoke/http.ts";

const TIMEOUT_MS = 10_000;
const MAX_ANSWER_CHARS = 100_000;

export interface LinkAnswer {
  // Modules that are imported and weren't given.
  readonly missing: readonly string[];
  // A module that can't be parsed, or "" for none.
  readonly unparsable: string;
  // Does every import find its export? Only said when nothing is missing.
  readonly linked: boolean;
}

// Reads {address: code} and prints a LinkAnswer. An import that isn't an
// address (a bare name) throws, and then there is no answer.
const LINKER = `
import vm from "node:vm";
import { text } from "node:stream/consumers";
const codes = JSON.parse(await text(process.stdin));
const modules = new Map();
const say = (answer) => process.stdout.write(JSON.stringify({ missing: [], unparsable: "", linked: false, ...answer }));
const at = (specifier, parent) => new URL(specifier, parent).href;
function broken() {
  for (const [identifier, code] of Object.entries(codes)) {
    try { modules.set(identifier, new vm.SourceTextModule(code, { identifier })); } catch { return identifier; }
  }
  return "";
}
async function links() {
  try {
    for (const module of modules.values()) {
      if (module.status === "unlinked") await module.link((name, parent) => modules.get(at(name, parent.identifier)));
    }
    return true;
  } catch { return false; }
}
const unparsable = broken();
if (unparsable) say({ unparsable });
else {
  const wanted = [...modules].flatMap(([from, module]) => module.dependencySpecifiers.map((name) => at(name, from)));
  const missing = [...new Set(wanted)].filter((address) => !modules.has(address));
  say(missing.length ? { missing } : { linked: await links() });
}
`;

function readAnswer(text: string): LinkAnswer | null {
  const answer = record(jsonValue(text));
  if (!answer || !Array.isArray(answer.missing) || typeof answer.unparsable !== "string") return null;
  return { missing: answer.missing.map(String), unparsable: answer.unparsable, linked: answer.linked === true };
}

export function linkModules(codes: Readonly<Record<string, string>>): Promise<LinkAnswer> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--no-warnings", "--experimental-vm-modules", "--input-type=module", "-e", LINKER], {
      // The cast: this repo's ProcessEnv type insists on the Worker's own vars.
      env: {} as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "ignore"], timeout: TIMEOUT_MS, killSignal: "SIGKILL",
    });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { output = (output + chunk).slice(0, MAX_ANSWER_CHARS); });
    child.once("error", reject);
    child.once("close", (code) => {
      const answer = code === 0 ? readAnswer(output) : null;
      if (answer) resolve(answer);
      else reject(new SmokeFailure(code === null ? "the page's modules took too long to link" : "the page's modules can't be linked"));
    });
    // The child may stop reading early.
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(codes));
  });
}
