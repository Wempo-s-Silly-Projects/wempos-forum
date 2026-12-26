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

// A slow phone's line, for any browser: an HTTPS/HTTP2 front for the local
// forum that answers like the live edge (HTTP/2, gzip) but makes every
// request wait one round trip and pushes every byte through one shared,
// slow pipe. A browser's own throttle skips the service worker's downloads;
// this one can't be skipped. It also stands in for jsDelivr, from the
// hash-checked vendor cache, so nothing leaves the machine.
import { execFileSync } from "node:child_process";
import { X509Certificate, createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { gzipSync } from "node:zlib";
import { VENDOR_PINS } from "../../src/client/vendor-cdn.ts";
import { ROOT } from "./server.ts";

export interface LineProfile { readonly delayMs: number; readonly bitsPerSecond: number }
export const SLOW_PHONE: LineProfile = Object.freeze({ delayMs: 150, bitsPerSecond: 1_600_000 });

export interface LineEntry { readonly at: number; readonly host: string; readonly path: string; readonly bytes: number; readonly status: number }
export interface SlowLine {
  readonly origin: string;
  readonly port: number;
  // For Chromium's --ignore-certificate-errors-spki-list: trusting this one key
  // keeps the HTTP cache on; ignoring certificate errors altogether turns it off.
  readonly certificateKey: string;
  readonly log: LineEntry[];
  // Changes an answer on its way out (a pretend deploy); null leaves all as is.
  rewrite: ((path: string, answer: Answer) => Answer) | null;
  stop(): Promise<void>;
}

const CDN_HOST = "cdn.jsdelivr.net";
const CHUNK_BYTES = 4096;
const HOP_HEADERS = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "content-length", "content-encoding"]);
const COMPRESSIBLE = /^(?:text\/|application\/(?:json|javascript|manifest\+json|xml)|image\/svg)/;
const sleep = (ms: number) => new Promise<void>((wake) => { setTimeout(wake, ms); });

function makeCertificate(dir: string): { key: Buffer; cert: Buffer } {
  const key = join(dir, "key.pem");
  const cert = join(dir, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
    "-addext", `subjectAltName=DNS:localhost,DNS:${CDN_HOST},IP:127.0.0.1`, "-keyout", key, "-out", cert], { stdio: "ignore" });
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

export interface Answer { status: number; headers: http.OutgoingHttpHeaders; body: Buffer }

const cdnFiles = new Map<string, string>((VENDOR_PINS as readonly (readonly string[])[])
  .map(([file, spec]) => ["/npm/" + spec, join(ROOT, "public", "js", "vendor", file as string)]));

export function fromCdn(path: string): Answer {
  const file = cdnFiles.get(path);
  if (!file) return { status: 404, headers: {}, body: Buffer.from("not pinned") };
  return {
    status: 200, body: readFileSync(file),
    headers: { "content-type": path.endsWith(".css") ? "text/css" : "text/javascript", "access-control-allow-origin": "*", "cache-control": "public, max-age=31536000, immutable" },
  };
}

// `whole`: ask for the full file even if the browser has a copy. A pretend
// deploy changes files the forum itself would call unchanged.
const CONDITIONAL = new Set(["if-none-match", "if-modified-since"]);
function fromForum(target: URL, request: http2.Http2ServerRequest, whole: boolean): Promise<Answer> {
  const headers = Object.fromEntries(Object.entries(request.headers)
    .filter(([name]) => !name.startsWith(":") && !HOP_HEADERS.has(name) && !(whole && CONDITIONAL.has(name))));
  return new Promise((resolve, reject) => {
    const upstream = http.request({
      // Node can't look up *.localhost names; the forum is always on this machine.
      host: "127.0.0.1", port: target.port, method: request.method, path: request.url,
      // The forum checks a write's Origin against its own address, not this front's.
      headers: { ...headers, host: target.host, "accept-encoding": "identity", ...(headers.origin ? { origin: target.origin } : {}) },
    }, (reply) => {
      const parts: Buffer[] = [];
      reply.on("data", (part: Buffer) => parts.push(part));
      reply.on("end", () => {
        const kept = Object.fromEntries(Object.entries(reply.headers).filter(([name]) => !HOP_HEADERS.has(name)));
        resolve({ status: reply.statusCode ?? 502, headers: kept, body: Buffer.concat(parts) });
      });
      reply.on("error", reject);
    });
    upstream.on("error", reject);
    request.pipe(upstream);
  });
}

export async function startSlowLine(forumUrl: string, profile: LineProfile = SLOW_PHONE): Promise<SlowLine> {
  const target = new URL(forumUrl);
  const dir = mkdtempSync(join(tmpdir(), "slow-line-"));
  const log: LineEntry[] = [];
  const bytesPerMs = profile.bitsPerSecond / 8 / 1000;
  let lineFreeAt = 0;
  // Every download takes turns on the one line, a chunk at a time.
  const pushChunk = async (size: number) => {
    const now = performance.now();
    lineFreeAt = Math.max(lineFreeAt, now) + size / bytesPerMs;
    await sleep(lineFreeAt - now);
  };
  const answer = async (request: http2.Http2ServerRequest, response: http2.Http2ServerResponse) => {
    const host = String(request.headers[":authority"] ?? request.headers.host ?? "").replace(/:\d+$/, "");
    const rewrite = host === CDN_HOST ? null : line.rewrite;
    const [plain] = await Promise.all([
      host === CDN_HOST ? Promise.resolve(fromCdn(request.url)) : fromForum(target, request, rewrite !== null),
      sleep(profile.delayMs),
    ]);
    const reply = rewrite ? rewrite(request.url, plain) : plain;
    const zip = reply.body.length > 512 && COMPRESSIBLE.test(String(reply.headers["content-type"] ?? ""));
    const body = zip ? gzipSync(reply.body, { level: 6 }) : reply.body;
    log.push({ at: performance.now(), host, path: request.url, bytes: body.length, status: reply.status });
    response.writeHead(reply.status, { ...reply.headers, ...(zip ? { "content-encoding": "gzip" } : {}), "content-length": body.length });
    for (let start = 0; start < body.length && !response.destroyed; start += CHUNK_BYTES) {
      const chunk = body.subarray(start, start + CHUNK_BYTES);
      await pushChunk(chunk.length);
      response.write(chunk);
    }
    response.end();
  };
  const certificate = makeCertificate(dir);
  const publicKey = new X509Certificate(certificate.cert).publicKey.export({ type: "spki", format: "der" });
  const server = http2.createSecureServer({ ...certificate, allowHTTP1: true }, (request, response) => {
    answer(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
  });
  // The live connection (a WebSocket) goes through too, as on a real line. If it
  // couldn't, the page would keep retrying and the visit would count each try.
  const live = new Set<Duplex>();
  const tie = (one: Duplex, other: Duplex) => {
    for (const end of [one, other]) {
      live.add(end);
      end.on("error", () => { one.destroy(); other.destroy(); });
      end.on("close", () => { live.delete(end); one.destroy(); other.destroy(); });
    }
    one.pipe(other).pipe(one);
  };
  server.on("upgrade", (request: http.IncomingMessage, socket: Duplex) => {
    socket.on("error", () => { socket.destroy(); });
    const upstream = http.request({
      host: "127.0.0.1", port: target.port, path: request.url,
      headers: { ...request.headers, host: target.host, origin: target.origin },
    });
    const refuse = (status: number) => {
      log.push({ at: performance.now(), host: "localhost", path: request.url ?? "", bytes: 0, status });
      socket.end(`HTTP/1.1 ${status} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    upstream.on("upgrade", (reply, hub, first) => {
      log.push({ at: performance.now(), host: "localhost", path: request.url ?? "", bytes: 0, status: 101 });
      const headers = Object.entries(reply.headers).flatMap(([name, value]) => [value ?? []].flat().map((one) => `${name}: ${one}\r\n`));
      socket.write("HTTP/1.1 101 Switching Protocols\r\n" + headers.join("") + "\r\n");
      if (first.length > 0) socket.write(first);
      tie(socket, hub);
    });
    upstream.on("response", (reply) => { reply.resume(); refuse(reply.statusCode ?? 502); });
    upstream.on("error", () => { refuse(502); });
    setTimeout(() => { upstream.end(); }, profile.delayMs);
  });
  const sessions = new Set<http2.ServerHttp2Session>();
  server.on("session", (session) => {
    sessions.add(session);
    session.on("close", () => sessions.delete(session));
  });
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", ready); });
  const { port } = server.address() as AddressInfo;
  const line: SlowLine = {
    origin: `https://localhost:${port}`, port, log, rewrite: null,
    certificateKey: createHash("sha256").update(publicKey).digest("base64"),
    stop: async () => {
      for (const socket of live) socket.destroy();
      for (const session of sessions) session.destroy();
      await new Promise<void>((done) => { server.close(() => done()); });
      rmSync(dir, { recursive: true, force: true });
    },
  };
  return line;
}

// For a browser without Chromium's host rules (Firefox): a proxy that sends
// jsDelivr to the slow line and refuses every other outside host. Playwright's
// Firefox asks its proxy for localhost too, so the line's own address passes.
// `cdn: false` refuses jsDelivr as well.
export async function startLineTunnel(linePort: number, { cdn = true } = {}): Promise<{ port: number; stop(): Promise<void> }> {
  const open = new Set([`localhost:${linePort}`, ...(cdn ? [`${CDN_HOST}:443`] : [])]);
  const server = http.createServer((_request, response) => { response.writeHead(403).end(); });
  const sockets = new Set<Duplex>();
  server.on("connect", (request, socket) => {
    if (!open.has(request.url ?? "")) { socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"); return; }
    const upstream = connect(linePort, "127.0.0.1", () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.pipe(socket).pipe(upstream);
    });
    for (const end of [socket, upstream]) {
      sockets.add(end);
      end.on("error", () => { socket.destroy(); upstream.destroy(); });
      end.on("close", () => sockets.delete(end));
    }
  });
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", ready); });
  return {
    port: (server.address() as AddressInfo).port,
    stop: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((done) => { server.close(() => done()); });
    },
  };
}
