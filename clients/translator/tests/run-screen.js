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

// Runs a screen in JavaScript, and its translation in a real program of each
// language, on the same state. A language whose compiler isn't here is skipped
// by the caller, never quietly counted as fine.
import { execFile } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { translate } from "../src/index.js";

const ROOT = join(import.meta.dirname, "..");
const run = promisify(execFile);
const BIG = { maxBuffer: 256 * 1024 * 1024 };

// Rust and Swift can't hold half an emoji (cutting one in two), so both sides show it as \ufffd.
const read = (json) => JSON.parse(json, (_key, value) => (typeof value === "string" ? value.toWellFormed() : value));

/** What JavaScript itself makes of the screen, as JSON-safe data. */
export async function inJavaScript(path, name, state) {
  const folder = mkdtempSync(join(tmpdir(), "screen-"));
  const copy = join(folder, basename(path).replace(/\.js$/, ".mjs"));
  writeFileSync(copy, readFileSync(path, "utf8").replaceAll('"web-to-native"', JSON.stringify(pathToFileURL(join(ROOT, "web/tree.js")).href)));
  return read(JSON.stringify((await import(pathToFileURL(copy).href))[name](state)));
}

const pascal = (name) => name.replace(/(^|[-_])(\w)/g, (_, _gap, letter) => letter.toUpperCase());

const BUILDERS = {
  async rust(folder, name, fn) {
    mkdirSync(join(folder, "src"));
    writeFileSync(join(folder, "Cargo.toml"), `[package]\nname = "screen"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\nweb-to-native = { path = ${JSON.stringify(join(ROOT, "runtime/rust"))} }\nserde_json = "1"\n[workspace]\n`);
    copyFileSync(join(folder, `${name}.rs`), join(folder, "src/screen.rs"));
    writeFileSync(join(folder, "src/main.rs"), `mod screen;\nfn main() {\n  let given = std::fs::read_to_string(std::env::args().nth(1).unwrap()).unwrap();\n  let state = web_to_native::Value::from_json(&serde_json::from_str(&given).unwrap());\n  println!("{}", screen::${fn}(state).to_json());\n}\n`);
    await run("cargo", ["build", "--quiet", "--target-dir", join(folder, "target")], { cwd: folder, ...BIG });
    return [join(folder, "target/debug/screen")];
  },
  async kotlin(folder, name, fn) {
    cpSync(join(ROOT, "runtime/kotlin"), folder, { recursive: true });
    writeFileSync(join(folder, "Main.kt"), `fun main(args: Array<String>) {\n  println(webtonative.screens.${name}.${fn}(webtonative.Value.fromJson(java.io.File(args[0]).readText())).toJson())\n}\n`);
    await run("kotlinc", [...readdirSync(folder).filter((file) => file.endsWith(".kt")), "-include-runtime", "-d", "screen.jar"], { cwd: folder, ...BIG });
    return ["java", "-Dstdout.encoding=UTF-8", "-jar", join(folder, "screen.jar")];
  },
  async swift(folder, name, fn) {
    cpSync(join(ROOT, "runtime/swift"), folder, { recursive: true });
    writeFileSync(join(folder, "main.swift"), `import Foundation\nlet given = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))\nprint(${pascal(name)}Screen.${fn}(try Value.fromJson(given)).toJson())\n`);
    await run("swiftc", [...readdirSync(folder).filter((file) => file.endsWith(".swift")), "-o", "screen"], { cwd: folder, ...BIG });
    return [join(folder, "screen")];
  },
};

export const COMPILERS = Object.freeze({ rust: "cargo", kotlin: "kotlinc", swift: "swiftc" });
export const isHere = (program) => process.env.PATH.split(":").some((folder) => existsSync(join(folder, program)));

/** Translates, builds and runs; answers one tree per state. */
export async function inLanguage(language, path, fn, states) {
  const name = basename(path, ".js");
  const folder = mkdtempSync(join(tmpdir(), `screen-${language}-`));
  const { file, code } = translate({ name, js: readFileSync(path, "utf8"), language });
  writeFileSync(join(folder, file), code);
  const [program, ...before] = await BUILDERS[language](folder, name, fn);
  return Promise.all(states.map(async (state, index) => {
    const given = join(folder, `state-${index}.json`);
    writeFileSync(given, JSON.stringify(state));
    return read((await run(program, [...before, given], BIG)).stdout);
  }));
}
