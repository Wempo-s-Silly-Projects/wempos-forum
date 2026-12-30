#!/usr/bin/env node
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

// translate.js <screen.js> --to rust --out <folder> [--notice <file>]
// A .css file with the same name next to the screen comes along.
import console from "node:console";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { translate, Untranslatable } from "../src/index.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { to: { type: "string" }, out: { type: "string" }, notice: { type: "string" } },
});
if (!values.to || !values.out || !positionals.length) {
  console.error("use: translate.js <screen.js> --to rust|kotlin|swift --out <folder> [--notice <file>]");
  process.exit(2);
}
try {
  const notice = values.notice ? `${readFileSync(values.notice, "utf8").trimEnd()}\n\n` : "";
  mkdirSync(values.out, { recursive: true });
  for (const path of positionals) {
    const styles = path.replace(/\.js$/, ".css");
    const { file, code } = translate({
      name: basename(path, ".js"), js: readFileSync(path, "utf8"), css: existsSync(styles) ? readFileSync(styles, "utf8") : "", language: values.to,
    });
    writeFileSync(join(values.out, file), `${notice}// Made from ${basename(path)} by web-to-native. Change that file, not this one.\n${code}`);
    console.log(join(values.out, file));
  }
} catch (error) {
  if (!(error instanceof Untranslatable)) throw error;
  console.error(error.message);
  process.exit(1);
}
