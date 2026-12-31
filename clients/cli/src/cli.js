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

// The command line itself: finds the command, asks for what's missing, sends it
// and shows the answer.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { codeFromBrowser, hasBrowserHere, newTry, signInPage } from "./app-signin.js";
import { askLine, askLongText, askSecret, askSure, endDraft, isAtKeyboard } from "./ask.js";
import { BOARDS, betterBoard, boardHint } from "./boards.js";
import { findCommand, plainUsage, readCatalogue, sortInputs } from "./commands.js";
import { sendCrash } from "./crash.js";
import { keepDraft, takeDraft } from "./drafts.js";
import { emoji, home, homeViews, language, mention, offline, rememberSearch, searchesCommand, tips, tour, update } from "./extras.js";
import { Forum, NO_ADDRESS, siteOrigin } from "./forum.js";
import { dropForum, keepForums, keepSession, readForums, readKept, recall, remember } from "./keep.js";
import { RECHECK_MS, askVisible, changeOffline, forgetOffline, readOffline, stillVisible, withPost, withoutAuthor } from "./offline.js";
import { Oops } from "./oops.js";
import { aboveList, boards, desk, fuller, hideBanner, markFound, pageOf, switches } from "./pages.js";
import { quoteLine, sharePage } from "./pass-on.js";
import { sanitizeImage } from "./pictures.js";
import { canPick, hasPictures, pickBoard, pickCommand, pickPost, playPost, showAvatar, showPictures } from "./look.js";
import { makeShow, relativeTime, safeJson } from "./show.js";
import { parseBlocks } from "./markdown-core.js";
import { checklistMarks, tick } from "./markup.js";
import { bold, cleanText, dim, fitLine } from "./text.js";
import { coloured, hasIcons, jq, ownCommands, runOwn, showPicture, toolsCommand } from "./tools.js";
import { languageOf, modelLanguage } from "./translate.js";
import { buildRequest, readPost, readValue } from "./values.js";
import { cameWith, missingSince, readVersions } from "./versions.js";
import { makeWords, pickLocale, usedTexts } from "./words.js";
import { isShouting, longestText, sentenceCase } from "./writing.js";

const HOME = "https://wempos-forum.com";
/** Two minutes: everyone shares the forum's requests for the day. */
const WATCH_MS = 120_000;
/** How long a forum's version is remembered. */
const DAY_MS = 86_400_000;
const POST = "/api/posts/{post}";
const REPLIES = "/api/posts/{post}/replies";
const STILL_VISIBLE = "/api/posts/still-visible";
/** Where a text goes that the website's composer looks over first. */
const COMPOSED = new Set(["POST /api/posts", `POST ${REPLIES}`, `PATCH ${POST}`]);
/** What your editor opens with when you change a text that's already there. */
const TEXT_NOW = {
  [`PATCH ${POST}`]: ["/api/posts/{post}", ({ body }) => body],
  "POST /api/rules": ["/api/rules", ({ rules }) => rules],
  "PUT /api/admin/filter": ["/api/admin/filter", ({ words }) => [words ?? ""].flat().join("\n")],
};
/** Trouble that may be over later. */
const isLater = ({ status, isOffline }) => isOffline || status >= 500 || [0, 408, 429].includes(status);
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const ENDINGS = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "application/x-poly-world": ".poly", "text/css": ".css", "text/csv": ".csv", "application/json": ".json" };
const ASKED_FOR = { currentPassword: "your password:", password: "password:", newPassword: "the new password:", token: "the bot's token:" };

const say = (text) => process.stdout.write(`${text}\n`);
const whisper = (text) => process.stderr.write(`${text}\n`);
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Takes the options every command has out of what was typed. */
export function globalOptions(typed) {
  const found = { json: false, yes: false, spoilers: false, exact: false, original: false, curl: false, help: false, version: false, site: undefined, jq: undefined };
  const rest = [];
  const short = { "-y": "yes", "-h": "help" };
  for (let index = 0; index < typed.length; index += 1) {
    const word = typed[index];
    if (word === "--") return { ...found, rest: [...rest, ...typed.slice(index)] };
    const name = short[word] ?? (/^--(?:json|yes|spoilers|exact|original|curl|help|version)$/.test(word) ? word.slice(2) : null);
    const [, named, given] = /^--(site|jq)(?:=(.*))?$/s.exec(word) ?? [];
    if (name) found[name] = true;
    else if (named) {
      if (given === undefined) index += 1;
      found[named] = given ?? typed[index];
      if (found[named] === undefined) throw new Oops(`--${named} needs a value.`);
    } else rest.push(word);
  }
  return { ...found, json: found.json || found.jq !== undefined, rest };
}

/** An answer without the token that lets writes through: nobody needs to see it. */
const withoutToken = (body) => (body?.csrfToken ? Object.fromEntries(Object.entries(body).filter(([key]) => key !== "csrfToken")) : body);

/** OSC 52: the terminal puts it on the clipboard, over ssh too. */
function copy(text) {
  if (process.stdout.isTTY) process.stdout.write(`\u001b]52;c;${Buffer.from(text).toString("base64")}\u0007`);
}

/** Opens a page in the browser, and says where it is. */
function openLink(href) {
  say(href);
  if (!process.stdout.isTTY) return;
  const [program, ...options] = { darwin: ["open"], win32: ["rundll32", "url.dll,FileProtocolHandler"] }[process.platform] ?? ["xdg-open"];
  // No browser here is fine: the address is on the screen.
  spawn(program, [...options, href], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

function openPage(site, path) {
  const url = new URL(path, site);
  if (url.origin !== site) throw new Oops("that page isn't on this forum.");
  openLink(url.href);
}

export class Cli {
  constructor({ site, json = false, yes = false, spoilers = false, exact = false, original = false, curl = false, jq: filter }) {
    this.catalogue = readCatalogue();
    this.versions = readVersions();
    this.site = site;
    this.options = { json, yes, spoilers, exact, original, curl, jq: filter };
    this.forum = new Forum(site, { kept: readKept()[site], keep: (change) => keepSession(site, change), version });
  }

  /** Which version this forum runs. Asked once a day. */
  async #version({ isFresh = false } = {}) {
    const known = readForums().forums[this.site];
    if (!isFresh && Date.now() - known?.seen < DAY_MS) return known.version;
    let said;
    try {
      said = cleanText(await this.forum.version()).split("\n")[0];
    } catch (error) {
      // Without a line, what it said last time will do.
      if (error.isOffline) return known?.version ?? "";
      throw error;
    }
    keepForums((all) => ({ ...all, forums: { ...all.forums, [this.site]: { ...known, version: said, seen: Date.now() } } }));
    return said;
  }

  /** The version from last time, without asking. */
  get #knownVersion() { return readForums().forums[this.site]?.version ?? ""; }

  /** Whether this forum has an address, and takes an input there, as far as we know. */
  has(method, path, input) {
    return missingSince(this.versions, this.#knownVersion, method === "SAVE" ? "GET" : method, path, input) === null;
  }

  /** Stops with plain words when this forum is too old for something. */
  async check(method, path, input, what = "that") {
    await this.#version();
    if (this.has(method, path, input)) return;
    // It may have moved on since it last said so.
    const version = await this.#version({ isFresh: true });
    if (this.has(method, path, input)) return;
    const came = missingSince(this.versions, version, method === "SAVE" ? "GET" : method, path, input);
    throw new Oops(version.endsWith("classic") ? `this forum is Forum Classic, and that one doesn't have ${what}.` : `this forum runs ${version}. ${what} ${cameWith(came)}.`);
  }

  /** The live connection, or on a forum without one something that never says a word. */
  listen(hear) {
    return this.has("GET", "/api/live") ? this.forum.listen(hear) : { isOn: () => false, watch: () => {}, stop: () => {} };
  }

  /** A command without the inputs this forum is too old for. */
  #fitting(command) {
    if (!command.path.startsWith("/api/")) return command;
    const isIn = ({ field, name }) => command.path.includes(`{${name}}`) || this.has(command.method, command.path, field.split(".")[0]);
    return { ...command, args: command.args.filter(isIn), usage: command.usage.split(" ").filter((word, index) => index < command.words.length || isIn(command.args[index - command.words.length])).join(" ") };
  }

  say(text) { say(text); }
  /** Lines of text, moved in the whole way when one is too long for the screen. */
  #sayLines(lines) {
    const { isTTY, columns } = process.stdout;
    return say((isTTY && columns ? lines.flatMap((line) => line.split("\n")).flatMap((line) => fitLine(line, columns)) : lines).join("\n"));
  }
  get #looks() { return Boolean(process.stdout.isTTY) && !process.env.NO_COLOR; }
  bold(text) { return this.#looks ? bold(text) : text; }
  dim(text) { return this.#looks ? dim(text) : text; }
  get words() { return this.forum.words; }
  async get(path) { return (await this.forum.ask({ method: "GET", path })).body; }

  /** The website's words in your language. They're kept for a week. */
  async loadWords() {
    const code = pickLocale(recall().language);
    if (code === this.words.code) return;
    const kept = recall(this.site, "words");
    let texts = kept.code === code && Date.now() - kept.seen < (kept.texts ? 7 * DAY_MS : DAY_MS) ? kept.texts ?? {} : null;
    if (!texts && code !== "en") {
      const all = await this.forum.texts(code).catch((error) => { if (error instanceof Oops) return undefined; throw error; });
      // No line: English for now, and it asks again next time.
      if (all === undefined) return;
      texts = usedTexts(all);
      remember({ code, seen: Date.now(), texts: all ? texts : undefined }, this.site, "words");
    }
    this.forum.words = makeWords(code, texts ?? {});
  }

  /** What the owner switched on and set: { modules, settings }. Asked once a day. Without `modules` the forum didn't say. */
  async siteFacts() {
    const kept = recall(this.site, "facts");
    if (Date.now() - kept.seen < DAY_MS) return kept;
    if (!this.has("GET", "/api/site")) return { settings: {} };
    try {
      const { modules, settings } = await this.get("/api/site");
      const facts = { modules: Array.isArray(modules) ? modules : undefined, settings: settings && typeof settings === "object" ? settings : {} };
      remember({ ...facts, seen: Date.now() }, this.site, "facts");
      return facts;
    } catch (error) {
      if (error instanceof Oops) return { settings: {} };
      throw error;
    }
  }

  /** Looks over what you wrote, like the website does: not too long, and not all in capitals. */
  async #proofread(text) {
    if (typeof text !== "string") return text;
    if (text.length > longestText() && this.has("GET", "/api/site")) {
      const { user } = await this.session();
      const most = longestText(user?.role);
      if (text.length > most) throw new Oops(`that's ${text.length} letters, and ${most} is the most.`);
    }
    if (!isShouting(text)) return text;
    const notice = cleanText(this.words.say("capsGuard.notice", "that's mostly capital letters, which can read like shouting."));
    if (!isAtKeyboard() || this.options.yes) { whisper(notice); return text; }
    return (await askSure(`${notice} ${cleanText(this.words.say("capsGuard.fix", "lower the caps"))}?`)) ? sentenceCase(text) : text;
  }

  /** What to do when no answer came: show a kept copy, or let the reply wait. True when that helped. */
  #withoutLine(command, values, request) {
    const { me } = this.forum;
    if (!me) return false;
    if (command.path === POST && command.method === "GET") {
      const found = readOffline(this.site, me).posts.find(({ post }) => post.id === values.post);
      if (!found) return false;
      whisper(`no line right now. this is how it was ${relativeTime(found.savedAt / 1000, nowSeconds())}.`);
      this.show(found.post);
      return true;
    }
    // Only where the forum does two with the same key once.
    if (command.path !== REPLIES || command.method !== "POST" || !request.json || !this.has("POST", STILL_VISIBLE)) return false;
    changeOffline(this.site, me, (all) => ({ ...all, waiting: [...all.waiting, { key: request.key, path: request.path, json: request.json, at: Date.now() }] }));
    whisper("no line right now, so your reply waits here. it goes up by itself the next time you use this with a line. see it with: offline");
    return true;
  }

  /** With a line again: sends the replies that waited, and drops kept posts you may not see any more. */
  async catchUp() {
    const { me } = this.forum;
    if (!me) return;
    const { waiting, posts, checkedAt } = readOffline(this.site, me);
    const change = (work) => changeOffline(this.site, me, work);
    for (const { key, path, json, trouble } of waiting) {
      if (trouble) continue;
      const done = () => change((all) => ({ ...all, waiting: all.waiting.filter((one) => one.key !== key) }));
      try {
        await this.forum.ask({ method: "POST", path, json, key });
        done();
        whisper(`your reply to #${/\d+/.exec(path)} that waited is up now.`);
      } catch (error) {
        if (!(error instanceof Oops)) throw error;
        // Gone: it went up before and was deleted since.
        if (error.status === 410) done();
        else if (isLater(error)) return;
        else {
          change((all) => ({ ...all, waiting: all.waiting.map((one) => (one.key === key ? { ...one, trouble: error.message.slice(0, 300) } : one)) }));
          whisper("a reply that waited didn't go up. see why with: offline");
        }
      }
    }
    if (!posts.length || Date.now() - checkedAt < RECHECK_MS || !this.has("POST", STILL_VISIBLE)) return;
    try {
      const { body } = await this.forum.ask({ method: "POST", path: STILL_VISIBLE, json: askVisible(posts) });
      change((all) => ({ ...all, posts: stillVisible(all.posts, body), checkedAt: Date.now() }));
    } catch (error) {
      if (!(error instanceof Oops)) throw error;
    }
  }

  /** What this computer keeps after an answer. */
  keep(command, values, body) {
    const { me } = this.forum;
    if (!me) return;
    if (command.method === "GET" && command.path === POST && body?.id) changeOffline(this.site, me, (all) => ({ ...all, posts: withPost(all.posts, body), checkedAt: all.checkedAt || Date.now() }));
    if (command.method === "POST" && command.path === "/api/users/{member}/block") changeOffline(this.site, me, (all) => ({ ...all, posts: withoutAuthor(all.posts, values.member) }));
    if (["/api/search", "/api/search/full"].includes(command.path)) rememberSearch(this, values.q);
  }

  show(value, starter) {
    return this.options.json ? this.#sayJson(value) : this.#sayLines(this.lines(value, starter));
  }

  /** The answer as it came, or what your jq filter made of it. */
  #sayJson(value) {
    const json = safeJson(value);
    if (this.options.jq === undefined) return say((this.#looks && coloured(json, "json")) || json);
    const found = jq(this.options.jq, json);
    return say(process.stdout.isTTY ? cleanText(found) : found);
  }

  /** An answer as lines. `starter` is the id of who began the post it's under. */
  lines(value, starter) {
    return makeShow({ now: nowSeconds(), spoilers: this.options.spoilers, looks: this.#looks, me: this.forum.me, words: this.words, site: this.site, isExact: this.options.exact, hasIcons: this.#looks && hasIcons() })(value, starter);
  }

  /** What somebody wrote as plain text, spoilers covered. */
  plain(body) { return makeShow({ now: 0, spoilers: this.options.spoilers })({ id: 0, body }).slice(1).join(" "); }

  /** An answer the way the website's page has it. `wanted` is what was asked for. */
  async #showPage(command, wanted, answer) {
    if (this.options.json) return this.show(answer);
    const page = await pageOf(this, command, answer, wanted);
    if (command.path === POST && command.method === "GET" && process.stdout.isTTY && hasPictures(answer)) return this.#withPictures(await fuller(this, command, wanted, answer));
    if (command.path === "/api/users/{name}" && process.stdout.isTTY) await showAvatar(this, answer);
    const lines = page ?? this.lines(await fuller(this, command, wanted, answer));
    const all = [...await aboveList(this, command, wanted), ...(this.#looks ? markFound(command, wanted, lines) : lines)];
    return this.#sayLines(all);
  }

  /** A post, its pictures, and then its replies. */
  async #withPictures(full) {
    const own = this.lines({ ...full, replies: [], repliesNextBefore: null, outside: null });
    const rest = this.lines(full).slice(own.length);
    this.#sayLines(own);
    await showPictures(this, full);
    if (rest.length) this.#sayLines(rest);
  }

  async session() {
    this.who ??= await this.forum.session();
    return this.who;
  }

  /** What readValue() needs from the outside. */
  #help() {
    return {
      site: this.site, now: nowSeconds(),
      memberId: async (name) => (await this.forum.ask({ method: "GET", path: `/api/users/${encodeURIComponent(name.replace(/^@/, ""))}` })).body.id,
      tagIds: async (slugs) => {
        if (!slugs.length) return [];
        const { tags } = (await this.forum.ask({ method: "GET", path: "/api/tags" })).body;
        return slugs.map((slug) => tags.find((tag) => tag.slug === slug)?.id ?? (() => { throw new Oops(`there's no tag "${slug}". see them all with: tags`); })());
      },
      longText: (arg, raw) => (raw === "-" ? askLongText(arg.name, { fromPipe: true }) : raw),
    };
  }

  /** Passwords and codes are asked for here, never taken from the command, where other programs could read them. */
  async #fixed(command) {
    const fixed = {};
    for (const { field, type, value, isAlways } of command.fixed) {
      if (type === "secret") fixed[field] = await askSecret(ASKED_FOR[field] ?? `${field}:`, { isTwice: field === "newPassword" });
      else if (type === "code") {
        const { user } = await this.session();
        if (user && !user.totpEnabled && !isAlways) continue;
        const code = (await askLine(user ? "the code from your authenticator app:" : "the code from your authenticator app (just enter if you don't have one):")).trim();
        if (code) fixed[field] = code;
      } else fixed[field] = value;
    }
    return fixed;
  }

  async #values(command, raw) {
    const help = this.#help();
    const values = {};
    for (const arg of command.args) {
      if (raw[arg.name] !== undefined) values[arg.name] = await readValue(arg, raw[arg.name], help);
      else if (arg.type === "text") {
        // A picture can go without words.
        if (command.args.some((one) => one.type === "file" && raw[one.name])) continue;
        values[arg.name] = await this.#write(command, arg, values);
      }
    }
    return values;
  }

  /** Your editor, with what's there already: your draft, the text you're changing, or the board's own start. */
  async #write(command, arg, values) {
    const address = `${command.method} ${command.path}`;
    const draft = { "POST /api/posts": `post:new:${values.board ?? "general"}`, [`POST ${REPLIES}`]: `reply:${values.post}` }[address];
    let [start, given] = ["", ""];
    if (isAtKeyboard()) {
      if (Object.hasOwn(TEXT_NOW, address)) {
        const [path, textOf] = TEXT_NOW[address];
        start = String(textOf(await this.get(path.replace(/\{(\w+)\}/, (_, name) => values[name]))) ?? "");
      }
      if (address === "POST /api/posts" && this.has("GET", "/api/board-templates") && (await this.siteFacts()).modules?.includes("topic-templates")) {
        given = String((await this.get("/api/board-templates")).templates?.[values.board ?? "general"] ?? "");
      }
      const old = draft && await takeDraft(this, draft);
      if (old) whisper("this is what you wrote last time. empty it to throw it away.");
      start = old || given || start;
      this.draft = draft && { name: draft, isOld: Boolean(old) };
    }
    const text = await askLongText(arg.name, { start });
    if (text.trim() && text !== given) return text;
    await this.#dropDraft();
    throw new Oops("nothing was written, so nothing was sent.");
  }

  /** It went up, or you emptied it. */
  async #dropDraft() {
    const { name, isOld } = this.draft ?? {};
    this.draft = undefined;
    if (isOld) await keepDraft(this, name, "");
  }

  async #save(command, raw, values) {
    const reply = await this.forum.ask({ ...buildRequest(command, values, {}), accept: "*/*" });
    const type = (reply.headers.get("Content-Type") ?? "").split(";")[0];
    if (values.out === "-") {
      if (!process.stdout.isTTY) return void process.stdout.write(reply.bytes);
      if (!type.startsWith("text/") && !type.endsWith("json")) throw new Oops("that isn't text, so it doesn't go to your terminal. save it with: --out <file>");
      return say(cleanText(reply.bytes.toString("utf8")).trimEnd());
    }
    if (!values.out && process.stdout.isTTY && type.startsWith("image/") && await showPicture(reply.bytes)) return whisper("save it with: --out <file>");
    const named = /filename="?([^";]+)"?/.exec(reply.headers.get("Content-Disposition") ?? "")?.[1];
    const plain = `${command.words.join("-")}${Object.entries(raw).map(([name, value]) => (name === "out" ? "" : `-${value}`)).join("")}`;
    // The forum's name for it is only a name, never a folder to go to.
    const suggested = cleanText(basename(named ?? plain).replace(/[^\w.-]/g, "_")).replace(/^\.+/, "") || "file";
    const file = values.out ?? (extname(suggested) ? suggested : suggested + (ENDINGS[type] ?? ""));
    try {
      // Only for you: a download of your data has more in it than others here should read.
      // And --yes only writes over a file you named: the forum doesn't get to pick one.
      writeFileSync(file, reply.bytes, { flag: this.options.yes && values.out ? "w" : "wx", mode: 0o600 });
    } catch (error) {
      throw new Oops(error.code === "EEXIST" ? `${file} is already there. ${values.out ? "use --out for another name, or --yes to write over it." : "give it a name with: --out <file>"}` : `couldn't write ${file}: ${error.code}.`);
    }
    return whisper(`saved ${file}`);
  }

  /** The page guests get without the captcha, when the API won't answer. */
  async #guestPage(command, values, error) {
    if (!command.guestPage || error.status !== 401 || Object.keys(values).some((name) => !command.guestPage.includes(`{${name}}`) && !command.path.includes(`{${name}}`))) throw error;
    const path = command.guestPage.replace(/\{([\w-]+)\}/g, (_, name) => encodeURIComponent(values[name]));
    const { bytes, headers } = await this.forum.ask({ method: "GET", path, accept: "text/markdown" });
    if (!headers.get("Content-Type")?.includes("markdown")) throw error;
    say(cleanText(bytes.toString("utf8")).trimEnd());
  }

  async run(typed) {
    try {
      return await this.#run(typed);
    } catch (error) {
      const lost = endDraft({ isLost: true });
      if (lost && this.draft && this.forum.me) await keepDraft(this, this.draft.name, lost.text);
      if (lost && error instanceof Oops) error.message += `\nwhat you wrote is still in ${lost.file}${this.draft && this.forum.me ? ", and the same command opens with it" : ""}`;
      throw error;
    } finally {
      endDraft();
    }
  }

  /** A link to this forum, as the command that shows it here. */
  #fromLink(typed) {
    if (typed.length !== 1 || !/^https?:\/\//.test(typed[0]) || !URL.canParse(typed[0])) return typed;
    const { origin, pathname, hash } = new URL(typed[0]);
    if (origin !== this.site) throw new Oops(`that's not on ${this.site}.${readForums().forums[origin] ? ` go there first: forums use ${origin}` : ""}`);
    const [, kind, name = ""] = pathname.split("/");
    if (kind === "posts" && name) return ["post", /^#reply-(\d+)$/.exec(hash)?.[1] ?? name];
    const command = { "": "home", c: "board", users: "member", tag: "tag", pub: "page" }[kind];
    if (!command || (kind && !name)) throw new Oops(`that page is only on the website. open it with: open ${pathname}`);
    if (!kind) return [command];
    try {
      return [command, decodeURIComponent(name)];
    } catch {
      throw new Oops("that isn't a link that works. is all of it there?");
    }
  }

  async #invite() {
    const { user } = await this.session();
    if (!user) throw new Oops("sign in first: signin");
    const link = `${this.site}/join?ref=${encodeURIComponent(user.username)}`;
    say(link);
    copy(link);
  }

  /** A box in your own post, ticked or not, like a click on the website. */
  async #tick({ post, box }) {
    const id = readPost(post, this.site);
    const number = await readValue({ type: "int", name: "box" }, box);
    const { body } = await this.get(`/api/posts/${id}`);
    const marks = checklistMarks(body);
    const picked = marks[number - 1];
    if (!picked) throw new Oops(marks.length ? `that post has ${marks.length} boxes.` : "that post has no boxes.");
    const next = tick(body, number - 1, !picked.mark);
    if (next === null) throw new Oops("that box is ticked for good.");
    const { body: saved } = await this.forum.ask({ method: "PATCH", path: `/api/posts/${id}`, json: { body: next } });
    return this.show(saved?.body === undefined ? { id, body: next } : saved);
  }

  /** A code block as it was written, on the clipboard too when there is one. */
  async #code({ post, number = "1" }) {
    const which = await readValue({ type: "int", name: "number" }, number);
    const { body } = await this.get(`/api/posts/${readPost(post, this.site)}`);
    const blocks = parseBlocks(body).filter(({ kind }) => kind === "code");
    const block = blocks[which - 1];
    if (!block) throw new Oops(blocks.length ? `that post has ${blocks.length} code ${blocks.length === 1 ? "block" : "blocks"}.` : "that post has no code.");
    const text = block.text.join("\n");
    const clean = cleanText(text);
    say((this.#looks && coloured(clean, block.info?.split(/\s/)[0])) || (process.stdout.isTTY ? clean : text));
    copy(clean);
  }

  /** One of the legal pages here, or on the website when this forum is older than that. */
  async #legal(name) {
    const path = `/api/legal/${name}`;
    if (!this.has("GET", path)) return openPage(this.site, `/${name}`);
    return this.#showPage({ method: "GET", path }, {}, await this.get(path));
  }

  /** The exact code this forum runs, which it has to say (AGPL, section 13). */
  async #source() {
    const { bytes } = await this.forum.ask({ method: "GET", path: "/", accept: "text/html" }).catch((error) => { if (error instanceof Oops) return { bytes: "" }; throw error; });
    const said = /<meta name="source-url" content="(https:\/\/[^"<>\s]+)"/.exec(bytes.toString("utf8"))?.[1];
    say(cleanText(said ?? "https://github.com/Wempo-s-Silly-Projects/wempos-forum"));
  }

  /** What's taken out of a picture before it leaves this computer: where it was taken, and with what. */
  #cleanPictures(values, command) {
    for (const { name } of command.args.filter(({ type }) => type === "file")) {
      if (!values[name]) continue;
      values[name] = values[name].map((file) => {
        // A Polytoria world holds no camera notes. The forum says whether it takes them.
        if (name === "picture" && /\.poly$/i.test(file.name)) return file;
        const clean = sanitizeImage(new Uint8Array(file.bytes));
        if (!clean) throw new Oops(`${file.name} isn't a picture the forum takes. it's JPEG, PNG, WebP or GIF.`);
        return { ...file, bytes: Buffer.from(clean.bytes) };
      });
    }
  }

  /** Says when a post sounds like it's for another board. */
  async #pickBoard(values) {
    const better = !values.board || values.board === "general" ? betterBoard(values.body) : null;
    if (!better || !this.has("POST", "/api/posts", "board")) return;
    const hint = cleanText(boardHint(better, this.words));
    if (!isAtKeyboard() || this.options.yes) whisper(`${hint} (--board ${better})`);
    else if (await askSure(`${hint} ${cleanText(this.words.say("boardHint.move", "move it there"))}?`)) values.board = better;
  }

  /** What was typed, or when that's nothing, the post or board you pick from a list. */
  async #picked(command, typed) {
    const [first] = command.args;
    const isPost = first?.type === "post";
    if (typed.length || !first?.isRequired || first.isOption || !(isPost || first.name === "board") || !canPick(this)) return typed;
    if (command.method !== "SELF") await this.check(command.method, command.path);
    const found = isPost ? await pickPost(this, { title: command.words.join(" ") }) : await pickBoard(this);
    return found ? [String(found)] : null;
  }

  async #run(given) {
    const typed = this.#fromLink(given);
    const command = findCommand(this.catalogue.commands, typed);
    if (!command && Object.hasOwn(ownCommands(), typed[0] ?? "")) return runOwn(typed[0], typed.slice(1), this.site);
    if (!command) throw new Oops(`there's no "${typed.join(" ")}". see what there is with: help`);
    const inputs = await this.#picked(command, typed.slice(command.words.length));
    if (!inputs) return undefined;
    if (this.options.curl && command.method !== "GET") throw new Oops("--curl is only for commands that read something.");
    if (command.method === "SELF") return this.#self(command, sortInputs(command, inputs));
    if (command.method === "WEB") return openPage(this.site, command.path);
    if (!this.options.json) await this.loadWords();
    await this.check(command.method, command.path);
    for (const { name, field, isOption } of command.args) {
      if (isOption && inputs.some((word) => word === `--${name}` || word.startsWith(`--${name}=`))) await this.check(command.method, command.path, field.split(".")[0], `--${name}`);
    }
    const raw = sortInputs(this.#fitting(command), inputs);
    const values = await this.#values(command, raw);
    if (COMPOSED.has(`${command.method} ${command.path}`) && values.body !== undefined) values.body = await this.#proofread(values.body);
    if (command.method === "POST" && command.path === "/api/posts" && values.body) await this.#pickBoard(values);
    this.#cleanPictures(values, command);
    if (command.path.endsWith("/translation")) {
      values.from ??= modelLanguage(await languageOf((await this.get(`/api/posts/${values.post}`)).body) ?? "");
      values.to ??= modelLanguage(this.words.code);
      if (!values.from) throw new Oops(`can't tell which language that is. say it yourself, like: post translate ${values.post} es ${values.to}`);
    }
    // The owner may have picked another view for the front page.
    if (command.words[0] === "feed" && !Object.keys(values).length && (await homeViews(this)).home === "new") values.new = "new";
    if (command.asksFirst && !this.options.yes && !(await askSure(`${command.help}. sure?`))) return whisper("okay, nothing happened.");
    if (command.method === "SAVE") return this.#save(command, raw, values);
    // A key gets its answer about you somewhere else.
    if (this.forum.hasKey && command.path === "/api/session") return this.#showPage(command, values, await this.forum.session());
    const request = { ...buildRequest(command, values, await this.#fixed(command)), key: randomUUID() };
    // "today" ends at midnight where you are.
    if (command.path === "/api/me/status" && request.json) request.json = { ...request.json, tzOffset: new Date().getTimezoneOffset() };
    if (this.options.curl) return say(`curl --fail '${new URL(request.path, this.site).href.replaceAll("'", "%27")}'`);
    const { me } = this.forum;
    let reply;
    try {
      reply = await this.forum.ask(request);
    } catch (error) {
      if (error.isOffline && this.#withoutLine(command, values, request)) return this.#dropDraft();
      if (error.status === 404 && (error.body?.error === NO_ADDRESS || error.body?.code === "api_not_found")) throw new Oops("this forum doesn't have that.");
      if (error.status === 404 && error.body?.code === "not_found" && !command.path.includes("{")) throw new Oops("this forum has that switched off.");
      return this.#guestPage(command, values, error);
    }
    await this.#dropDraft();
    await this.#showPage(command, values, withoutToken(reply.body));
    this.keep(command, values, reply.body);
    // The sign-in ran out: nobody else gets to read what was kept.
    if (me && !this.forum.me) forgetOffline(this.site);
    return this.catchUp();
  }

  async #self(command, raw) {
    const [name, what] = command.words;
    const does = {
      home: () => home(this), boards: () => boards(this), desk: () => (what ? switches(this, what, raw) : desk(this)), me: () => this.#invite(), feeds: () => say(["/feed.xml", ...Object.keys(BOARDS).map((slug) => `/c/${slug}/feed.xml`)].map((path) => this.site + path).join("\n")),
      banner: () => hideBanner(this, name), welcome: () => hideBanner(this, name), post: () => (what === "tick" ? this.#tick(raw) : this.#code(raw)),
      terms: () => this.#legal(name), privacy: () => this.#legal(name), copyright: () => this.#legal(name), source: () => this.#source(), tips: () => tips(this, what), tour: () => tour(this), searches: () => searchesCommand(this, what), mention: () => mention(this, raw.name),
      emoji: () => emoji(this, what, raw.words ?? raw.group ?? raw.tone), language: () => language(this, raw.code), update: () => update(this, version),
      offline: async () => offline(this, what, raw.number && await readValue({ type: "int", name: "number" }, raw.number)),
      forums: () => this.#forums(command.words[1], raw.address), signin: () => (raw.key ? this.#useKey() : this.#signIn(raw.username, raw.desk)), signout: () => this.#signOut(), help: () => this.#showHelp(raw.words),
      watch: () => this.#watch(raw.post), quote: () => this.#quote(raw), share: () => this.#share(command, raw), open: () => openPage(this.site, /^#?\d+$/.test(raw.page ?? "") ? `/posts/${readPost(raw.page, this.site)}` : raw.page ?? "/"),
      api: () => this.#api(raw), pick: () => pickCommand(this, raw.board), tools: () => toolsCommand(this, what, raw),
      play: async () => playPost(this, readPost(raw.post, this.site), raw.number && await readValue({ type: "int", name: "number" }, raw.number)), browse: async () => (await import("./browse.js")).browse(this),
      completion: () => say(readFileSync(new URL("../bash/wempos-forum.bash", import.meta.url), "utf8").replace("@COMMANDS@", () => this.catalogue.commands.map(({ usage }) => usage.replaceAll("'", "")).join("\n"))),
    };
    if (!this.options.json && !["completion", "signout", "forums", "update", "tools"].includes(name)) await this.loadWords();
    return does[name]();
  }

  async #forums(what, typed) {
    const { at = HOME, forums } = readForums();
    if (!what) {
      const kept = readKept();
      for (const address of new Set([HOME, ...Object.keys(forums), at])) {
        const { name, version: runs } = forums[address] ?? {};
        const about = [name && cleanText(name), runs && `version ${cleanText(runs)}`, kept[address]?.me && "signed in"].filter(Boolean).join(" · ");
        say(`${address === at ? "*" : " "} ${address}${about ? `  ${about}` : ""}`);
      }
      return;
    }
    const site = siteOrigin(typed);
    if (what !== "add" && site !== HOME && !forums[site]) throw new Oops(`you don't know ${site} yet. add it with: forums add ${typed}`);
    const there = new Cli({ site });
    if (what === "remove") {
      // Signed out there too, when it answers.
      if (readKept()[site]?.cookie) await there.forum.ask({ method: "POST", path: "/api/auth/logout", json: {} }).catch((error) => { if (!(error instanceof Oops)) throw error; });
      dropForum(site);
      forgetOffline(site);
      say(`forgot ${site}.`);
      return;
    }
    let about = forums[site];
    if (what === "add") {
      const runs = cleanText(await there.forum.version()).split("\n")[0];
      const name = cleanText(await there.forum.name(!missingSince(this.versions, runs, "GET", "/api/branding"))).split("\n")[0];
      about = { version: runs, name, seen: Date.now() };
    }
    keepForums((all) => ({ at: site, forums: about ? { ...all.forums, [site]: about } : all.forums }));
    say(`you're on ${site} now${about?.version ? ` (version ${cleanText(about.version)})` : ""}.${readKept()[site]?.me ? "" : " sign in with: signin"}`);
  }

  async #signIn(typedName, wantsDesk) {
    // A name means: with my password, here.
    const isOnWebsite = !typedName && await this.forum.hasAppSignIn();
    if (wantsDesk && !isOnWebsite) throw new Oops(typedName ? "--desk goes through the website, so leave your name out: signin --desk" : "this forum doesn't have signing in through the website, so --desk does nothing here. try: signin");
    const { user } = await this.forum.session().catch((error) => {
      // The browser captcha also stops a session that ended.
      if (isOnWebsite && error.status === 401) return {};
      throw error;
    });
    if (user) throw new Oops(`you're already signed in as ${user.username}. sign out first: signout`);
    if (isOnWebsite) return this.#signInOnWebsite(wantsDesk);
    const username = typedName ?? (await askLine("username:")).trim();
    const password = await askSecret("password:");
    const { altcha } = this.forum;
    const { body } = await this.forum.ask({ method: "POST", path: "/api/auth/login", json: { username, password, ...(altcha && { altcha }) } });
    if (body?.totpRequired) {
      const code = (await askLine("the code from your authenticator app, or a backup code:")).trim();
      await this.forum.ask({ method: "POST", path: "/api/auth/totp", json: { challenge: body.challenge, code } });
    }
    const { user: now } = await this.forum.session();
    if (!now) throw new Oops("that didn't sign you in. try again.");
    say(`hi ${cleanText(now.username)} :3`);
  }

  async #signInOnWebsite(desk) {
    const mine = newTry();
    const hello = (user) => {
      if (readKept()[this.site]?.me !== String(user.id)) throw new Oops("somebody else signed in on this computer at the same time, so it stays with them. to switch: signout, then signin");
      say(`hi ${cleanText(user.username)} :3`);
    };
    if (hasBrowserHere()) {
      const code = await codeFromBrowser(mine.state, (port) => {
        say("sign in on this page in your browser, and i'll wait here:");
        openLink(signInPage(this.site, mine, { port, desk }));
      });
      return hello(await this.forum.redeem(mine.verifier, code));
    }
    if (desk) throw new Oops("the desk needs a browser on this same computer, and there's none here. without --desk you can sign in.");
    say(`open this on any device with a browser, and sign in there:\n${signInPage(this.site, mine)}`);
    for (;;) {
      const code = (await askLine("the code it shows you:")).trim();
      try {
        return hello(await this.forum.redeem(mine.verifier, code));
      } catch (error) {
        // The forum counts the tries and ends it itself.
        if (error.body?.code !== "app_code_wrong") throw error;
        whisper(cleanText(error.message));
      }
    }
  }

  /** Asked for like a password: it opens the same door. */
  async #useKey() {
    await this.check("GET", "/api/key/whoami", undefined, "API keys");
    if (this.forum.me) throw new Oops("you're already signed in here. sign out first: signout");
    const user = await this.forum.useKey((await askSecret("your API key:")).trim());
    say(`hi ${cleanText(user.username)} :3 this key can: ${(user.scopes ?? []).map(cleanText).join(", ")}.`);
  }

  async #signOut() {
    // Read first: the forum's answer already clears who you are.
    const { hasKey: wasKey, me } = this.forum;
    try {
      // A key has no session to end. It's deleted on the website.
      if (!wasKey) await this.forum.ask({ method: "POST", path: "/api/auth/logout", json: {} });
    } finally {
      // First, so trouble with another file can't keep you signed in.
      this.forum.forget();
      if (me) remember({ searches: undefined }, this.site, me);
      forgetOffline(this.site);
    }
    say(wasKey ? "signed out. the key still works elsewhere until you delete it on the website." : "signed out. bye!");
  }

  #showHelp(words = "") {
    const wanted = words.toLowerCase().split(" ").filter(Boolean);
    const here = this.catalogue.commands.filter(({ method, path }) => !path.startsWith("/api/") || this.has(method, path));
    const found = here.map((command) => this.#fitting(command)).filter(({ usage, help, section }) => wanted.every((word) => `${usage} ${help} ${section}`.toLowerCase().includes(word)));
    if (!found.length && this.catalogue.commands.some(({ words: [first] }) => first === wanted[0])) {
      // "help desk timer 1 close": the start of it is a command.
      const isOlder = !this.catalogue.commands.some((one) => here.includes(one) && one.words[0] === wanted[0]);
      throw new Oops(isOlder ? `this forum runs ${this.#knownVersion}, and that one doesn't have it.` : `nothing about "${words}". fewer words may do: help ${wanted[0]}`);
    }
    if (!found.length) throw new Oops(`nothing about "${words}". try one word, or just: help`);
    const isShort = !wanted.length;
    if (isShort) say("wempos-forum: the forum, but in your terminal\n\nthe start of every command. for more about one: help <word>");
    for (const section of new Set(found.map((one) => one.section))) {
      const inHere = found.filter((one) => one.section === section);
      say(`\n${section}`);
      if (isShort) say(`  ${[...new Set(inHere.map(({ words: [first, second] }) => (section.startsWith("Desk") && second ? `${first} ${second}` : first)))].join(", ")}`);
      else for (const { usage, help } of inHere) say(`  ${plainUsage(usage)}\n      ${help}`);
    }
    const hidden = this.catalogue.commands.length - here.length;
    if (hidden) say(`\nthis forum runs ${this.#knownVersion}, so ${hidden} newer commands aren't here.`);
    say("\nwith every command: --json (the raw answer), --yes (don't ask if I'm sure), --spoilers (show them), --exact (whole dates), --original (not translated), --jq <filter> (a bit of the answer), --curl (a read as a curl command), --site <address>");
  }

  async #api({ method, path, body }) {
    if (!path.startsWith("/api/")) throw new Oops("the path starts with /api/.");
    const verb = method.toUpperCase();
    if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(verb)) throw new Oops("the method is GET, POST, PUT, PATCH or DELETE.");
    const json = body === undefined ? undefined : await readValue({ type: "json", name: "body" }, body, {});
    const reply = await this.forum.ask({ method: verb, path, json: verb === "GET" ? undefined : json });
    if (!reply.body) return process.stdout.write(process.stdout.isTTY ? cleanText(reply.bytes.toString("utf8")) : reply.bytes);
    return this.show(withoutToken(reply.body));
  }

  async #quote({ post: typed, body, part }) {
    const post = await this.get(`/api/posts/${readPost(typed, this.site)}`);
    const start = quoteLine(post, part);
    const text = body === undefined || body === "-" ? await askLongText("body", { fromPipe: body === "-", start }) : start + body;
    if (text.trim() === start.trim() || !text.trim()) throw new Oops("nothing was written, so nothing was sent.");
    const { body: reply } = await this.forum.ask({ method: "POST", path: `/api/posts/${post.parent?.id ?? post.id}/replies`, json: { body: await this.#proofread(text) } });
    this.show(reply);
  }

  async #share(command, { post: typed, to, host }) {
    const id = readPost(typed, this.site);
    const url = `${this.site}/posts/${id}`;
    if (to === undefined) {
      say(url);
      copy(url);
      return;
    }
    const place = await readValue(command.args.find(({ name }) => name === "to"), to, {});
    openLink(sharePage(place, await this.get(`/api/posts/${id}`), url, host));
  }

  /** What's new since the last look: notifications, or the replies to one post. */
  #news(post) {
    let before = 0;
    let isFirst = true;
    const replies = async () => {
      const { replies: all, author } = await this.get(`/api/posts/${post}`);
      const fresh = all.filter(({ id }) => id > before);
      before = Math.max(before, ...all.map(({ id }) => id));
      return isFirst ? [] : fresh.map((reply) => [reply, author?.id]);
    };
    const notifications = async () => {
      const { user, unreadNotifications: unread = 0 } = await this.forum.session();
      if (!user) throw new Oops("sign in first: signin", { status: 401 });
      const count = unread - before;
      before = unread;
      if (count <= 0) return [];
      const { notifications: all } = await this.get("/api/me/notifications");
      return [[all.filter(({ read }) => !read).slice(0, count)]];
    };
    return async () => {
      const found = await (post ? replies() : notifications());
      isFirst = false;
      return found;
    };
  }

  async #watch(typed) {
    const post = typed && readPost(typed, this.site);
    const news = this.#news(post);
    let wake = () => {};
    let isDue = false;
    whisper(`watching${post ? ` #${post}` : ""}. stop with ctrl+c.`);
    const look = async () => {
      try {
        const found = await news();
        // A sound, and OSC 9: many terminals make that a real notification.
        if (found.length && process.stdout.isTTY) process.stdout.write(`\u0007\u001b]9;${post ? `somebody replied to #${post}` : "something new for you"} on Wempo's Forum\u0007`);
        for (const [value, starter] of found) this.show(value, starter);
      } catch (error) {
        if (!(error instanceof Oops) || (error.status >= 400 && error.status < 429)) throw error;
        whisper(cleanText(error.message));
      }
    };
    await look();
    const live = this.listen(({ t }) => { if (["hello", post ? "reply" : "unread"].includes(t)) { isDue = true; wake(); } });
    if (post) live.watch(post);
    try {
      for (;;) {
        if (!isDue) {
          let timer;
          await new Promise((resolve) => { wake = resolve; timer = setTimeout(resolve, WATCH_MS); });
          clearTimeout(timer);
        }
        // With the live connection the forum says when, so there's no need to ask.
        if (!isDue && live.isOn()) continue;
        isDue = false;
        await look();
      }
    } finally {
      live.stop();
    }
  }
}

export async function main(argv) {
  // A reader that left early, like `head`, is fine.
  let cli;
  process.stdout.on("error", (error) => { if (error.code === "EPIPE") process.exit(0); throw error; });
  try {
    const { rest, site, help, version: isVersion, ...options } = globalOptions(argv);
    if (isVersion) {
      say(version);
      return 0;
    }
    cli = new Cli({ site: siteOrigin(site ?? (process.env.WEMPOS_FORUM_SITE || readForums().at || HOME)), ...options });
    if (help) await cli.run(["help", ...rest]);
    else await cli.run(rest.length ? rest : [isAtKeyboard() && process.stdout.isTTY ? "browse" : "help"]);
    return 0;
  } catch (error) {
    if (!(error instanceof Oops)) {
      if (cli?.has("POST", "/api/client-errors")) await sendCrash(cli.site, error, cli.forum.client);
      whisper(`something in this program broke. that's our bug, not you. tell us at https://github.com/Wempo-s-Silly-Projects/wempos-forum/issues\n\n${cleanText(error?.stack ?? error)}`);
      return 1;
    }
    whisper(stripVTControlCharacters(cleanText(error.message)));
    return 1;
  } finally {
    // A live connection that died can keep the program open while it waits for a goodbye.
    if (cli?.forum.hasListened) setTimeout(() => process.exit(), 500).unref();
  }
}
