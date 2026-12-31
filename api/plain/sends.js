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

// What the plain forms do. Each one is turned into the request the app would
// make, and goes through the same front door: the checks, limits, bans and
// locks are the API's own. A form always says what the outcome should be
// ("like it", never "switch it"), so sending one twice changes nothing more.
//
// from: the page the form is on (where a mistake is shown). send: does it, and
// answers { to, done }: where to go on, and which message (DONE) goes with it.
// request(method, path, body) answers the API's data, or throws PlainRefusal.
import { SOCIALS, cleanHandle } from "../../public/js/members/socials.js";
import { KINDS } from "../../public/js/members/notify-settings.js";
import { PLAIN, nextPage } from "./address.js";
import { CODE_ROUTE } from "./pages.js";

/** The API said no: its answer goes on the page. */
export class PlainRefusal extends Error {
  constructor(status, answer, retryAfter = null) {
    super(typeof answer?.error === "string" ? answer.error : "refused");
    Object.assign(this, { status, answer, retryAfter });
  }
}

/** Which message a page shows for ?done=. Only these: an address can't put words on our page. */
export const DONE = Object.freeze({
  post: "composer.postLive", "post-held": "composer.postHeld", reply: "composer.replyAdded", "reply-held": "composer.replyHeld",
  saved: "common.done", report: "reports.sent", illegal: "dsaReports.received", "signed-out": "plain.signedOut", password: "profile.passwordChanged",
});

const text = (typed, name) => (typed.get(name) ?? "").trim();
const at = (id) => `${PLAIN}/posts/${id}`;
const settings = (tab) => `${PLAIN}/settings${tab && `/${tab}`}`;

/** Sends it, and takes `gone` (a status or an error code) as done: that's how a second try of the same thing ends. */
async function orAlready(gone, sending) {
  try {
    return await sending;
  } catch (error) {
    if (error instanceof PlainRefusal && (error.status === gone || error.answer?.code === gone)) return null;
    throw error;
  }
}

const afterSignIn = (typed, origin) => ({ to: nextPage(typed.get("next"), origin), count: "plain-signin" });

/** The sign-in form, which still knows where to go after. */
const signInAgain = (typed, origin) => {
  const next = nextPage(typed.get("next"), origin);
  return `${PLAIN}/signin${next === PLAIN ? "" : `?next=${encodeURIComponent(next)}`}`;
};

/** Back to the page the post was on, where the post is. */
const backTo = (typed, id, origin) => {
  const page = new URL(nextPage(typed.get("page"), origin, at(id)), origin);
  const spot = typed.get("spot") ?? "";
  return page.pathname + page.search + (/^reply-\d{1,15}$/.test(spot) ? `#${spot}` : "");
};

/** The button that was pressed, out of `names`. */
const pressed = (typed, names) => names.find((name) => typed.has(name)) ?? null;
const nothingPicked = () => new PlainRefusal(400, { code: "invalid_choice", error: "pick one of the buttons, then send it again." });

/** Setting or clearing one thing on a post. */
const choice = (path, names, body) => async ({ id, typed, origin, request }) => {
  const name = pressed(typed, [...names, "none"]);
  if (!name) throw nothingPicked();
  if (name === "none") await request("DELETE", path(id));
  else await request("PUT", path(id), body(name, typed));
  return { to: backTo(typed, id, origin) };
};

const onOff = (typed) => {
  const value = typed.get("on");
  if (value !== "1" && value !== "0") throw nothingPicked();
  return value === "1";
};

const onPost = {
  reply: async ({ id, typed, request }) => {
    const made = await request("POST", `/api/posts/${id}/replies`, { body: typed.get("body") ?? "" }, typed.get("once"));
    const count = typed.has("late") ? "plain-reply-late" : "plain-reply";
    return made.held ? { to: at(id), done: "reply-held", count } : { to: `${at(id)}#reply-${made.id}`, done: "reply", count };
  },
  async edit({ id, typed, request }) {
    const body = typed.get("body") ?? "";
    // Sent twice, or nothing changed: no second line in the post's history.
    const now = await request("GET", `/api/posts/${id}`);
    if (now.body !== body) await request("PATCH", `/api/posts/${id}`, { body });
    return { to: at(id), done: "saved" };
  },
  async delete({ id, typed, request }) {
    await orAlready(404, request("DELETE", `/api/posts/${id}`));
    const parent = typed.get("parent") ?? "";
    return { to: /^[1-9]\d{0,14}$/.test(parent) ? at(parent) : `${PLAIN}/mine`, done: "saved" };
  },
  async report({ id, typed, request }) {
    const illegal = typed.has("illegal");
    const law = text(typed, "law");
    await orAlready("report_duplicate", request("POST", `/api/posts/${id}/reports`, {
      reason: text(typed, "reason"), ...(illegal && { illegal: { ...(law && { law }), goodFaith: typed.has("goodFaith") } }),
    }));
    return { to: at(id), done: illegal ? "illegal" : "report" };
  },
  react: choice((id) => `/api/posts/${id}/reaction`, ["like", "dislike"], (value) => ({ value })),
  vote: choice((id) => `/api/post-votes?post=${id}`, ["up", "down"], (direction) => ({ direction })),
  poll: choice((id) => `/api/posts/${id}/poll`, ["vote"], (_, typed) => ({ optionId: Number(typed.get("option")) || null })),
  async save({ id, typed, request }) {
    await request(onOff(typed) ? "PUT" : "DELETE", `/api/posts/${id}/bookmark`);
    return { to: at(id) };
  },
  async follow({ id, typed, request }) {
    await request(onOff(typed) ? "POST" : "DELETE", `/api/posts/${id}/subscribe`);
    return { to: at(id) };
  },
};

const inSettings = {
  profile: ["", async (typed, request) => {
    // Pronouns go first: when the server doesn't take them, nothing is saved.
    await request("PUT", "/api/me/pronouns", { pronouns: text(typed, "pronouns") });
    const socials = Object.fromEntries(SOCIALS.map(({ key }) => [key, cleanHandle(key, typed.get(`social-${key}`) ?? "") || null]));
    await request("PATCH", "/api/me", {
      bio: typed.get("bio") ?? "", socials, bannerColor: text(typed, "bannerColor").toLowerCase(), bannerText: text(typed, "bannerText"), flair: text(typed, "flair"),
    });
  }],
  status: ["", (typed, request) => {
    const [emoji, words] = [text(typed, "emoji"), text(typed, "text")];
    return emoji || words ? request("PUT", "/api/me/status", { emoji, text: words, expiry: typed.get("expiry") }) : request("DELETE", "/api/me/status");
  }],
  password: ["security", (typed, request) => request("PATCH", "/api/me/password", { currentPassword: typed.get("currentPassword"), newPassword: typed.get("newPassword") }), "password"],
  devices: ["security", (_, request) => request("POST", "/api/me/sessions/sign-out-others")],
  notifications: ["notifications", async (typed, request) => {
    // Kinds this page doesn't list keep what they had.
    const { kinds, muted } = await request("GET", "/api/me/notification-prefs");
    const listed = kinds.filter((kind) => Object.hasOwn(KINDS, kind));
    await request("PUT", "/api/me/notification-prefs", { muted: [...muted.filter((kind) => !listed.includes(kind)), ...listed.filter((kind) => !typed.has(kind))] });
  }],
  translate: ["notifications", (typed, request) => request("PUT", "/api/me/auto-translate", { on: typed.has("on") })],
  "hide-profile": ["people", (typed, request) => request("PUT", "/api/me/hide-profile", { hidden: typed.has("on") })],
  presence: ["people", (typed, request) => {
    const name = pressed(typed, ["visible", "invisible"]);
    if (!name) throw nothingPicked();
    return request("POST", "/api/presence", { invisible: name === "invisible" });
  }],
};

const signIn = async ({ typed, origin, request }) => {
  const answer = await request("POST", "/api/auth/login", { username: typed.get("username"), password: typed.get("password") });
  if (!answer.totpRequired) return afterSignIn(typed, origin);
  typed.set("challenge", answer.challenge);
  return { show: CODE_ROUTE };
};

const FORMS = Object.freeze([
  [/^\/signin$/, () => ({ from: signInAgain, isGuests: true, send: signIn })],
  [/^\/code$/, () => ({ from: () => `${PLAIN}/signin`, isGuests: true, page: CODE_ROUTE, async send({ typed, origin, request }) {
    await request("POST", "/api/auth/totp", { challenge: typed.get("challenge"), code: text(typed, "code") });
    return afterSignIn(typed, origin);
  } })],
  [/^\/signout$/, () => ({ from: () => PLAIN, isGuests: true, async send({ request }) {
    await orAlready(401, request("POST", "/api/auth/logout"));
    return { to: PLAIN, done: "signed-out" };
  } })],
  [/^\/new$/, () => ({ from: () => `${PLAIN}/new`, async send({ typed, request }) {
    const made = await request("POST", "/api/posts", { body: typed.get("body") ?? "", board: typed.get("board") }, typed.get("once"));
    return made.held ? { to: `${PLAIN}/mine`, done: "post-held", count: "plain-post" } : { to: at(made.id), done: "post", count: "plain-post" };
  } })],
  [/^\/posts\/([1-9]\d{0,14})\/([a-z]+)$/, (id, what) => Object.hasOwn(onPost, what) && {
    from: (typed, origin) => (["edit", "delete", "report"].includes(what) ? `${at(id)}/${what}` : backTo(typed, id, origin).split("#")[0]),
    send: (sent) => onPost[what]({ ...sent, id: Number(id) }),
  }],
  [/^\/members\/([1-9]\d{0,14})\/block$/, (id) => ({
    from: () => settings("people"),
    async send({ typed, request }) {
      await request(onOff(typed) ? "POST" : "DELETE", `/api/users/${id}/block`);
      return { to: settings("people"), done: "saved" };
    },
  })],
  [/^\/notifications\/read$/, () => ({ from: () => `${PLAIN}/notifications`, async send({ request }) {
    await request("POST", "/api/me/notifications/read-all");
    return { to: `${PLAIN}/notifications` };
  } })],
  [/^\/settings\/([a-z-]+)$/, (what) => {
    if (!Object.hasOwn(inSettings, what)) return null;
    const [tab, save, done = "saved"] = inSettings[what];
    return { from: () => settings(tab), async send({ typed, request }) {
      await save(typed, request);
      return { to: settings(tab), done };
    } };
  }],
]);

/** The form at an address, or null. */
export function plainForm(pathname) {
  const path = pathname.slice(PLAIN.length);
  for (const [shape, read] of FORMS) {
    const found = shape.exec(path);
    if (found) return read(...found.slice(1)) || null;
  }
  return null;
}
