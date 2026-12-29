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

/* global Response, URL */
// A pretend Anubis (the "are you a robot" check). It writes down what the
// forum tells it about a visitor and gives the verdict the check asks for in
// X-Referee-Visitor; a visitor without one still has to solve the puzzle.
const VERDICTS = { passed: 200, denied: 403, confused: 500 };
const TOLD = ["x-real-ip", "x-forwarded-for", "x-forwarded-proto", "x-forwarded-host", "x-forwarded-uri", "x-original-uri", "content-type"];

export function pretendAnubis(outbound) {
  const runtime = {
    async fetch(request) {
      const verdict = request.headers.get("X-Referee-Visitor");
      const told = TOLD.map((name) => `${name}=${request.headers.get(name) ?? ""}`).join(" ");
      outbound.push({ method: `ANUBIS ${request.method}`, url: `${request.url} ${told}` });
      if (verdict === "unreachable") throw new TypeError("no answer");
      if (new URL(request.url).pathname.endsWith("/api/check")) return new Response(`verdict: ${verdict}`, { status: VERDICTS[verdict] ?? 401 });
      return new Response("<title>one moment</title>", { headers: { "Content-Type": "text/html", "Set-Cookie": "anubis-test=1; Path=/" } });
    },
  };
  return { getByName: () => runtime };
}
