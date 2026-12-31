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

// Small things kept in this browser's own database (IndexedDB), by key.
// Everything here throws when the browser has none or blocks it (some private
// windows); the caller says what happens then.

/** One store in a database of its own. */
export function openStore(database, name) {
  let opening = null;

  function open() {
    opening ??= new Promise((done, failed) => {
      const request = indexedDB.open(database);
      request.onupgradeneeded = () => request.result.createObjectStore(name);
      request.onerror = () => failed(request.error);
      request.onsuccess = () => {
        // The browser may close it on its own; the next one opens it again.
        request.result.onclose = () => { opening = null; };
        done(request.result);
      };
    });
    return opening;
  }

  /** Runs one request and waits until it's really written. */
  async function run(mode, ask) {
    try {
      const transaction = (await open()).transaction(name, mode);
      const request = ask(transaction.objectStore(name));
      return await new Promise((done, failed) => {
        transaction.oncomplete = () => done(request.result);
        transaction.onabort = () => failed(transaction.error);
      });
    } catch (error) {
      opening = null;
      throw error;
    }
  }

  /**
   * Writes `value` (undefined: removes it) only when the record still has this
   * `rev` (0: there is none), in one step. False: another tab was faster.
   */
  async function swap(key, rev, value) {
    let isDone = false;
    await run("readwrite", (store) => {
      const request = store.get(key);
      request.addEventListener("success", () => {
        if ((request.result?.rev ?? 0) !== rev) return;
        isDone = true;
        if (value === undefined) store.delete(key);
        else store.put(value, key);
      });
      return request;
    });
    return isDone;
  }

  return {
    swap,
    keys: () => run("readonly", (store) => store.getAllKeys()),
    get: (key) => run("readonly", (store) => store.get(key)),
    all: () => run("readonly", (store) => store.getAll()),
    set: (key, value) => run("readwrite", (store) => store.put(value, key)),
    remove: (key) => run("readwrite", (store) => store.delete(key)),
    clear: () => run("readwrite", (store) => store.clear()),
  };
}
