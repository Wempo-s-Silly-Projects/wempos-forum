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
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

interface Answer { status: number; headers: http.OutgoingHttpHeaders; body: Buffer }

const cdnFiles = new Map<string, string>((VENDOR_PINS as readonly (readonly string[])[])
  .map(([file, spec]) => ["/npm/" + spec, join(ROOT, "public", "js", "vendor", file as string)]));

function fromCdn(path: string): Answer {
  const file = cdnFiles.get(path);
  if (!file) return { status: 404, headers: {}, body: Buffer.from("not pinned") };
  return {
    status: 200, body: readFileSync(file),
    headers: { "content-type": path.endsWith(".css") ? "text/css" : "text/javascript", "access-control-allow-origin": "*", "cache-control": "public, max-age=31536000, immutable" },
  };
}

function fromForum(target: URL, request: http2.Http2ServerRequest): Promise<Answer> {
  const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !name.startsWith(":") && !HOP_HEADERS.has(name)));
  return new Promise((resolve, reject) => {
    const upstream = http.request({
      host: target.hostname, port: target.port, method: request.method, path: request.url,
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
    const [reply] = await Promise.all([
      host === CDN_HOST ? Promise.resolve(fromCdn(request.url)) : fromForum(target, request),
      sleep(profile.delayMs),
    ]);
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
  const sessions = new Set<http2.ServerHttp2Session>();
  server.on("session", (session) => {
    sessions.add(session);
    session.on("close", () => sessions.delete(session));
  });
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", ready); });
  const { port } = server.address() as AddressInfo;
  return {
    origin: `https://localhost:${port}`, port, log,
    certificateKey: createHash("sha256").update(publicKey).digest("base64"),
    stop: async () => {
      for (const session of sessions) session.destroy();
      await new Promise<void>((done) => { server.close(() => done()); });
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
