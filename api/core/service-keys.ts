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

// Keys for the service-binding doors (Wempo Accounts, Wempo Chat). Each
// caller Worker holds ONE key; this Worker holds a space-separated list of
// the keys it accepts from that caller, so a rotation is: add the new key
// here, switch the caller, drop the old key. No failed sign-ins in between.
// Keys never leave this module: nothing here logs or returns one.
import { equalConstantTime } from "./crypto.ts";

// A key shorter than this is never accepted, whoever holds it.
export const MIN_SERVICE_KEY_LENGTH = 32;
// Upper bound so a hostile header can't make the compare loop expensive.
const MAX_SERVICE_KEY_LENGTH = 512;

function usableKey(value: string): boolean {
  return value.length >= MIN_SERVICE_KEY_LENGTH && value.length <= MAX_SERVICE_KEY_LENGTH;
}

// The accepted keys from one env value: split on whitespace, short or
// oversized entries dropped. Unset or empty gives [] (the door is off).
export function parseServiceKeys(value: unknown): readonly string[] {
  if (typeof value !== "string") return [];
  return value.split(/\s+/).filter((key) => key !== "" && usableKey(key));
}

// Does the supplied key match one of the accepted ones? Every accepted key
// is compared in constant time, with no early exit, so timing doesn't say
// which one (or whether any) came close.
export function serviceKeyMatches(supplied: unknown, accepted: readonly string[]): boolean {
  if (typeof supplied !== "string" || !usableKey(supplied)) return false;
  let matched = false;
  for (const key of accepted) {
    if (equalConstantTime(supplied, key)) matched = true;
  }
  return matched;
}

// One caller's row in a door's scope table: which env value holds its
// accepted keys and the only paths it may call.
export interface ServiceCaller {
  readonly keysEnv: string;
  readonly paths: readonly string[];
}

export interface ServiceDoor {
  readonly keyHeader: string;
  readonly callers: Readonly<Record<string, ServiceCaller>>;
}

export type ServiceRefusal = { readonly status: 403 | 404 | 503; readonly error: string };

const REFUSED: ServiceRefusal = { status: 403, error: "refused." };

// The caller name a binding's props carry. Only someone who can deploy this
// Worker's bindings can set props, so a request header never counts.
export function propsCaller(ctx: unknown): string {
  const props: unknown = ctx && typeof ctx === "object" ? Reflect.get(ctx, "props") : null;
  const caller: unknown = props && typeof props === "object" ? Reflect.get(props, "caller") : null;
  return typeof caller === "string" ? caller : "";
}

// The whole gate for one door. Order: unknown caller (403), keys not set up
// for that caller (503), wrong or short key (403), path outside the
// caller's scope (403 when another caller of the family may call it, 404
// when nobody can). null = let it through.
export function checkServiceCall(
  door: ServiceDoor, familyPaths: ReadonlySet<string>, env: object, caller: string, key: unknown, path: string,
): ServiceRefusal | null {
  const row = Object.hasOwn(door.callers, caller) ? door.callers[caller] : undefined;
  if (!row) return REFUSED;
  const accepted = parseServiceKeys(Reflect.get(env, row.keysEnv));
  if (accepted.length === 0) return { status: 503, error: "this service door isn't set up yet." };
  if (!serviceKeyMatches(key, accepted)) return REFUSED;
  if (row.paths.includes(path)) return null;
  return familyPaths.has(path) ? REFUSED : { status: 404, error: "not found." };
}
