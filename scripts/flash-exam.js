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

// Runs the browser's flash check (public/js/core/flash-check.js) over a folder
// of pictures and writes what it says to a file:
//   node scripts/flash-exam.js <folder> <answers.json>
// The pictures are measured in a page without a picture on it, and never shown.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { availableParallelism } from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const [folder, answersFile] = process.argv.slice(2);
if (!folder || !answersFile) throw new Error("usage: node scripts/flash-exam.js <folder> <answers.json>");
const PUBLIC = path.join(import.meta.dirname, "..", "public");
const MOVING = /\.(?:gif|png|apng|webp)$/i;

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  try {
    if (pathname === "/") {
      response.setHeader("Content-Type", "text/html").end("<!doctype html><title>flash exam</title>");
    } else if (pathname.startsWith("/exam/")) {
      response.setHeader("Content-Type", "application/octet-stream").end(await readFile(path.join(folder, path.basename(pathname))));
    } else {
      const file = path.normalize(path.join(PUBLIC, pathname));
      if (!file.startsWith(PUBLIC + path.sep)) throw new Error("outside public/");
      response.setHeader("Content-Type", "text/javascript").end(await readFile(file));
    }
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
const origin = `http://127.0.0.1:${server.address().port}`;

const waiting = (await readdir(folder)).filter((name) => MOVING.test(name)).toSorted();
const total = waiting.length;
const answers = {};
const browser = await chromium.launch(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {});
await Promise.all(Array.from({ length: Math.min(availableParallelism(), total) }, async () => {
  const page = await (await browser.newContext()).newPage();
  await page.goto(origin);
  while (waiting.length) {
    const name = waiting.shift();
    answers[name] = await page.evaluate(async (file) => {
      const { checkFlashes } = await import("/js/core/flash-check.js");
      const started = performance.now();
      const answer = await checkFlashes(new Uint8Array(await (await fetch(`/exam/${file}`)).arrayBuffer()));
      return { ...answer, ms: Math.round(performance.now() - started) };
    }, encodeURIComponent(name));
  }
}));
await browser.close();
server.close();
await writeFile(answersFile, JSON.stringify(answers, null, 1));
console.log(`${total} pictures measured`);
