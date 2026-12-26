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

// Accounts is one page: the sign-in form its script builds. These load the
// page, everything it names, and every module behind its script.
import type { Check, Context } from "../smoke/context.ts";
import { describe, SmokeFailure, type Client, type Reply } from "../smoke/http.ts";
import { pageAssets, parses, withoutComments } from "../smoke/checks-assets.ts";
import { expectText, fail } from "../smoke/judge.ts";
import { linkModules } from "./link.ts";

const HTML = { Accept: "text/html" };
const JS_TYPES = ["text/javascript", "application/javascript"];
// The page has three modules today. Far more is a loop, not a page.
const MAX_MODULES = 60;
// How the forum sends people here to sign in.
const FROM_THE_FORUM = "/?return=https%3A%2F%2Fwempos-forum.com";

function expectSignInPage(reply: Reply): string {
  const html = expectText(reply, ["text/html"]);
  if (!/<\/html>\s*$/i.test(html)) fail(reply, "the page is cut short");
  if (!/<title>[^<]*\S[^<]*<\/title>/i.test(html)) fail(reply, "the page has no title");
  if (!/<div\b[^>]*\bid="app"/i.test(html)) fail(reply, "the page has no place for the sign-in form");
  if (!pageAssets(html).scripts.some(({ module }) => module)) fail(reply, "the page loads no app script");
  return html;
}

async function page(context: Context): Promise<string> {
  context.homeHtml = expectSignInPage(await context.client.ask("/", { headers: HTML }));
  return "the page has its form's place and its script";
}

async function pageFromForum({ client }: Context): Promise<string> {
  expectSignInPage(await client.ask(FROM_THE_FORUM, { headers: HTML, label: "GET /?return=<forum>" }));
  return "the page loads the way the forum opens it";
}

function homeHtml({ homeHtml: html }: Context): string {
  if (html === undefined) throw new SmokeFailure("not checked: the page didn't load");
  return html;
}

export function pageImages(html: string): readonly string[] {
  const tags = withoutComments(html).match(/<img\b[^>]*>|<link\b[^>]*\brel="(?:[^"]*\s)?icon"[^>]*>/gi) ?? [];
  const paths = tags.map((tag) => /\s(?:src|href)="([^"]*)"/i.exec(tag)?.[1] ?? "");
  return [...new Set(paths)].filter((path) => path.startsWith("/") && !path.startsWith("//"));
}

async function loadStyle(client: Client, path: string): Promise<void> {
  const reply = await client.ask(path);
  if (expectText(reply, ["text/css"]).trimStart().startsWith("<")) fail(reply, "a web page, not a stylesheet");
}

async function loadImage(client: Client, path: string): Promise<void> {
  const reply = await client.ask(path);
  if (reply.status !== 200) throw new SmokeFailure(`${describe(reply)} (wanted 200)`);
  if (!reply.type.startsWith("image/")) fail(reply, "not an image");
  if (!reply.text) fail(reply, "an empty body");
}

async function styles(context: Context): Promise<string> {
  const html = homeHtml(context);
  const sheets = pageAssets(html).styles;
  const images = pageImages(html);
  if (!sheets.length) throw new SmokeFailure("the page names no stylesheet");
  for (const path of sheets) await loadStyle(context.client, path);
  for (const path of images) await loadImage(context.client, path);
  return `${sheets.length} stylesheets and ${images.length} images load`;
}

async function loadModules(client: Client, wanted: readonly string[]): Promise<Record<string, string>> {
  const codes: Record<string, string> = {};
  for (const address of wanted) {
    const url = new URL(address);
    // The page's own Content-Security-Policy would block it too.
    if (url.origin !== client.origin) throw new SmokeFailure("a module imports a file from another site");
    codes[address] = expectText(await client.ask(url.pathname + url.search), JS_TYPES);
  }
  return codes;
}

// Follows the imports from the page's own scripts until nothing is missing.
async function linkAll(client: Client, entries: readonly string[]): Promise<number> {
  let codes: Record<string, string> = {};
  let wanted = entries.map((path) => new URL(path, client.origin).href);
  while (wanted.length) {
    if (Object.keys(codes).length + wanted.length > MAX_MODULES) throw new SmokeFailure(`the page loads more than ${MAX_MODULES} modules`);
    codes = { ...codes, ...await loadModules(client, wanted) };
    const answer = await linkModules(codes);
    if (answer.unparsable) throw new SmokeFailure(`GET ${new URL(answer.unparsable).pathname}: a syntax error`);
    if (!answer.missing.length && !answer.linked) throw new SmokeFailure("a module imports a name another one doesn't export");
    wanted = [...answer.missing];
  }
  return Object.keys(codes).length;
}

async function scripts(context: Context): Promise<string> {
  const { client } = context;
  const assets = pageAssets(homeHtml(context));
  const classic = assets.scripts.filter(({ module }) => !module);
  for (const { path } of classic) {
    const reply = await client.ask(path);
    if (!await parses(expectText(reply, JS_TYPES), false)) fail(reply, "a syntax error");
  }
  const entries = [...assets.scripts, ...assets.modules].filter(({ module }) => module).map(({ path }) => path);
  const count = await linkAll(client, [...new Set(entries)]);
  return `${count + classic.length} scripts load, parse and fit together`;
}

async function robots({ client }: Context): Promise<string> {
  const reply = await client.ask("/robots.txt");
  if (!/^User-agent:/im.test(expectText(reply, ["text/plain"]))) fail(reply, "no rules in it");
  return "has rules";
}

export const PAGE_CHECK: Check = { name: "sign-in page", light: true, run: page };

export const PAGE_CHECKS: readonly Check[] = [
  { name: "sign-in page from the forum", run: pageFromForum },
  { name: "stylesheets and images", run: styles },
  { name: "scripts", run: scripts },
  { name: "robots.txt", run: robots },
];
