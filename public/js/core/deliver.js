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
// What a member changes goes through here: out right now, or into the waiting
// line (core/outbox.js) until there's a signal.
import { api } from "./api.js";
import { emit } from "./bus.js";
import { setMessage } from "./dom.js";
import { t } from "./i18n.js";

/**
 * content and files: see writeDown() in core/outbox.js. Answers what the forum
 * said, or null when it waits: then they've been told, and "waiting" draws it.
 * onKept() runs once it's written down. Throws a clear no.
 */
export async function deliver(content, { files = [], onKept } = {}) {
  const { isNetworkFailure, sendOrWait } = await import("./outbox.js");
  let result;
  try {
    result = await sendOrWait(api, content, files, onKept);
  } catch (error) {
    throw isNetworkFailure(error) ? new Error(t("offline.notKept")) : error;
  }
  if (!result.isWaiting) return result.answer ?? {};
  emit("waiting");
  setMessage(result.reason ? t("offline.queuedBecause", { reason: result.reason }) : t("offline.queued"));
  return null;
}
