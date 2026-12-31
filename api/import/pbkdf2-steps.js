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

// PBKDF2-HMAC-SHA256 in pieces. Cloudflare refuses more than 100,000 rounds in
// one Web Crypto call (https://github.com/cloudflare/workerd/issues/1346, read
// 2026-12-31) and Discourse stores 600,000. Web Crypto can't carry on from a
// round either, so the SHA-256 loop is here, where it can stop and be saved.
import { createHash, createHmac } from "node:crypto";

const ROUNDS = 64;

// SHA-256's constants: the fraction bits of the square and cube roots of the
// first primes (FIPS 180-4). The tests check the result against node:crypto.
const PRIMES = [];
for (let n = 2; PRIMES.length < ROUNDS; n += 1) if (PRIMES.every((prime) => n % prime !== 0)) PRIMES.push(n);
const fractionBits = (x) => ((x - Math.floor(x)) * 2 ** 32) | 0;
const K = Int32Array.from(PRIMES, (prime) => fractionBits(Math.cbrt(prime)));
const START = Int32Array.from(PRIMES.slice(0, 8), (prime) => fractionBits(Math.sqrt(prime)));

const W = new Int32Array(ROUNDS); // scratch, written before it's read, every time

/** SHA-256 of the 64 bytes in W[0..15], carrying on from `from`, into `out`. */
function compress(from, out) {
  for (let i = 16; i < 64; i += 1) {
    const x = W[i - 15];
    const y = W[i - 2];
    W[i] = (W[i - 16] + W[i - 7]
      + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3))
      + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
  }
  let a = from[0];
  let b = from[1];
  let c = from[2];
  let d = from[3];
  let e = from[4];
  let f = from[5];
  let g = from[6];
  let h = from[7];
  for (let i = 0; i < 64; i += 1) {
    const t1 = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7)))
      + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
    const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10)))
      + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  out[0] = (from[0] + a) | 0;
  out[1] = (from[1] + b) | 0;
  out[2] = (from[2] + c) | 0;
  out[3] = (from[3] + d) | 0;
  out[4] = (from[4] + e) | 0;
  out[5] = (from[5] + f) | 0;
  out[6] = (from[6] + g) | 0;
  out[7] = (from[7] + h) | 0;
}

/** SHA-256's state after one block of the HMAC key mixed with `pad`. */
function padState(key, pad) {
  for (let i = 0; i < 16; i += 1) {
    W[i] = ((key[i * 4] ^ pad) << 24) | ((key[i * 4 + 1] ^ pad) << 16) | ((key[i * 4 + 2] ^ pad) << 8) | (key[i * 4 + 3] ^ pad);
  }
  const state = new Int32Array(8);
  compress(START, state);
  return state;
}

function loadDigest(words) {
  for (let i = 0; i < 8; i += 1) W[i] = words[i];
  W[8] = 0x80000000; // the padding of a 96-byte message: one block of key, 32 bytes
  for (let i = 9; i < 15; i += 1) W[i] = 0;
  W[15] = 96 * 8;
}

/** Round 1: U and the running XOR are the same 32 bytes. Returns both, 64 bytes. */
export function startPbkdf2(password, salt) {
  const first = createHmac("sha256", password).update(salt).update(new Uint8Array([0, 0, 0, 1])).digest();
  return new Uint8Array([...first, ...first]);
}

/** Runs `rounds` more rounds on the 64 saved bytes and returns the new ones. */
export function runPbkdf2(saved, password, rounds) {
  const key = new Uint8Array(64);
  key.set(password.length > 64 ? createHash("sha256").update(password).digest() : password);
  const inner = padState(key, 0x36);
  const outer = padState(key, 0x5c);
  const view = new DataView(saved.buffer, saved.byteOffset, 64);
  const u = Int32Array.from({ length: 8 }, (_, i) => view.getInt32(i * 4));
  const sum = Int32Array.from({ length: 8 }, (_, i) => view.getInt32(32 + i * 4));
  for (let round = 0; round < rounds; round += 1) {
    loadDigest(u);
    compress(inner, u);
    loadDigest(u);
    compress(outer, u);
    for (let i = 0; i < 8; i += 1) sum[i] ^= u[i];
  }
  const out = new Uint8Array(64);
  const words = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    words.setInt32(i * 4, u[i]);
    words.setInt32(32 + i * 4, sum[i]);
  }
  return out;
}
