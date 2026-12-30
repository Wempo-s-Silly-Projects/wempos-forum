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

// Shared steps for the deep-server1 specs (not a spec itself: no .e2e.js).
/* global DOMParser, OffscreenCanvas */
import { request } from "node:http";
import { newMember } from "./deep-read-kit.js";

/**
 * The server's very first answer to an address, no redirect followed, as this
 * person (their cookies) or as nobody. { status, headers, text }.
 */
export async function firstAnswer(address, { person = null, method = "GET", headers = {} } = {}) {
  const { host, port, pathname, search, origin } = new URL(address);
  const cookies = person ? await person.context.cookies(origin) : [];
  const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  return new Promise((resolve, reject) => {
    const sent = request({ host: "127.0.0.1", port, method, path: pathname + search, headers: { host, accept: "text/html", ...(cookie && { cookie }), ...headers } }, (answer) => {
      let text = "";
      answer.setEncoding("utf8");
      answer.on("data", (part) => { text += part; });
      answer.on("end", () => { resolve({ status: answer.statusCode, headers: answer.headers, text }); });
    });
    sent.on("error", reject);
    sent.end();
  });
}

/**
 * What the server itself puts on a page before any script runs. Per selector:
 * the matches as { text, ...attributes }, only inside the first screen.
 */
export const firstScreen = (person, path, selectors) => person.page.evaluate(async ([address, wanted]) => {
  const html = await (await fetch(address, { headers: { accept: "text/html" }, cache: "no-store" })).text();
  const page = new DOMParser().parseFromString(html, "text/html");
  const screen = page.querySelector(".first-screen");
  const boot = JSON.parse(page.querySelector("#boot-data")?.textContent ?? "{}");
  return {
    isThere: Boolean(screen), text: screen?.textContent ?? "", boot: Object.keys(boot),
    found: wanted.map((selector) => [...screen?.querySelectorAll(selector) ?? []].map((element) =>
      ({ text: element.textContent, ...Object.fromEntries([...element.attributes].map(({ name, value }) => [name, value])) }))),
  };
}, [path, selectors]);

/** Uploads one file to the forum; answers { status, data }. */
export async function sendsFile(person, path, field, { name, mimeType, buffer }, method = "POST", more = {}) {
  if (person.page.url() === "about:blank") await person.goto("/about");
  return person.page.evaluate(async ([address, box, fileName, type, bytes, verb, others]) => {
    const { csrfToken } = await (await fetch("/api/session")).json();
    const body = new FormData();
    for (const [key, value] of Object.entries(others)) body.append(key, value);
    body.append(box, new File([new Uint8Array(bytes)], fileName, { type }));
    const sent = await fetch(address, { method: verb, headers: { "x-csrf-token": csrfToken }, body });
    return { status: sent.status, data: await sent.json().catch(() => null) };
  }, [path, field, name, mimeType, [...buffer], method, more]);
}

/** A real PNG of this size, in a colour of its own. */
export async function pictureOf(person, width, height, name = "sized.png") {
  const bytes = await person.page.evaluate(async ([wide, high]) => {
    const canvas = new OffscreenCanvas(wide, high);
    const pen = canvas.getContext("2d");
    pen.fillStyle = `#${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(6, "0").slice(0, 6)}`;
    pen.fillRect(0, 0, wide, high);
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())];
  }, [width, height]);
  return { name, mimeType: "image/png", buffer: Buffer.from(bytes) };
}

/** New members ({ person, username, id }), each in a browser of their own, all closed at the end. */
export async function together(prefixes, label, body) {
  const people = [];
  try {
    for (const prefix of prefixes) people.push(await newMember(prefix));
    await people[0].person.run(label, async () => {
      await body(...people);
      for (const { person } of people) await person.expectClean(label);
    });
  } finally {
    for (const { person } of people) await person.close();
  }
}
