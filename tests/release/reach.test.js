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

// The firewall in front of the site can turn the build machine away. On
// 2026-12-29 and 30 two good beta builds were stopped, because Cloudflare ran
// them on a machine in the UK and the UK block answered every request.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";
import { requireWayIn } from "../../scripts/release/reach.js";
import { describe } from "../../scripts/release/smoke/http.js";

// What Cloudflare really sends for a "block" rule (2026-12-30).
const BLOCKED = {
  status: 403, type: "text/html; charset=UTF-8",
  body: "<!DOCTYPE html>\n<html class=\"no-js\" lang=\"en-US\">\n<head>\n<title>Attention Required! | Cloudflare</title>\n</head></html>",
};
const TRACE = { type: "text/plain", body: "h=beta.wempos-forum.com\nip=203.0.113.7\ncolo=LHR\nloc=GB\ntls=TLSv1.3\n" };

const servers = new Set();
after(() => { for (const server of servers) { server.closeAllConnections(); server.close(); } });

async function site(answers) {
  const seen = [];
  const server = createServer((request, response) => {
    seen.push(request.url);
    const answer = answers[request.url];
    if (!answer) return void request.socket.destroy();
    response.writeHead(answer.status ?? 200, { "Content-Type": answer.type ?? "application/json" });
    response.end(answer.body ?? "{}");
  });
  servers.add(server);
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  return { seen, origin: `http://127.0.0.1:${server.address().port}` };
}

test("a machine the firewall turns away stops the release, and says where it is and what to do", async () => {
  const { origin } = await site({ "/api/version": BLOCKED, "/cdn-cgi/trace": TRACE });
  await assert.rejects(requireWayIn(origin), (error) => {
    assert.match(error.message, /firewall/);
    assert.match(error.message, /United Kingdom/);
    assert.match(error.message, /[Rr]un this build again/);
    assert.doesNotMatch(error.message, /203\.0\.113\.7/, "no address in the build log");
    return true;
  });
});

test("it still says so when nobody can tell where the machine is", async () => {
  for (const trace of [undefined, { type: "text/plain", body: "loc=\n" }, { type: "text/plain", body: "loc=<b>" }, { status: 500, body: "loc=GB" }]) {
    const { origin } = await site({ "/api/version": BLOCKED, "/cdn-cgi/trace": trace });
    await assert.rejects(requireWayIn(origin), /firewall.*an unknown place/s);
  }
});

test("any other answer is for the train to judge, a broken site and a locked one too", async () => {
  const others = [
    { body: '{"commit":"0123456"}' },
    { status: 403, body: '{"error":"site locked","code":"site_locked"}' },
    { status: 403, type: "text/html", body: "<title>no | Wempo's Forum</title>" },
    { status: 200, type: "text/html", body: BLOCKED.body },
    { status: 503, type: "text/html", body: "<title>Maintenance</title>" },
    undefined,
  ];
  for (const answer of others) {
    const { origin, seen } = await site({ "/api/version": answer });
    await requireWayIn(origin);
    assert.ok(!seen.includes("/cdn-cgi/trace"), JSON.stringify(answer));
  }
});

test("a check that meets the firewall later names it", () => {
  const reply = { label: "GET /api/version", status: 403, type: "text/html", location: "", text: BLOCKED.body };
  assert.equal(describe(reply), "GET /api/version: 403 Cloudflare's firewall");
  assert.equal(describe({ ...reply, text: "<title>no</title>" }), "GET /api/version: 403");
});
