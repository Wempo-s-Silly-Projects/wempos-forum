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

// The public list of safety features: what the forum does today about illegal
// content, harm to children and privacy. docs/online-safety/source/ holds the
// hand-written parts: the list itself (safeguards.json), what each API module
// carries (surfaces.json) and the page templates (*.md). This script checks
// the lists against the code and fills the templates in, so a page can't
// claim something the code no longer does.
//
//   pnpm run safety:file             # check, then write docs/online-safety/*.md
//   pnpm run safety:file --check     # check only; exit 1 if anything is stale
//   pnpm run safety:prove            # break each safeguard, its test must fail
//
// `--source DIR --out DIR` builds another folder of templates on the same
// lists. That folder can add rows with its own safeguards.json, and tokens
// with a tokens.ts whose default export is an `Extend`. Its unreleased.json
// lists the ids of rows that are in the code but not in the version people use,
// so its pages never count them.
//
// Templates may use these tokens and no others:
//   {{safeguards:kind=ID}} {{safeguards:surface=ID}} {{safeguards:all}}
//   {{safeguards:live}} {{rows:S-a,S-b}} {{routes}} {{count:live}} {{count:off}}
//   {{count:unreleased}}

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { MODULES } from "../api/core/modules.ts";
import { SETTINGS } from "../api/core/site-settings.ts";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const OUT_DIR = "docs/online-safety";
export const SOURCE_DIR = `${OUT_DIR}/source`;
const REPO_URL = "https://github.com/Wempo-s-Silly-Projects/wempos-forum/blob/development";

// The kinds of harm a row can bear on. This is the one place to change them.
export const KINDS: Readonly<Record<string, string>> = Object.freeze({
  terrorism: "Terrorism",
  "csea-grooming": "Child sexual exploitation and abuse: grooming",
  "csea-images": "Child sexual exploitation and abuse: images",
  "csea-urls": "Child sexual exploitation and abuse: links",
  hate: "Hate",
  harassment: "Harassment, stalking, threats and abuse",
  "coercive-control": "Controlling or coercive behaviour",
  suicide: "Encouraging or assisting suicide",
  "extreme-porn": "Extreme pornography",
  "intimate-image": "Intimate image abuse",
  "sexual-exploitation": "Sexual exploitation of adults",
  trafficking: "Human trafficking",
  immigration: "Unlawful immigration",
  "proceeds-of-crime": "Proceeds of crime",
  fraud: "Fraud and financial services offences",
  drugs: "Drugs and psychoactive substances",
  firearms: "Firearms, knives and other weapons",
  "foreign-interference": "Foreign interference",
  "animal-cruelty": "Animal cruelty",
  cyberflashing: "Cyberflashing",
  "self-harm": "Encouraging or assisting serious self-harm",
  "other-illegal": "Other illegal content",
  "c-porn": "Children: pornography",
  "c-suicide": "Children: suicide",
  "c-self-harm": "Children: self-harm",
  "c-eating": "Children: eating disorders",
  "c-abuse-hate": "Children: abuse and hate",
  "c-bullying": "Children: bullying",
  "c-violence": "Children: violence",
  "c-violence-animals": "Children: violence to animals or fictional creatures",
  "c-stunts": "Children: dangerous stunts and challenges",
  "c-substances": "Children: harmful substances",
  "c-body-stigma": "Children: body stigma",
  "c-depression": "Children: depression",
  privacy: "Privacy and personal data",
});

export const SURFACES: Readonly<Record<string, string>> = Object.freeze({
  posts: "Posts and replies",
  dms: "Direct messages",
  images: "Images",
  profiles: "Profiles",
  chat: "Chatroom",
  signup: "Sign-up and accounts",
  staff: "Staff tools",
});

export type Status = "live" | "switch-off";
export interface Safeguard {
  readonly id: string;
  readonly claim: string;
  readonly status: Status;
  readonly switch?: string;
  readonly surfaces: readonly string[];
  readonly kinds: readonly string[];
  readonly routes: readonly string[];
  readonly code: readonly { readonly file: string; readonly symbol: string }[];
  readonly test: { readonly file: string; readonly name: string };
  readonly proof: { readonly file: string; readonly find: string; readonly replace: string };
}
export interface ModuleSurface { readonly surfaces: readonly string[]; readonly content: string }
export interface Registry {
  readonly safeguards: readonly Safeguard[];
  readonly surfaces: Readonly<Record<string, ModuleSurface>>;
  readonly unreleased?: readonly string[];
}
export interface Folders { readonly source: string; readonly out: string }
// What a tokens.ts can add: its own checks, tokens and row links.
export interface Extension {
  readonly problems: readonly string[];
  token(name: string, filter: string): string | null;
  link(id: string): string | null;
}
export interface Tools {
  readonly root: string;
  readonly table: typeof table;
  readonly tagProblems: typeof tagProblems;
  readonly anchor: typeof anchor;
  sourceLink(label: string, file: string, line?: number): string;
}
export type Extend = (tools: Tools) => Extension;
export interface ModuleRoutes { readonly file: string; readonly paths: readonly string[] }

const read = (path: string, root = ROOT): string => readFileSync(join(root, path), "utf8");
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
export const PUBLIC_FOLDERS: Folders = Object.freeze({ source: join(ROOT, SOURCE_DIR), out: join(ROOT, OUT_DIR) });

export function foldersFrom(values: { readonly source?: string | undefined; readonly out?: string | undefined }): Folders {
  if (!values.source && !values.out) return PUBLIC_FOLDERS;
  if (!values.source || !values.out) throw new Error("--source and --out go together");
  return { source: resolve(values.source), out: resolve(values.out) };
}

export function loadRegistry(folders: Folders = PUBLIC_FOLDERS): Registry {
  const own = join(folders.source, "safeguards.json");
  const extra = folders.source !== PUBLIC_FOLDERS.source && existsSync(own);
  const unreleased = join(folders.source, "unreleased.json");
  return {
    safeguards: [...readJson<Safeguard[]>(join(PUBLIC_FOLDERS.source, "safeguards.json")), ...(extra ? readJson<Safeguard[]>(own) : [])],
    surfaces: readJson<Record<string, ModuleSurface>>(join(PUBLIC_FOLDERS.source, "surfaces.json")),
    unreleased: existsSync(unreleased) ? readJson<string[]>(unreleased) : [],
  };
}

const NO_EXTENSION: Extension = Object.freeze({ problems: [], token: () => null, link: () => null });
async function loadExtension(folders: Folders): Promise<Extension> {
  const file = join(folders.source, "tokens.ts");
  if (!existsSync(file)) return NO_EXTENSION;
  const { default: extend } = await import(pathToFileURL(file).href) as { default: Extend };
  return extend({ root: ROOT, table, tagProblems, anchor, sourceLink: sourceLinker(folders.out) });
}

// ---- the routes in the code ------------------------------------------------

const apiFiles = (): string[] => readdirSync(join(ROOT, "api"), { recursive: true, encoding: "utf8" })
  .map((name) => `api/${name.replaceAll("\\", "/")}`).filter((file) => file.endsWith(".ts")).sort();
export const apiModules = (): string[] => apiFiles().filter((file) => !file.startsWith("api/core/"));

const withoutComments = (source: string): string => source.replace(/^\s*\/\/.*$/gm, "");
const PATH_LITERAL = /["'`](\/api\/[^"'`\s$?]*)["'`]/g;
// Paths outside /api count only where the code compares the request path.
const PATH_COMPARE = /(?:path|pathname) === ["'](\/[^"']*)["']/g;
const PATH_REGEX = /\/(\^(?:\\\/|\/)(?:\\.|\[[^\]]*\]|[^/\\\n[])+\$)\/[a-z]*/g;

// `^\/api\/posts\/([0-9]+)\/reports$` -> `/api/posts/:x/reports`
export function readablePattern(source: string): string {
  return source.replace(/^\^|\$$/g, "").replace(/\\\//g, "/").replace(/\\\./g, ".")
    .replace(/\((?:\?:)?(?:\[[^\]]*\]|\\d|[^()|])+\)/g, (group) => (/[[\\]/.test(group) ? ":x" : group))
    .replace(/\[[^\]]*\](?:\{[^}]*\}|[+*])?/g, ":x");
}

interface SourceRoutes { readonly literals: readonly string[]; readonly patterns: readonly string[] }
function sourceRoutes(source: string): SourceRoutes {
  const code = withoutComments(source);
  return {
    literals: [...new Set([...code.matchAll(PATH_LITERAL), ...code.matchAll(PATH_COMPARE)].map((match) => match[1] ?? ""))],
    // A real route names its first part; anything looser would match every path.
    patterns: [...new Set([...code.matchAll(PATH_REGEX)].map((match) => match[1] ?? ""))].filter((source) => /^\^(?:\\\/|\/)[a-z_.]/.test(source)),
  };
}

export function routeInventory(): ModuleRoutes[] {
  return [...apiModules(), "worker.ts"].map((file) => {
    const { literals, patterns } = sourceRoutes(read(file));
    return { file, paths: [...new Set([...literals, ...patterns.map(readablePattern)])].sort() };
  }).filter(({ paths }) => paths.length > 0);
}

// Values a `:param` can stand for, so a claimed route can be run against the
// route regexes in the code.
const PARAM_SAMPLES = ["1", "name", "00000000-0000-4000-8000-000000000000", "0A1B2C3D4E"];

function routeExists(route: string, all: readonly SourceRoutes[]): boolean {
  const [method = "", path = ""] = route.split(" ");
  if (!/^(GET|POST|PUT|PATCH|DELETE)$/.test(method) || !path.startsWith("/")) return false;
  const samples = PARAM_SAMPLES.map((value) => path.replace(/:[a-z]+/g, value));
  return all.some(({ literals, patterns }) =>
    literals.includes(path) || patterns.some((pattern) => samples.some((sample) => new RegExp(pattern).test(sample))));
}

// ---- the checks ------------------------------------------------------------

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const occurrences = (source: string, needle: string): number => source.split(needle).length - 1;

export function hasTestTitle(source: string, name: string): boolean {
  const quoted = [JSON.stringify(name), `'${name.replace(/'/g, "\\'")}'`, `\`${name}\``];
  return quoted.some((title) => new RegExp(`\\b(?:test|it)\\(\\s*${escapeRegExp(title)}`).test(source));
}

function declares(source: string, symbol: string): boolean {
  return new RegExp(`\\b(?:function\\*?|const|let|class|interface|type|TRIGGER|TABLE)\\s+(?:IF NOT EXISTS\\s+)?${escapeRegExp(symbol)}(?![\\w$])`).test(source);
}

// A switch-off row has to name a real module or setting that really is off
// when nobody has touched it.
function switchProblem(id: string): string | null {
  const module = MODULES.find((entry) => entry.id === id);
  if (module) return module.default === "off" || module.envAllows?.({}) === false ? null : `switch "${id}" is on by default`;
  const setting = SETTINGS.find((entry) => entry.key === id);
  if (!setting) return `switch "${id}" is not a module or a setting`;
  return setting.default ? `setting "${id}" is on by default` : null;
}

function tagProblems(row: { readonly kinds: readonly string[]; readonly surfaces: readonly string[] }): string[] {
  return [
    ...(row.kinds.length ? [] : ["no kinds"]),
    ...row.kinds.filter((kind) => !Object.hasOwn(KINDS, kind)).map((kind) => `unknown kind "${kind}"`),
    ...row.surfaces.filter((id) => !Object.hasOwn(SURFACES, id)).map((id) => `unknown surface "${id}"`),
  ];
}

function safeguardProblems(row: Safeguard, routes: readonly SourceRoutes[]): string[] {
  const source = (file: string): string | null => (existsSync(join(ROOT, file)) ? read(file) : null);
  const problems = tagProblems(row);
  if (!/^S-[a-z0-9-]+$/.test(row.id)) problems.push("bad id");
  if (!row.claim.trim()) problems.push("no claim");
  if (row.status === "live" && row.switch) problems.push("a live row can't name a switch");
  if (row.status === "switch-off") {
    const problem = row.switch ? switchProblem(row.switch) : "an off row has to name its switch";
    if (problem) problems.push(problem);
  } else if (row.status !== "live") problems.push(`unknown status "${String(row.status)}"`);
  for (const route of row.routes) if (!routeExists(route, routes)) problems.push(`route not found: ${route}`);
  if (!row.code.length) problems.push("no code");
  for (const { file, symbol } of row.code) {
    const text = source(file);
    if (text === null) problems.push(`no such file: ${file}`);
    else if (!declares(text, symbol)) problems.push(`${file} doesn't declare ${symbol}`);
  }
  const test = source(row.test.file);
  if (test === null || !hasTestTitle(test, row.test.name)) problems.push(`no test titled "${row.test.name}" in ${row.test.file}`);
  const count = occurrences(source(row.proof.file) ?? "", row.proof.find);
  if (count !== 1) problems.push(`proof text occurs ${count} times in ${row.proof.file}`);
  if (row.proof.find === row.proof.replace) problems.push("the proof changes nothing");
  return problems;
}

export function checkSurfaces(surfaces: Registry["surfaces"], modules: readonly string[] = apiModules()): string[] {
  return [
    ...modules.filter((file) => !Object.hasOwn(surfaces, file))
      .map((file) => `${file}: not in surfaces.json. say what user content it carries`),
    ...Object.keys(surfaces).filter((file) => !modules.includes(file)).map((file) => `${file}: in surfaces.json but not in the code`),
    ...Object.entries(surfaces).flatMap(([file, entry]) => [
      ...entry.surfaces.filter((id) => !Object.hasOwn(SURFACES, id)).map((id) => `${file}: unknown surface "${id}"`),
      ...(entry.content.trim() ? [] : [`${file}: no content note`]),
    ]),
  ];
}

export function checkRegistry(registry: Registry): string[] {
  const routes = [...apiFiles(), "worker.ts"].map((file) => sourceRoutes(read(file)));
  const ids = registry.safeguards.map((row) => row.id);
  return [
    ...ids.filter((id, index) => ids.indexOf(id) !== index).map((id) => `${id}: used twice`),
    ...registry.safeguards.flatMap((row) => safeguardProblems(row, routes).map((problem) => `${row.id}: ${problem}`)),
    ...(registry.unreleased ?? []).filter((id) => !ids.includes(id)).map((id) => `${id}: in unreleased.json but not in the list`),
    ...checkSurfaces(registry.surfaces),
  ];
}

// ---- the documents ---------------------------------------------------------

const GENERATED = "<!-- Generated by `pnpm run safety:file`. Edit the file with this name in source/ instead. -->\n\n";
const NONE = "None recorded.";
const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const anchor = (id: string): string => `<a id="${id.toLowerCase()}"></a>${id}`;
const table = (head: readonly string[], rows: readonly (readonly string[])[]): string => [
  `| ${head.join(" | ")} |`, `|${" --- |".repeat(head.length)}`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
].join("\n");

// Pages in the repo link to its files by path, pages anywhere else by URL.
function sourceLinker(out: string): Tools["sourceLink"] {
  const base = relative(ROOT, out).startsWith("..") ? REPO_URL : relative(out, ROOT);
  return (label, file, line) => `[${label.replace(/([[\]<>*_`])/g, "\\$1")}](${base}/${file}${line ? `#L${line}` : ""})`;
}

class Renderer {
  private readonly registry: Registry;
  private readonly extension: Extension;
  private readonly sourceLink: Tools["sourceLink"];

  constructor(registry: Registry, out: string, extension: Extension) {
    this.registry = registry;
    this.extension = extension;
    this.sourceLink = sourceLinker(out);
  }

  // Every row is in exactly one of these groups.
  private group(row: Safeguard): Status | "unreleased" {
    return this.registry.unreleased?.includes(row.id) ? "unreleased" : row.status;
  }

  private count(group: Status | "unreleased"): string {
    return String(this.registry.safeguards.filter((row) => this.group(row) === group).length);
  }

  private statusText(row: Safeguard): string {
    const group = this.group(row);
    if (group === "unreleased") return "built, not live yet";
    return group === "live" ? "on" : `off by default (\`${row.switch}\`)`;
  }

  render(template: string): string {
    return template.replace(/\{\{([^{}]*)\}\}/g, (_, token: string) => this.token(token.trim()));
  }

  // Only the full list carries anchors, so an id is never on a page twice.
  private rows(rows: readonly Safeguard[], anchors = false): string {
    if (!rows.length) return NONE;
    return table(["Id", "What it does", "Status", "Route", "Test"], rows.map((row) => [
      anchors ? anchor(row.id) : row.id, row.claim, this.statusText(row),
      row.routes.map((route) => `\`${route}\``).join("<br>") || "every route that uses it",
      this.sourceLink(row.test.name, row.test.file),
    ]));
  }

  private safeguards(rows: readonly Safeguard[], anchors = false): string {
    const only = (group: Status | "unreleased"): Safeguard[] => rows.filter((row) => this.group(row) === group);
    const off = only("switch-off");
    const unreleased = only("unreleased");
    return [
      this.rows(only("live"), anchors),
      ...(off.length ? ["Built, but off by default, so not counted:", this.rows(off, anchors)] : []),
      ...(unreleased.length ? ["Built, but not in the version people use yet, so not counted:", this.rows(unreleased, anchors)] : []),
    ].join("\n\n");
  }

  private routes(): string {
    const paths = new Map(routeInventory().map((entry) => [entry.file, entry.paths]));
    return table(["Module", "User content it carries", "Surfaces", "Paths named in it"],
      Object.entries(this.registry.surfaces).sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, entry]) => [
        this.sourceLink(file, file), entry.content, entry.surfaces.join(", ") || "none",
        (paths.get(file) ?? []).map((path) => `\`${path}\``).join("<br>") || "none",
      ]));
  }

  private links(ids: string): string {
    const words = { live: "on", "switch-off": "switched off", unreleased: "not live yet" } as const;
    return ids.split(",").map((part) => part.trim()).map((id) => {
      const row = this.registry.safeguards.find((entry) => entry.id === id);
      const link = row ? `[${id}](safeguards.md#${id.toLowerCase()}) (${words[this.group(row)]})` : this.extension.link(id);
      if (!link) throw new Error(`unknown row "${id}" in {{rows:${ids}}}`);
      return link;
    }).join(", ");
  }

  private token(token: string): string {
    if (token.startsWith("rows:")) return this.links(token.slice("rows:".length));
    const [name = "", filter = ""] = token.split("=");
    const { safeguards } = this.registry;
    if (name === "safeguards:kind" && Object.hasOwn(KINDS, filter)) return this.safeguards(safeguards.filter((row) => row.kinds.includes(filter)));
    if (name === "safeguards:surface" && Object.hasOwn(SURFACES, filter)) return this.safeguards(safeguards.filter((row) => row.surfaces.includes(filter)));
    if (token === "safeguards:all") return this.safeguards(safeguards, true);
    if (token === "safeguards:live") return this.rows(safeguards.filter((row) => this.group(row) === "live"), true);
    if (token === "routes") return this.routes();
    if (token === "count:live") return this.count("live");
    if (token === "count:off") return this.count("switch-off");
    if (token === "count:unreleased") return this.count("unreleased");
    const extra = this.extension.token(name, filter);
    if (extra === null) throw new Error(`unknown token {{${token}}}`);
    return extra;
  }
}

export interface Built { readonly pages: ReadonlyMap<string, string>; readonly problems: readonly string[] }

// Every template's output, by file name, and what is wrong with the lists.
export async function build(folders: Folders = PUBLIC_FOLDERS, registry: Registry = loadRegistry(folders)): Promise<Built> {
  const extension = await loadExtension(folders);
  const problems = [...checkRegistry(registry), ...extension.problems];
  const renderer = new Renderer(registry, folders.out, extension);
  const pages = new Map<string, string>();
  for (const name of readdirSync(folders.source).filter((entry) => entry.endsWith(".md")).sort()) {
    try {
      pages.set(name, `${GENERATED + renderer.render(readFileSync(join(folders.source, name), "utf8")).trimEnd()}\n`);
    } catch (error) {
      problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { pages, problems };
}

export function stalePages(pages: Built["pages"], out: string = PUBLIC_FOLDERS.out): string[] {
  const written = existsSync(out) ? readdirSync(out).filter((name) => name.endsWith(".md")) : [];
  return [
    ...[...pages].filter(([name, text]) => !written.includes(name) || readFileSync(join(out, name), "utf8") !== text)
      .map(([name]) => `${name}: out of date. run pnpm run safety:file`),
    ...written.filter((name) => !pages.has(name)).map((name) => `${name}: has no template`),
  ];
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: { check: { type: "boolean" }, source: { type: "string" }, out: { type: "string" } },
  });
  const folders = foldersFrom(values);
  const registry = loadRegistry(folders);
  const built = await build(folders, registry);
  const problems = built.problems.length || !values.check ? built.problems : stalePages(built.pages, folders.out);
  if (problems.length) {
    process.stderr.write(`online-safety: ${problems.length} problem(s)\n${problems.map((line) => `  ${line}\n`).join("")}`);
    process.exitCode = 1;
    return;
  }
  if (!values.check) {
    mkdirSync(folders.out, { recursive: true });
    for (const [name, text] of built.pages) writeFileSync(join(folders.out, name), text);
  }
  const live = registry.safeguards.filter((row) => row.status === "live").length;
  process.stdout.write(`online-safety: ${live} live, ${registry.safeguards.length - live} off by default. ok\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
