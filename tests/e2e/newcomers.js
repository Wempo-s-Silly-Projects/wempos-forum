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

// Walks a made-up newcomer (newcomers-people.js) from the first address to
// their first post, in a real browser on a throwaway forum. A newcomer knows
// nothing about the code: they see what's on their screen, in the languages
// they read. A message further up the page than they can see, or in a language
// they can't read, doesn't help them. So the same walk works on any version of
// the forum, and the two can be compared.
//
// Loading is measured. What a person does is counted with published averages:
//   thinking 1.35 s and pointing 1.1 s: Card, Moran, Newell 1980, the keystroke-level model
//   typing 0.33 s a letter on glass (36 words a minute): Palin et al. 2019
//   typing 0.23 s a letter on keys: Dhakal et al. 2018 (52 words a minute)
//   reading 0.25 s a word (238 a minute): Brysbaert 2019
/* global MutationObserver, document, window, innerHeight, innerWidth, location, scrollBy -- what runs in the page */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Person } from "./browser.js";
import { DEVICES } from "./newcomers-people.js";
import { changeRows } from "./rows.js";
import { ROOT } from "./server.js";

const THINK = 1.35;
const POINT = 1.1;
const LETTER = Object.freeze({ touch: 0.33, mouse: 0.23, keyboard: 0.23, "screen reader": 0.3 });
const WORD = 0.25;
const SCROLL = 0.7;
const TAB = 0.25;
const PATIENCE_S = 240;
const LOAD_MS = 15_000;
// How long each request takes there on top of this machine's own time, and how
// long a file holds up the next one.
const NETS = Object.freeze({ slow: { wait: 300, each: 40 }, far: { wait: 600, each: 10 } });

const NAME_FITS = /^[A-Za-z0-9_]{3,24}$/;
const PASSWORD_FITS = 12;

// ---- what they can read ------------------------------------------------------------

const tables = new Map();
function textsOf(language) {
  if (!tables.has(language)) tables.set(language, JSON.parse(readFileSync(join(ROOT, "public", "locales", `${language}.json`), "utf8")));
  return tables.get(language);
}
const plain = (text) => text.replace(/\s+/g, " ").trim();
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The keys whose text this could be, in one language. */
function keysOf(text, language) {
  const wanted = plain(text);
  return Object.entries(textsOf(language)).filter(([, own]) => {
    if (typeof own !== "string") return false;
    if (!own.includes("{")) return plain(own) === wanted;
    return new RegExp(`^${plain(own).split(/\{[^}]*\}/).map(escaped).join(".+")}$`, "u").test(wanted) && /(?:\p{L}\p{M}*){3}/u.test(own.replace(/\{[^}]*\}/g, ""));
  }).map(([key]) => key);
}

// Wording that means "make an account" and "I have one".
const JOIN_KEYS = ["join.signUp", "auth.signUpTitle", "auth.newHere", "join.title"];
const SIGN_IN_KEYS = ["common.signIn", "shell.signIn", "auth.doorTitle"];
const wordsFor = (keys, language) => new Set(keys.map((key) => textsOf(language)[key]).filter(Boolean).map(plain));

// What a message is about, by its key or, where it has none, by its English.
const ABOUT = [
  ["name shape", /^errors\.username(Shape|Length)$/, /username must be|usernames here need/],
  ["name taken", /^errors\.usernameTaken$/, /already taken/],
  ["name refused", /^errors\.usernameNotAllowed$/, /username isn't allowed/],
  ["password", /^errors\.password(Length|Short|Variety)$/, /password must be|password needs/],
  ["wrong sign-in", /^errors\.badCredentials$/, /username or password isn't right|enter your username and password/],
  ["age", /^errors\.ageRequired$/, /month and year you were born/],
  ["country", /^errors\.(country|state)Required$/, /country you live in|state you live in/],
  ["consent", /^errors\.consentRequired$/, /tick everything/],
  ["session", /^errors\.(sessionExpired|csrfStale|originUnverified)$/, /session ran out|security token/],
  ["wait", /^errors\.(rateLimited|signupsFull)$/, /slow down|too many new accounts/],
  ["not allowed", /^(errors\.(ageBlocked|networkBanned)|auth\.signupClosedHere|kids\..+)$/, /can't make an account|banned from the forum|sign-ups aren't open/],
];
const FINAL = "not allowed";

/** { about, read }: what it says, and whether they can read it. */
function understand(text, { language, english }) {
  const [own, base] = [keysOf(text, language), keysOf(text, "en")];
  // A line that's the same in English was never translated.
  const isForeign = language !== "en" && (own.length === 0 || base.some((key) => own.includes(key)));
  const keys = [...own, ...base];
  const about = ABOUT.find(([, key, words]) => keys.some((one) => key.test(one)) || words.test(text))?.[0] ?? "something";
  return { about, read: english || !isForeign };
}

const words = (text) => (/[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f\u1000-\u109f\u0f00-\u0fff]/u.test(text) ? text.length / 2 : plain(text).split(" ").length);

// ---- what's on the page ---------------------------------------------------------------

// Runs in the page. Everything somebody could use or read, top to bottom.
// inView: at least half of it is on the screen and nothing lies over it.
function lookAround() {
  const seen = (node) => {
    const box = node.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
    const [high, wide] = [Math.min(box.bottom, innerHeight) - Math.max(box.top, 0), Math.min(box.right, innerWidth) - Math.max(box.left, 0)];
    let inView = high >= Math.min(box.height, innerHeight) / 2 && wide >= box.width / 2;
    if (inView) {
      const at = document.elementFromPoint(Math.max(0, box.left) + wide / 2, Math.max(0, box.top) + high / 2);
      inView = Boolean(at) && (node.contains(at) || at.contains(node) || node.labels?.[0]?.contains(at) === true);
    }
    return { top: box.top, bottom: box.bottom, inView };
  };
  const textOf = (node) => (node.textContent ?? "").replace(/\s+/g, " ").trim();
  const wanted = "a[href], button, input, select, textarea, h1, h2, h3, [role=alert], [role=status], .form-error, .signup-held, [data-newcomer-note]";
  const forms = [...document.forms];
  // The same line said twice in a row is a new answer, too.
  window.labListens ??= new MutationObserver((changes) => {
    for (const { target } of changes) {
      const line = (target.nodeType === 1 ? target : target.parentElement)?.closest("[role=alert], .form-error");
      if (line) line.dataset.labSaid = String(Number(line.dataset.labSaid ?? 0) + 1);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true }) ?? true;
  const things = [];
  for (const node of document.querySelectorAll(wanted)) {
    const place = seen(node);
    if (!place) continue;
    node.dataset.lab ??= String(document.documentElement.dataset.labNext = Number(document.documentElement.dataset.labNext ?? 0) + 1);
    const notes = (node.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean);
    things.push({
      lab: node.dataset.lab, tag: node.tagName.toLowerCase(), ...place, form: node.form ? forms.indexOf(node.form) : -1,
      name: node.name ?? "", type: node.type ?? "", complete: node.autocomplete ?? "", value: node.value ?? "", required: node.required === true,
      isChecked: node.checked === true, options: node.tagName === "SELECT" ? [...node.options].map((one) => one.value) : [],
      text: node.matches("input, select, textarea") ? [...node.labels ?? []].map(textOf).join(" ") || node.getAttribute("aria-label") || "" : textOf(node),
      spoken: node.getAttribute("aria-label") ?? "", href: node.tagName === "A" ? node.getAttribute("href") : "",
      said: `${node.dataset.lab} ${node.dataset.labSaid ?? 0} ${textOf(node)}`, isMessage: node.matches("[role=alert], .form-error, .signup-held"), isInvalid: node.getAttribute("aria-invalid") === "true",
      notes: notes.map(textOf).filter(Boolean), fillable: node.matches("input:not([type=hidden], [type=file], [type=search]), select, textarea") && !node.disabled && !node.readOnly,
      kind: node.form?.dataset.form ?? "", focusable: node.matches("a[href], button, input, select, textarea") && !node.disabled,
    });
  }
  return { things, high: innerHeight, path: location.pathname, isMember: Boolean(document.querySelector("#account-actions .nav-account")) };
}

class GaveUp extends Error {}

class Walk {
  clock = 0;
  walls = [];
  tries = 0;
  message = null;

  constructor(who, person) {
    this.who = who;
    this.person = person;
    this.page = person.page;
    this.names = [...who.names];
    this.passwords = [...who.passwords];
    this.join = wordsFor(JOIN_KEYS, who.language);
    this.signIn = wordsFor(SIGN_IN_KEYS, who.language);
    this.hears = who.hands === "screen reader";
  }

  spend(seconds) {
    this.clock += seconds * this.who.pace;
    if (this.clock > PATIENCE_S) this.giveUp("took too long");
  }

  wall(what) {
    this.walls.push(what);
  }

  giveUp(why) {
    this.wall(why);
    throw new GaveUp(why);
  }

  async look() {
    for (let tries = 0; ; tries += 1) {
      try {
        return await this.page.evaluate(lookAround);
      } catch (error) {
        // The page was just moving on.
        if (tries > 20) throw error;
        await this.page.waitForTimeout(100);
      }
    }
  }

  /** Looks until there's something; the wait is time they spend. Answers null when it never comes. */
  async until(find, limit = LOAD_MS) {
    const began = Date.now();
    for (;;) {
      const view = await this.look();
      const found = find(view);
      if (found || Date.now() - began > limit) {
        this.clock += (Date.now() - began) / 1000;
        return found || null;
      }
      await this.page.waitForTimeout(60);
    }
  }

  can = (thing) => this.hears || thing.inView;

  /**
   * The app draws over the first screen while somebody is still reading it. This
   * machine is quicker than any reader, so it waits for the page to hold still;
   * only what's longer than their thinking counts.
   */
  async settle() {
    const began = Date.now();
    await this.page.waitForFunction(() => {
      const now = document.body?.innerText.length ?? 0;
      const kept = window.labStill;
      if (!kept || kept.now !== now || document.readyState !== "complete" || !document.querySelector("#account-actions")?.childElementCount) {
        window.labStill = { now, since: performance.now() };
        return false;
      }
      return performance.now() - kept.since > 250;
    }, null, { timeout: LOAD_MS, polling: 50 }).catch(() => {});
    this.clock += Math.max(0, (Date.now() - began) / 1000 - THINK);
  }

  /** Brings something onto the screen the way they would, and moves to it. */
  async reach(thing) {
    const box = this.page.locator(`[data-lab="${thing.lab}"]`);
    const { things, high } = await this.look();
    const now = things.find(({ lab }) => lab === thing.lab) ?? thing;
    if (this.who.hands === "touch" || this.who.hands === "mouse") {
      const screens = now.inView ? 0 : Math.abs(now.top - high / 3) / high;
      this.spend(Math.ceil(screens) * SCROLL + (now.type === "text" || now.type === "password" ? POINT * 0.7 : POINT));
    } else {
      const order = things.filter((one) => one.focusable);
      const from = order.findIndex(({ lab }) => lab === this.at);
      this.spend(TAB * Math.min(25, Math.max(1, Math.abs(order.findIndex(({ lab }) => lab === thing.lab) - from))));
    }
    this.at = thing.lab;
    if (!now.inView) await box.evaluate((node) => node.scrollIntoView({ block: "center" })).catch(() => {});
    return box;
  }

  async press(thing, isAgain = false) {
    const box = await this.reach(thing);
    // Drawn anew meanwhile: the same button is somewhere else now.
    if (!isAgain && await box.count() === 0) {
      const same = (await this.look()).things.find((one) => one.tag === thing.tag && one.text === thing.text && one.href === thing.href);
      return same ? this.press(same, true) : this.giveUp(`"${thing.text}" went away`);
    }
    if (this.who.hands === "touch") await box.tap({ timeout: 4000 });
    else if (this.who.hands === "mouse") await box.click({ timeout: 4000 });
    else {
      await box.focus();
      await this.page.keyboard.press("Enter");
    }
    return null;
  }

  async type(thing, text) {
    const box = await this.reach(thing);
    this.spend(text.length * LETTER[this.who.hands]);
    await box.fill(text);
  }

  // ---- finding the way in --------------------------------------------------------------

  isJoin = ({ text, spoken }) => this.join.has(text) || this.join.has(spoken);
  isSignIn = ({ text, spoken }) => this.signIn.has(text) || this.signIn.has(spoken);

  async findDoor() {
    const pressable = ({ tag }) => tag === "a" || tag === "button";
    this.spend(THINK);
    await this.until(({ things }) => things.length > 0);
    await this.settle();
    for (let screens = 0; screens < 5; screens += 1) {
      const door = await this.until(({ things }) => {
        const mine = things.filter((thing) => pressable(thing) && this.can(thing));
        return mine.find(this.isJoin) ?? mine.find(this.isSignIn);
      }, screens === 0 ? LOAD_MS : 200);
      if (door) {
        if (!this.isJoin(door)) this.wall("nothing says sign up");
        this.spend(THINK);
        await this.press(door);
        return;
      }
      this.spend(SCROLL);
      await this.page.evaluate(() => scrollBy(0, innerHeight * 0.8));
    }
    this.giveUp("no way in found");
  }

  // ---- the form --------------------------------------------------------------------------

  /** The form they think is for them: by its words, or simply the first one with boxes. */
  chooseForm(view) {
    const boxes = view.things.filter(({ fillable, form }) => fillable && form >= 0);
    const forms = [...new Set(boxes.map(({ form }) => form))].filter((form) => boxes.some((box) => box.form === form && box.type === "password"));
    if (forms.length === 0) return null;
    const isForJoining = (form) => view.things.some((thing) => thing.form === form && thing.tag === "button" && this.isJoin(thing));
    if (this.who.looks === "boxes" && !this.learned) return forms.find((form) => boxes.some((box) => box.form === form && this.can(box))) ?? forms[0];
    return forms.find(isForJoining) ?? null;
  }

  /** A stated rule helps only where it can be read. */
  knowsRule = (box) => box.notes.some((note) => understand(note, this.who).read);

  async fillName(box) {
    if (this.knowsRule(box) && !NAME_FITS.test(this.names[0])) {
      this.spend(THINK);
      this.names.shift();
    }
    // The form may tidy up what they typed, so it's about what they meant.
    if (box.value && this.meant === this.names[0]) return;
    await this.type(box, this.names[0]);
    this.meant = this.names[0];
  }

  async fillPassword(box) {
    if (this.knowsRule(box) && this.passwords[0].length < PASSWORD_FITS) {
      this.spend(THINK);
      this.passwords.shift();
    }
    if (box.value !== this.passwords[0]) await this.type(box, this.passwords[0]);
  }

  async choose(box, value, seconds) {
    if (box.value === value) {
      this.spend(THINK / 2);
      return;
    }
    if (!box.options.includes(value)) this.giveUp(`${box.name} can't be answered`);
    const list = await this.reach(box);
    this.spend(seconds);
    await list.selectOption(value);
  }

  async fill(form) {
    const done = new Set();
    for (;;) {
      const { things } = await this.look();
      const box = things.find((thing) => thing.form === form && thing.fillable && !done.has(thing.lab));
      if (!box) return;
      done.add(box.lab);
      const { name, type } = box;
      if (box.text) this.spend(Math.min(12, words(box.text)) * WORD + box.notes.reduce((sum, note) => sum + words(note), 0) * WORD);
      if (type === "password") await this.fillPassword(box);
      else if (box.complete === "username" || name === "username") await this.fillName(box);
      else if (name === "birthMonth") await this.choose(box, String(this.who.birth.month), 2.2);
      else if (name === "birthYear") await this.choose(box, String(this.who.birth.year), 3);
      else if (/country/i.test(name)) await this.choose(box, this.who.country, 4);
      else if (name === "region") await this.choose(box, { Texas: "TX", California: "CA", "New York": "NY" }[this.who.region], 3.5);
      else if (type === "checkbox") {
        if (box.required && !box.isChecked) await (await this.reach(box)).check();
      } else if (box.required && !box.value) this.giveUp(`doesn't know what to put in "${box.text}"`);
    }
  }

  /** What stands in the way after pressing the button: the browser's own bubble, or null when it was sent. */
  bubble = (form) => this.page.evaluate((index) => {
    const form = document.forms[index];
    // They may be on the next page already, where another form has that place.
    const bad = form?.querySelector("input[type=password], input[name=password]") && form.querySelector("input:invalid, select:invalid, textarea:invalid");
    if (!bad) return null;
    const { customError, valueMissing, tooShort } = bad.validity;
    return { name: bad.name, text: bad.validationMessage, isOwn: customError, isClear: customError || valueMissing || tooShort || Boolean(bad.title) };
  }, form).catch(() => null);

  /** The line that tells them what's wrong, if they notice it. */
  async notice(before) {
    const isNew = (thing) => thing.isMessage && thing.text && !before.has(thing.said);
    const any = await this.until((view) => (view.isMember ? "in" : view.things.find((thing) => isNew(thing) && this.can(thing)) ?? view.things.find(isNew)), LOAD_MS);
    if (!any || any === "in") return any;
    // A moment later it may have moved into view.
    const { things } = await this.look();
    const now = things.find(({ lab }) => lab === any.lab) ?? any;
    if (this.can(now)) return now;
    this.wall("the reason is off the screen");
    // Nothing seems to happen, so they press again, and then look around.
    this.spend(4 + THINK + POINT);
    this.spend(Math.ceil(Math.abs(now.top) / 700) * SCROLL + THINK);
    if (this.who.gives <= 2) this.giveUp("nothing happened after the button");
    return now;
  }

  fix(about, read, invalid) {
    const nextName = () => { this.names = this.names.length > 1 ? this.names.slice(1) : [`${this.names[0]}_${this.tries}7`.slice(-24)]; };
    const nextPassword = () => { this.passwords = this.passwords.length > 1 ? this.passwords.slice(1) : [`${this.passwords[0]}-${this.tries}`]; };
    if (read && about === "wrong sign-in") this.learned = true;
    else if (read && about.startsWith("name")) nextName();
    else if (read && about === "password") nextPassword();
    else if (read) return;
    // They can't read it, but a marked box still says where to look.
    else if (invalid === "username") nextName();
    else if (invalid === "password") nextPassword();
    else if (this.tries % 2) nextPassword();
    else nextName();
  }

  async signUp() {
    // The page loads, and they see boxes to fill in.
    const ready = await this.until((view) => view.isMember || this.chooseForm(view) !== null || view.things.some((thing) => thing.isMessage && thing.text), LOAD_MS);
    if (!ready) this.giveUp("no form to fill in");
    this.spend(THINK);
    await this.settle();
    for (this.tries = 1; this.tries <= this.who.gives; this.tries += 1) {
      const view = await this.look();
      const form = this.chooseForm(view) ?? await this.toOtherForm(view);
      if (form === null) return false;
      const before = new Set(view.things.filter(({ isMessage }) => isMessage).map(({ said }) => said));
      const top = view.things.find((thing) => thing.form === form);
      if (top && !this.can(top)) {
        this.wall("the form starts off the screen");
        this.spend(THINK);
      }
      await this.fill(form);
      const button = (await this.look()).things.find((thing) => thing.form === form && thing.tag === "button" && thing.type === "submit");
      if (!button) this.giveUp("no button to send it");
      this.name = await this.page.evaluate((index) => document.forms[index]?.elements.username?.value, form).catch(() => null) ?? this.name;
      await this.press(button);
      const bubble = await this.bubble(form);
      if (bubble) {
        const { about, read } = bubble.isOwn ? understand(bubble.text, this.who) : { about: "", read: bubble.isClear };
        this.wall(`stopped at ${bubble.name}`);
        this.spend(THINK + 2);
        this.fix(about && about !== "something" ? about : { username: "name shape", password: "password" }[bubble.name] ?? "something", read, bubble.name);
        continue;
      }
      const line = await this.notice(before);
      if (line === "in") return true;
      if (!line) this.giveUp("no answer");
      this.spend(words(line.text) * WORD + THINK);
      const { about, read } = understand(line.text, this.who);
      this.message = { text: line.text, about, read };
      if (!read) this.wall(`can't read: ${about}`);
      else if (about === FINAL) return false;
      else this.wall(about);
      const invalid = (await this.look()).things.find((thing) => thing.isInvalid)?.name;
      this.fix(about, read, invalid);
    }
    return this.giveUp("ran out of tries");
  }

  /** They're told they can't join before they typed anything. */
  isTurnedAway({ things }) {
    const said = things.filter((thing) => thing.isMessage && thing.text && this.can(thing)).map(({ text }) => ({ text, ...understand(text, this.who) })).find(({ about }) => about === FINAL);
    if (said) this.message = said;
    return Boolean(said);
  }

  /** The sign-up isn't on this page, or not where they looked: down the page, or through a link. */
  async toOtherForm(view) {
    if (this.isTurnedAway(view)) return null;
    const link = view.things.find((thing) => thing.tag === "a" && this.isJoin(thing));
    if (!link) this.giveUp(view.things.some((thing) => thing.isMessage && thing.text) ? "only a message, no form" : "no sign-up form found");
    this.spend(THINK);
    await this.press(link);
    const form = await this.until((next) => (this.chooseForm(next) === null ? null : { form: this.chooseForm(next) }));
    return form ? form.form : this.giveUp("no sign-up form found");
  }

  // ---- the first post ------------------------------------------------------------------------

  async post(text) {
    this.at = undefined;
    const box = await this.until(({ things }) => things.find(({ tag, name, kind }) => tag === "textarea" && name === "body" && (kind === "post-create" || kind === "reply")));
    if (!box) this.giveUp("nowhere to write");
    this.spend(THINK);
    await this.settle();
    Object.assign(box, (await this.look()).things.find((thing) => thing.tag === "textarea" && thing.kind === box.kind));
    // Every screen they pass on the way down gets a look.
    if (!this.can(box)) {
      this.wall("the writing box is off the screen");
      this.spend(Math.max(1, Math.round(box.top / (await this.look()).high)) * THINK);
    }
    await this.type(box, text);
    const button = (await this.look()).things.find((thing) => thing.form === box.form && thing.tag === "button" && thing.type === "submit");
    const before = new Set((await this.look()).things.filter(({ isMessage }) => isMessage).map(({ said }) => said));
    await this.press(button);
    const answer = await this.until(({ things }) => things.find((thing) => thing.isMessage && thing.text && !before.has(thing.said)) ??
      (things.some((thing) => thing.lab === box.lab && thing.value === text) ? null : "sent"));
    if (answer !== "sent") this.giveUp(`the post didn't go out: ${answer?.text ?? "no answer"}`);
    this.spend(THINK);
  }
}

// ---- where they come from ---------------------------------------------------------------------

const BLOCK_PAGE = "<!doctype html><title>Blocked</title><h1>Sorry, you have been blocked</h1>";

/** The connection's own part: how slow it is, the country it seems to be in, and a country the owner closed. */
async function connect(person, who) {
  const net = NETS[who.net];
  if (net) {
    const kept = new Set();
    let free = 0;
    await person.context.route(() => true, async (route) => {
      const url = route.request().url();
      if (!kept.has(url)) {
        if (/\.(?:js|css|json|woff2|svg)(?:\?|$)/.test(url)) kept.add(url);
        free = Math.max(free, Date.now()) + net.each;
        const until = free + net.wait;
        await new Promise((done) => { setTimeout(done, until - Date.now()); });
      }
      return route.fallback();
    });
  }
  const isClosed = who.refused === "closed country";
  await person.context.route(/\/api\/auth\/(?:consent|register)$/, async (route) => {
    if (isClosed) return route.fulfill({ status: 403, contentType: "text/html", body: BLOCK_PAGE });
    if (!route.request().url().endsWith("consent")) return route.fallback();
    // Browsers know every *.localhost, the computer's own name lookup doesn't always.
    const url = new URL(route.request().url());
    const { host } = url;
    url.hostname = "127.0.0.1";
    const answer = await route.fetch({ url: url.href, headers: { ...await route.request().allHeaders(), host } });
    return route.fulfill({ response: answer, json: { ...await answer.json(), country: who.country } });
  });
}

// Too long stays too long, and a space at the end stays there.
const tagged = (name, tag) => (name.length > 24 ? name : name.slice(0, 24 - tag.length)).replace(/\s*$/, (end) => tag + end);

/**
 * One newcomer's visit. places: the addresses of a "post", a "reply" and so on; tag: makes their name
 * theirs alone. Answers what became of them; nothing about them stays anywhere.
 */
export async function visit(who, { places = {}, tag = "", pictures = "" } = {}) {
  const own = { ...who, names: who.names.map((name) => (tag && name.length > 2 && !who.exact ? tagged(name, tag) : name)) };
  const person = await Person.open(who.id, undefined, { locale: who.language, ...DEVICES[who.device] });
  const walk = new Walk(own, person);
  const text = `${who.post} ${tag}`.trim();
  let ended = "posted";
  let joinedAfter = null;
  try {
    await connect(person, own);
    const began = Date.now();
    await person.page.goto(process.env.E2E_BASE_URL + (places[who.from] ?? who.from), { waitUntil: "commit" });
    walk.clock += (Date.now() - began) / 1000;
    await walk.findDoor();
    if (await walk.signUp()) {
      joinedAfter = walk.clock;
      await walk.post(text);
    } else ended = "refused";
  } catch (error) {
    ended = error instanceof GaveUp ? "gave up" : `broke: ${String(error.message).split("\n")[0]}`;
  } finally {
    if (pictures && ended !== "posted") await person.page.screenshot({ path: join(pictures, `${who.id}.png`) }).catch(() => {});
    await person.close();
  }
  const name = (walk.name ?? walk.names[0]).toLowerCase();
  const [{ rows }] = await changeRows(["SELECT u.id, (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id) AS posts FROM users u WHERE u.username_key = ? AND u.role <> 'admin'", name]);
  const [joined, posted] = [rows.length > 0, Number(rows[0]?.posts) > 0];
  return {
    id: who.id, language: who.language, device: who.device, hands: who.hands, net: who.net, from: who.from, looks: who.looks, shouldBeRefused: who.refused,
    joined, posted, ended, tries: walk.tries, seconds: Math.round(walk.clock), joinedAfter: joinedAfter && Math.round(joinedAfter),
    toldWhy: walk.message?.about === FINAL && walk.message.read, walls: walk.walls,
  };
}

// ---- the score ----------------------------------------------------------------------------------

const share = (part, whole) => (whole ? Math.round((1000 * part) / whole) / 10 : 0);
const middle = (numbers) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? null;
const tally = (list) => Object.fromEntries(Object.entries(list.reduce((sums, one) => ({ ...sums, [one]: (sums[one] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]));

export function score(visits) {
  const [welcome, unwelcome] = [visits.filter((one) => !one.shouldBeRefused), visits.filter((one) => one.shouldBeRefused)];
  const posted = welcome.filter((one) => one.posted);
  return {
    newcomers: welcome.length,
    joined: share(welcome.filter((one) => one.joined).length, welcome.length),
    posted: share(posted.length, welcome.length),
    withinAMinute: share(posted.filter((one) => one.seconds <= 60).length, welcome.length),
    middleSeconds: middle(posted.map((one) => one.seconds)),
    slowestTenth: [...posted.map((one) => one.seconds)].sort((a, b) => a - b)[Math.floor(posted.length * 0.9)] ?? null,
    firstTry: share(welcome.filter((one) => one.joined && one.tries === 1).length, welcome.length),
    toRefuse: unwelcome.length,
    refused: share(unwelcome.filter((one) => !one.joined).length, unwelcome.length),
    refusedAndToldWhy: share(unwelcome.filter((one) => !one.joined && one.toldWhy).length, unwelcome.length),
    walls: tally(welcome.flatMap((one) => [...new Set(one.walls)])),
    gaveUpAt: tally(welcome.filter((one) => !one.posted).map((one) => one.walls.at(-1) ?? one.ended)),
    broke: visits.filter((one) => one.ended.startsWith("broke")).map(({ id, ended }) => `${id}: ${ended}`).slice(0, 20),
  };
}
