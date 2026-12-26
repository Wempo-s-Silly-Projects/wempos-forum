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

// Post timers on the post page (Discourse-parity A5; the "topic-timers"
// module, api/post-timers.ts). Everyone sees a neutral notice when a post
// is scheduled to close or reopen, in their own time zone with the zone
// name; who set it is never shown. Admins get a "post timers" panel: what
// happens, quick presets or an exact date and time, set timer, and cancel
// timer on each one. Times go to the server as UTC ISO strings. The server
// re-checks everything; this is display and input. textContent only.
import { api, fieldOf,                 } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const POST_TIMERS_MODULE = "topic-timers";
export const TIMER_KINDS = Object.freeze(["close", "open"]         );
                                                     
                                                          
                                                                             
                                                                  
const HOUR = 60 * 60 * 1000;
export const TIMER_PRESETS = Object.freeze([
  { key: "postTimers.inHour", ms: HOUR },
  { key: "postTimers.inDay", ms: 24 * HOUR },
  { key: "postTimers.inWeek", ms: 7 * 24 * HOUR },
]);
const NOTICE_KEYS                                      = { close: "postTimers.closesOn", open: "postTimers.opensOn" };
const KIND_KEYS                                      = { close: "postTimers.kindClose", open: "postTimers.kindOpen" };

export const postTimersOn = (doc           = globalThis.document)          => siteModuleOptedIn(POST_TIMERS_MODULE, doc);

const ADMIN = "/api/admin/post-timers";
const query = (postId         , kind         )         => "?post=" + encodeURIComponent(String(postId)) + (kind ? "&kind=" + encodeURIComponent(kind) : "");

// formatTimerTime(iso) -> the viewer's local date and time with the zone
// name (the time could be ambiguous without it).
export function formatTimerTime(
  iso                        ,
  locale                     = undefined,
  timeZone                     = undefined,
)         {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
    ...(timeZone === undefined ? {} : { timeZone }),
  }).format(date);
}

// toLocalInput(date) -> "YYYY-MM-DDTHH:MM" for <input type="datetime-local">.
export function toLocalInput(date      )         {
  const pad = (n        )         => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
    "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

// fromLocalInput(value) -> the UTC ISO string, or null for a bad value.
export function fromLocalInput(value         )                {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(value ?? ""))) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const isTimer = (timer         )                     =>
  (TIMER_KINDS                      ).includes(fieldOf(timer, "kind")) && typeof fieldOf(timer, "at") === "string";
const validTimers = (timers         )              => (Array.isArray(timers) ? timers : []).filter(isTimer);
const errorText = (error         )         => {
  const message = fieldOf(error, "message");
  return (typeof message === "string" && message) || t("permalinks.failed");
};

// createPostTimerNotices(document, timers) -> <p> notices, soonest first.
export function createPostTimerNotices(document          , timers         )                         {
  return validTimers(timers).map((timer) => {
    const note = document.createElement("p");
    note.className = "post-timer-note";
    note.setAttribute("role", "status");
    note.textContent = t(NOTICE_KEYS[timer.kind], { date: formatTimerTime(timer.at) });
    return note;
  });
}

function node                                       (
  document          ,
  tag   ,
  text         ,
  className         ,
)                           {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

// createPostTimersPanel(document, postId, { request, now }) -> a <details>
// panel for admins; it loads its own list. panel.ready settles after.
export function createPostTimersPanel(
  document          ,
  postId         ,
  { request = api, now = () => Date.now() }                                                 = {},
)              {
  const panel              = node(document, "details", undefined, "post-timers");
  panel.append(node(document, "summary", t("modules.label.postTimers")));
  const list = node(document, "ul", undefined, "post-timers-list");
  const kind = document.createElement("select");
  kind.id = "post-timer-kind-" + postId;
  for (const value of TIMER_KINDS) {
    const option = node(document, "option", t(KIND_KEYS[value]));
    option.value = value;
    kind.append(option);
  }
  kind.value = "close";
  const when = document.createElement("input");
  when.type = "datetime-local";
  when.id = "post-timer-when-" + postId;
  const kindLabel = node(document, "label", t("postTimers.kind"));
  kindLabel.htmlFor = kind.id;
  const whenLabel = node(document, "label", t("postTimers.when"));
  whenLabel.htmlFor = when.id;
  const presets = node(document, "div", undefined, "post-timers-presets");
  for (const preset of TIMER_PRESETS) {
    const button = node(document, "button", t(preset.key), "button-link");
    button.type = "button";
    button.addEventListener("click", () => { when.value = toLocalInput(new Date(now() + preset.ms)); });
    presets.append(button);
  }
  const save = node(document, "button", t("postTimers.save"), "button");
  save.type = "button";
  const status = node(document, "p", "", "post-timers-status");
  status.setAttribute("role", "status");
  panel.append(list, kindLabel, kind, whenLabel, when, presets, save, status);

  async function refresh()                {
    const data = await request(ADMIN + query(postId));
    const timers = validTimers(fieldOf(data, "timers"));
    if (!timers.length) {
      list.replaceChildren(node(document, "li", t("postTimers.none"), "muted"));
      return;
    }
    list.replaceChildren(...timers.map((timer) => {
      const item = node(document, "li");
      const cancel = node(document, "button", t("postTimers.cancel"), "button-link");
      cancel.type = "button";
      cancel.addEventListener("click", async () => {
        cancel.disabled = true;
        try {
          await request(ADMIN + query(postId, timer.kind), { method: "DELETE" });
          status.textContent = t("postTimers.cancelled");
        } catch (error) {
          status.textContent = errorText(error);
        }
        await refresh().catch(() => {});
      });
      item.append(node(document, "span", t(NOTICE_KEYS[timer.kind], { date: formatTimerTime(timer.at) })), cancel);
      return item;
    }));
  }

  save.addEventListener("click", async () => {
    const at = fromLocalInput(when.value);
    if (!at) {
      status.textContent = t("postTimers.pickTime");
      when.focus?.();
      return;
    }
    save.disabled = true;
    status.textContent = "";
    try {
      await request(ADMIN + query(postId, kind.value), { method: "PUT", body: { at } });
      status.textContent = t("postTimers.saved");
      when.value = "";
      await refresh();
    } catch (error) {
      status.textContent = errorText(error);
    } finally {
      save.disabled = false;
    }
  });

  panel.ready = refresh().catch(() => {
    list.replaceChildren(node(document, "li", t("postTimers.none"), "muted"));
  });
  return panel;
}

// loadPostTimers(document, post, viewer, { request }) -> the nodes to show
// under the post (notices, plus the admin panel), or [] when off/failed.
export async function loadPostTimers(
  document          ,
  post                                                       ,
  viewer                                       ,
  { request = api, enabled = postTimersOn(document) }                                                = {},
)                         {
  if (!enabled || !post || post.parent) return [];
  const data = await request("/api/post-timers" + query(post.id)).catch(() => null);
  const nodes                = createPostTimerNotices(document, fieldOf(data, "timers"));
  if (viewer?.role === "owner" || viewer?.role === "admin") nodes.push(createPostTimersPanel(document, post.id, { request }));
  return nodes;
}
