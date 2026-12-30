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

// Shared steps for the deep-app specs (not a spec itself: no .e2e.js).
/* global DOMParser */
import assert from "node:assert/strict";
import { Person } from "./browser.js";
import { textOf } from "./deep-read-kit.js";

/** Sends JSON the way a program does; answers { status, data }. */
export const sends = (person, path, message, method = "POST") => person.page.evaluate(async ([address, body, verb]) => {
  const answer = await fetch(address, { method: verb, ...(verb === "GET" ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const text = await answer.text();
  return { status: answer.status, data: text ? JSON.parse(text) : null };
}, [path, message, method]);

/** One method of a JSON-RPC server; answers the whole reply. */
export async function rpc(person, path, method, params = {}) {
  const { status, data } = await sends(person, path, { jsonrpc: "2.0", id: "seven", method, params });
  assert.equal(status, 200, `${method}: ${JSON.stringify(data)}`);
  assert.equal(data.id, "seven", "the answer belongs to the question");
  return data;
}

/** A page as the server sends it, taken apart: what search engines and previews read. */
export async function headOf(person, path, headers) {
  const { status, text } = await textOf(person, path, headers);
  const parts = await person.page.evaluate((html) => {
    const page = new DOMParser().parseFromString(html, "text/html");
    const meta = (name) => page.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.content ?? null;
    return {
      title: page.title,
      description: meta("description"),
      robots: meta("robots"),
      ogTitle: meta("og:title"),
      canonical: page.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
      data: [...page.querySelectorAll('script[type="application/ld+json"]')].map((block) => JSON.parse(block.textContent)),
      boot: JSON.parse(page.querySelector("#boot-data")?.textContent ?? "null"),
      scripts: page.querySelectorAll("script").length,
      firstScreen: page.querySelector(".first-screen")?.textContent ?? null,
      language: page.querySelector(".first-screen")?.lang ?? null,
      direction: page.querySelector(".first-screen")?.dir ?? null,
      replies: page.querySelectorAll(".first-screen .replies-list > *").length,
    };
  }, text);
  return { status, text, ...parts };
}

/** A fresh browser that never signed in, on a quiet page. */
export async function guest(name = "guest") {
  const person = await Person.open(name);
  await person.goto("/tags");
  return person;
}
