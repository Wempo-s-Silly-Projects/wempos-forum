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


// Where a crawl's pages wait: this browser's own IndexedDB, and nowhere else.
// The owner looks at the result first; clear() deletes everything after that.
const NAME = "wempo-rescue";
const PAGES_AT_ONCE = 20;

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const saved = (transaction) => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
});

export async function openCrawlStore(name = NAME) {
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore("pages", { keyPath: "url" });
    opening.result.createObjectStore("state");
  };
  const database = await done(opening);
  const read = (store) => database.transaction(store).objectStore(store);
  const write = async (store, work) => {
    const transaction = database.transaction(store, "readwrite");
    work(transaction.objectStore(store));
    await saved(transaction);
  };

  return {
    /** A page that comes twice is kept once. */
    keep: ({ url, html, at, from, status }) => write("pages", (pages) => pages.put({ url, html, at, from, status })),
    keepState: (state) => write("state", (states) => states.put(state, "crawl")),
    state: async () => (await done(read("state").get("crawl"))) ?? null,
    count: () => done(read("pages").count()),
    /** Every page, a few in memory at a time. */
    async* pages() {
      let after = null;
      for (;;) {
        const some = await done(read("pages").getAll(after === null ? null : IDBKeyRange.lowerBound(after, true), PAGES_AT_ONCE));
        yield* some;
        if (some.length < PAGES_AT_ONCE) return;
        after = some.at(-1).url;
      }
    },
    async clear() {
      await write("pages", (pages) => pages.clear());
      await write("state", (states) => states.clear());
    },
    close: () => database.close(),
  };
}
