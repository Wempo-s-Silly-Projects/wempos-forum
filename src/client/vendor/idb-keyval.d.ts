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


// Types for public/js/vendor/idb-keyval.js (third-party, never edited):
// only the surface drafts.ts uses.

export type UseStore = <T>(
  txMode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => T | PromiseLike<T>,
) => Promise<T>;

export declare function createStore(dbName: string, storeName: string): UseStore;
export declare function entries<K extends IDBValidKey = IDBValidKey, V = unknown>(customStore?: UseStore): Promise<[K, V][]>;
export declare function set(key: IDBValidKey, value: unknown, customStore?: UseStore): Promise<void>;
export declare function del(key: IDBValidKey, customStore?: UseStore): Promise<void>;
export declare function clear(customStore?: UseStore): Promise<void>;
