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

// The forum software whose backups can be read, by the name an import goes by.
// Brand names, the same in every language.
export const BACKUPS = Object.freeze({
  phpbb: "phpBB", xenforo: "XenForo", discourse: "Discourse", mybb: "MyBB", flarum: "Flarum", vbulletin: "vBulletin", burningboard: "Burning Board",
  smf: "SMF", invision: "Invision Community", vanilla: "Vanilla", bbpress: "bbPress", nodebb: "NodeBB",
});

// A forum put back together from saved web pages: nothing in a backup says what
// it ran on, so the import names it. A "generic" one has no old addresses we know.
export const PAGES = "pages";
export const PAGE_ENGINES = Object.freeze(["phpbb", "mybb", "smf", "vbulletin", "invision", "xenforo", "vanilla", "generic"]);
