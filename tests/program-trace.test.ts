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

// scripts/program-trace.ts reads the lines strace writes down. A path it
// misses is a test that wrongly gets skipped, so each shape of line has a case
// here. That it also works on real programs is in tests/affected-tests.test.ts.
import assert from "node:assert/strict";
import test from "node:test";
import { readProgramTrace } from "../scripts/program-trace.ts";

const ROOT = "/repo";
const START = '10  execve("/usr/bin/sh", ["sh"], 0x7ffd /* 3 vars */) = 0';
const read = (lines: readonly string[], covered: readonly string[] = []): string[] | string => {
  const inputs = readProgramTrace([START, ...lines, ""].join("\n"), ROOT, new Set(covered));
  return typeof inputs === "string" ? inputs : inputs.map(({ kind, path }) => `${kind} ${path}`).sort();
};

const FOLLOWED: { name: string; lines: string[]; inputs: string[]; covered?: string[] }[] = [
  { name: "a file it opened, and one that wasn't there", inputs: ["c /repo/a.txt", "c /repo/b.txt"], lines: [
    '10  openat(AT_FDCWD</repo>, "a.txt", O_RDONLY) = 3</repo/a.txt>',
    '10  newfstatat(AT_FDCWD</repo>, "/repo/b.txt", 0x7ffd, 0) = -1 ENOENT (No such file or directory)',
  ] },
  { name: "nothing outside the repo; in node_modules, whose package it is", inputs: ["n *", "n ?@a/b", "n ?c", "n x"], lines: [
    '10  openat(AT_FDCWD</repo>, "/etc/passwd", O_RDONLY) = 3</etc/passwd>',
    '10  access("/repository/a.txt", R_OK) = 0',
    '10  openat(AT_FDCWD</repo>, "node_modules/x/index.js", O_RDONLY) = 3</repo/node_modules/x/index.js>',
    '10  access("node_modules/.pnpm/@a+b@1.0.0/node_modules/@a/b/index.js", R_OK) = 0',
    '10  access("node_modules/.bin/x", R_OK) = 0',
    '10  access("node_modules/.cache/x", R_OK) = 0',
    '10  access("node_modules/.pnpm/node_modules", R_OK) = 0',
    '10  access("node_modules/.pnpm/c@1.0.0/node_modules", R_OK) = 0',
  ] },
  { name: "a folder it listed", inputs: ["c /repo/docs", "d /repo/docs"], lines: [
    '10  openat(AT_FDCWD</repo>, "docs", O_RDONLY|O_DIRECTORY) = 3</repo/docs>',
    '10  getdents64(3</repo/docs>, 0x55 /* 4 entries */, 32768) = 120',
  ] },
  { name: "a path relative to an open folder, or to where it went", inputs: ["c /repo/docs", "c /repo/docs/a", "c /repo/docs/b", "c /repo/c"], lines: [
    '10  openat(4</repo/docs>, "a", O_RDONLY) = -1 ENOENT (No such file or directory)',
    '10  chdir("docs") = 0',
    '10  access("b", R_OK) = -1 ENOENT (No such file or directory)',
    '10  fchdir(5</repo>) = 0',
    '10  access("c", R_OK) = -1 ENOENT (No such file or directory)',
  ] },
  { name: "a call that another process interrupted", inputs: ["c /repo/a.txt"], lines: [
    '10  openat(AT_FDCWD</repo>, "a.txt", O_RDONLY <unfinished ...>',
    "10  <... openat resumed>)             = 3</repo/a.txt>",
  ] },
  { name: "a child, even when its lines come before the call that started it returns", inputs: ["c /repo/docs", "c /repo/docs/a"], lines: [
    '10  chdir("docs") = 0',
    "10  vfork( <unfinished ...>",
    '11  access("a", R_OK) = 0',
    "11  +++ exited with 0 +++",
    "10  <... vfork resumed>)                = 11",
  ] },
  { name: "a name with letters strace can't write", inputs: ["c /repo/café \"x\"\n"], lines: [
    String.raw`10  access("caf\303\251 \"x\"\n", R_OK) = 0`,
  ] },
  { name: "through a link in a temporary folder", inputs: ["c /repo/src/a", "c /repo/src"], lines: [
    '10  symlink("/repo/src", "/tmp/t/link") = 0',
    '10  access("/tmp/t/link/a", R_OK) = -1 ENOENT (No such file or directory)',
    '10  readlink("/tmp/t/link", 0x7ffd, 100) = 9',
    '10  unlink("/tmp/t/link") = 0',
  ] },
  { name: "a write through such a link", inputs: ["o /repo/src/a"], lines: [
    '10  symlinkat("../../repo/src", AT_FDCWD</repo>, "/tmp/t/link") = 0',
    '10  unlink("/tmp/t/link/a") = 0',
  ] },
  { name: "a process that was killed", inputs: ["c /repo/a"], lines: ['10  access("a", R_OK) = 0', "10  ???()                             = ?", "10  +++ killed by SIGKILL +++"] },
  { name: "a path too long for any file", inputs: [], lines: ['10  access("aaaa"..., F_OK)            = -1 ENAMETOOLONG (File name too long)'] },
  { name: "a script that runs under Node", inputs: ["c /repo/a"], lines: [
    '10  execve("/tmp/tool", ["tool"], 0x7ffd /* 3 vars */) = 0',
    '10  readlink("/proc/self/exe", "/opt/node/bin/node", 4096) = 18',
    "10  io_uring_setup(256, {flags=0}) = 5<anon_inode:[io_uring]>",
    '10  access("a", R_OK) = 0',
  ] },
  { name: "a write that failed only looked", inputs: ["c /repo/docs"], lines: ['10  mkdir("docs", 0777) = -1 EEXIST (File exists)'] },
  { name: "a write into the repo", inputs: ["o /repo/out.txt", "c /repo/out.txt", "o /repo/a", "o /repo/b"], lines: [
    '10  openat(AT_FDCWD</repo>, "out.txt", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 3</repo/out.txt>',
    '10  rename("a", "b") = 0',
  ] },
  { name: "not what a process with the recorder read, but what it was before", covered: ["11"], inputs: ["c /repo/bin/tool"], lines: [
    "10  vfork() = 11",
    '11  openat(AT_FDCWD</repo>, "bin/tool", O_RDONLY) = 3</repo/bin/tool>',
    '11  execve("/usr/bin/node", ["node"], 0x7ffd /* 3 vars */) = 0',
    "11  io_uring_setup(256, {flags=0}) = 5<anon_inode:[io_uring]>",
    '11  openat(AT_FDCWD</repo>, "seen-by-the-recorder.js", O_RDONLY) = 3</repo/seen-by-the-recorder.js>',
    "11  clone3({flags=CLONE_VM|CLONE_THREAD}, 88) = 12",
    '12  access("also-seen", R_OK) = 0',
  ] },
  { name: "a process whose number was used twice, whole", covered: ["11"], inputs: ["c /repo/one", "c /repo/two"], lines: [
    "10  vfork() = 11",
    '11  access("one", R_OK) = 0',
    "11  +++ exited with 0 +++",
    "10  vfork() = 11",
    '11  access("two", R_OK) = 0',
  ] },
];

for (const { name, lines, inputs, covered } of FOLLOWED) {
  test(`strace lines: ${name}`, () => assert.deepEqual(read(lines, covered), [...inputs].sort()));
}

const UNCLEAR: { name: string; lines: string[] }[] = [
  { name: "a path cut off", lines: ['10  access("aaaa"..., R_OK) = 0'] },
  { name: "a folder without a name", lines: ['10  openat(7, "a", O_RDONLY) = 3'] },
  { name: "a call without an end", lines: ['10  openat(AT_FDCWD</repo>, "a"'] },
  { name: "a process nobody started", lines: ['99  access("a", R_OK) = 0'] },
  { name: "file work through io_uring", lines: ["10  io_uring_setup(256, {flags=0}) = 5<anon_inode:[io_uring]>"] },
];

for (const { name, lines } of UNCLEAR) {
  test(`strace lines that leave something open: ${name}`, () => assert.equal(typeof read(lines), "string"));
}

test("an empty trace says nothing", () => assert.equal(typeof readProgramTrace("", ROOT, new Set()), "string"));
