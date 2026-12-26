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

// Types for public/js/vendor/tinykeys.js (third-party, never edited).
// TypeScript resolves src/client's "./vendor/tinykeys.js" import here.

export type KeyBindingMap = Record<string, (event: KeyboardEvent) => void>;

export interface KeyBindingOptions {
  /** Which key event to listen for; "keydown" by default. */
  event?: "keydown" | "keyup";
  capture?: boolean;
  /** Milliseconds allowed between the presses of a sequence. */
  timeout?: number;
  /** Return true to skip an event (tinykeys skips typing targets by default). */
  ignore?: (event: KeyboardEvent) => boolean;
}

/** Binds the map on target; returns the function that unbinds it. */
export declare function tinykeys(target: EventTarget, keyBindingMap: KeyBindingMap, options?: KeyBindingOptions): () => void;
export declare function createKeybindingsHandler(keyBindingMap: KeyBindingMap, options?: KeyBindingOptions): (event: Event) => void;
export declare function defaultKeybindingsHandlerIgnore(event: KeyboardEvent): boolean;
export declare function parseKeybinding(str: string): unknown[];
export declare function matchKeybindingPress(event: KeyboardEvent, press: unknown): boolean;
