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

// For the deep-server2 specs: requests the way a retry or a program sends them.
import { request } from "node:http";
import { BASE_URL } from "./browser.js";

/** One post or reply with an Idempotency-Key, like a browser that tries again after a bad line. */
export const sendWithKey = (person, key, body, path = "/api/posts") => person.page.evaluate(async ([idempotencyKey, text, address]) => {
  const { csrfToken } = await (await fetch("/api/session")).json();
  const headers = { "content-type": "application/json", "x-csrf-token": csrfToken, "Idempotency-Key": idempotencyKey };
  const answer = await fetch(address, { method: "POST", headers, body: JSON.stringify({ body: text, board: "general" }) });
  const { id, error } = await answer.json();
  return { status: answer.status, id, error };
}, [key, body, path]);

/**
 * One request from outside any page, so no browser cache or cookie has a say.
 * The forum's test name only means something to the browser, so this goes to
 * the machine itself and says which site it wants.
 */
export function outside(path, { method = "GET", headers = {}, body = "" } = {}) {
  const { host, port } = new URL(BASE_URL);
  return new Promise((resolve, reject) => {
    const asked = request({ host: "127.0.0.1", port, path, method, headers: { Host: host, "Content-Length": Buffer.byteLength(body), ...headers } }, (answer) => {
      const parts = [];
      answer.on("data", (part) => parts.push(part));
      answer.on("error", reject);
      answer.on("end", () => resolve({
        status: answer.statusCode, header: (name) => answer.headers[name.toLowerCase()] ?? null, text: Buffer.concat(parts).toString("utf8"),
      }));
    });
    asked.on("error", reject);
    asked.end(body);
  });
}
