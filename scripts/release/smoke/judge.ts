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

// What a good answer looks like, whatever the page: the generic checks every
// smoke check goes through first. Each throws a SmokeFailure whose text holds
// a label, a status or a field name, and never anything the site sent.
import { describe, isChallenge, isMaintenance, jsonValue, OtherBuild, record, SmokeFailure, type Reply } from "./http.ts";

export type Json = Readonly<Record<string, unknown>>;

const MIN_COMMIT_PREFIX = 7;
const FULL_COMMIT = 40;
const CLEAN_COMMIT = /^[0-9a-f]{7,40}$/i;
const APP_ROOT = /<main\b[^>]*\bid="main-content"/i;
const APP_BUILD = /<meta\s+name="app-build"\s+content="([^"]*)"/gi;
const SOURCE_LINK = /<meta\s+name="source-url"\s+content="([^"]*)"/i;
const SOURCE_COMMIT = /^https:\/\/github\.com\/[^/]+\/[^/]+\/tree\/([^/?#]*)/i;

export function fail(reply: Reply, reason: string): never {
  throw new SmokeFailure(`${reply.label}: ${reason}`);
}

// The same commit: equal, or one a short form of the other. An empty or very
// short stamp never matches, and neither does one with something added
// ("<commit>-dirty").
export function sameCommit(a: string, b: string): boolean {
  const [short, long] = [a.trim().toLowerCase(), b.trim().toLowerCase()].sort((x, y) => x.length - y.length) as [string, string];
  if (short.length < MIN_COMMIT_PREFIX || !long.startsWith(short)) return false;
  return long.length === short.length || (long.length <= FULL_COMMIT && /^[0-9a-f]+$/.test(long.slice(short.length)));
}

// Fails unless `stamp` is this build's. A clean stamp of another commit is another
// build answering; an empty or odd one is this build being wrong.
export function expectBuild(reply: Reply, stamp: string, commit: string, reason: string): void {
  if (sameCommit(stamp, commit)) return;
  if (CLEAN_COMMIT.test(stamp.trim())) throw new OtherBuild(`${reply.label}: ${reason}`);
  fail(reply, reason);
}

function expectAnswer(reply: Reply, status: number, types: readonly string[]): void {
  if (reply.status !== status || isMaintenance(reply) || isChallenge(reply)) {
    throw new SmokeFailure(`${describe(reply)} (wanted ${status})`);
  }
  if (!types.includes(reply.type)) fail(reply, `the wrong content type (wanted ${types[0]})`);
  if (!reply.text.trim()) fail(reply, "an empty body");
}

export function expectText(reply: Reply, types: readonly string[]): string {
  expectAnswer(reply, 200, types);
  return reply.text;
}

// A JSON object with this status. A 200 that carries an `error` is an error.
export function expectJson(reply: Reply, status = 200): Json {
  expectAnswer(reply, status, ["application/json"]);
  const value = record(jsonValue(reply.text));
  if (!value) fail(reply, "not a JSON object");
  const hasError = typeof value.error === "string" && value.error !== "";
  if (status < 400 && "error" in value) fail(reply, `an error in a ${status} answer`);
  if (status >= 400 && !hasError) fail(reply, "a refusal without an error message");
  return value;
}

export function expectList(reply: Reply, value: Json, key: string): readonly unknown[] {
  const list = value[key];
  if (!Array.isArray(list)) fail(reply, `no "${key}" list`);
  return list;
}

// What a page has to say about its build. `build` is the whole stamp as
// /api/version gave it: a browser compares the two texts, and any difference
// shows every visitor the "new version" banner.
export interface Stamp { readonly commit: string; readonly build?: string | undefined }

function expectStamp(reply: Reply, html: string, { commit, build }: Stamp): void {
  const stamps = [...html.matchAll(APP_BUILD)].map(([, stamp = ""]) => stamp);
  const [stamp = ""] = stamps;
  expectBuild(reply, stamp.slice(stamp.lastIndexOf("@") + 1), commit, "the page is not stamped with this build");
  if (stamps.length > 1) fail(reply, "the page has more than one build stamp");
  if (build !== undefined && stamp !== build) fail(reply, "the page's build stamp doesn't match /api/version");
}

// The AGPL's "get the source" link: this commit's code, unless the owner set
// an address of their own.
export function expectSourceLink(reply: Reply, html: string, commit: string): void {
  const link = SOURCE_LINK.exec(html)?.[1] ?? "";
  if (!link) fail(reply, "the page has no source link");
  const linked = SOURCE_COMMIT.exec(link)?.[1];
  if (linked !== undefined && !sameCommit(linked, commit)) fail(reply, "the source link leads to other code");
}

// A forum page: the whole document, with the app's root, its entry script and
// this build's stamp in the head.
export function expectPage(reply: Reply, wanted: Stamp): string {
  const html = expectText(reply, ["text/html"]);
  if (!/<\/html>\s*$/i.test(html)) fail(reply, "the page is cut short");
  if (!APP_ROOT.test(html)) fail(reply, "the page has no app root");
  if (!/<title>[^<]*\S[^<]*<\/title>/i.test(html)) fail(reply, "the page has no title");
  if (!/<script\b[^>]*\btype="module"[^>]*\bsrc="/i.test(html)) fail(reply, "the page loads no app script");
  expectStamp(reply, html, wanted);
  return html;
}

export interface Post {
  readonly id: number;
  readonly author: string;
  readonly board: string;
  readonly replyCount: number;
  // Everything the forum sent about it, to tell kinds of threads apart.
  readonly raw: Json;
}

// One post as every list and thread sends it.
export function readPost(reply: Reply, value: unknown): Post {
  const post = record(value);
  const username = record(post?.author)?.username;
  if (!post || typeof post.id !== "number" || !Number.isSafeInteger(post.id) || post.id < 1) fail(reply, "a post without an id");
  if (typeof post.body !== "string" || typeof username !== "string" || !username || typeof post.board !== "string" || !post.board ||
      Number.isNaN(Date.parse(String(post.createdAt)))) {
    fail(reply, "a post without its text, author, board or date");
  }
  return { id: post.id, author: username, board: post.board, replyCount: typeof post.replyCount === "number" ? post.replyCount : 0, raw: post };
}
