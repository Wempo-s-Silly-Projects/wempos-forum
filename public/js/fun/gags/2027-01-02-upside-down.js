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

// Upside-down Saturday: every profile picture stands on its head. Point at one
// and it gets back up. All of it is CSS (styles.css, saturday-fools:2027-01-02).
const CLASS = "fools-2027-01-02";

export default Object.freeze({
  date: "2027-01-02",
  name: "fools.20270102.name",
  apply() {
    const { classList } = document.documentElement;
    classList.add(CLASS);
    return () => classList.remove(CLASS);
  },
});
