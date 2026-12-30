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

// Made from clients/screens/posts.js by build.js there. Change that file, not this one.
#![allow(non_snake_case, unused_variables, unused_parens, unreachable_code, dead_code, clippy::all)]
use web_to_native::{js, Rule, Style, Value};

fn BOARDS() -> Value {
  return js::list(vec![js::object(vec![("id", js::nothing()), ("label", js::text("everything"))]), js::object(vec![("id", js::text("general")), ("label", js::text("general chatter"))]), js::object(vec![("id", js::text("game-dev")), ("label", js::text("game dev stuff"))]), js::object(vec![("id", js::text("showcase")), ("label", js::text("show & tell"))]), js::object(vec![("id", js::text("help")), ("label", js::text("help & bugs"))]), js::object(vec![("id", js::text("suggestions")), ("label", js::text("ideas & suggestions"))]), js::object(vec![("id", js::text("updates")), ("label", js::text("forum news"))]), js::object(vec![("id", js::text("polls")), ("label", js::text("polls"))])]);
}

fn LONG_POST() -> Value {
  return js::number(220.0);
}

fn HOUR() -> Value {
  return js::number(60.0);
}

fn DAY() -> Value {
  return js::multiply(js::number(24.0), HOUR());
}

fn WEEK() -> Value {
  return js::multiply(js::number(7.0), DAY());
}

fn shortAge(minutes: Value) -> Value {
  if js::less(minutes.clone(), js::number(1.0)).truthy() {
    return js::text("now");
  }
  if js::less(minutes.clone(), HOUR()).truthy() {
    return js::glue(js::list(vec![js::round(minutes.clone()), js::text("m ago")]));
  }
  if js::less(minutes.clone(), DAY()).truthy() {
    return js::glue(js::list(vec![js::round(js::divide(minutes.clone(), HOUR())), js::text("h ago")]));
  }
  if js::less(minutes.clone(), WEEK()).truthy() {
    return js::glue(js::list(vec![js::round(js::divide(minutes.clone(), DAY())), js::text("d ago")]));
  }
  return js::glue(js::list(vec![js::round(js::divide(minutes.clone(), WEEK())), js::text("w ago")]));
}

fn count(number: Value, one: Value, many: Value) -> Value {
  return js::glue(js::list(vec![number.clone(), js::text(" "), (if js::same(number.clone(), js::number(1.0)).truthy() { one.clone() } else { many.clone() })]));
}

fn boardLabel(id: Value) -> Value {
  return js::fallback(js::get(js::find(BOARDS(), |board: Value, unused1_: Value| -> Value {
    return js::same(js::get(board.clone(), js::text("id")), id.clone());
  }), js::text("label")), || id.clone());
}

fn readable(body: Value) -> Value {
  let parts = js::split(body.clone(), js::text("||"));
  return js::trim(js::join(js::map(parts.clone(), |part: Value, index: Value| -> Value {
    return (if js::both(js::same(js::remainder(index.clone(), js::number(2.0)), js::number(1.0)), || js::less(index.clone(), js::subtract(js::get(parts.clone(), js::text("length")), js::number(1.0)))).truthy() { js::text("[spoiler]") } else { part.clone() });
  }), js::text("")));
}

fn boardChip(board: Value, current: Value) -> Value {
  let picked = js::same(js::get(board.clone(), js::text("id")), current.clone());
  return js::el(js::text("button"), js::object(vec![("class", js::glue(js::list(vec![js::text("chip "), (if picked.clone().truthy() { js::text("chip-picked") } else { js::text("") })]))), ("text", js::get(board.clone(), js::text("label"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openBoard")), ("with", js::list(vec![js::get(board.clone(), js::text("id"))]))])]))]))]), js::list(vec![]));
}

fn byline(post: Value) -> Value {
  let name = js::fallback(js::get(js::get(post.clone(), js::text("author")), js::text("username")), || js::text("someone who left"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("byline"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("avatar"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("avatar-letter")), ("text", js::upper(js::slice(name.clone(), js::number(0.0), js::number(1.0))))]), js::list(vec![]))])), js::el(js::text("div"), js::object(vec![("class", js::text("who"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("name")), ("text", name.clone())]), js::list(vec![])), js::both(js::get(js::get(post.clone(), js::text("author")), js::text("flair")), || js::el(js::text("span"), js::object(vec![("class", js::text("quiet small")), ("text", js::get(js::get(post.clone(), js::text("author")), js::text("flair")))]), js::list(vec![])))])), js::el(js::text("span"), js::object(vec![("class", js::text("quiet small")), ("text", js::glue(js::list(vec![shortAge(js::get(post.clone(), js::text("minutesAgo"))), (if js::get(post.clone(), js::text("editedAt")).truthy() { js::text(", edited") } else { js::text("") })])))]), js::list(vec![]))]));
}

fn postCard(post: Value, openPost: Value) -> Value {
  let open = js::same(js::get(post.clone(), js::text("id")), openPost.clone());
  let text = readable(js::get(post.clone(), js::text("body")));
  let long = js::either(js::more(js::get(text.clone(), js::text("length")), LONG_POST()), || js::more(js::get(js::split(text.clone(), js::text("\u{a}")), js::text("length")), js::number(4.0)));
  return js::el(js::text("article"), js::object(vec![("class", js::text("card"))]), js::list(vec![byline(post.clone()), js::el(js::text("p"), js::object(vec![("class", (if js::either(open.clone(), || js::not(long.clone())).truthy() { js::text("body") } else { js::text("body folded") })), ("text", text.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("facts"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("tag")), ("text", boardLabel(js::get(post.clone(), js::text("board"))))]), js::list(vec![])), js::both(js::get(post.clone(), js::text("pinnedAt")), || js::el(js::text("span"), js::object(vec![("class", js::text("tag pinned")), ("text", js::text("pinned"))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("locked")), || js::el(js::text("span"), js::object(vec![("class", js::text("tag")), ("text", js::text("locked"))]), js::list(vec![]))), js::el(js::text("span"), js::object(vec![("class", js::text("quiet small")), ("text", count(js::fallback(js::get(post.clone(), js::text("replyCount")), || js::number(0.0)), js::text("reply"), js::text("replies")))]), js::list(vec![])), js::both(js::more(js::get(post.clone(), js::text("likeCount")), js::number(0.0)), || js::el(js::text("span"), js::object(vec![("class", js::text("quiet small")), ("text", count(js::get(post.clone(), js::text("likeCount")), js::text("like"), js::text("likes")))]), js::list(vec![]))), js::both(long.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("link")), ("text", (if open.clone().truthy() { js::text("show less") } else { js::text("read it all") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("togglePost")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![])))]))]));
}

fn list(state: Value) -> Value {
  if js::same(js::get(state.clone(), js::text("status")), js::text("loading")).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("note quiet")), ("text", js::text("getting the posts..."))]), js::list(vec![]));
  }
  if js::same(js::get(state.clone(), js::text("status")), js::text("failed")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("note"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("text", js::glue(js::list(vec![js::text("couldn't get the posts: "), js::get(state.clone(), js::text("message"))])))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button")), ("text", js::text("try again")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]));
  }
  if js::not(js::get(js::get(state.clone(), js::text("posts")), js::text("length"))).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("note quiet")), ("text", js::text("no posts here yet. start the conversation!"))]), js::list(vec![]));
  }
  return js::list(vec![js::map(js::get(state.clone(), js::text("posts")), |post: Value, unused1_: Value| -> Value {
    return postCard(post.clone(), js::get(state.clone(), js::text("openPost")));
  }), js::both(js::get(state.clone(), js::text("hasMore")), || js::el(js::text("button"), js::object(vec![("class", js::text("button")), ("text", (if js::get(state.clone(), js::text("loadingMore")).truthy() { js::text("getting more...") } else { js::text("show more posts") })), ("disabled", js::get(state.clone(), js::text("loadingMore"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])))]);
}

pub fn posts(state: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("screen"))]), js::list(vec![js::el(js::text("header"), js::object(vec![("class", js::text("top"))]), js::list(vec![js::el(js::text("h1"), js::object(vec![("class", js::text("title")), ("text", js::text("Wempo's Forum"))]), js::list(vec![])), js::el(js::text("nav"), js::object(vec![("class", js::text("chips"))]), js::list(vec![js::map(BOARDS(), |board: Value, unused1_: Value| -> Value {
    return boardChip(board.clone(), js::fallback(js::get(state.clone(), js::text("board")), || js::nothing()));
  })]))])), js::el(js::text("main"), js::object(vec![("class", js::text("page"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![list(state.clone())]))]))]));
}

pub static STYLES: &[Rule] = &[
  Rule { class: "screen", style: Style { row: Some(false), grow: Some(1.0), background: Some((0xf7efdcff, 0x131b27ff)), color: Some((0x24364aff, 0xe8e4d8ff)), font_size: Some(16.0), ..Style::NONE } },
  Rule { class: "top", style: Style { row: Some(false), gap: Some(10.0), padding_top: Some(14.0), padding_right: Some(16.0), padding_bottom: Some(14.0), padding_left: Some(16.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), ..Style::NONE } },
  Rule { class: "title", style: Style { font_size: Some(24.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "chips", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.0), ..Style::NONE } },
  Rule { class: "chip", style: Style { padding_top: Some(5.0), padding_right: Some(12.0), padding_bottom: Some(5.0), padding_left: Some(12.0), background: Some((0xf7efdcff, 0x131b27ff)), color: Some((0x24364aff, 0xe8e4d8ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius: Some(16.0), font_size: Some(14.0), ..Style::NONE } },
  Rule { class: "chip-picked", style: Style { background: Some((0x397357ff, 0x378255ff)), color: Some((0xffffffff, 0xffffffff)), border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(1.0), ..Style::NONE } },
  Rule { class: "page", style: Style { row: Some(false), scroll: Some(true), padding_top: Some(16.0), padding_right: Some(16.0), padding_bottom: Some(16.0), padding_left: Some(16.0), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "column", style: Style { row: Some(false), centered: Some(true), gap: Some(12.0), max_width: Some(720.0), ..Style::NONE } },
  Rule { class: "note", style: Style { row: Some(false), gap: Some(12.0), padding_top: Some(48.0), padding_right: Some(16.0), padding_bottom: Some(48.0), padding_left: Some(16.0), align: Some("center"), text_align: Some("center"), ..Style::NONE } },
  Rule { class: "card", style: Style { row: Some(false), gap: Some(10.0), padding_top: Some(14.0), padding_right: Some(16.0), padding_bottom: Some(14.0), padding_left: Some(16.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius: Some(12.0), ..Style::NONE } },
  Rule { class: "byline", style: Style { row: Some(true), gap: Some(10.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "avatar", style: Style { row: Some(true), width: Some(38.0), height: Some(38.0), align: Some("center"), justify: Some("center"), background: Some((0x397357ff, 0x378255ff)), radius: Some(19.0), ..Style::NONE } },
  Rule { class: "avatar-letter", style: Style { color: Some((0xffffffff, 0xffffffff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "who", style: Style { row: Some(false), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "name", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "quiet", style: Style { color: Some((0x52606fff, 0xa4aebaff)), ..Style::NONE } },
  Rule { class: "small", style: Style { font_size: Some(13.0), ..Style::NONE } },
  Rule { class: "folded", style: Style { clamp: Some(4.0), ..Style::NONE } },
  Rule { class: "facts", style: Style { row: Some(true), wrap: Some(true), gap: Some(10.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "tag", style: Style { padding_top: Some(2.0), padding_right: Some(9.0), padding_bottom: Some(2.0), padding_left: Some(9.0), background: Some((0xf7efdcff, 0x131b27ff)), color: Some((0x52606fff, 0xa4aebaff)), radius: Some(9.0), font_size: Some(13.0), ..Style::NONE } },
  Rule { class: "pinned", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x24364aff)), ..Style::NONE } },
  Rule { class: "link", style: Style { padding_top: Some(2.0), padding_right: Some(0.0), padding_bottom: Some(2.0), padding_left: Some(0.0), color: Some((0x245f49ff, 0x7fd0a2ff)), font_size: Some(14.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "button", style: Style { padding_top: Some(9.0), padding_right: Some(16.0), padding_bottom: Some(9.0), padding_left: Some(16.0), background: Some((0x397357ff, 0x378255ff)), color: Some((0xffffffff, 0xffffffff)), radius: Some(10.0), weight: Some(700.0), text_align: Some("center"), ..Style::NONE } },
];
