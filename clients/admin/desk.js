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

// The moderation desk on a phone. web-to-native writes it in Kotlin and Swift.
//
// state: what App::view in clients/admin/src/lib.rs makes. Every text and icon
// in it is ready to draw, and every button brings along what it does: a page
// of the desk only says what stands on it, and here is how each piece looks.
// The styles are the member apps' own (clients/screens/posts.css).
import { act, el } from "web-to-native";

const TONES = { green: "strip-green", blue: "strip-blue", orange: "strip-orange", red: "strip-new" };
const LOOKS = { plain: "words", muted: "words muted small", quote: "words", code: "words code" };

const icon = (letter, look) => el("span", { class: `icon ${look}`, text: letter, "aria-hidden": "true" });

const button = ({ icon: letter, text, look, press }, busy) =>
  el("button", { class: `button ${look} grow`, disabled: busy, on: { click: () => act.press(press) } }, icon(letter, "in-button"), text);
// Two in a row; one that's left over gets the whole row, so words never break.
const pairs = (all) => all.map((one, index) => index % 2 === 0 && [one, all[index + 1] ?? null]).filter((pair) => pair);
const buttons = (all, busy) => all.length > 0 && el("div", { class: "desk-buttons" },
  pairs(all).map((pair) => el("div", { class: "desk-button-row" }, pair.map((one) => one && button(one, busy)))));

function line({ look, text }) {
  const words = el("p", { class: LOOKS[look], text });
  if (look === "quote") return el("div", { class: "quote" }, el("div", { class: "quote-strip" }), el("div", { class: "quote-text" }, words));
  return look === "code" ? el("div", { class: "code-block" }, words) : words;
}

const card = ({ icon: letter, title, mark, tone, lines, buttons: all }, busy) => el("article", { class: `card card-narrow desk-card ${TONES[tone]}` },
  el("div", { class: "desk-card-top" }, icon(letter, "desk-card-icon"), el("h3", { class: "bold grow", text: title }), mark && el("span", { class: "chip", text: mark })),
  lines.map(line), buttons(all, busy));

const tile = (one, icons) => (one
  ? el("button", { class: one.hot ? "desk-tile desk-tile-hot grow" : "desk-tile grow", on: { click: () => act.press(one.press) } },
    el("div", { class: "desk-tile-top" }, icon(one.icon, "desk-tile-icon"), el("div", { class: "grow" }), el("span", { class: "desk-tile-count", text: one.count })),
    el("div", { class: "desk-tile-top" }, el("span", { class: "bold grow", text: one.text }), one.outside && icon(icons.open, "in-button muted")))
  : el("div", { class: "grow" }));
const entry = ({ icon: letter, text, outside, press }, icons) => el("button", { class: "menu-item", on: { click: () => act.press(press) } },
  icon(letter, ""), el("span", { class: "grow", text }), outside && icon(icons.open, "in-button muted"));

const bar = ({ text, value, share }) => el("div", { class: "poll-row" },
  el("span", { class: "desk-bar-name small", text }),
  el("div", { class: "poll-bar" }, el("div", { class: "poll-fill", style: { width: share } })),
  el("span", { class: "poll-share small", text: value }));

const group = ({ title, lede, tiles, entries, cards, bars, empty }, { icons, busy }) => el("section", { class: "desk-group" },
  title && el("h2", { class: "pile-title", text: title }),
  lede && el("p", { class: "muted small", text: lede }),
  pairs(tiles).map((pair) => el("div", { class: "desk-pair" }, pair.map((one) => tile(one, icons)))),
  entries.length > 0 && el("div", { class: "desk-panel" }, entries.map((one) => entry(one, icons))),
  cards.map((one) => card(one, busy)),
  bars.length > 0 && el("div", { class: "desk-panel desk-bars" }, bars.map(bar)),
  empty && el("div", { class: "desk-empty" }, icon(icons.empty, "desk-empty-icon"), el("p", { class: "center", text: empty })));

const tab = ({ text, picked, press }) => el("button", { class: picked ? "tab picked" : "tab", text, on: { click: () => act.press(press) } });

const notice = ({ notice: said }) => said && el("div", { class: said.bad ? "desk-notice desk-notice-bad" : "desk-notice" }, icon(said.icon, ""), el("p", { class: "grow", text: said.text }));
const failed = (text, icons) => el("div", { class: "desk-notice desk-notice-bad" }, icon(icons.warning, ""), el("p", { class: "grow", text }));
const waiting = ({ icons, said }) => el("div", { class: "desk-empty" }, icon(icons.clock, "desk-empty-icon"), el("p", { class: "center", text: said.loading }));

function page(state) {
  const { desk, icons, said, busy } = state;
  const { body } = desk;
  return el("div", { class: "column" }, notice(state),
    desk.trouble && [failed(desk.trouble, icons), buttons([desk.again], busy)],
    body && [
      body.lede && el("p", { class: "muted", text: body.lede }),
      body.tabs.length > 0 && el("div", { class: "views" }, body.tabs.map(tab)),
      buttons(body.tools, busy),
      body.groups.map((one) => group(one, state)),
      desk.older && el("button", { class: "button quiet", disabled: desk.loading, on: { click: () => act.older() } }, icon(icons.older, "in-button"), said.older),
    ],
    !body && !desk.trouble && waiting(state));
}

const top = ({ desk, icons, said }) => el("header", { class: "phone-top" },
  desk.deep
    ? el("button", { class: "top-button", "aria-label": said.back, on: { click: () => act.back() } }, icon(icons.back, "top-icon"))
    : el("div", { class: "top-button" }, el("div", { class: "brand-mark" }, el("span", { class: "brand-letter", text: icons.mark }))),
  el("h1", { class: "phone-title grow", text: desk.title }),
  el("button", { class: "top-button", "aria-label": desk.again.text, disabled: desk.loading, on: { click: () => act.press(desk.again.press) } }, icon(desk.again.icon, "top-icon")));

const barItem = ({ icon: letter, text, picked, count, press }) => el("button", { class: picked ? "bar-item bar-picked" : "bar-item", on: { click: () => act.press(press) } },
  el("div", { class: picked ? "bar-mark bar-mark-picked" : "bar-mark" }),
  el("div", { class: "desk-bar-icon" }, icon(letter, "bar-icon"), count && el("span", { class: "new-chip", text: count })), text);

// ---- Sheets from below

const tape = () => el("div", { class: "tape" }, el("div", { class: "tape-end" }), el("div", { class: "tape-end" }));
const sheet = (letter, title, items, under) => [
  el("div", { class: "dim", on: { click: () => act.close() } }),
  el("section", { class: "sheet", "aria-label": title, "data-enter": "rise" }, tape(),
    el("div", { class: "desk-sheet-title" }, letter && icon(letter, "desk-card-icon"), el("h2", { class: "phone-title grow", text: title })),
    el("div", { class: "desk-sheet-list", "data-place": title }, items),
    under && el("div", { class: "desk-button-row desk-sheet-end" }, under)),
];

const menuItem = ({ icon: letter, text, picked, outside, press }, icons) => el("button", { class: picked ? "menu-item picked" : "menu-item", on: { click: () => act.press(press) } },
  icon(letter, ""), el("span", { class: "grow", text }), outside && icon(icons.open, "in-button muted"));

function control({ name, label, input, value, hint, most, choices }) {
  if (input === "choice") {
    return el("div", { class: "views" }, choices.map((one) => el("button", { class: one.picked ? "tab picked" : "tab", text: one.text, on: { click: () => act.choose(name, one.value) } })));
  }
  if (input === "area") return el("textarea", { class: "box desk-area", name, "aria-label": label, placeholder: hint, maxlength: most, value, on: { input: () => act.typed(name) } });
  return el("input", { class: "box", name, type: input, "aria-label": label, placeholder: hint, maxlength: most, value, on: { input: () => act.typed(name), enter: () => act.submit() } });
}

const field = (one, icons) => el("div", { class: "filter" },
  one.input === "tick"
    ? el("button", { class: "check", on: { click: () => act.flip(one.name) } }, el("div", { class: one.on ? "check-box check-on" : "check-box" }, one.on && icon(icons.check, "in-button")), el("span", { class: "grow", text: one.label }))
    : [el("p", { class: "bold small", text: one.label }), control(one)],
  one.help && el("p", { class: "muted small", text: one.help }));

const asked = ({ form, icons, said }) => [
  form.lede && el("p", { class: "words muted", text: form.lede }),
  form.fields.map((one) => field(one, icons)),
  form.another && el("button", { class: "button quiet", on: { click: () => act.anotherReason() } }, icon(icons.plus, "in-button"), said.another),
  form.trouble && failed(form.trouble, icons),
];
const send = ({ form }) => el("button", { class: `button ${form.look} grow`, disabled: !form.ready, on: { click: () => act.submit() } }, icon(form.icon, "in-button"), form.send);
const cancel = ({ icons, said }) => el("button", { class: "button quiet grow", on: { click: () => act.close() } }, icon(icons.cross, "in-button"), said.cancel);

// ---- Before the desk: signing in, or why it stays shut

function door(state) {
  const { door: shut, form, busy } = state;
  return el("main", { class: "page page-narrow", "data-place": "door" }, el("div", { class: "column desk-door" },
    el("div", { class: "desk-door-top" }, el("div", { class: "brand-mark desk-door-mark" }, el("span", { class: "brand-letter desk-door-letter", text: state.icons.mark })),
      el("h1", { class: "heading center", text: shut.title }), el("p", { class: "muted center", text: shut.name })),
    notice(state),
    form && el("section", { class: "panel panel-narrow desk-door-card" }, tape(),
      el("div", { class: "desk-card-top" }, icon(form.icon, "desk-card-icon"), el("h2", { class: "phone-title grow", text: form.title })),
      asked(state), send(state)),
    shut.text && el("p", { class: "center", text: shut.text }),
    form && form.away ? cancel(state) : buttons(shut.buttons, busy)));
}

const inside = (state) => [
  top(state),
  el("main", { class: "page page-narrow", "data-place": state.desk.place }, page(state)),
  el("nav", { class: "bar", "aria-label": state.said.navigation }, state.desk.bar.map(barItem)),
  state.menu && sheet(null, state.menu.title, state.menu.items.map((one) => menuItem(one, state.icons)), null),
  state.form && sheet(state.form.icon, state.form.title, asked(state), [send(state), cancel(state)]),
];

export function desk(state) {
  return el("div", { class: "screen", dir: state.rightToLeft ? "rtl" : "ltr" }, state.door ? door(state) : inside(state));
}
