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

// What the gate expects from each app: where its code and checks live.
import type { AppName } from "../types.ts";

export interface RequiredCheck {
  // The job's name as GitHub shows it on the commit.
  readonly name: string;
  // The workflow file it has to come from, so another job that happens to have
  // the same name can't stand in for it.
  readonly workflow: string;
}

export interface AppConfig {
  readonly repo: string;
  readonly origin: string;
  // Git-ignored files under these paths are known not to ship.
  readonly unshippedAssets: readonly string[];
}

// Every one of these has to be green on the exact commit being shipped.
export const REQUIRED_CHECKS: Readonly<Record<AppName, readonly RequiredCheck[]>> = {
  forum: [
    { name: "check", workflow: ".github/workflows/check.yml" },
    { name: "Browser check", workflow: ".github/workflows/browser-check.yml" },
  ],
  accounts: [{ name: "test", workflow: ".github/workflows/test.yml" }],
};

export const APPS: Readonly<Record<AppName, AppConfig>> = {
  forum: {
    repo: "Wempo-s-Silly-Projects/wempos-forum",
    origin: "https://wempos-forum.com",
    // The local vendor cache; .assetsignore keeps it out of the upload.
    unshippedAssets: ["public/js/vendor/"],
  },
  accounts: {
    repo: "Wempo-s-Silly-Projects/wempo-accounts",
    origin: "https://accounts.wempos-forum.com",
    unshippedAssets: [],
  },
};
