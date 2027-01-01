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

// Ready pages before their publisher exists: a file server in front of a forum
// of our own. make() turns the page a guest gets into a ready one; whatever has
// no file goes on to the Worker and is written down, or refused.
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { join } from "node:path";
import { pipeline } from "node:stream";

const HOST = "127.0.0.1";
// Files that never run the Worker (run_worker_first in wrangler.toml).
const PLAIN = /^\/(?:(?:js|polytoria|locales|icons|img|fonts|translate)\/|(?:styles|fun|responsive)\.css$|favicon\.ico$|og-image\.)/;
export const BROWSER_NAME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36";
const ISLAND = /(<script type="application\/json" id="boot-data">)(.*?)(<\/script>)/s;
const ESCAPED = /[<>&\u2028\u2029]/g;
const escaped = (data) => JSON.stringify(data).replace(ESCAPED, (one) => "\\u" + one.charCodeAt(0).toString(16).padStart(4, "0"));
/** What everybody gets who isn't served a file. */
export const OVER_THE_LIMIT = Object.freeze({ status: 429, type: "text/html", body: "<!doctype html><title>Error 1027</title><h1>This website has been temporarily rate limited</h1>" });
export const TOO_MANY = Object.freeze({ status: 429, type: "application/json", body: JSON.stringify({ error: "too many requests", code: "rate_limited" }) });
export const CAPTCHA = Object.freeze({ status: 401, type: "application/json", body: JSON.stringify({ error: "captcha required" }) });

/** What a guest's page reads besides what the server already puts into it. */
export function moreReads(path, answers) {
  const of = (address) => (answers[address] ? JSON.parse(answers[address].b) : null);
  const [, username] = /^\/users\/(.+)$/.exec(path) ?? [];
  const id = username && of(`/api/users/${username}`)?.id;
  if (id) return [`/api/users/${id}/threads`, `/api/users/${id}/wall`, `/api/user-fields/u/${username}`, `/api/user-summary/${username}`];
  return path === "/c/showcase" ? ["/api/traditions/showcase"] : [];
}

/** hasFile(path): whether the forum behind this one has a ready file there itself. */
export async function openReadyServer({ hasFile = () => false } = {}) {
  const files = new Map();
  const asked = [];
  let target = "";
  let refusal = null;

  // WebKit only: madeUpCertificate in server.js says why.
  const folder = process.env.E2E_CERTIFICATE;
  const passOn = (request, response) => {
    const { protocol, hostname, port } = new URL(target);
    const headers = { ...request.headers, "x-forwarded-proto": folder ? "https" : "http" };
    const inner = (protocol === "https:" ? https : http).request({ hostname, port, path: request.url, method: request.method, headers }, (reply) => {
      // The browser may have left while the forum was still thinking.
      if (response.destroyed) return void reply.destroy();
      response.writeHead(reply.statusCode, reply.rawHeaders);
      pipeline(reply, response, () => {});
    });
    inner.on("error", () => response.destroy());
    request.pipe(inner);
  };
  const answerTo = async (request, response) => {
    const { pathname } = new URL(request.url, target);
    const file = request.method === "GET" && files.get(pathname);
    if (file) {
      if (request.headers["if-none-match"] === file.tag) return void response.writeHead(304, { ETag: file.tag, "Cache-Control": "no-cache" }).end();
      return void response.writeHead(200, { "Content-Type": file.type, "Cache-Control": "no-cache", ETag: file.tag }).end(file.body);
    }
    if (PLAIN.test(pathname) || (request.method === "GET" && await hasFile(pathname))) return void passOn(request, response);
    asked.push(`${request.method} ${request.url}`);
    if (refusal) return void response.writeHead(refusal.status, { "Content-Type": refusal.type }).end(refusal.body);
    passOn(request, response);
  };
  const certificate = folder ? { key: readFileSync(join(folder, "key.pem")), cert: readFileSync(join(folder, "cert.pem")) } : {};
  const server = (folder ? https : http).createServer(certificate, (request, response) => { answerTo(request, response).catch(() => response.destroy()); });
  server.on("upgrade", (request, socket) => {
    asked.push(`LIVE ${request.url}`);
    socket.destroy();
  });
  await new Promise((done) => { server.listen(0, HOST, done); });

  const guest = async (path, accept) => fetch(target + path, { headers: { Accept: accept, "User-Agent": BROWSER_NAME } });
  const answer = async (path) => {
    const reply = await guest(path, "application/json");
    return { s: reply.status, t: reply.headers.get("Content-Type"), b: await reply.text() };
  };
  let made = 0;
  const put = (path, type, body) => files.set(path, { type, body, tag: `"${made += 1}"` });

  async function olderReplies(id, first) {
    const map = {};
    for (let before = first; before;) {
      const path = `/api/posts/${id}/replies?before=${before}`;
      map[path] = await answer(path);
      before = JSON.parse(map[path].b).nextBefore;
    }
    return map;
  }

  return {
    baseUrl: `${folder ? "https" : "http"}://${HOST}:${server.address().port}`,
    files, asked,
    leadTo(baseUrl) { target = baseUrl; },
    /** Everything but files gets this answer; null: the forum is back. */
    refuse(answer) { refusal = answer; },
    /** The Worker requests since the last call. */
    count: () => asked.splice(0),
    /** Makes the ready page for one address. change(answers) may alter what's in it. */
    async make(path, change = () => {}) {
      const html = await (await guest(path, "text/html")).text();
      const answers = JSON.parse(ISLAND.exec(html)[2]);
      delete answers["/api/presence"];
      const session = JSON.parse(answers["/api/session"].b);
      answers["/api/session"].b = JSON.stringify({ ...session, user: null, csrfToken: null });
      for (const read of moreReads(path, answers)) answers[read] = await answer(read);
      const [, id] = /^\/posts\/(\d+)$/.exec(path) ?? [];
      const before = id && JSON.parse(answers[`/api/posts/${id}`].b).repliesNextBefore;
      if (before) put(`/ready/more/${id}.json`, "application/json", JSON.stringify(await olderReplies(id, before)));
      change(answers);
      const metas = `<meta name="ready" content="${Date.now()}"><meta name="ready-path" content="${path}">`
        + (before ? `<meta name="ready-more" content="/ready/more/${id}.json">` : "");
      put(path, "text/html; charset=utf-8", html.replace("</head>", () => metas + "</head>").replace(ISLAND, (_, start, _data, end) => start + escaped(answers) + end));
    },
    async close() {
      const closed = new Promise((done) => { server.close(done); });
      server.closeAllConnections();
      await closed;
    },
  };
}
