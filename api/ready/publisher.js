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
// Keeps the ready-made files in step with the forum (docs/ready-pages.md).
//
// One look (`look()`): read the change log, take away every file that mentions
// something hidden or removed and publish that FIRST, then make pages that are
// missing or behind and publish those. Taking a file away is always safe (the
// Worker answers that address, as before there were files); leaving one isn't.
// So whenever anything is unclear, everything goes.
//
// What is told to the outside, in this order, so that a crash at any point
// can't leave a file up that this doesn't know about:
//   1. save what's about to be up   2. publish   3. save that it is up
//
// Search is made from the same pages (search-files.js): a thread is in it only
// while its page has a file, and leaves it in the same publish. So whatever
// takes a page away takes it out of search too.
//
// `store`   load() -> { state, files } or null; readSearch(key) -> bytes or null;
//           save(state, files, changedPaths, { clear, changes }), all of it or
//           nothing: `clear` forgets the search files, `changes` are new ones
// `target`  publish(files, readBody) -> { missing: [hash] } (api/ready/cloudflare-target.js)
// `build`   build(address) and picture(address), like build.js
// `source`  what it asks the forum's database (source.js)
import { filePath } from "./build.js";
import { sha256Hex } from "../core/crypto.js";
import { ANY_MEMBER, memberMention, mentionsOf, wordMention } from "./mentions.js";
import { updateSearch } from "./search-files.js";
import { SEARCH_DIR } from "../../public/js/shared/search-index.js";

// Cloudflare's free plan takes 20,000 in one version. Some room stays for search, which can grow by a thousand at once.
export const MOST_FILES = 18_500;
export const MOST_THREADS = 12_000;
// 12,000 usual threads need about 1,400. Very long ones can need ten times that, and the pages matter more.
export const MOST_SEARCH_FILES = 5_000;
const MOST_PICTURES = 4_000;
const FRESH_WAIT_MS = 30_000; // new posts are published together
// Settings and filtered words are kept in memory for up to 30 s (filterstore.js,
// owner-config.js). A page made sooner could be made by the old ones, and
// nothing would ever take it away.
const SETTLE_MS = 35_000;
const SITEMAP_MS = 60 * 60_000; // it lists every thread, so it costs the most to make
const RETRY_PAGE_MS = 10 * 60_000;
const HASH_CHARS = 32;
const PICTURE = "picture";
const SEARCH = "search";
const THREAD_PAGE = /^\/posts\/(\d+)(?:\.html)?$/;
const threadOf = (path) => Number(THREAD_PAGE.exec(path)?.[1]);
const JSON_TYPE = "application/json; charset=utf-8";
// Word files aren't really this, but Cloudflare only compresses what's on its
// list: https://developers.cloudflare.com/speed/optimization/content/compression/
const WORDS_TYPE = "application/x-protobuf";
const AGAIN_MS = 1_000;

const encoder = new TextEncoder();
const bytesOf = (body) => (typeof body === "string" ? encoder.encode(body) : body);
const newState = () => ({ seen: null, gen: null, stamp: "", wanted: [], isUp: true, upAt: 0, filledAt: 0, restUntil: 0, failed: [], retryAt: 0, sitemapAt: 0, isSitemapOld: false, hasSearch: false, noSearch: false });

function has(sorted, wanted) {
  let [low, high] = [0, sorted.length - 1];
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] === wanted) return true;
    if (sorted[middle] < wanted) low = middle + 1;
    else high = middle - 1;
  }
  return false;
}

/** What one row of the change log takes away: null is everything. */
function mentionsIn({ kind, ref, root, word }) {
  if (kind === "post") return [ref, root].filter(Boolean);
  if (kind === "user") return [ref && memberMention(ref), word && wordMention(word), ANY_MEMBER].filter(Boolean);
  if (kind === "picture" || kind === "tag") return [word && wordMention(word), ref].filter(Boolean);
  if (kind === "fresh" || kind === "presence") return [];
  return null;
}

/** The pages a changed or new post belongs on. */
function pagesOf({ kind, ref, root, word }) {
  if (kind !== "post" && kind !== "fresh") return [];
  const board = word && /^[a-z0-9-]+$/.test(word) ? [`/c/${word}`, `/c/${word}/feed.xml`] : [];
  return ["/", ...board, `/posts/${root ?? ref}`, "/feed.xml"];
}

async function hashOf(type, bytes) {
  const head = encoder.encode(type + "\n");
  const both = new Uint8Array(head.length + bytes.length);
  both.set(head);
  both.set(bytes, head.length);
  return (await sha256Hex(both)).slice(0, HASH_CHARS);
}

export class Publisher {
  #files = new Map(); // path -> { hash, size, type, page, mentions, uses }
  #state = null;
  #bodies = new Map(); // hash -> bytes, only until they're published
  #threads = new Map(); // id -> what search has to hold of it, or null, until that's saved
  #clearSearch = false;

  constructor({ store, target, build, source, now = Date.now, pagesPerLook = 24, atOnce = 1, report = () => {}, search = updateSearch }) {
    Object.assign(this, { store, target, build, source, now, pagesPerLook, atOnce, report, search });
  }

  async #load() {
    if (this.#state) return;
    const stored = await this.store.load();
    this.#files = stored?.files ?? new Map();
    this.#state = { ...newState(), ...stored?.state };
  }

  /** The newest change that's dealt with: what it hid is gone from the files. */
  get seen() {
    return this.#state?.seen ?? 0;
  }

  get size() {
    return this.#files.size;
  }

  // ---- taking away

  #remove(path) {
    this.#files.delete(path);
    const thread = threadOf(path);
    if (thread) this.#threads.set(thread, null);
  }

  #dropSearch() {
    for (const [path, { page }] of this.#files) if (page === SEARCH) this.#files.delete(path);
    this.#threads.clear();
    this.#clearSearch = true;
    this.#state.hasSearch = false;
  }

  #drop(isGone) {
    const paths = new Set();
    for (const [path, file] of this.#files) if (isGone(file)) paths.add(path);
    if (paths.size) this.#dropPictures(paths);
    return paths;
  }

  // A picture stays only while a page that stays shows it.
  #dropPictures(gone) {
    const used = new Set();
    for (const [path, { uses }] of this.#files) if (!gone.has(path)) for (const use of uses ?? []) used.add(use);
    for (const [path, { page }] of this.#files) if (page === PICTURE && !used.has(path)) gone.add(path);
  }

  #want(addresses, first = false) {
    const wanted = new Set(first ? [...addresses, ...this.#state.wanted] : [...this.#state.wanted, ...addresses]);
    this.#state.wanted = [...wanted];
  }

  /**
   * Reads the log and takes out of `files` what has to go. Answers { gone: the
   * paths that went, isOpen: whether guests may read at all }.
   */
  async #catchUp() {
    const { head, changes, isOpen, stamp } = await this.source.news(this.#state.seen);
    const state = this.#state;
    const explained = changes.reduce((sum, { bumps }) => sum + bumps, 0);
    const isFirst = state.seen === null;
    const isUnclear = isFirst || !head || stamp !== state.stamp || head.gen - state.gen !== explained || (changes.length > 0 && changes[0].id !== state.seen + 1) || head.id !== (changes.at(-1)?.id ?? state.seen);
    const rows = isUnclear ? [] : await this.source.resolve(changes);
    const groups = rows.map(mentionsIn);
    const all = !isOpen || isUnclear || groups.includes(null);
    const lookedFor = all ? [] : [...new Set(groups.flat())];
    const gone = all ? new Set(this.#files.keys()) : this.#drop(({ mentions }) => lookedFor.some((mention) => has(mentions ?? [], mention)));
    const again = new Set([...gone].map((path) => this.#files.get(path).page).filter((page) => page !== PICTURE && page !== SEARCH));
    for (const path of gone) this.#remove(path);
    Object.assign(state, { seen: head?.id ?? null, gen: head?.gen ?? null, stamp });
    if (all) {
      this.#dropSearch();
      Object.assign(state, { wanted: [], failed: [], filledAt: 0, restUntil: isFirst ? 0 : this.now() + SETTLE_MS, noSearch: false });
    }
    else {
      const behind = rows.flatMap(pagesOf);
      if (behind.length) state.isSitemapOld = true;
      if (gone.size || behind.length) this.#want([...new Set([...behind, ...again])], true);
    }
    return { gone, isOpen };
  }

  // ---- publishing

  async #save(changed) {
    await this.store.save(this.#state, this.#files, changed, { clear: this.#clearSearch, changes: await this.#updateSearch(changed) });
    this.#clearSearch = false;
    this.#threads.clear();
  }

  /** Brings the search files in step with the threads that changed. Adds their paths to `changed`. */
  async #updateSearch(changed) {
    if (!this.#threads.size || this.#state.noSearch) return new Map();
    let changes;
    try {
      const all = [...this.#threads];
      changes = await this.search(async (key) => (this.#clearSearch ? null : this.store.readSearch(key)), { put: all.map(([, thread]) => thread).filter(Boolean), remove: all.filter(([, thread]) => !thread).map(([id]) => id) });
      const paths = new Set([...this.#files].filter(([, { page }]) => page === SEARCH).map(([path]) => path));
      for (const [key, bytes] of changes) if (key.startsWith(SEARCH_DIR)) paths[bytes ? "add" : "delete"](`/${key}`);
      if (paths.size > MOST_SEARCH_FILES) throw new Error(`the search needs too many files: ${paths.size}`);
    } catch (error) {
      // Better no search than one that still has what was hidden. It starts
      // again with the next complete set, after a release at the latest.
      this.report("making the search files failed", error);
      for (const [path, { page }] of this.#files) if (page === SEARCH) changed.add(path);
      this.#dropSearch();
      this.#state.noSearch = true;
      return new Map();
    }
    for (const [key, bytes] of changes) {
      if (!key.startsWith(SEARCH_DIR)) continue;
      const path = `/${key}`;
      changed.add(path);
      const type = key.endsWith(".json") ? JSON_TYPE : WORDS_TYPE;
      if (bytes) this.#files.set(path, { hash: await hashOf(type, bytes), size: bytes.length, type, page: SEARCH });
      else this.#files.delete(path);
    }
    return changes;
  }

  /** What visitors get: half an index would only hide what it doesn't know yet. */
  #ready() {
    return this.#state.hasSearch ? this.#files : new Map([...this.#files].filter(([, { page }]) => page !== SEARCH));
  }

  async #publish(changed) {
    const state = this.#state;
    state.isUp = false;
    await this.#save(changed);
    const searchKeys = new Map([...this.#files].filter(([, { page }]) => page === SEARCH).map(([path, { hash }]) => [hash, path.slice(1)]));
    const readBody = async (hash) => this.#bodies.get(hash) ?? (searchKeys.has(hash) ? this.store.readSearch(searchKeys.get(hash)) : null);
    const { missing, later = [] } = await this.target.publish(this.#ready(), readBody, { check: () => this.source.isStillOurs(state.seen) });
    const madeAgain = new Set();
    if (missing.length) {
      // Nobody has these any more. They weren't published; make them again.
      const lost = new Set(missing);
      const again = new Set();
      for (const [path, file] of this.#files) {
        // A search file isn't lost, its bytes are in the store.
        if (!lost.has(file.hash) || file.page === SEARCH) continue;
        this.#remove(path);
        madeAgain.add(path);
        changed.add(path); // like something taken away: it comes back without a wait
        for (const page of file.page === PICTURE ? this.#pagesUsing(path) : [file.page]) again.add(page);
      }
      this.#want(again, true);
    }
    this.#bodies.clear();
    // Search has to go up again when a page it was made from went, or when some of it didn't fit.
    Object.assign(state, { isUp: !this.#threads.size && !later.some((hash) => searchKeys.has(hash)), upAt: this.now() });
    await this.#save(madeAgain);
  }

  #pagesUsing(picture) {
    return [...new Set([...this.#files.values()].filter(({ uses }) => uses?.includes(picture)).map(({ page }) => page))];
  }

  // ---- making

  async #add({ path, type, body }, extra, changed) {
    const bytes = bytesOf(body);
    const hash = await hashOf(type, bytes);
    if (this.#files.get(path)?.hash !== hash) this.#bodies.set(hash, bytes);
    this.#files.set(path, { hash, size: bytes.length, type, ...extra });
    changed.add(path);
  }

  #pictureCount() {
    let count = 0;
    for (const { page } of this.#files.values()) if (page === PICTURE) count += 1;
    return count;
  }

  async #makePictures(addresses, changed) {
    let count = this.#pictureCount();
    const uses = [];
    for (const address of addresses) {
      const path = address.split("?")[0];
      const known = this.#files.get(path);
      if (known?.from !== address) {
        if (!known && count >= MOST_PICTURES) continue;
        const made = await this.build.picture(address);
        if (!made) {
          if (known) this.#files.delete(path);
          changed.add(path);
          continue;
        }
        await this.#add(made, { page: PICTURE, from: address, mentions: mentionsOf(null, path) }, changed);
        count += known ? 0 : 1;
      }
      uses.push(path);
    }
    return uses;
  }

  async #make(address, made, changed) {
    for (const path of [filePath(address), address.replace(/^\/posts\/(\d+)$/, "/ready/more/$1.json")]) {
      if (this.#files.get(path)?.page === address && !made?.files.some((file) => file.path === path)) {
        this.#remove(path);
        changed.add(path);
      }
    }
    if (!made || this.#files.size + made.files.length > MOST_FILES) return;
    const uses = await this.#makePictures(made.pictures, changed);
    // In order, because has() looks them up that way.
    const mentions = [...made.mentions].sort((one, other) => one - other);
    for (const file of made.files) await this.#add(file, { page: address, mentions, uses }, changed);
    const thread = threadOf(address);
    if (thread) this.#threads.set(thread, made.thread ?? null);
  }

  /** Every address there should be a file for, once after a fresh start. */
  async #fill() {
    if (this.#state.filledAt) return;
    this.#want(await this.source.addresses(MOST_THREADS));
    Object.assign(this.#state, { filledAt: this.now(), sitemapAt: this.now(), isSitemapOld: false });
  }

  // ---- one look

  /**
   * Answers { again: ms until the next look is needed, or null for "when
   * something changes" }. Throws when the outside couldn't be told; look again soon.
   */
  async look() {
    await this.#load();
    const state = this.#state;
    if (state.failed.length && state.retryAt <= this.now()) {
      this.#want(state.failed);
      state.failed = [];
    }
    if (state.isSitemapOld && state.sitemapAt + SITEMAP_MS <= this.now()) {
      this.#want(["/sitemap.xml"]);
      Object.assign(state, { sitemapAt: this.now(), isSitemapOld: false });
    }
    const result = await this.#look(state);
    if (!state.isUp) return { ...result, again: Math.min(result.again ?? AGAIN_MS, AGAIN_MS) };
    if (result.again !== null) return result;
    const later = [...(state.failed.length ? [state.retryAt] : []), ...(state.isSitemapOld ? [state.sitemapAt + SITEMAP_MS] : [])];
    return later.length ? { ...result, again: Math.max(0, Math.min(...later) - this.now()) } : result;
  }

  async #look(state) {
    const first = await this.#catchUp();
    if (first.gone.size || !state.isUp) await this.#publish(first.gone);
    else await this.#save(new Set());
    if (!first.isOpen) return { again: null, removed: first.gone.size, made: 0 };
    if (state.restUntil > this.now()) return { again: state.restUntil - this.now(), removed: first.gone.size, made: 0 };
    await this.#fill();
    const wait = state.upAt + FRESH_WAIT_MS - this.now();
    // The first pages after a removal come back right away, the rest together.
    if (!first.gone.size && wait > 0 && state.wanted.length < this.pagesPerLook) {
      await this.#save(new Set());
      return { again: state.wanted.length ? wait : null, removed: first.gone.size, made: 0 };
    }
    const changed = new Set();
    const batch = state.wanted.slice(0, this.pagesPerLook);
    let done = 0;
    // Something to take away doesn't wait for the rest of the pages.
    while (done < batch.length && !(done && await this.source.hasRemovals(state.seen))) {
      const together = batch.slice(done, done + this.atOnce);
      done += together.length;
      const made = await Promise.allSettled(together.map((address) => this.build.page(address)));
      for (const [index, address] of together.entries()) {
        try {
          if (made[index].status === "rejected") throw made[index].reason;
          await this.#make(address, made[index].value, changed);
        } catch (error) {
          this.report(`making ${address} failed`, error);
          state.failed.push(address);
          state.retryAt = this.now() + RETRY_PAGE_MS;
        }
      }
    }
    state.wanted = state.wanted.slice(done);
    // Something may have been hidden while these were made.
    const second = await this.#catchUp();
    for (const path of second.gone) changed.add(path);
    const unused = new Set();
    this.#dropPictures(unused);
    for (const path of unused) {
      this.#files.delete(path);
      changed.add(path);
    }
    const isFull = !state.hasSearch && !state.noSearch && !state.wanted.length && second.isOpen && Boolean(state.filledAt);
    if (isFull) state.hasSearch = true;
    if (changed.size || isFull) await this.#publish(changed);
    else await this.#save(changed);
    return { again: state.wanted.length ? 0 : null, removed: first.gone.size + second.gone.size, made: done };
  }
}
