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

// The files the home page loads: every stylesheet and script it names, a
// sample of the modules behind them, and the text file the app paints from.
// A missing file comes back as the home page with a 200, so the type matters
// as much as the status. Scripts also have to parse: one syntax error in the
// app's modules is a blank page for everyone.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { SmokeFailure, type Client } from "./http.ts";
import { expectJson, expectText, fail } from "./judge.ts";
import type { Check, Context } from "./context.ts";

const JS_TYPES = ["text/javascript", "application/javascript"];
const MODULE_SAMPLE = 4;
const PARSE_TIMEOUT_MS = 10_000;

interface Script { readonly path: string; readonly module: boolean }

const attribute = (tag: string, name: string): string => new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag)?.[1] ?? "";
const onSite = (path: string): boolean => path.startsWith("/") && !path.startsWith("//");

// As a browser reads it: a comment that never ends hides the rest of the page.
export function withoutComments(html: string): string {
  const [start = "", ...rest] = html.split("<!--");
  return start + rest.map((part) => part.split("-->").slice(1).join("-->")).join("");
}

export function pageAssets(html: string): { styles: string[]; scripts: Script[]; modules: Script[] } {
  const page = withoutComments(html);
  const links = [...page.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => ({ rel: attribute(tag, "rel"), path: attribute(tag, "href") }));
  const linked = (rel: string) => links.filter((link) => link.rel === rel && onSite(link.path)).map((link) => link.path);
  const scripts = [...page.matchAll(/<script\b[^>]*>/gi)]
    .filter(([tag]) => !/\snomodule\b/i.test(tag))
    .map(([tag]) => ({ path: attribute(tag, "src"), module: attribute(tag, "type") === "module" }))
    .filter((script) => onSite(script.path));
  return { styles: linked("stylesheet"), scripts, modules: linked("modulepreload").map((path) => ({ path, module: true })) };
}

// The first (the most important route) and a few spread over the rest. The
// offset comes from the commit, so each release looks at other files, and
// every run for one release at the same ones.
export function sampleModules(modules: readonly Script[], commit: string, size = MODULE_SAMPLE): readonly Script[] {
  const [first, ...rest] = modules;
  if (!first || rest.length < size) return modules;
  const step = Math.floor(rest.length / (size - 1));
  const offset = (Number.parseInt(commit.slice(0, 6), 16) || 0) % step;
  const picked = Array.from({ length: size - 1 }, (_, index) => rest[index * step + offset]);
  return [first, ...picked.filter((script) => script !== undefined)];
}

// Whether a text parses never changes, and a smoke test looks at the same
// scripts more than once. Only answers are kept, not runs that broke off.
const answers = new Map<string, Promise<boolean>>();

export function parses(code: string, module: boolean): Promise<boolean> {
  const key = `${module ? "module" : "script"} ${createHash("sha256").update(code).digest("hex")}`;
  const before = answers.get(key);
  if (before) return before;
  const answer = askNode(code, module);
  answers.set(key, answer);
  answer.catch(() => { answers.delete(key); });
  return answer;
}

// Asks Node to parse the file without running it.
function askNode(code: string, module: boolean): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`--input-type=${module ? "module" : "commonjs"}`, "--check", "-"], {
      env: {} as NodeJS.ProcessEnv, stdio: ["pipe", "ignore", "ignore"], timeout: PARSE_TIMEOUT_MS, killSignal: "SIGKILL",
    });
    child.once("error", reject);
    child.once("exit", (status) => (status === null ? reject(new SmokeFailure("a script took too long to parse")) : resolve(status === 0)));
    // The child may stop reading at the first error.
    child.stdin.on("error", () => {});
    child.stdin.end(code);
  });
}

async function loadScript(client: Client, { path, module }: Script): Promise<void> {
  const reply = await client.ask(path);
  if (!await parses(expectText(reply, JS_TYPES), module)) fail(reply, "a syntax error");
}

async function loadStyle(client: Client, path: string): Promise<void> {
  const reply = await client.ask(path);
  if (expectText(reply, ["text/css"]).trimStart().startsWith("<")) fail(reply, "a web page, not a stylesheet");
}

// Every failure, not only the first: "all of them" and "one of them" are
// different problems.
async function all(jobs: readonly Promise<void>[]): Promise<void> {
  const reasons = (await Promise.allSettled(jobs)).flatMap((result) => {
    if (result.status === "fulfilled") return [];
    return [result.reason instanceof SmokeFailure ? result.reason.message : "could not be checked"];
  });
  if (reasons.length) throw new SmokeFailure(reasons.join("; "));
}

function homeAssets(context: Context) {
  if (context.homeHtml === undefined) throw new SmokeFailure("not checked: the home page didn't load");
  return pageAssets(context.homeHtml);
}

async function styles(context: Context): Promise<string> {
  const paths = homeAssets(context).styles;
  if (!paths.length) throw new SmokeFailure("the home page names no stylesheet");
  await all(paths.map((path) => loadStyle(context.client, path)));
  return `${paths.length} stylesheets load`;
}

async function scripts(context: Context): Promise<string> {
  const assets = homeAssets(context);
  if (!assets.scripts.some((script) => script.module)) throw new SmokeFailure("the home page names no app script");
  const modules = sampleModules(assets.modules, context.target.commit);
  await all([...assets.scripts, ...modules].map((script) => loadScript(context.client, script)));
  return `${assets.scripts.length} scripts and ${modules.length} of ${assets.modules.length} modules load and parse`;
}

async function texts({ client }: Context): Promise<string> {
  const reply = await client.ask("/locales/en.json");
  if (!Object.keys(expectJson(reply)).length) fail(reply, "no texts in it");
  return "the app's texts load";
}

export const ASSET_CHECKS: readonly Check[] = [
  { name: "stylesheets", run: styles },
  { name: "scripts", run: scripts },
  { name: "texts", run: texts },
];
