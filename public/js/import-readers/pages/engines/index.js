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

// Every forum software with a page reader of its own. generic.js takes the rest.
import * as invision from "./invision.js";
import * as mybb from "./mybb.js";
import * as phpbb from "./phpbb.js";
import * as smf from "./smf.js";
import * as vanilla from "./vanilla.js";
import * as vbulletin from "./vbulletin.js";
import * as xenforo from "./xenforo.js";

export const ENGINES = [phpbb, mybb, smf, vbulletin, invision, xenforo, vanilla];
