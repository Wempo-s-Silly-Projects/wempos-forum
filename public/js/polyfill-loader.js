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

// Older browsers miss some built-ins we use. This loads our core-js build for
// them, before the modules run; everybody else downloads nothing. Written in
// old JavaScript on purpose, because those browsers have to read it.
(function () {
  if (typeof Array.prototype.at === "function" && typeof Object.hasOwn === "function") return;
  var script = document.createElement("script");
  script.src = "/js/vendor/core-js.js";
  // Keeps its place in the line.
  script.async = false;
  document.head.appendChild(script);
})();
