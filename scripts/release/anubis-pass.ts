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

// Gets past Anubis the way a visitor does. Nothing may skip Anubis, so there
// is no token or header for this: it opens the challenge page, does what the
// page asks, hands the answer in and keeps the cookie (which lives in the
// client's jar and is tied to its User-Agent).
//
// Written against upstream v1.29.0 (the version scripts/build-anubis.ts pins):
//   web/index.templ                      the challenge as JSON in the page
//   web/js/main.ts                       what the browser sends back
//   lib/challenge/proofofwork, metarefresh  the two kinds the policy
//                                        (anubis/botPolicies.yaml) hands out
import { hash } from "node:crypto";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";
import { describe, isChallenge, jsonValue, record, SmokeFailure, type Client, type Reply } from "./smoke/http.ts";

const TOTAL_MS = 60_000;
const CHALLENGE_PATH = "/.within.website/?redir=%2F";
const PASS_PATH = "/.within.website/x/cmd/anubis/api/pass-challenge";
const CHALLENGE_LABEL = "GET Anubis challenge page";
const CHALLENGE_JSON = /<script\b[^>]*\bid="anubis_challenge"[^>]*>([^<]*)<\/script>/;
// Anubis turns away 1 in 64 challenge pages when it sees no gzip in
// Accept-Encoding (lib/http.go), and the Worker takes that header off, so one
// 403 can be bad luck. Three in a row is a real no.
const PAGE_ATTEMPTS = 3;
const HASHES_PER_TURN = 20_000;
const MAX_DIFFICULTY = 7;

export interface Challenge {
  readonly id: string;
  readonly randomData: string;
  readonly algorithm: string;
  readonly difficulty: number;
}

export interface AnubisPass {
  // false: this client was let in without a challenge.
  readonly challenged: boolean;
  readonly detail: string;
}

export function readChallenge(html: string): Challenge {
  const data = record(jsonValue(CHALLENGE_JSON.exec(html)?.[1] ?? ""));
  const challenge = record(data?.challenge);
  const rules = record(data?.rules);
  const { id, randomData, extensions } = challenge ?? {};
  const { algorithm, difficulty } = rules ?? {};
  if (typeof id !== "string" || !id || typeof randomData !== "string" || !randomData ||
      typeof algorithm !== "string" || typeof difficulty !== "number" || !Number.isInteger(difficulty) || difficulty < 0) {
    throw new SmokeFailure("the Anubis challenge page has no challenge in it");
  }
  if (Array.isArray(extensions) && extensions.length) throw new SmokeFailure("the Anubis challenge uses an extension this client can't do");
  return { id, randomData, algorithm, difficulty };
}

// Finds a nonce whose SHA-256(randomData + nonce), in hex, starts with
// `difficulty` zeros. Gives other work a turn now and then.
export async function proofOfWork(randomData: string, difficulty: number, until: number): Promise<{ nonce: number; response: string }> {
  if (difficulty > MAX_DIFFICULTY) throw new SmokeFailure(`the Anubis challenge is too hard (difficulty ${difficulty})`);
  const zeros = "0".repeat(difficulty);
  for (let nonce = 0; ; nonce += 1) {
    const response = hash("sha256", randomData + nonce, "hex");
    if (response.startsWith(zeros)) return { nonce, response };
    if (nonce % HASHES_PER_TURN !== 0) continue;
    if (Date.now() >= until) throw new SmokeFailure(`the Anubis proof of work ran out of time (difficulty ${difficulty})`);
    await setImmediate();
  }
}

async function answer(challenge: Challenge, until: number): Promise<Readonly<Record<string, string>>> {
  const { id, randomData, algorithm, difficulty } = challenge;
  if (algorithm === "fast" || algorithm === "slow") {
    const started = Date.now();
    const { nonce, response } = await proofOfWork(randomData, difficulty, until);
    return { id, response, nonce: String(nonce), redir: "/", elapsedTime: String(Date.now() - started) };
  }
  if (algorithm === "metarefresh") {
    // The page tells the browser to wait this long; sooner is refused.
    const waitMs = (difficulty + 1) * 1000;
    if (Date.now() + waitMs >= until) throw new SmokeFailure("the Anubis wait is longer than the time left");
    await sleep(waitMs);
    return { id, challenge: randomData, redir: "/" };
  }
  throw new SmokeFailure("the Anubis challenge is of a kind this client can't do");
}

async function challengePage(client: Client): Promise<Reply> {
  for (let attempt = 1; ; attempt += 1) {
    const page = await client.ask(CHALLENGE_PATH, { headers: { Accept: "text/html" }, label: CHALLENGE_LABEL });
    if (page.status === 200) return page;
    if (page.status !== 403 || attempt === PAGE_ATTEMPTS) throw new SmokeFailure(describe(page));
  }
}

// passAnubis(client, first) -> `first` is any reply from the site. When it is
// a challenge, solves it, so the client's next requests get through. Throws a
// SmokeFailure with a printable reason when it can't, within `totalMs`.
export async function passAnubis(client: Client, first: Reply, totalMs = TOTAL_MS): Promise<AnubisPass> {
  if (!isChallenge(first)) return { challenged: false, detail: "no challenge for this client" };
  const started = Date.now();
  const until = started + Math.min(totalMs, client.msLeft());
  const challenge = readChallenge((await challengePage(client)).text);
  const query = new URLSearchParams(await answer(challenge, until));
  if (Date.now() >= until) throw new SmokeFailure("getting past Anubis took too long");
  const passed = await client.ask(`${PASS_PATH}?${query}`, { headers: { Accept: "text/html" }, label: "GET Anubis pass" });
  if (passed.status !== 302) throw new SmokeFailure(`Anubis refused the answer: ${describe(passed)}`);
  return { challenged: true, detail: `solved ${challenge.algorithm === "metarefresh" ? "the wait" : "a proof of work"}, difficulty ${challenge.difficulty}` };
}
