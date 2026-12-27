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

// What the import's addresses say when they say no. One code can come with
// different words, so these live here and not with the forum's other codes.
import { HttpError } from "../core/http.js";

const WRONG_STATE = "the import isn't in a state where that works. reload the page?";

export const NO_UPLOAD = "there's no upload waiting for pieces. reload the page?";
export const BAD_COUNTS = "the counts from your browser didn't make sense. try again?";

export const refuse = (status, code, message) => { throw new HttpError(status, message, { code }); };
export const refuseActive = () => refuse(409, "import_active", "an import is already going. finish or cancel it first.");
export const refuseState = (message = WRONG_STATE) => refuse(409, "import_wrong_state", message);
export const refuseSummary = () => refuse(400, "import_summary", BAD_COUNTS);
