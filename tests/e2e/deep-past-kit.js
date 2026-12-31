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

// Shared by the deep-past-* specs.
import { asks, unique } from "./deep-staff-kit.js";

/** An admin takes a post down through a report about it. */
export async function takesDown(admin, reporter, post) {
  const reason = unique("please look");
  await asks(reporter, "POST", `/api/posts/${post}/reports`, { reason }, 201);
  const { id } = (await asks(admin, "GET", "/api/admin/reports")).reports.find((report) => report.reason === reason);
  await asks(admin, "POST", `/api/admin/reports/${id}/resolve`, { action: "hide_post" });
}
