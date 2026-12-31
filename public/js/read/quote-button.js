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

// "Make a quote card": a picture of a post to share. Drawing it is a module of
// its own (quote-card.js), fetched on the first click.
import { el, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { isStaff } from "../core/state.js";

const ONLY_A_GIF = /^\[gif:[0-9a-f-]{36}\]$/;

/** Only what everybody can read, and never by staff of somebody else's words: they see more than others do. */
export function canQuote(post, viewer) {
  const text = String(post?.body ?? "").trim();
  if (!post?.author?.username || !["public", undefined].includes(post.visibility) || !text || ONLY_A_GIF.test(text)) return false;
  return !isStaff(viewer) || Number(viewer.id) === Number(post.author.id);
}

export function quoteCardButton(post, viewer) {
  if (!canQuote(post, viewer)) return null;
  const { username, displayName, avatarUrl = null } = post.author;
  const quote = Object.freeze({ body: String(post.body), username, displayName: displayName || username, avatarUrl });
  const open = async ({ currentTarget: button }) => {
    button.disabled = true;
    try {
      const { openQuoteCard } = await import("./quote-card.js");
      await openQuoteCard(quote, button);
    } catch (error) {
      setMessage(error.message, true);
    } finally {
      button.disabled = false;
    }
  };
  return el("button", {
    type: "button", class: "button button-quiet quote-card-action", icon: "message-square-quote", "aria-label": t("quotecard.actionLabel", { name: username }),
    on: { click: open }, text: t("quotecard.action"),
  });
}
