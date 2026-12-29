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

// Between Node's HTTP server and the forum: an incoming request becomes the
// Request Cloudflare would hand over, and the Response goes back out.
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { capBody } from "./guard.js";

// What a visitor could use to pretend to be somewhere or someone else. The
// forum only sees our own versions of these.
const UNTRUSTED_HEADER = /^(?:cf-|x-forwarded-|x-real-ip$|true-client-ip$|forwarded$|:)/i;
const LOOPBACK = Object.freeze(["127.0.0.1", "::1"]);

const familyOf = (address) => (isIP(address) === 6 ? "ipv6" : "ipv4");
const plainAddress = (address) => (address ?? "").replace(/^::ffff:(?=\d+\.)/i, "");

/**
 * Turns TRUST_PROXY (see config.js) into a check: is this the address of the
 * proxy in front of us, whose X-Forwarded-* headers are true?
 */
export function proxyCheck(trust) {
  if (trust === "all") return () => true;
  if (trust === "none") return () => false;
  if (trust === "loopback") return (address) => LOOPBACK.includes(address);
  const proxies = new BlockList();
  for (const [address, prefix] of trust.map((entry) => entry.split("/"))) {
    if (prefix === undefined) proxies.addAddress(address, familyOf(address));
    else proxies.addSubnet(address, Number(prefix), familyOf(address));
  }
  return (address) => isIP(address) !== 0 && proxies.check(address, familyOf(address));
}

/** The visitor's real address. */
export function clientAddress(incoming, isProxy) {
  const peer = plainAddress(incoming.socket.remoteAddress);
  if (isProxy(peer)) {
    // A proxy adds the address it saw at the end; the rest is hearsay.
    const last = (incoming.headers["x-forwarded-for"] ?? "").split(",").at(-1).trim();
    if (isIP(last)) return last;
  }
  return peer || "unknown";
}

function headersFor(incoming, address, scheme) {
  const kept = Object.entries(incoming.headers).filter(([name]) => !UNTRUSTED_HEADER.test(name));
  const headers = new Headers(kept.flatMap(([name, value]) => [value].flat().map((one) => [name, one])));
  headers.set("CF-Connecting-IP", address);
  headers.set("X-Forwarded-Proto", scheme);
  return headers;
}

/** Throws a TypeError when the address or the headers make no sense. */
export function toRequest(incoming, isProxy, fallbackHost = "localhost") {
  const viaProxy = isProxy(plainAddress(incoming.socket.remoteAddress));
  const scheme = viaProxy && incoming.headers["x-forwarded-proto"] === "https" ? "https" : "http";
  const origin = new URL(`${scheme}://${incoming.headers.host || fallbackHost}`).origin;
  // The path is glued on, not resolved: "//elsewhere/x" must not change hosts.
  const path = incoming.url.startsWith("/") ? incoming.url : "/";
  const { method } = incoming;
  const hasBody = method !== "GET" && method !== "HEAD";
  return new Request(origin + path, {
    method,
    headers: headersFor(incoming, clientAddress(incoming, isProxy), scheme),
    ...(hasBody ? { body: capBody(Readable.toWeb(incoming)), duplex: "half" } : {}),
  });
}

export async function send(response, outgoing, method) {
  const headers = Object.fromEntries([...response.headers].filter(([name]) => name !== "set-cookie"));
  const cookies = response.headers.getSetCookie();
  outgoing.writeHead(response.status, cookies.length ? { ...headers, "set-cookie": cookies } : headers);
  if (!response.body || method === "HEAD") {
    outgoing.end();
    await response.body?.cancel();
    return;
  }
  try {
    await pipeline(Readable.fromWeb(response.body), outgoing);
  } catch (error) {
    // The visitor left before the end. Nothing broke.
    if (error.code !== "ERR_STREAM_PREMATURE_CLOSE") throw error;
  }
}
