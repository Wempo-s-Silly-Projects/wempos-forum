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

// The MCP versions /mcp speaks, newest first.

/** Stateless: no initialize and no sessions. The official SDK answers it. */
export const STATELESS_VERSION = "2026-07-28";
/** The ones that start with an initialize call: api/mcp/server.js answers them itself. */
export const HANDSHAKE_VERSIONS = Object.freeze(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]);
export const DEFAULT_HANDSHAKE_VERSION = "2025-06-18";
export const MCP_VERSIONS = Object.freeze([STATELESS_VERSION, ...HANDSHAKE_VERSIONS]);
