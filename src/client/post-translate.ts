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

// Auto-translated posts (owner ask 2026-12-15; it replaces read aloud). A
// post card whose body the on-device detector (lang-detect.js) reads as a
// language other than the interface's asks the worker for a translation
// (GET /api/posts/:id/translation, api/post-translations.ts) once the card
// scrolls near the screen, swaps the translated body in, and adds a note:
// "Translated from Spanish · Show original". The button flips between the
// two; both stay in the page, the one not shown carries `hidden`. Posts in
// the reader's language never leave the browser. The card's raw body
// (article.postBody) is never changed, so editing, quoting and "save as
// text" keep the original. Off for everyone with the "translate" module;
// off for one reader with the auto-translate switch (auto-translate-pref.ts),
// which lives on every translated note and in Settings.
//
// On-device (translation_on_device, off by default): when the forum has it on
// and this browser has models for the pair (on-device-translate.ts), the post
// is translated right here and never sent anywhere; the note then says so.
// Any other pair, or an on-device run that fails, keeps the server path.
import { api, fieldOf } from "./api.ts";
import { AUTO_TRANSLATE_EVENT, autoTranslateOn, setAutoTranslate } from "./auto-translate-pref.ts";
import { currentLocale, t } from "./i18n.ts";
import { detectLanguage } from "./lang-detect.ts";
import { siteModuleOn } from "./site-modules.ts";
import { modelLanguage } from "./translate-languages.ts";
import { deviceLanguage, onDeviceTranslator, type OnDeviceTranslator } from "./on-device-translate.ts";

export const TRANSLATE_CONCURRENCY = 2;
export const TRANSLATE_ROOT_MARGIN = "400px";

export interface Translation {
  body: string;
  from: string;
  to: string;
  /** Made on this device (on-device-translate.ts), not by the server. */
  onDevice?: boolean;
}

type TranslationRequest = (path: string) => Promise<unknown>;
type RenderInto = (target: HTMLElement, body: string) => void;

export interface AutoTranslateOptions {
  locale?: string;
  request?: TranslationRequest;
  detect?: (body: string) => Promise<string | null>;
  moduleOn?: (id: string) => boolean;
  /** Is auto-translate on for this reader? (auto-translate-pref.ts) */
  enabled?: () => boolean;
  /** The on-device translator (on-device-translate.ts). */
  onDevice?: OnDeviceTranslator;
}

interface QueueItem {
  task: () => unknown;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

// The language's name in the reader's language ("Spanish", "espagnol"),
// falling back to its code.
export function languageName(code: string, locale: string = currentLocale()): string {
  try {
    const names = new Intl.DisplayNames([locale], { type: "language" });
    return names.of(code) || code;
  } catch {
    return code;
  }
}

// A tiny queue, so a long thread asks a couple of posts at a time.
let running = 0;
const waiting: QueueItem[] = [];
function enqueue(task: () => unknown): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    waiting.push({ task, resolve, reject });
    pump();
  });
}
function pump(): void {
  while (running < TRANSLATE_CONCURRENCY && waiting.length) {
    const item = waiting.shift();
    if (!item) break;
    const { task, resolve, reject } = item;
    running += 1;
    Promise.resolve().then(task).then(resolve, reject).finally(() => {
      running -= 1;
      pump();
    });
  }
}

// A short fingerprint of the body (FNV-1a), so an edited post asks again.
function bodyKey(body: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < body.length; index += 1) {
    hash = Math.imul(hash ^ body.charCodeAt(index), 0x01000193) >>> 0;
  }
  return body.length + "." + hash.toString(36);
}

// Answers per post, body and language pair, for this page load only.
// Only a reply with all three strings counts as a translation.
function readTranslation(result: unknown): Translation | null {
  const translation = fieldOf(result, "translation");
  const body = fieldOf(translation, "body");
  const from = fieldOf(translation, "from");
  const to = fieldOf(translation, "to");
  if (typeof body !== "string" || typeof from !== "string" || typeof to !== "string") return null;
  return { body, from, to };
}

const answers = new Map<string, Promise<Translation | null>>();
export function fetchTranslation(
  postId: number | string,
  body: string,
  from: string,
  to: string,
  request: TranslationRequest = api,
): Promise<Translation | null> {
  const key = postId + ":" + from + ":" + to + ":" + bodyKey(body);
  let answer = answers.get(key);
  if (!answer) {
    const path = "/api/posts/" + Number(postId) + "/translation?from=" + encodeURIComponent(from)
      + "&to=" + encodeURIComponent(to);
    const pending = enqueue(() => request(path)).then(readTranslation, () => null);
    answers.set(key, pending);
    // A failed or empty answer may be retried on the next render.
    void pending.then((translation) => { if (!translation) answers.delete(key); });
    answer = pending;
  }
  return answer;
}

// On-device first when the forum has it on and the pair has models here;
// otherwise (or if the device run fails) the server, exactly as before.
// Device answers are kept per post, body and pair for this page load.
const deviceAnswers = new Map<string, Promise<Translation | null>>();
export async function translatePost(
  postId: number | string,
  body: string,
  from: string,
  to: string,
  { request = api, onDevice = onDeviceTranslator, locale = currentLocale() }:
    { request?: TranslationRequest; onDevice?: OnDeviceTranslator; locale?: string } = {},
): Promise<Translation | null> {
  const deviceFrom = deviceLanguage(from);
  const deviceTo = deviceLanguage(locale) ?? deviceLanguage(to);
  if (deviceFrom && deviceTo && deviceFrom !== deviceTo && await onDevice.canTranslate(deviceFrom, deviceTo)) {
    const key = postId + ":" + deviceFrom + ":" + deviceTo + ":" + bodyKey(body);
    let answer = deviceAnswers.get(key);
    if (!answer) {
      const pending = onDevice.translate(body, deviceFrom, deviceTo).then(
        (out): Translation | null => (out ? { body: out, from, to, onDevice: true } : null),
        () => null,
      );
      deviceAnswers.set(key, pending);
      void pending.then((translation) => { if (!translation) deviceAnswers.delete(key); });
      answer = pending;
    }
    const translation = await answer;
    if (translation) return translation;
  }
  return fetchTranslation(postId, body, from, to, request);
}

const setShown = (nodes: readonly HTMLElement[], shown: boolean): void => {
  for (const node of nodes) node.hidden = !shown;
};

// Auto-translate off switch (2026-12-20): every card that found a foreign
// post registers here, so flipping the switch on one card (or in Settings)
// updates every card on the page at once. Turning it off puts each original
// back and makes no further translation calls; turning it on asks again
// (answers already fetched this page load come from the `answers` map).
interface LiveCard {
  readonly anchor: HTMLElement;
  goOff(): void;
  goOn(): void;
}
const liveCards = new Set<LiveCard>();

/** Paint the switch's state onto every live card. */
export function applyAutoTranslateChoice(on: boolean): void {
  for (const card of [...liveCards]) {
    if (card.anchor.isConnected === false) {
      liveCards.delete(card);
      continue;
    }
    if (on) card.goOn();
    else card.goOff();
  }
}

function flipAutoTranslate(on: boolean): void {
  applyAutoTranslateChoice(on);
  void setAutoTranslate(on);
}

let listening = false;
function listenForChoice(): void {
  if (listening || typeof globalThis.addEventListener !== "function") return;
  listening = true;
  globalThis.addEventListener(AUTO_TRANSLATE_EVENT, (event) => {
    const on = (event as CustomEvent<{ on?: unknown }>).detail?.on;
    if (typeof on === "boolean") applyAutoTranslateChoice(on);
  });
}

function textButton(document: Document, className: string, text: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = text;
  button.addEventListener("click", (event) => {
    event.preventDefault();
    onClick();
  });
  return button;
}

// The note under a translated body, with its toggle and the off switch.
function createNote(
  document: Document,
  from: string,
  originals: readonly HTMLElement[],
  translated: readonly HTMLElement[],
  onDevice = false,
): HTMLElement {
  const note = document.createElement("p");
  note.className = "post-translation-note";
  const label = document.createElement("span");
  label.className = "post-translation-label";
  // Says plainly that a machine wrote this version (AI transparency).
  label.textContent = t(onDevice ? "autoTranslate.translatedOnDevice" : "autoTranslate.translatedByAi", { language: languageName(from) });
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "button button-quiet post-translation-toggle";
  const show = (original: boolean): void => {
    setShown(originals, original);
    setShown(translated, !original);
    toggle.setAttribute("aria-pressed", String(original));
    toggle.textContent = original ? t("render.showTranslation") : t("render.showOriginal");
  };
  toggle.addEventListener("click", (event) => {
    event.preventDefault();
    show(toggle.getAttribute("aria-pressed") !== "true");
  });
  const off = textButton(document, "button button-quiet post-translation-off", t("autoTranslate.turnOff"), () => flipAutoTranslate(false));
  note.append(label, document.createTextNode(" · "), toggle, document.createTextNode(" · "), off);
  show(false);
  return note;
}

// The quiet line a foreign post gets while auto-translate is off. It makes
// no request; its button turns the switch back on for every card.
export function createOffNote(document: Document, from: string): HTMLElement {
  const note = document.createElement("p");
  // Same class as the translated note, so an open edit form hides it too
  // (render.js matches the class name exactly).
  note.className = "post-translation-note";
  note.dataset.autoTranslate = "off";
  const label = document.createElement("span");
  label.className = "post-translation-label";
  label.textContent = t("autoTranslate.offNote", { language: languageName(from) });
  const on = textButton(document, "button button-quiet post-translation-on", t("autoTranslate.turnOn"), () => flipAutoTranslate(true));
  note.append(label, document.createTextNode(" · "), on);
  return note;
}

interface Painted {
  note: HTMLElement;
  translated: HTMLElement[];
  originals: HTMLElement[];
}

function paintTranslation(
  document: Document,
  nodes: readonly HTMLElement[],
  translation: Translation | null | undefined,
  renderInto: RenderInto,
): Painted | null {
  const last = nodes[nodes.length - 1];
  if (!last?.parentNode || !translation?.body) return null;
  const holder = document.createElement("div");
  renderInto(holder, translation.body);
  // renderInto paints HTML blocks only.
  const translated = Array.from(holder.children as HTMLCollectionOf<HTMLElement>);
  if (!translated.length) return null;
  for (const node of translated) node.setAttribute("lang", translation.to);
  // Blocks the original render left hidden (a diagram's source) stay hidden.
  const originals = nodes.filter((node) => !node.hidden);
  const note = createNote(document, translation.from, originals, translated, translation.onDevice === true);
  last.after(...translated, note);
  return { note, translated, originals };
}

// Swaps the translated body in after `nodes` (the rendered original blocks,
// in order, all children of one parent). renderInto(target, body) paints
// body blocks into target exactly like the original.
export function applyTranslation(
  document: Document,
  nodes: readonly HTMLElement[],
  translation: Translation | null | undefined,
  renderInto: RenderInto,
): HTMLElement | null {
  return paintTranslation(document, nodes, translation, renderInto)?.note ?? null;
}

function whenNearScreen(element: Element, run: () => void): void {
  const Observer = globalThis.IntersectionObserver;
  if (typeof Observer !== "function") {
    run();
    return;
  }
  const observer = new Observer((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    run();
  }, { rootMargin: TRANSLATE_ROOT_MARGIN });
  observer.observe(element);
}

interface CardContext {
  document: Document;
  nodes: readonly HTMLElement[];
  renderInto: RenderInto;
  postId: number;
  body: string;
  from: string;
  to: string;
  request: TranslationRequest;
  enabled: () => boolean;
  onDevice: OnDeviceTranslator;
  locale: string;
}

// One foreign post's card: shows the translation or the off line, and
// follows the switch both ways.
function registerCard(context: CardContext): LiveCard {
  const { document, nodes, renderInto, postId, body, from, to, request, enabled, onDevice, locale } = context;
  const last = nodes[nodes.length - 1] as HTMLElement;
  let painted: Painted | null = null;
  let offNote: HTMLElement | null = null;
  let asking = false;
  const showOff = (): void => {
    if (offNote) return;
    offNote = createOffNote(document, from);
    last.after(offNote);
  };
  const translate = async (): Promise<void> => {
    if (painted || asking) return;
    asking = true;
    try {
      const translation = await translatePost(postId, body, from, to, { request, onDevice, locale });
      // The switch may have flipped while the answer was on its way.
      if (!enabled()) {
        showOff();
        return;
      }
      if (translation && !painted) painted = paintTranslation(document, nodes, translation, renderInto);
    } finally {
      asking = false;
    }
  };
  const card: LiveCard = {
    anchor: last,
    goOff() {
      if (painted) {
        for (const node of painted.translated) node.remove();
        painted.note.remove();
        setShown(painted.originals, true);
        painted = null;
      }
      if (!asking) showOff();
    },
    goOn() {
      if (offNote) {
        offNote.remove();
        offNote = null;
      }
      void translate().catch(() => { /* the post stays as written */ });
    },
  };
  liveCards.add(card);
  if (enabled()) card.goOn();
  else showOff();
  return card;
}

// The render hook (render.js createPostCard). Never throws; a post that
// can't be translated simply stays as written. With auto-translate off
// (auto-translate-pref.ts) a foreign post gets the quiet off line and the
// server is never asked.
export function attachAutoTranslate(
  document: Document,
  article: Element,
  post: { id?: unknown; body?: unknown } | null | undefined,
  nodes: readonly HTMLElement[] | null | undefined,
  renderInto: RenderInto,
  {
    locale = currentLocale(), request = api, detect = detectLanguage, moduleOn = siteModuleOn,
    enabled = autoTranslateOn, onDevice = onDeviceTranslator,
  }: AutoTranslateOptions = {},
): void {
  try {
    const body = String(post?.body ?? "");
    const to = modelLanguage(locale);
    const postId = Number(post?.id);
    if (!moduleOn("translate") || !to || !body.trim() || !postId || !nodes?.length) return;
    listenForChoice();
    whenNearScreen(article, async () => {
      try {
        const from = modelLanguage(await detect(body));
        if (!from || from === to) return;
        registerCard({ document, nodes, renderInto, postId, body, from, to, request, enabled: () => enabled(), onDevice, locale });
      } catch {
        // The post stays as written.
      }
    });
  } catch {
    // The post stays as written.
  }
}
