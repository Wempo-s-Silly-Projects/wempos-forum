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

// Signing in on the website, in the browser: this program never sees the
// password. The website sends the browser back here with a code that works
// once, and only together with the secret that never left this program.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { Oops } from "./oops.js";

// Every program on 127.0.0.1 gets the cookies of all of them, so there can be a lot.
const MOST_HEADER_BYTES = 65_536;
const WAIT_MS = 5 * 60_000;
const SYSTEMS = { darwin: "Mac", win32: "Windows", linux: "Linux" };
const DONE = "that's it! you can close this tab and go back to your terminal.\n";
const DENIED = "okay, nobody got signed in. you can close this tab.\n";

/** Is there a browser on this computer that can come back to this program? */
export const hasBrowserHere = (env = process.env, system = process.platform) =>
  !env.SSH_CONNECTION && (["darwin", "win32"].includes(system) || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY));

/** New for every try: { verifier, challenge, state }. */
export function newTry() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url"), state: randomBytes(24).toString("base64url") };
}

/** The page to open. The website shows `device`, so it's only the kind of computer, not its name. */
export function signInPage(site, { challenge, state }, { port, desk } = {}) {
  const query = new URLSearchParams({ app: "cli", challenge, state, ...(port && { port }), device: `${SYSTEMS[process.platform] ?? "computer"} terminal`, ...(desk && { desk: 1 }) });
  return `${site}/app-signin?${query}`;
}

/** What the browser came back with: "yes" with a code, "no", or nothing of ours. */
export function readAnswer(address, state) {
  const { pathname, searchParams } = new URL(address, "http://127.0.0.1");
  if (pathname !== "/" || searchParams.get("state") !== state) return null;
  if (searchParams.get("error")) return { isDenied: true };
  const code = searchParams.get("code");
  return code && code.length <= 200 ? { code } : null;
}

/** Waits on 127.0.0.1 for the browser: `show(port)` opens the page. Gives the code. */
export async function codeFromBrowser(state, show, waitMs = WAIT_MS) {
  const server = createServer({ maxHeaderSize: MOST_HEADER_BYTES });
  try {
    await new Promise((resolve, reject) => { server.once("error", reject).listen(0, "127.0.0.1", resolve); });
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Oops("nobody came back from the browser in 5 minutes. try again: signin")), waitMs);
      server.on("request", (request, reply) => {
        const answer = request.method === "GET" && URL.canParse(request.url, "http://127.0.0.1") ? readAnswer(request.url, state) : null;
        const text = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Connection: "close" };
        if (!answer) return void reply.writeHead(404, text).end("nothing here.\n");
        // It counts, even when the browser didn't wait for the page.
        reply.once("close", () => {
          clearTimeout(timer);
          if (answer.isDenied) reject(new Oops("okay, you said no on the website, so nobody got signed in."));
          else resolve(answer.code);
        });
        reply.writeHead(200, text).end(answer.isDenied ? DENIED : DONE);
      });
      show(server.address().port);
    });
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
