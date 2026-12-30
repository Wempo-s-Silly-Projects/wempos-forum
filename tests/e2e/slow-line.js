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

// A slow phone's line before a forum of our own, for any browser. It answers
// like the live edge (HTTPS, HTTP/2, gzip), but every request waits one round
// trip and every byte goes through one shared, slow pipe. A browser's own
// throttle skips the service worker's downloads; nothing gets past this one.
//
// It also plays jsDelivr: the forum's libraries are fetched before the first
// visit (or come from public/js/vendor/, for who has them there), so how fast
// the real one is doesn't count.
import { spawnSync } from "node:child_process";
import { X509Certificate, createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream";
import { gzipSync } from "node:zlib";
import { vendorPins } from "../../public/js/core/vendor.js";
import { ROOT } from "./server.js";

const HOST = "127.0.0.1";
const CDN = "cdn.jsdelivr.net";
const COPIES = "/cdn-copy/";
const DELAY_MS = 150;
const BYTES_PER_MS = 1_600_000 / 8 / 1000;
const CHUNK_BYTES = 4096;
const SMALLEST_ZIP = 512;
const COMPRESSIBLE = /^(?:text\/|application\/(?:json|javascript|manifest\+json|xml)|image\/svg)/;
const HOP_HEADERS = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "content-length", "content-encoding"]);
// A pretend deploy changes files the forum itself would call unchanged.
const CONDITIONAL = new Set(["if-none-match", "if-modified-since"]);

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const listen = (server) => new Promise((done) => { server.listen(0, HOST, () => done(server.address().port)); });
const without = (headers, isUnwanted) => Object.fromEntries(Object.entries(headers).filter(([name]) => !isUnwanted(name)));

async function libraryBytes(path, { url, integrity }) {
  const kept = join(ROOT, "public", path);
  const isPinned = (body) => `sha384-${createHash("sha384").update(body).digest("base64")}` === integrity;
  if (existsSync(kept) && isPinned(readFileSync(kept))) return readFileSync(kept);
  const reply = await fetch(url);
  const body = Buffer.from(await reply.arrayBuffer());
  if (!reply.ok || !isPinned(body)) throw new Error(`${url} answered ${reply.status}, and not with the pinned file`);
  return body;
}

/** jsDelivr with only the forum's pinned libraries: path => answer. */
async function playCdn() {
  const pins = [...vendorPins(readFileSync(join(ROOT, "public", "index.html"), "utf8"))];
  const libraries = new Map(await Promise.all(pins.map(async ([path, pin]) => [new URL(pin.url).pathname, await libraryBytes(path, pin)])));
  return (path) => {
    const body = libraries.get(path);
    if (!body) return { status: 404, headers: {}, body: Buffer.from("not one of ours") };
    return {
      status: 200, body,
      headers: {
        "content-type": path.endsWith(".css") ? "text/css" : "text/javascript", "access-control-allow-origin": "*",
        "cache-control": "public, max-age=31536000, immutable",
      },
    };
  };
}

function makeCertificate() {
  const folder = mkdtempSync(join(tmpdir(), "wempos-slow-line-"));
  try {
    const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
    const made = spawnSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
      "-addext", `subjectAltName=DNS:localhost,DNS:${CDN},IP:${HOST}`, "-keyout", key, "-out", cert,
    ], { encoding: "utf8" });
    if (made.status !== 0) throw new Error(`openssl made no certificate: ${made.stderr}`);
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The line; leadTo(forum's address) before the first visit. */
export async function openSlowLine() {
  const fromCdn = await playCdn();
  const log = [];
  const ends = new Set();
  let target = null;
  let freeAt = 0;
  const line = { log, rewrite: null, isSlow: true };

  // Every download takes turns, a chunk at a time.
  const push = async (bytes) => {
    if (!line.isSlow) return;
    const now = performance.now();
    freeAt = Math.max(freeAt, now) + bytes / BYTES_PER_MS;
    await wait(freeAt - now);
  };

  // The forum only takes a write that comes from its own address.
  const inward = (request, headers) => http.request({
    host: HOST, port: target.port, method: request.method, path: request.url,
    headers: { ...headers, host: target.host, ...(headers.origin && { origin: target.origin }) },
  });

  const fromForum = (request, isChanged) => new Promise((done, failed) => {
    const headers = without(request.headers, (name) => name.startsWith(":") || HOP_HEADERS.has(name) || (isChanged && CONDITIONAL.has(name)));
    const inner = inward(request, { ...headers, "accept-encoding": "identity" });
    inner.on("response", async (reply) => {
      try {
        const body = Buffer.concat(await reply.toArray());
        done({ status: reply.statusCode, headers: without(reply.headers, (name) => HOP_HEADERS.has(name)), body });
      } catch (error) {
        failed(error);
      }
    });
    inner.on("error", failed);
    request.pipe(inner);
  });

  async function answer(request, response) {
    const asked = performance.now();
    const isCdn = (request.headers[":authority"] ?? request.headers.host) === CDN;
    // The forum's own copies would come from the real jsDelivr (tests/cdn-copy.test.js).
    const isCopy = request.url.startsWith(COPIES);
    const rewrite = isCdn || isCopy ? null : line.rewrite;
    const [plain] = await Promise.all([isCdn || isCopy ? fromCdn(request.url.replace(COPIES, "/")) : fromForum(request, Boolean(rewrite)), line.isSlow && wait(DELAY_MS)]);
    const { status, headers, body } = rewrite?.(request.url, plain) ?? plain;
    const isZipped = body.length > SMALLEST_ZIP && COMPRESSIBLE.test(headers["content-type"] ?? "");
    const sent = isZipped ? gzipSync(body, { level: 6 }) : body;
    const entry = { asked, at: performance.now(), path: request.url, bytes: sent.length, status, isDone: false };
    log.push(entry);
    response.writeHead(status, { ...headers, ...(isZipped && { "content-encoding": "gzip" }), "content-length": sent.length });
    for (let start = 0; start < sent.length && !response.destroyed; start += CHUNK_BYTES) {
      const chunk = sent.subarray(start, start + CHUNK_BYTES);
      await push(chunk.length);
      response.write(chunk);
    }
    response.end();
    entry.isDone = true;
  }

  const certificate = makeCertificate();
  const server = http2.createSecureServer({ ...certificate, allowHTTP1: true }, (request, response) => {
    answer(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
  });
  const keepTrack = (end) => {
    ends.add(end);
    end.on("close", () => ends.delete(end));
  };
  server.on("connection", keepTrack);
  // The live connection. If it couldn't open, the page would keep trying and every try would count.
  server.on("upgrade", async (request, socket) => {
    const asked = performance.now();
    socket.on("error", () => socket.destroy());
    if (line.isSlow) await wait(DELAY_MS);
    const note = (status) => log.push({ asked, at: performance.now(), path: request.url, bytes: 0, status });
    const refuse = (status) => {
      note(status);
      socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    const inner = inward(request, request.headers);
    inner.on("upgrade", (reply, wire, first) => {
      if (socket.destroyed) return void wire.destroy(); // the page left meanwhile
      keepTrack(wire);
      note(101);
      const headers = Object.entries(reply.headers).map(([name, value]) => `${name}: ${value}\r\n`).join("");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${headers}\r\n`);
      socket.write(first); // what the forum said right behind it
      pipeline(wire, socket, wire, () => {});
    });
    inner.on("response", (reply) => {
      reply.resume();
      refuse(reply.statusCode);
    });
    inner.on("error", () => refuse(502));
    inner.end();
  });
  const port = await listen(server);

  return Object.assign(line, {
    port, baseUrl: `https://localhost:${port}`,
    // Trusting this one key keeps Chromium's HTTP cache on; ignoring certificate errors altogether turns it off.
    certificateKey: createHash("sha256").update(new X509Certificate(certificate.cert).publicKey.export({ type: "spki", format: "der" })).digest("base64"),
    leadTo(address) {
      target = new URL(address);
    },
    async close() {
      const closed = new Promise((done) => { server.close(done); });
      for (const end of ends) end.destroy();
      await closed;
    },
  });
}

/**
 * For a browser without Chromium's host rules: a proxy that only knows the
 * line, and jsDelivr as the line plays it (hasCdn: false blocks that too).
 */
export async function openTunnel(linePort, hasCdn = true) {
  const known = [`localhost:${linePort}`, ...(hasCdn ? [`${CDN}:443`] : [])];
  const ends = new Set();
  const server = http.createServer((request, response) => response.writeHead(403).end());
  server.on("connection", (socket) => {
    ends.add(socket);
    socket.on("close", () => ends.delete(socket));
  });
  server.on("connect", (request, socket) => {
    socket.on("error", () => socket.destroy());
    if (!known.includes(request.url)) return void socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    const inner = connect(linePort, HOST, () => {
      if (socket.destroyed) return void inner.destroy();
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      pipeline(inner, socket, inner, () => {});
    });
    inner.on("error", () => socket.destroy());
  });
  const port = await listen(server);
  return {
    address: `http://${HOST}:${port}`,
    async close() {
      const closed = new Promise((done) => { server.close(done); });
      for (const end of ends) end.destroy();
      await closed;
    },
  };
}
