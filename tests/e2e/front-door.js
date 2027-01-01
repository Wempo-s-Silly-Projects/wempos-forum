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

// A front door before a forum of our own: it writes down everything that comes
// by, a service worker's own requests too (only Chromium tells those), and once
// it's closed the visitor is as good as offline.
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { join } from "node:path";
import { pipeline } from "node:stream";

const HOST = "127.0.0.1";

/** One side left before the two were joined: the other one goes too. pipeline() would throw here, on either side. */
export function isGone(...ends) {
  if (!ends.some(({ destroyed }) => destroyed)) return false;
  for (const end of ends) end.destroy();
  return true;
}

export async function openFrontDoor() {
  const folder = process.env.E2E_CERTIFICATE;
  const [protocol, maker] = folder ? ["https", https] : ["http", http];
  const certificate = folder ? { key: readFileSync(join(folder, "key.pem")), cert: readFileSync(join(folder, "cert.pem")) } : {};
  const asked = [];
  const lines = new Set();
  let target = "";

  const passOn = (request) => {
    asked.push(new URL(request.url, target).pathname);
    return maker.request(new URL(request.url, target), { method: request.method, headers: request.headers });
  };
  const server = maker.createServer(certificate, (request, response) => {
    const inner = passOn(request);
    inner.on("response", (reply) => {
      if (isGone(response, reply)) return; // they left already
      response.writeHead(reply.statusCode, reply.rawHeaders);
      // Broken off halfway on one side ends the other side too.
      pipeline(reply, response, (error) => { if (error) inner.destroy(error); });
    });
    inner.on("error", () => response.destroy());
    response.on("close", () => inner.destroy());
    request.pipe(inner);
  });
  server.on("upgrade", (request, socket) => {
    lines.add(socket.on("close", () => lines.delete(socket)));
    const inner = passOn(request);
    inner.on("upgrade", (reply, line, first) => {
      if (isGone(socket, line)) return;
      const headers = Object.entries(reply.headers).map(([name, value]) => `${name}: ${value}\r\n`).join("");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${headers}\r\n`);
      socket.write(first); // what the forum said right behind it
      pipeline(line, socket, line, (error) => { if (error) { socket.destroy(); inner.destroy(); } });
    });
    inner.on("response", () => socket.destroy());
    inner.on("error", () => socket.destroy());
    socket.on("error", () => inner.destroy());
    inner.end();
  });
  const open = (port) => new Promise((done) => { server.listen(port, HOST, done); });
  await open(0);
  const { port } = server.address();

  return {
    baseUrl: `${protocol}://${HOST}:${port}`,
    /** After close(): the line is back. */
    openAgain: () => open(port),
    leadTo(baseUrl) {
      target = baseUrl;
    },
    /** From here on: answers a function that says which paths came by. */
    listen() {
      const start = asked.length;
      return () => asked.slice(start);
    },
    async close() {
      if (!server.listening) return;
      const closed = new Promise((done) => { server.close(done); });
      server.closeAllConnections();
      for (const socket of lines) socket.destroy();
      await closed;
    },
  };
}
