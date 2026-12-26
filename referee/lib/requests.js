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

/* global Buffer, Headers, Request */
// How each viewer kind shows up in a request: which cookie, which bearer
// token or relay header, and the same-origin + CSRF headers writes need.
import { CAST, ORIGIN, ADMIN_ORIGIN, AGENT_TOKEN, API_KEY, RELAY_TOKEN, csrfToken, sessionToken } from "./world.js";

const CLIENT_IP = "203.0.113.7";
const BEARER = { "agent-key": AGENT_TOKEN, "api-key": API_KEY };

export function viewerHeaders(viewer, method, origin) {
  const headers = {};
  if (viewer === "relay") headers["X-Relay-Token"] = RELAY_TOKEN;
  else if (BEARER[viewer]) headers.Authorization = "Bearer " + BEARER[viewer];
  else if (viewer === "guest-session" || CAST.some((member) => member.viewer === viewer)) {
    headers.Cookie = "__Host-wempo_session=" + sessionToken(viewer);
    if (method !== "GET" && method !== "HEAD") {
      headers.Origin = origin;
      headers["X-CSRF-Token"] = csrfToken(viewer);
    }
  }
  return headers;
}

// A multipart body with a fixed boundary, so both builds get the same bytes.
const BOUNDARY = "----referee-boundary";
function uploadRequest(url, { method, upload }, headers) {
  const parts = Object.entries(upload.fields ?? {}).map(([name, value]) => Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${upload.field}"; filename="${upload.filename}"\r\nContent-Type: ${upload.type}\r\n\r\n`));
  parts.push(Buffer.from(upload.base64, "base64"), Buffer.from(`\r\n--${BOUNDARY}--\r\n`));
  const body = Buffer.concat(parts);
  headers.set("Content-Type", `multipart/form-data; boundary=${BOUNDARY}`);
  headers.set("Content-Length", String(body.length));
  return withPlace(new Request(url, { method, headers, body, redirect: "manual" }));
}

// Where Cloudflare says the visitor is. The forum only believes request.cf,
// so the two headers here are how a check asks to be from somewhere else.
function withPlace(request) {
  const cf = { country: request.headers.get("CF-IPCountry") ?? "US", regionCode: request.headers.get("CF-Region-Code") ?? "FL" };
  Object.defineProperty(request, "cf", { value: Object.freeze(cf), enumerable: true });
  return request;
}

export function buildRequest(testCase) {
  const origin = testCase.host === "admin" ? ADMIN_ORIGIN : ORIGIN;
  const headers = new Headers({ "CF-Connecting-IP": CLIENT_IP, "User-Agent": "wempo-referee/1", ...(testCase.headers ?? {}) });
  for (const [name, value] of Object.entries(viewerHeaders(testCase.viewer, testCase.method, origin))) headers.set(name, value);
  if (testCase.cookies?.length) headers.set("Cookie", [headers.get("Cookie"), ...testCase.cookies].filter(Boolean).join("; "));
  let body = null;
  if (testCase.body !== undefined && testCase.body !== null && testCase.method !== "GET" && testCase.method !== "HEAD") {
    body = typeof testCase.body === "string" ? testCase.body : JSON.stringify(testCase.body);
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  }
  if (testCase.upload) return uploadRequest(origin + testCase.path, testCase, headers);
  return withPlace(new Request(origin + testCase.path, { method: testCase.method, headers, body, redirect: "manual" }));
}
