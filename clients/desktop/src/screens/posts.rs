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

fn ICONS() -> Value {
  return js::object(vec![("home", js::text("")), ("list", js::text("")), ("bell", js::text("")), ("logout", js::text("")), ("dots", js::text("")), ("sun", js::text("")), ("moon", js::text("")), ("lightbulb", js::text("")), ("trophy", js::text("")), ("scroll", js::text("")), ("tag", js::text("")), ("thumbUp", js::text("")), ("thumbDown", js::text("")), ("eye", js::text("")), ("chat", js::text("")), ("open", js::text("")), ("link", js::text("")), ("pin", js::text("")), ("image", js::text("")), ("lock", js::text("")), ("languages", js::text("")), ("crown", js::text(""))]);
}

fn TAG_LOOKS() -> Value {
  return js::list(vec![js::text(""), js::text("tag-red"), js::text("tag-yellow")]);
}

fn STRIPS() -> Value {
  return js::list(vec![js::text("strip-green"), js::text("strip-orange"), js::text("strip-blue")]);
}

fn HOME() -> Value {
  return js::text("/");
}

fn SIGN_IN() -> Value {
  return js::text("/signin");
}

fn PLACES() -> Value {
  return js::list(vec![js::object(vec![("icon", js::get(ICONS(), js::text("lightbulb"))), ("word", js::text("nav.suggestions")), ("href", js::text("/suggestions"))]), js::object(vec![("icon", js::get(ICONS(), js::text("trophy"))), ("word", js::text("nav.leaderboard")), ("href", js::text("/leaderboard"))]), js::object(vec![("icon", js::get(ICONS(), js::text("scroll"))), ("word", js::text("nav.rules")), ("href", js::text("/rules"))]), js::object(vec![("icon", js::get(ICONS(), js::text("tag"))), ("word", js::text("nav.tags")), ("href", js::text("/tags"))])]);
}

fn FOOTER() -> Value {
  return js::list(vec![js::object(vec![("word", js::text("shell.sourceCode")), ("href", js::text("https://github.com/Wempo-s-Silly-Projects/wempos-forum"))]), js::object(vec![("word", js::text("shell.terms")), ("href", js::text("/terms"))]), js::object(vec![("word", js::text("shell.privacy")), ("href", js::text("/privacy"))]), js::object(vec![("word", js::text("shell.copyright")), ("href", js::text("/copyright"))]), js::object(vec![("word", js::text("shell.takeItDown")), ("href", js::text("/take-it-down"))])]);
}

fn icon(letter: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", js::text("icon")), ("text", letter.clone())]), js::list(vec![]));
}

fn piece(post: Value, part: Value) -> Value {
  if js::get(part.clone(), js::text("href")).truthy() {
    return js::el(js::text("span"), js::object(vec![("class", (if js::same(js::get(part.clone(), js::text("type")), js::text("link")).truthy() { js::text("text-link") } else { js::text("text-mention") })), ("text", js::get(part.clone(), js::text("text"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(part.clone(), js::text("href"))]))])]))]))]), js::list(vec![]));
  }
  if js::both(js::same(js::get(part.clone(), js::text("type")), js::text("spoiler")), || js::not(js::get(part.clone(), js::text("open")))).truthy() {
    return js::el(js::text("span"), js::object(vec![("class", js::text("spoiler")), ("text", js::get(part.clone(), js::text("text"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("showSpoiler")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), js::get(part.clone(), js::text("spoiler"))]))])]))]))]), js::list(vec![]));
  }
  return js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("text-"), js::get(part.clone(), js::text("type"))]))), ("text", js::get(part.clone(), js::text("text")))]), js::list(vec![]));
}

fn line(post: Value, parts: Value, look: Value) -> Value {
  return js::el(js::text("p"), js::object(vec![("class", js::glue(js::list(vec![js::text("words "), look.clone()])))]), js::list(vec![js::map(parts.clone(), |part: Value, unused1_: Value| -> Value {
    return piece(post.clone(), part.clone());
  })]));
}

fn block(post: Value, given1_: Value) -> Value {
  let from2_ = given1_.clone();
  let kind = js::get(from2_.clone(), js::text("kind"));
  let level = js::get(from2_.clone(), js::text("level"));
  let text = js::get(from2_.clone(), js::text("text"));
  let lines = js::get(from2_.clone(), js::text("lines"));
  if js::same(kind.clone(), js::text("code")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("code-block"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("words code"))]), js::list(vec![text.clone()]))]));
  }
  if js::same(kind.clone(), js::text("heading")).truthy() {
    return js::el(js::text("h3"), js::object(vec![("class", js::glue(js::list(vec![js::text("words heading-"), (if js::more(level.clone(), js::number(2.0)).truthy() { js::number(3.0) } else { level.clone() })])))]), js::list(vec![js::map(js::get(lines.clone(), js::number(0.0)), |part: Value, unused1_: Value| -> Value {
      return piece(post.clone(), part.clone());
    })]));
  }
  if js::same(kind.clone(), js::text("list")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("list"))]), js::list(vec![js::map(lines.clone(), |parts: Value, unused1_: Value| -> Value {
      return js::el(js::text("div"), js::object(vec![("class", js::text("list-item"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("text", js::text("•"))]), js::list(vec![])), line(post.clone(), parts.clone(), js::text("grow"))]));
    })]));
  }
  if js::same(kind.clone(), js::text("quote")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("quote"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("quote-strip"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("quote-text"))]), js::list(vec![js::map(lines.clone(), |parts: Value, unused1_: Value| -> Value {
      return line(post.clone(), parts.clone(), js::text(""));
    })]))]));
  }
  return line(post.clone(), js::get(lines.clone(), js::number(0.0)), js::text("body"));
}

fn written(post: Value, words: Value) -> Value {
  let blocks = js::map(js::get(post.clone(), js::text("blocks")), |one: Value, unused1_: Value| -> Value {
    return block(post.clone(), one.clone());
  });
  if js::not(js::get(post.clone(), js::text("long"))).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("written"))]), js::list(vec![blocks.clone()]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("written"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if js::get(post.clone(), js::text("unfolded")).truthy() { js::text("written") } else { js::text("written folded") }))]), js::list(vec![blocks.clone()])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(words.clone(), (if js::get(post.clone(), js::text("unfolded")).truthy() { js::text("longPost.showLess") } else { js::text("longPost.showMore") }))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleFold")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![]))]));
}

fn avatar(given3_: Value, look: Value) -> Value {
  let from4_ = given3_.clone();
  let picture = js::get(from4_.clone(), js::text("picture"));
  let drawing = js::get(from4_.clone(), js::text("drawing"));
  let about = js::get(from4_.clone(), js::text("about"));
  if picture.clone().truthy() {
    return js::el(js::text("img"), js::object(vec![("class", js::glue(js::list(vec![js::text("avatar "), look.clone()]))), ("src", picture.clone()), ("alt", about.clone())]), js::list(vec![]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::glue(js::list(vec![js::text("avatar avatar-drawn "), look.clone()]))), ("aria-label", about.clone())]), js::list(vec![js::map(js::get(drawing.clone(), js::text("rows")), |row: Value, unused1_: Value| -> Value {
    return js::el(js::text("div"), js::object(vec![("class", js::text("avatar-row"))]), js::list(vec![js::map(row.clone(), |filled: Value, unused1_: Value| -> Value {
      return js::el(js::text("div"), js::object(vec![("class", js::text("avatar-square")), ("style", (if filled.clone().truthy() { js::object(vec![("background", js::get(drawing.clone(), js::text("color")))]) } else { js::nothing() }))]), js::list(vec![]));
    })]));
  })]));
}

fn byline(post: Value, words: Value) -> Value {
  let from5_ = post.clone();
  let author = js::get(from5_.clone(), js::text("author"));
  let rank = js::get(from5_.clone(), js::text("rank"));
  let place = js::both(rank.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("rank")), ("text", js::glue(js::list(vec![js::text("#"), rank.clone()])))]), js::list(vec![])));
  if js::not(author.clone()).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("author"))]), js::list(vec![place.clone(), js::el(js::text("span"), js::object(vec![("class", js::text("name")), ("text", js::get(words.clone(), js::text("render.removedAccount")))]), js::list(vec![]))]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("author"))]), js::list(vec![place.clone(), js::el(js::text("div"), js::object(vec![]), js::list(vec![avatar(author.clone(), js::text("")), js::both(js::get(author.clone(), js::text("crowned")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon crown")), ("text", js::get(ICONS(), js::text("crown")))]), js::list(vec![])))])), js::el(js::text("button"), js::object(vec![("class", js::text("name name-link")), ("text", js::get(author.clone(), js::text("name"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(author.clone(), js::text("href"))]))])]))]))]), js::list(vec![])), js::map(js::get(author.clone(), js::text("chips")), |given6_: Value, unused1_: Value| -> Value {
    let from7_ = given6_.clone();
    let kind = js::get(from7_.clone(), js::text("kind"));
    let text = js::get(from7_.clone(), js::text("text"));
    let title = js::get(from7_.clone(), js::text("title"));
    return js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("chip chip-"), kind.clone()]))), ("title", title.clone()), ("text", (if js::same(kind.clone(), js::text("flair")).truthy() { text.clone() } else { js::upper(text.clone()) }))]), js::list(vec![]));
  })]));
}

fn marks(post: Value, words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("marks"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("title", js::get(post.clone(), js::text("full"))), ("text", js::get(post.clone(), js::text("ago")))]), js::list(vec![])), js::both(js::get(post.clone(), js::text("edited")), || js::el(js::text("button"), js::object(vec![("class", js::text("time time-link")), ("text", js::glue(js::list(vec![js::get(words.clone(), js::text("render.edited")), js::text(" "), js::get(words.clone(), js::text("render.history"))]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleHistory")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("pinned")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon pinned")), ("text", js::get(ICONS(), js::text("pin"))), ("aria-label", js::get(words.clone(), js::text("render.pinned"))), ("title", js::get(words.clone(), js::text("render.pinned")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("featured")), || (if js::get(js::get(post.clone(), js::text("featured")), js::text("href")).truthy() { js::el(js::text("button"), js::object(vec![("class", js::text("chip featured")), ("text", js::get(js::get(post.clone(), js::text("featured")), js::text("host"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(js::get(post.clone(), js::text("featured")), js::text("href"))]))])]))]))]), js::list(vec![])) } else { js::el(js::text("span"), js::object(vec![("class", js::text("chip featured")), ("title", js::get(words.clone(), js::text("render.newMemberTitle"))), ("text", js::get(js::get(post.clone(), js::text("featured")), js::text("host")))]), js::list(vec![])) })), js::both(js::get(post.clone(), js::text("locked")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon muted")), ("text", js::get(ICONS(), js::text("lock"))), ("aria-label", js::get(words.clone(), js::text("threadLock.note"))), ("title", js::get(words.clone(), js::text("threadLock.note")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("decided")), || js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("chip decided-"), js::get(post.clone(), js::text("decided"))]))), ("text", js::get(words.clone(), (if js::same(js::get(post.clone(), js::text("decided")), js::text("resolved")).truthy() { js::text("render.resolved") } else { js::text("render.declined") })))]), js::list(vec![])))]));
}

fn pictures(post: Value, words: Value) -> Value {
  let all = js::get(post.clone(), js::text("pictures"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("pictures"))]), js::list(vec![js::map(all.clone(), |given8_: Value, index: Value| -> Value {
    let from9_ = given8_.clone();
    let src = js::get(from9_.clone(), js::text("src"));
    let awaiting = js::get(from9_.clone(), js::text("awaiting"));
    return js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("picture-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openPicture")), ("with", js::list(vec![src.clone()]))])]))])), ("aria-label", (if js::more(js::get(all.clone(), js::text("length")), js::number(1.0)).truthy() { js::join(js::split(js::join(js::split(js::get(words.clone(), js::text("render.viewFullImageOf")), js::text("{index}")), js::add(index.clone(), js::number(1.0))), js::text("{total}")), js::get(all.clone(), js::text("length"))) } else { js::get(words.clone(), js::text("render.viewFullImage")) }))]), js::list(vec![js::el(js::text("img"), js::object(vec![("class", js::text("picture")), ("src", src.clone()), ("alt", js::text(""))]), js::list(vec![]))])), js::both(awaiting.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("waiting"))]), js::list(vec![icon(js::get(ICONS(), js::text("image"))), js::get(words.clone(), js::text("render.imageAwaitingReview"))])))]);
  })]));
}

fn reply(post: Value, given10_: Value) -> Value {
  let from11_ = given10_.clone();
  let name = js::get(from11_.clone(), js::text("name"));
  let picture = js::get(from11_.clone(), js::text("picture"));
  let text = js::get(from11_.clone(), js::text("text"));
  let ago = js::get(from11_.clone(), js::text("ago"));
  let full = js::get(from11_.clone(), js::text("full"));
  return js::el(js::text("button"), js::object(vec![("class", js::text("reply")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])]))]))]), js::list(vec![js::both(picture.clone(), || js::el(js::text("img"), js::object(vec![("class", js::text("avatar avatar-small")), ("src", picture.clone()), ("alt", js::text(""))]), js::list(vec![]))), js::el(js::text("span"), js::object(vec![("class", js::text("reply-name")), ("text", name.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("reply-text")), ("text", text.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("reply-time")), ("title", full.clone()), ("text", ago.clone())]), js::list(vec![]))]));
}

fn replies(post: Value, words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("replies"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("replies-title")), ("text", js::upper(js::get(words.clone(), js::text("render.repliesCaption"))))]), js::list(vec![])), js::map(js::get(post.clone(), js::text("latestReplies")), |one: Value, unused1_: Value| -> Value {
    return reply(post.clone(), one.clone());
  })]));
}

fn poll(given12_: Value) -> Value {
  let from13_ = given12_.clone();
  let question = js::get(from13_.clone(), js::text("question"));
  let options = js::get(from13_.clone(), js::text("options"));
  let total = js::get(from13_.clone(), js::text("total"));
  let note = js::get(from13_.clone(), js::text("note"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("poll"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("poll-question")), ("text", question.clone())]), js::list(vec![])), js::map(options.clone(), |given14_: Value, unused1_: Value| -> Value {
    let from15_ = given14_.clone();
    let label = js::get(from15_.clone(), js::text("label"));
    let count = js::get(from15_.clone(), js::text("count"));
    let share = js::get(from15_.clone(), js::text("share"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("poll-row"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("poll-label")), ("text", label.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("poll-bar"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("poll-fill")), ("style", js::object(vec![("width", share.clone())]))]), js::list(vec![]))])), js::el(js::text("span"), js::object(vec![("class", js::text("muted")), ("text", count.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("poll-share")), ("text", share.clone())]), js::list(vec![]))]));
  }), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", total.clone())]), js::list(vec![])), js::both(note.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", note.clone())]), js::list(vec![])))]));
}

fn history(post: Value, words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("history"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("render.earlierVersions")))]), js::list(vec![])), js::both(js::same(js::get(js::get(post.clone(), js::text("history")), js::text("length")), js::number(0.0)), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("render.noEarlierVersions")))]), js::list(vec![]))), js::map(js::get(post.clone(), js::text("history")), |given16_: Value, unused1_: Value| -> Value {
    let from17_ = given16_.clone();
    let ago = js::get(from17_.clone(), js::text("ago"));
    let full = js::get(from17_.clone(), js::text("full"));
    let text = js::get(from17_.clone(), js::text("text"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("history-version"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("title", full.clone()), ("text", ago.clone())]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("words"))]), js::list(vec![text.clone()]))]));
  })]));
}

fn openButton(post: Value, words: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("aria-label", js::get(words.clone(), js::text("render.openPost"))), ("title", js::get(words.clone(), js::text("render.openPost"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("open")))]));
}

fn reaction(letter: Value, label: Value, count: Value, heat: Value) -> Value {
  let name = (if js::same(count.clone(), js::nothing()).truthy() { label.clone() } else { js::glue(js::list(vec![label.clone(), js::text(" ("), count.clone(), js::text(")")])) });
  return js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("disabled", js::yes()), ("aria-label", name.clone()), ("title", name.clone())]), js::list(vec![icon(letter.clone()), js::both(js::different(count.clone(), js::nothing()), || js::el(js::text("span"), js::object(vec![("class", (if heat.clone().truthy() { js::glue(js::list(vec![js::text("heat-"), heat.clone()])) } else { js::text("") })), ("text", count.clone())]), js::list(vec![])))]));
}

fn buttons(post: Value, toggle: Value, given18_: Value) -> Value {
  let from19_ = given18_.clone();
  let words = js::get(from19_.clone(), js::text("words"));
  let menu = js::get(from19_.clone(), js::text("menu"));
  let copied = js::get(from19_.clone(), js::text("copied"));
  let thread = js::get(from19_.clone(), js::text("thread"));
  let more = js::glue(js::list(vec![js::text("post-"), js::get(post.clone(), js::text("id"))]));
  let open = js::same(menu.clone(), more.clone());
  return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![reaction(js::get(ICONS(), js::text("thumbUp")), js::get(words.clone(), js::text("render.like")), js::get(post.clone(), js::text("likes")), js::get(post.clone(), js::text("likeHeat"))), reaction(js::get(ICONS(), js::text("thumbDown")), js::get(words.clone(), js::text("render.dislike")), js::get(post.clone(), js::text("dislikes")), js::nothing()), js::both(js::different(js::get(post.clone(), js::text("views")), js::nothing()), || js::el(js::text("div"), js::object(vec![("class", js::text("button quiet")), ("aria-label", js::glue(js::list(vec![js::get(words.clone(), js::text("render.views")), js::text(" ("), js::get(post.clone(), js::text("views")), js::text(")")]))), ("title", js::get(words.clone(), js::text("render.views")))]), js::list(vec![icon(js::get(ICONS(), js::text("eye"))), js::el(js::text("span"), js::object(vec![("class", (if js::get(post.clone(), js::text("viewHeat")).truthy() { js::glue(js::list(vec![js::text("heat-"), js::get(post.clone(), js::text("viewHeat"))])) } else { js::text("") })), ("text", js::get(post.clone(), js::text("views")))]), js::list(vec![]))]))), js::both(js::more(js::get(post.clone(), js::text("replies")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("reply-count")), ("aria-label", js::glue(js::list(vec![js::get(words.clone(), js::text("render.replies")), js::text(" ("), js::get(post.clone(), js::text("replies")), js::text(")")]))), ("title", js::get(words.clone(), js::text("render.replies")))]), js::list(vec![icon(js::get(ICONS(), js::text("chat"))), js::get(post.clone(), js::text("replies"))]))), js::both(js::not(js::both(js::both(thread.clone(), || js::get(thread.clone(), js::text("post"))), || js::same(js::get(js::get(thread.clone(), js::text("post")), js::text("id")), js::get(post.clone(), js::text("id"))))), || openButton(post.clone(), words.clone())), js::both(toggle.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("text", toggle.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleReplies")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![]))), js::el(js::text("button"), js::object(vec![("class", (if open.clone().truthy() { js::text("button quiet button-open") } else { js::text("button quiet") })), ("aria-label", js::get(words.clone(), js::text("threadActions.more"))), ("title", js::get(words.clone(), js::text("threadActions.more"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![more.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("dots")))])), js::both(js::same(copied.clone(), js::get(post.clone(), js::text("id"))), || js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("render.linkCopied")))]), js::list(vec![])))])), js::both(open.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("menu"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyLink")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("link"))), js::get(words.clone(), (if js::both(thread.clone(), || js::get(post.clone(), js::text("inReplyTo"))).truthy() { js::text("render.copyReplyLink") } else { js::text("render.copyLink") }))]))])))]);
}

fn card(post: Value, given20_: Value, state: Value) -> Value {
  let from21_ = given20_.clone();
  let index = js::get(from21_.clone(), js::text("index"));
  let toggle = js::get(from21_.clone(), js::text("toggle"));
  let fresh = js::get(from21_.clone(), js::text("fresh"));
  let from22_ = state.clone();
  let words = js::get(from22_.clone(), js::text("words"));
  let wide = js::get(from22_.clone(), js::text("wide"));
  let thread = js::get(from22_.clone(), js::text("thread"));
  let here = js::both(thread.clone(), || js::same(js::get(thread.clone(), js::text("at")), js::get(post.clone(), js::text("id"))));
  return js::el(js::text("article"), js::object(vec![("id", js::glue(js::list(vec![js::text("post-"), js::get(post.clone(), js::text("id"))]))), ("class", js::glue(js::list(vec![js::text("card "), (if js::get(post.clone(), js::text("hidden")).truthy() { js::text("card-hidden") } else { js::text("") }), js::text(" "), (if here.clone().truthy() { js::text("card-here") } else { js::text("") })])))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::glue(js::list(vec![js::text("strip "), (if fresh.clone().truthy() { js::text("strip-new") } else { js::get(STRIPS(), js::remainder(index.clone(), js::number(3.0))) })])))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("card-inside") } else { js::text("card-inside card-narrow") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("top-line") } else { js::text("top-line top-line-narrow") }))]), js::list(vec![byline(post.clone(), words.clone()), marks(post.clone(), words.clone()), js::both(fresh.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("new-chip")), ("text", js::get(words.clone(), js::text("catchUp.newChip")))]), js::list(vec![])))])), js::both(js::get(post.clone(), js::text("notice")), || js::el(js::text("p"), js::object(vec![("class", js::text("notice")), ("text", js::get(post.clone(), js::text("notice")))]), js::list(vec![]))), written(post.clone(), words.clone()), js::both(js::get(post.clone(), js::text("inReplyTo")), || js::el(js::text("button"), js::object(vec![("class", js::text("in-reply-to")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(js::get(post.clone(), js::text("inReplyTo")), js::text("href"))]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("one-line")), ("text", js::get(js::get(post.clone(), js::text("inReplyTo")), js::text("text")))]), js::list(vec![]))]))), js::both(js::more(js::get(js::get(post.clone(), js::text("pictures")), js::text("length")), js::number(0.0)), || pictures(post.clone(), words.clone())), js::both(js::more(js::get(js::get(post.clone(), js::text("latestReplies")), js::text("length")), js::number(0.0)), || replies(post.clone(), words.clone())), js::both(js::get(post.clone(), js::text("poll")), || poll(js::get(post.clone(), js::text("poll")))), buttons(post.clone(), toggle.clone(), state.clone()), js::both(js::get(post.clone(), js::text("history")), || history(post.clone(), words.clone()))]))]));
}

fn introduction(given23_: Value) -> Value {
  let from24_ = given23_.clone();
  let words = js::get(from24_.clone(), js::text("words"));
  let wide = js::get(from24_.clone(), js::text("wide"));
  return js::el(js::text("section"), js::object(vec![("class", (if wide.clone().truthy() { js::text("intro") } else { js::text("intro intro-narrow") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("tape"))]), js::list(vec![])), js::el(js::text("h1"), js::object(vec![("class", (if wide.clone().truthy() { js::text("intro-title") } else { js::text("intro-title intro-title-narrow") })), ("text", js::get(words.clone(), js::text("feed.introTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("intro-text")), ("text", js::get(words.clone(), js::text("intro.welcome")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("tags"))]), js::list(vec![js::map(js::list(vec![js::text("intro.interestOnline"), js::text("intro.interestThemes"), js::text("intro.interestFlairs"), js::text("intro.interestBanners"), js::text("intro.interestMore")]), |word: Value, index: Value| -> Value {
    return js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("tag "), js::fallback(js::get(TAG_LOOKS(), index.clone()), || js::text(""))]))), ("text", js::get(words.clone(), word.clone()))]), js::list(vec![]));
  })])), js::el(js::text("span"), js::object(vec![("class", js::text("doodle")), ("text", js::text(":3"))]), js::list(vec![]))]));
}

fn door(given25_: Value) -> Value {
  let from26_ = given25_.clone();
  let words = js::get(from26_.clone(), js::text("words"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("panel-title")), ("text", js::get(words.clone(), js::text("auth.doorTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("auth.signInBody")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button primary panel-button")), ("text", js::get(words.clone(), js::text("common.signIn"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![]))]));
}

fn tab(label: Value, title: Value, picked: Value, id: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("tab picked") } else { js::text("tab") })), ("title", title.clone()), ("text", label.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openBoard")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![]));
}

fn tabs(given27_: Value) -> Value {
  let from28_ = given27_.clone();
  let words = js::get(from28_.clone(), js::text("words"));
  let boards = js::get(from28_.clone(), js::text("boards"));
  let board = js::get(from28_.clone(), js::text("board"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("tabs"))]), js::list(vec![tab(js::get(words.clone(), js::text("feed.recentActivity")), js::nothing(), js::no(), js::nothing()), js::map(boards.clone(), |given29_: Value, unused1_: Value| -> Value {
    let from30_ = given29_.clone();
    let id = js::get(from30_.clone(), js::text("id"));
    let label = js::get(from30_.clone(), js::text("label"));
    let blurb = js::get(from30_.clone(), js::text("blurb"));
    return tab(label.clone(), blurb.clone(), js::same(id.clone(), board.clone()), id.clone());
  })]));
}

fn view(label: Value, picked: Value, id: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("view picked") } else { js::text("view") })), ("text", label.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openView")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![]));
}

fn views(given31_: Value) -> Value {
  let from32_ = given31_.clone();
  let words = js::get(from32_.clone(), js::text("words"));
  let newest = js::get(from32_.clone(), js::text("newest"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("feed.viewLabel")))]), js::list(vec![view(js::get(words.clone(), js::text("feed.viewActive")), js::not(newest.clone()), js::text("latest")), view(js::get(words.clone(), js::text("feed.viewNewest")), newest.clone(), js::text("new"))]));
}

fn posts_(state: Value) -> Value {
  let from33_ = state.clone();
  let words = js::get(from33_.clone(), js::text("words"));
  let status = js::get(from33_.clone(), js::text("status"));
  let message = js::get(from33_.clone(), js::text("message"));
  let posts = js::get(from33_.clone(), js::text("posts"));
  let board = js::get(from33_.clone(), js::text("board"));
  let hasMore = js::get(from33_.clone(), js::text("hasMore"));
  let loadingMore = js::get(from33_.clone(), js::text("loadingMore"));
  let ended = js::get(from33_.clone(), js::text("ended"));
  if js::same(status.clone(), js::text("loading")).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![]));
  }
  if js::same(status.clone(), js::text("failed")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", message.clone())]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.retry"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]));
  }
  if js::not(js::get(posts.clone(), js::text("length"))).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", js::get(state.clone(), js::text("empty")))]), js::list(vec![]));
  }
  let older = js::get(words.clone(), (if js::same(board.clone(), js::text("suggestions")).truthy() { js::text("feed.loadOlderSuggestions") } else { js::text("feed.loadOlderPosts") }));
  return js::list(vec![js::map(posts.clone(), |post: Value, index: Value| -> Value {
    return card(post.clone(), js::object(vec![("index", index.clone()), ("toggle", js::nothing()), ("fresh", js::no())]), state.clone());
  }), js::both(hasMore.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("text", (if loadingMore.clone().truthy() { js::get(words.clone(), js::text("common.loading")) } else { older.clone() })), ("disabled", loadingMore.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))), js::both(ended.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("end"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("text", js::get(words.clone(), js::text("feed.endOfFeed")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("text", js::get(words.clone(), js::text("feed.backToTop"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toTop")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))])))]);
}

fn ways(given34_: Value) -> Value {
  let from35_ = given34_.clone();
  let words = js::get(from35_.clone(), js::text("words"));
  let thread = js::get(from35_.clone(), js::text("thread"));
  let from36_ = thread.clone();
  let people = js::get(from36_.clone(), js::text("people"));
  let top = js::get(from36_.clone(), js::text("top"));
  let enough = js::get(from36_.clone(), js::text("enough"));
  let byAuthor = js::get(from36_.clone(), js::text("byAuthor"));
  let listed = js::get(from36_.clone(), js::text("listed"));
  let jumping = js::get(from36_.clone(), js::text("jumping"));
  let entries = js::get(from36_.clone(), js::text("entries"));
  return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("glance")), ("aria-label", js::get(words.clone(), js::text("glance.label")))]), js::list(vec![js::el(js::text("span"), js::object(vec![("text", people.clone())]), js::list(vec![])), js::both(top.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(top.clone(), js::text("label"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![js::get(top.clone(), js::text("id"))]))])]))]))]), js::list(vec![])))])), js::both(js::either(js::either(enough.clone(), || byAuthor.clone()), || listed.clone()), || js::el(js::text("nav"), js::object(vec![("class", js::text("jumps")), ("aria-label", js::get(words.clone(), js::text("outline.label")))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", (if jumping.clone().truthy() { js::text("button quiet small-button button-open") } else { js::text("button quiet small-button") })), ("text", js::get(words.clone(), js::text("outline.toggle"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleJumps")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::both(jumping.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::both(enough.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(words.clone(), js::text("post.latestReply"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToLatest")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))), js::both(byAuthor.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(words.clone(), js::text("post.nextAuthorReply"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToAuthor")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))), js::both(enough.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(words.clone(), js::text("post.firstPost"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![js::get(js::get(thread.clone(), js::text("post")), js::text("id"))]))])]))]))]), js::list(vec![])))]))), js::both(js::more(js::get(entries.clone(), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("entries"))]), js::list(vec![js::map(entries.clone(), |given37_: Value, unused1_: Value| -> Value {
    let from38_ = given37_.clone();
    let id = js::get(from38_.clone(), js::text("id"));
    let name = js::get(from38_.clone(), js::text("name"));
    let ago = js::get(from38_.clone(), js::text("ago"));
    return js::el(js::text("button"), js::object(vec![("class", (if js::same(js::get(thread.clone(), js::text("at")), id.clone()).truthy() { js::text("entry entry-here") } else { js::text("entry") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("reply-name")), ("text", name.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("text", ago.clone())]), js::list(vec![]))]));
  })])))])))]);
}

fn answer(one: Value, index: Value, state: Value) -> Value {
  return js::list(vec![js::both(js::get(one.clone(), js::text("firstNew")), || js::el(js::text("div"), js::object(vec![("id", js::text("new")), ("class", js::text("news"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("news-line"))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("text", js::get(js::get(state.clone(), js::text("words")), js::text("catchUp.divider")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("news-line"))]), js::list(vec![]))]))), card(js::get(one.clone(), js::text("card")), js::object(vec![("index", index.clone()), ("toggle", js::get(one.clone(), js::text("toggle"))), ("fresh", js::get(one.clone(), js::text("new")))]), state.clone()), js::both(js::get(one.clone(), js::text("under")), || js::el(js::text("div"), js::object(vec![("class", js::text("under"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("under-line"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("under-replies"))]), js::list(vec![js::both(js::get(one.clone(), js::text("waiting")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(js::get(state.clone(), js::text("words")), js::text("common.loading")))]), js::list(vec![]))), js::both(js::both(js::not(js::get(one.clone(), js::text("waiting"))), || js::same(js::get(js::get(one.clone(), js::text("under")), js::text("length")), js::number(0.0))), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(js::get(state.clone(), js::text("words")), js::text("render.noReplies")))]), js::list(vec![]))), js::map(js::get(one.clone(), js::text("under")), |reply: Value, place: Value| -> Value {
    return card(reply.clone(), js::object(vec![("index", place.clone()), ("toggle", js::nothing()), ("fresh", js::no())]), state.clone());
  })]))])))]);
}

fn conversation(state: Value) -> Value {
  let from39_ = state.clone();
  let words = js::get(from39_.clone(), js::text("words"));
  let thread = js::get(from39_.clone(), js::text("thread"));
  let wide = js::get(from39_.clone(), js::text("wide"));
  let from40_ = thread.clone();
  let slow = js::get(from40_.clone(), js::text("slow"));
  let locked = js::get(from40_.clone(), js::text("locked"));
  let all = js::get(from40_.clone(), js::text("replies"));
  let news = js::get(from40_.clone(), js::text("news"));
  let hasOlder = js::get(from40_.clone(), js::text("hasOlder"));
  let loadingOlder = js::get(from40_.clone(), js::text("loadingOlder"));
  if js::not(js::get(all.clone(), js::text("length"))).truthy() {
    return js::list(vec![js::both(locked.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("threadLock.note")))]), js::list(vec![]))), js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(words.clone(), js::text("post.repliesTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", js::get(words.clone(), js::text("post.noReplies")))]), js::list(vec![]))]);
  }
  return js::list(vec![js::both(slow.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", slow.clone())]), js::list(vec![]))), js::both(locked.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("threadLock.note")))]), js::list(vec![]))), js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(words.clone(), js::text("post.repliesTitle")))]), js::list(vec![])), js::both(wide.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("post.keysHint")))]), js::list(vec![]))), ways(state.clone()), js::both(news.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", news.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToNew")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]))), js::map(all.clone(), |one: Value, index: Value| -> Value {
    return answer(one.clone(), index.clone(), state.clone());
  }), js::both(hasOlder.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("text", js::get(words.clone(), (if loadingOlder.clone().truthy() { js::text("common.loading") } else { js::text("post.loadOlderReplies") }))), ("disabled", loadingOlder.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadOlder")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])))]);
}

fn suggested(given41_: Value) -> Value {
  let from42_ = given41_.clone();
  let words = js::get(from42_.clone(), js::text("words"));
  let thread = js::get(from42_.clone(), js::text("thread"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("suggested"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("panel-title")), ("text", js::get(words.clone(), js::text("suggestedTopics.title")))]), js::list(vec![])), js::map(js::get(thread.clone(), js::text("suggested")), |given43_: Value, unused1_: Value| -> Value {
    let from44_ = given43_.clone();
    let href = js::get(from44_.clone(), js::text("href"));
    let text = js::get(from44_.clone(), js::text("text"));
    let by = js::get(from44_.clone(), js::text("by"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("suggested-post")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("text-link")), ("text", text.clone())]), js::list(vec![])), js::both(by.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", by.clone())]), js::list(vec![])))]));
  })]));
}

fn page(state: Value) -> Value {
  let from45_ = state.clone();
  let words = js::get(from45_.clone(), js::text("words"));
  let thread = js::get(from45_.clone(), js::text("thread"));
  if js::same(js::get(thread.clone(), js::text("status")), js::text("loading")).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![]));
  }
  if js::same(js::get(thread.clone(), js::text("status")), js::text("gone")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("heading center")), ("text", js::get(words.clone(), js::text("app.notFoundHeading")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(words.clone(), js::text("app.notFoundBody")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("app.notFoundHome"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![HOME()]))])]))]))]), js::list(vec![]))]));
  }
  if js::same(js::get(thread.clone(), js::text("status")), js::text("failed")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(thread.clone(), js::text("message")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.retry"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]));
  }
  return js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(words.clone(), js::text("post.conversationTitle")))]), js::list(vec![])), card(js::get(thread.clone(), js::text("post")), js::object(vec![("index", js::number(0.0)), ("toggle", js::nothing()), ("fresh", js::no())]), state.clone()), js::both(js::more(js::get(js::get(thread.clone(), js::text("tags")), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("tags.chipsLabel")))]), js::list(vec![js::map(js::get(thread.clone(), js::text("tags")), |given46_: Value, unused1_: Value| -> Value {
    let from47_ = given46_.clone();
    let label = js::get(from47_.clone(), js::text("label"));
    let href = js::get(from47_.clone(), js::text("href"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("post-tag")), ("text", label.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![]));
  })]))), conversation(state.clone()), js::both(js::more(js::get(js::get(thread.clone(), js::text("suggested")), js::text("length")), js::number(0.0)), || suggested(state.clone()))]);
}

fn online(given48_: Value) -> Value {
  let from49_ = given48_.clone();
  let words = js::get(from49_.clone(), js::text("words"));
  let here = js::get(from49_.clone(), js::text("online"));
  let wide = js::get(from49_.clone(), js::text("wide"));
  return js::el(js::text("section"), js::object(vec![("class", (if wide.clone().truthy() { js::text("online online-corner") } else { js::text("online") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("online-title"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("online.heading")))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("online-count")), ("text", js::get(here.clone(), js::text("count")))]), js::list(vec![]))])), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("online.note")))]), js::list(vec![])), js::map(js::get(here.clone(), js::text("groups")), |given50_: Value, unused1_: Value| -> Value {
    let from51_ = given50_.clone();
    let heading = js::get(from51_.clone(), js::text("heading"));
    let names = js::get(from51_.clone(), js::text("names"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("online-group"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", heading.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("online-names"))]), js::list(vec![js::map(names.clone(), |name: Value, unused1_: Value| -> Value {
      return js::el(js::text("button"), js::object(vec![("class", js::text("online-name")), ("text", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::glue(js::list(vec![js::text("/users/"), name.clone()]))]))])]))]))]), js::list(vec![]));
    })]))]));
  }), js::both(js::get(here.clone(), js::text("more")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(here.clone(), js::text("more")))]), js::list(vec![])))]));
}

fn footer(given52_: Value) -> Value {
  let from53_ = given52_.clone();
  let words = js::get(from53_.clone(), js::text("words"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("footer"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(words.clone(), js::text("shell.footer")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("footer-links"))]), js::list(vec![js::map(FOOTER(), |given54_: Value, unused1_: Value| -> Value {
    let from55_ = given54_.clone();
    let word = js::get(from55_.clone(), js::text("word"));
    let href = js::get(from55_.clone(), js::text("href"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("footer-link")), ("text", js::get(words.clone(), word.clone())), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![]));
  })]))]));
}

fn content(state: Value) -> Value {
  let from56_ = state.clone();
  let words = js::get(from56_.clone(), js::text("words"));
  let board = js::get(from56_.clone(), js::text("board"));
  if js::get(state.clone(), js::text("thread")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![js::both(js::get(state.clone(), js::text("trouble")), || js::el(js::text("p"), js::object(vec![("class", js::text("trouble")), ("text", js::get(state.clone(), js::text("trouble")))]), js::list(vec![]))), page(state.clone()), footer(state.clone())]));
  }
  let here = js::find(js::get(state.clone(), js::text("boards")), |given57_: Value, unused1_: Value| -> Value {
    let from58_ = given57_.clone();
    let id = js::get(from58_.clone(), js::text("id"));
    return js::same(id.clone(), board.clone());
  });
  return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![js::both(js::get(state.clone(), js::text("trouble")), || js::el(js::text("p"), js::object(vec![("class", js::text("trouble")), ("text", js::get(state.clone(), js::text("trouble")))]), js::list(vec![]))), (if here.clone().truthy() { js::list(vec![tabs(state.clone()), js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(here.clone(), js::text("label")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(here.clone(), js::text("blurb")))]), js::list(vec![])), js::both(js::different(board.clone(), js::text("suggestions")), || views(state.clone()))]) } else { js::list(vec![introduction(state.clone()), door(state.clone()), js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(words.clone(), js::text("feed.recentActivity")))]), js::list(vec![])), views(state.clone())]) }), posts_(state.clone()), js::both(js::both(js::not(js::get(state.clone(), js::text("wide"))), || js::get(state.clone(), js::text("online"))), || online(state.clone())), footer(state.clone())]));
}

fn entry(letter: Value, label: Value, href: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::both(letter.clone(), || icon(letter.clone())), label.clone()]));
}

fn places(given59_: Value) -> Value {
  let from60_ = given59_.clone();
  let words = js::get(from60_.clone(), js::text("words"));
  let boards = js::get(from60_.clone(), js::text("boards"));
  return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("menu-row"))]), js::list(vec![js::map(PLACES(), |given61_: Value, unused1_: Value| -> Value {
    let from62_ = given61_.clone();
    let letter = js::get(from62_.clone(), js::text("icon"));
    let word = js::get(from62_.clone(), js::text("word"));
    let href = js::get(from62_.clone(), js::text("href"));
    return entry(letter.clone(), js::get(words.clone(), word.clone()), href.clone());
  })])), js::el(js::text("p"), js::object(vec![("class", js::text("menu-title")), ("text", js::get(words.clone(), js::text("nav.boards")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("menu-row"))]), js::list(vec![js::map(boards.clone(), |given63_: Value, unused1_: Value| -> Value {
    let from64_ = given63_.clone();
    let id = js::get(from64_.clone(), js::text("id"));
    let label = js::get(from64_.clone(), js::text("label"));
    return entry(js::nothing(), label.clone(), js::glue(js::list(vec![js::text("/c/"), id.clone()])));
  })]))]);
}

fn languages(given65_: Value) -> Value {
  let from66_ = given65_.clone();
  let words = js::get(from66_.clone(), js::text("words"));
  let all = js::get(from66_.clone(), js::text("languages"));
  let language = js::get(from66_.clone(), js::text("language"));
  return js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("menu-title")), ("text", js::get(words.clone(), js::text("language.label")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("menu-row"))]), js::list(vec![js::map(all.clone(), |given67_: Value, unused1_: Value| -> Value {
    let from68_ = given67_.clone();
    let code = js::get(from68_.clone(), js::text("code"));
    let name = js::get(from68_.clone(), js::text("name"));
    return js::el(js::text("button"), js::object(vec![("class", (if js::same(code.clone(), language.clone()).truthy() { js::text("menu-item picked") } else { js::text("menu-item") })), ("text", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("setLanguage")), ("with", js::list(vec![code.clone()]))])]))]))]), js::list(vec![]));
  })]))]);
}

fn panel(state: Value) -> Value {
  let from69_ = state.clone();
  let menu = js::get(from69_.clone(), js::text("menu"));
  if js::both(js::both(js::different(menu.clone(), js::text("browse")), || js::different(menu.clone(), js::text("language"))), || js::different(menu.clone(), js::text("more"))).truthy() {
    return js::nothing();
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("menu-panel"))]), js::list(vec![js::both(js::different(menu.clone(), js::text("language")), || places(state.clone())), js::both(js::different(menu.clone(), js::text("browse")), || languages(state.clone()))]));
}

fn brand(given70_: Value) -> Value {
  let from71_ = given70_.clone();
  let words = js::get(from71_.clone(), js::text("words"));
  return js::el(js::text("button"), js::object(vec![("class", js::text("brand")), ("aria-label", js::get(words.clone(), js::text("shell.brandHome"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![HOME()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("brand-mark"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("text", js::text("W"))]), js::list(vec![]))])), js::el(js::text("span"), js::object(vec![("text", js::get(words.clone(), js::text("shell.brand")))]), js::list(vec![]))]));
}

fn theme(given72_: Value) -> Value {
  let from73_ = given72_.clone();
  let words = js::get(from73_.clone(), js::text("words"));
  let dark = js::get(from73_.clone(), js::text("dark"));
  let name = js::get(words.clone(), (if dark.clone().truthy() { js::text("theme.switchToLight") } else { js::text("theme.switchToDark") }));
  return js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("aria-label", name.clone()), ("title", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchTheme")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon((if dark.clone().truthy() { js::get(ICONS(), js::text("moon")) } else { js::get(ICONS(), js::text("sun")) }))]));
}

fn header(state: Value) -> Value {
  let from74_ = state.clone();
  let words = js::get(from74_.clone(), js::text("words"));
  let wide = js::get(from74_.clone(), js::text("wide"));
  return js::el(js::text("header"), js::object(vec![("class", js::text("header"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("header-row"))]), js::list(vec![js::both(js::get(state.clone(), js::text("thread")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("text", js::get(words.clone(), js::text("common.back"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("back")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))), brand(state.clone()), js::el(js::text("div"), js::object(vec![("class", js::text("grow"))]), js::list(vec![])), theme(state.clone()), js::both(wide.clone(), || js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("nav.browse"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("browse")]))])]))]))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.signIn"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("title", js::get(words.clone(), js::text("language.label"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("language")]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("languages"))), js::get(js::find(js::get(state.clone(), js::text("languages")), |given75_: Value, unused1_: Value| -> Value {
    let from76_ = given75_.clone();
    let code = js::get(from76_.clone(), js::text("code"));
    return js::same(code.clone(), js::get(state.clone(), js::text("language")));
  }), js::text("name"))]))]))])), js::el(js::text("div"), js::object(vec![("class", js::text("header-line"))]), js::list(vec![]))]));
}

fn barItem(letter: Value, label: Value, picked: Value, href: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("bar-item bar-picked") } else { js::text("bar-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", letter.clone())]), js::list(vec![])), label.clone()]));
}

fn bar(given77_: Value) -> Value {
  let from78_ = given77_.clone();
  let words = js::get(from78_.clone(), js::text("words"));
  let board = js::get(from78_.clone(), js::text("board"));
  let thread = js::get(from78_.clone(), js::text("thread"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("bar")), ("aria-label", js::get(words.clone(), js::text("shell.mobileNav")))]), js::list(vec![barItem(js::get(ICONS(), js::text("home")), js::get(words.clone(), js::text("shell.home")), js::both(js::same(board.clone(), js::nothing()), || js::not(thread.clone())), HOME()), barItem(js::get(ICONS(), js::text("list")), js::get(words.clone(), js::text("shell.myPosts")), js::no(), js::text("/mine")), barItem(js::get(ICONS(), js::text("bell")), js::get(words.clone(), js::text("shell.alertsShort")), js::no(), js::text("/notifications")), barItem(js::get(ICONS(), js::text("logout")), js::get(words.clone(), js::text("shell.signIn")), js::no(), SIGN_IN()), js::el(js::text("button"), js::object(vec![("class", js::text("bar-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("more")]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", js::get(ICONS(), js::text("dots")))]), js::list(vec![])), js::get(words.clone(), js::text("nav.more"))]))]));
}

fn warning(given79_: Value) -> Value {
  let from80_ = given79_.clone();
  let words = js::get(from80_.clone(), js::text("words"));
  let leaving = js::get(from80_.clone(), js::text("leaving"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("section"), js::object(vec![("class", js::text("panel warning")), ("aria-label", js::get(words.clone(), js::text("safety.linkWarningTitle")))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("panel-title")), ("text", js::get(words.clone(), js::text("safety.linkWarningTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("text", js::get(words.clone(), js::text("safety.linkWarningBody")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("code bold")), ("text", leaving.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("text", js::get(words.clone(), js::text("safety.linkWarningBack"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button danger")), ("text", js::get(words.clone(), js::text("safety.linkWarningContinue"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goOn")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]))]))]));
}

fn lightbox(given81_: Value) -> Value {
  let from82_ = given81_.clone();
  let words = js::get(from82_.clone(), js::text("words"));
  let picture = js::get(from82_.clone(), js::text("picture"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("img"), js::object(vec![("class", js::text("cover-picture")), ("src", picture.clone()), ("alt", js::get(words.clone(), js::text("shell.lightbox"))), ("data-fit", js::text("whole"))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]));
}

pub fn posts(state: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("screen")), ("dir", (if js::get(state.clone(), js::text("rightToLeft")).truthy() { js::text("rtl") } else { js::text("ltr") }))]), js::list(vec![header(state.clone()), js::both(js::get(state.clone(), js::text("announcement")), || js::el(js::text("p"), js::object(vec![("class", js::text("announcement")), ("text", js::get(state.clone(), js::text("announcement")))]), js::list(vec![]))), js::both(js::get(state.clone(), js::text("wide")), || panel(state.clone())), js::el(js::text("main"), js::object(vec![("class", (if js::get(state.clone(), js::text("wide")).truthy() { js::text("page") } else { js::text("page page-narrow") }))]), js::list(vec![content(state.clone())])), js::both(js::both(js::get(state.clone(), js::text("wide")), || js::get(state.clone(), js::text("online"))), || online(state.clone())), js::both(js::not(js::get(state.clone(), js::text("wide"))), || panel(state.clone())), js::both(js::not(js::get(state.clone(), js::text("wide"))), || bar(state.clone())), js::both(js::get(state.clone(), js::text("leaving")), || warning(state.clone())), js::both(js::get(state.clone(), js::text("picture")), || lightbox(state.clone()))]));
}

pub static STYLES: &[Rule] = &[
  Rule { class: "screen", style: Style { row: Some(false), grow: Some(1.0), background: Some((0xf7efdcff, 0x131b27ff)), color: Some((0x24364aff, 0xe8e4d8ff)), font_size: Some(16.0), line_height: Some(1.5), ..Style::NONE } },
  Rule { class: "page", style: Style { row: Some(false), scroll: Some(true), padding_top: Some(32.0), padding_right: Some(16.0), padding_bottom: Some(32.0), padding_left: Some(16.0), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "page-narrow", style: Style { padding_top: Some(24.0), padding_right: Some(10.4), padding_bottom: Some(24.0), padding_left: Some(10.4), ..Style::NONE } },
  Rule { class: "column", style: Style { row: Some(false), centered: Some(true), gap: Some(16.0), max_width: Some(780.0), ..Style::NONE } },
  Rule { class: "grow", style: Style { grow: Some(1.0), ..Style::NONE } },
  Rule { class: "icon", style: Style { font_size: Some(18.0), line_height: Some(1.1), weight: Some(400.0), font: Some("Wempos Forum Icons"), ..Style::NONE } },
  Rule { class: "muted", style: Style { color: Some((0x52606fff, 0xa4aebaff)), ..Style::NONE } },
  Rule { class: "small", style: Style { font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "bold", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "center", style: Style { text_align: Some("center"), ..Style::NONE } },
  Rule { class: "heading", style: Style { padding_top: Some(9.6), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), font_size: Some(25.6), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "button", style: Style { row: Some(true), gap: Some(5.6), padding_top: Some(6.4), padding_right: Some(14.4), padding_bottom: Some(6.4), padding_left: Some(14.4), min_height: Some(44.0), align: Some("center"), justify: Some("center"), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), line_height: Some(1.2), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "primary", style: Style { background: Some((0x397357ff, 0x378255ff)), color: Some((0xffffffff, 0xffffffff)), ..Style::NONE } },
  Rule { class: "secondary", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x24364aff)), ..Style::NONE } },
  Rule { class: "danger", style: Style { background: Some((0xb84f42ff, 0xb84f42ff)), color: Some((0xffffffff, 0xffffffff)), ..Style::NONE } },
  Rule { class: "quiet", style: Style { min_height: Some(38.4), background: Some((0xfffdf8ff, 0x232f40ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x87917eff, 0x87917eff)), border_width: Some(2.0), ..Style::NONE } },
  Rule { class: "button-open", style: Style { border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), ..Style::NONE } },
  Rule { class: "small-button", style: Style { font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "header", style: Style { row: Some(false), background: Some((0xfffaf0ff, 0x1d2836ff)), ..Style::NONE } },
  Rule { class: "header-row", style: Style { row: Some(true), gap: Some(12.8), padding_top: Some(14.4), padding_right: Some(20.0), padding_bottom: Some(14.4), padding_left: Some(20.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "header-line", style: Style { height: Some(3.0), background: Some((0xa79a7aff, 0xa79a7aff)), ..Style::NONE } },
  Rule { class: "brand", style: Style { row: Some(true), gap: Some(9.6), align: Some("center"), font_size: Some(17.92), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "brand-mark", style: Style { row: Some(true), width: Some(34.4), height: Some(34.4), align: Some("center"), justify: Some("center"), background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x24364aff)), border_color: Some((0x24364aff, 0x24364aff)), border_width: Some(2.0), radius_top_left: Some(16.0), radius_top_right: Some(19.2), radius_bottom_right: Some(17.6), radius_bottom_left: Some(16.8), font_size: Some(20.0), line_height: Some(1.0), ..Style::NONE } },
  Rule { class: "announcement", style: Style { padding_top: Some(8.0), padding_right: Some(20.0), padding_bottom: Some(8.0), padding_left: Some(20.0), background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x24364aff)), weight: Some(700.0), text_align: Some("center"), ..Style::NONE } },
  Rule { class: "menu-panel", style: Style { row: Some(false), scroll: Some(true), gap: Some(6.4), padding_top: Some(12.0), padding_right: Some(16.0), padding_bottom: Some(12.0), padding_left: Some(16.0), max_height: Some(384.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), ..Style::NONE } },
  Rule { class: "menu-row", style: Style { row: Some(true), wrap: Some(true), gap: Some(4.8), ..Style::NONE } },
  Rule { class: "menu-title", style: Style { padding_top: Some(4.8), padding_right: Some(12.0), padding_bottom: Some(0.0), padding_left: Some(12.0), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "menu", style: Style { row: Some(false), padding_top: Some(4.8), padding_right: Some(4.8), padding_bottom: Some(4.8), padding_left: Some(4.8), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(9.6), radius_top_right: Some(9.6), radius_bottom_right: Some(9.6), radius_bottom_left: Some(9.6), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), ..Style::NONE } },
  Rule { class: "menu-item", style: Style { row: Some(true), gap: Some(8.8), padding_top: Some(0.0), padding_right: Some(12.0), padding_bottom: Some(0.0), padding_left: Some(12.0), min_height: Some(40.0), align: Some("center"), color: Some((0x334a3aff, 0xc9e4cdff)), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "bar", style: Style { row: Some(true), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), ..Style::NONE } },
  Rule { class: "bar-item", style: Style { row: Some(false), padding_top: Some(4.8), padding_right: Some(0.0), padding_bottom: Some(4.8), padding_left: Some(0.0), min_height: Some(54.4), grow: Some(1.0), align: Some("center"), justify: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(11.52), line_height: Some(1.3), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "bar-picked", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), ..Style::NONE } },
  Rule { class: "bar-icon", style: Style { font_size: Some(24.0), ..Style::NONE } },
  Rule { class: "intro", style: Style { row: Some(false), gap: Some(14.4), padding_top: Some(27.2), padding_right: Some(27.2), padding_bottom: Some(27.2), padding_left: Some(27.2), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0x687f5fff, 0x687f5fff)), border_width: Some(2.0), radius_top_left: Some(18.4), radius_top_right: Some(12.0), radius_bottom_right: Some(16.0), radius_bottom_left: Some(9.6), shadow_x: Some(5.0), shadow_y: Some(6.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), ..Style::NONE } },
  Rule { class: "intro-narrow", style: Style { padding_top: Some(20.8), padding_right: Some(18.4), padding_bottom: Some(20.8), padding_left: Some(18.4), ..Style::NONE } },
  Rule { class: "tape", style: Style { width: Some(88.0), height: Some(21.6), background: Some((0xf3cf67b8, 0xf3cf67b8)), floats: Some(true), top: Some(-12.8), left: Some(22.4), ..Style::NONE } },
  Rule { class: "intro-title", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), font_size: Some(44.0), line_height: Some(1.15), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "intro-title-narrow", style: Style { font_size: Some(32.0), ..Style::NONE } },
  Rule { class: "intro-text", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), font_size: Some(17.28), line_height: Some(1.85), ..Style::NONE } },
  Rule { class: "tags", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.8), padding_top: Some(0.0), padding_right: Some(56.0), padding_bottom: Some(0.0), padding_left: Some(0.0), ..Style::NONE } },
  Rule { class: "tag", style: Style { padding_top: Some(4.0), padding_right: Some(11.2), padding_bottom: Some(4.0), padding_left: Some(11.2), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x2d573fff, 0xd7ecd9ff)), border_color: Some((0x667c61ff, 0x667c61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(12.0), radius_bottom_right: Some(6.4), radius_bottom_left: Some(11.2), font_size: Some(14.4), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "tag-red", style: Style { background: Some((0xf5d5c5ff, 0xf5d5c5ff)), color: Some((0x842f27ff, 0x842f27ff)), border_color: Some((0x9d5749ff, 0x9d5749ff)), border_width: Some(1.5), ..Style::NONE } },
  Rule { class: "tag-yellow", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x24364aff)), ..Style::NONE } },
  Rule { class: "doodle", style: Style { color: Some((0xb84f42ff, 0xb84f42ff)), font_size: Some(23.2), weight: Some(700.0), floats: Some(true), right: Some(19.2), bottom: Some(16.0), ..Style::NONE } },
  Rule { class: "panel", style: Style { row: Some(false), gap: Some(14.4), padding_top: Some(23.2), padding_right: Some(23.2), padding_bottom: Some(23.2), padding_left: Some(23.2), align: Some("start"), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(10.4), radius_top_right: Some(16.0), radius_bottom_right: Some(9.6), radius_bottom_left: Some(14.4), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), ..Style::NONE } },
  Rule { class: "panel-title", style: Style { font_size: Some(24.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "panel-button", style: Style { min_height: Some(44.0), ..Style::NONE } },
  Rule { class: "tabs", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), ..Style::NONE } },
  Rule { class: "tab", style: Style { padding_top: Some(7.2), padding_right: Some(16.0), padding_bottom: Some(7.2), padding_left: Some(16.0), color: Some((0x52606fff, 0xa4aebaff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "views", style: Style { row: Some(true), wrap: Some(true), gap: Some(5.6), ..Style::NONE } },
  Rule { class: "view", style: Style { padding_top: Some(4.0), padding_right: Some(12.8), padding_bottom: Some(4.0), padding_left: Some(12.8), color: Some((0x52606fff, 0xa4aebaff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(19.2), radius_top_right: Some(19.2), radius_bottom_right: Some(19.2), radius_bottom_left: Some(19.2), font_size: Some(14.4), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "picked", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x24364aff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), ..Style::NONE } },
  Rule { class: "empty", style: Style { row: Some(false), gap: Some(16.0), padding_top: Some(48.0), padding_right: Some(16.0), padding_bottom: Some(48.0), padding_left: Some(16.0), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), text_align: Some("center"), ..Style::NONE } },
  Rule { class: "trouble", style: Style { padding_top: Some(9.6), padding_right: Some(14.4), padding_bottom: Some(9.6), padding_left: Some(14.4), background: Some((0xf5d5c5ff, 0xf5d5c5ff)), color: Some((0x842f27ff, 0x842f27ff)), radius_top_left: Some(8.8), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(8.8), ..Style::NONE } },
  Rule { class: "older", style: Style { centered: Some(true), max_width: Some(320.0), ..Style::NONE } },
  Rule { class: "end", style: Style { row: Some(true), wrap: Some(true), gap: Some(16.0), padding_top: Some(8.0), padding_right: Some(0.0), padding_bottom: Some(8.0), padding_left: Some(0.0), align: Some("center"), justify: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), ..Style::NONE } },
  Rule { class: "card", style: Style { row: Some(true), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(10.4), radius_top_right: Some(16.0), radius_bottom_right: Some(9.6), radius_bottom_left: Some(14.4), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), ..Style::NONE } },
  Rule { class: "card-hidden", style: Style { background: Some((0xe5d7bcff, 0x0c1219ff)), ..Style::NONE } },
  Rule { class: "strip", style: Style { width: Some(5.0), radius_top_left: Some(8.0), radius_top_right: Some(0.0), radius_bottom_right: Some(0.0), radius_bottom_left: Some(12.0), ..Style::NONE } },
  Rule { class: "card-here", style: Style { border_color: Some((0xb84f42ff, 0xb84f42ff)), border_width: Some(2.0), ..Style::NONE } },
  Rule { class: "strip-new", style: Style { background: Some((0xb84f42ff, 0xb84f42ff)), ..Style::NONE } },
  Rule { class: "strip-green", style: Style { background: Some((0x7d9b66ff, 0x7d9b66ff)), ..Style::NONE } },
  Rule { class: "strip-orange", style: Style { background: Some((0xd48764ff, 0xd48764ff)), ..Style::NONE } },
  Rule { class: "strip-blue", style: Style { background: Some((0x6d9ba4ff, 0x6d9ba4ff)), ..Style::NONE } },
  Rule { class: "card-inside", style: Style { row: Some(false), gap: Some(11.2), padding_top: Some(20.0), padding_right: Some(21.6), padding_bottom: Some(20.0), padding_left: Some(21.6), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "card-narrow", style: Style { padding_top: Some(14.4), padding_right: Some(16.0), padding_bottom: Some(14.4), padding_left: Some(16.0), ..Style::NONE } },
  Rule { class: "top-line", style: Style { row: Some(true), gap: Some(16.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "top-line-narrow", style: Style { row: Some(false), gap: Some(3.2), align: Some("stretch"), ..Style::NONE } },
  Rule { class: "author", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), grow: Some(1.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "marks", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "rank", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), weight: Some(800.0), ..Style::NONE } },
  Rule { class: "avatar", style: Style { clip: Some(true), width: Some(40.0), height: Some(40.0), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x738467ff, 0x738467ff)), border_width: Some(2.0), radius_top_left: Some(20.0), radius_top_right: Some(20.0), radius_bottom_right: Some(20.0), radius_bottom_left: Some(20.0), ..Style::NONE } },
  Rule { class: "avatar-drawn", style: Style { row: Some(false), padding_top: Some(6.75), padding_right: Some(6.75), padding_bottom: Some(6.75), padding_left: Some(6.75), ..Style::NONE } },
  Rule { class: "avatar-row", style: Style { row: Some(true), ..Style::NONE } },
  Rule { class: "avatar-square", style: Style { width: Some(4.5), height: Some(4.5), ..Style::NONE } },
  Rule { class: "avatar-small", style: Style { width: Some(24.0), height: Some(24.0), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(12.0), radius_top_right: Some(12.0), radius_bottom_right: Some(12.0), radius_bottom_left: Some(12.0), ..Style::NONE } },
  Rule { class: "crown", style: Style { color: Some((0xe0a526ff, 0xe0a526ff)), font_size: Some(20.0), floats: Some(true), top: Some(-13.6), left: Some(9.6), ..Style::NONE } },
  Rule { class: "name", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "name-link", style: Style { decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "chip", style: Style { padding_top: Some(0.8), padding_right: Some(7.2), padding_bottom: Some(0.8), padding_left: Some(7.2), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(11.52), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "chip-owner", style: Style { color: Some((0x8d690fff, 0x8d690fff)), border_color: Some((0x8d690fff, 0x8d690fff)), border_width: Some(1.0), ..Style::NONE } },
  Rule { class: "chip-admin", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), ..Style::NONE } },
  Rule { class: "chip-flair", style: Style { border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(1.0), ..Style::NONE } },
  Rule { class: "featured", style: Style { max_width: Some(256.0), color: Some((0x52606fff, 0xa4aebaff)), weight: Some(400.0), clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "decided-resolved", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x334a3aff, 0xc9e4cdff)), border_width: Some(1.0), ..Style::NONE } },
  Rule { class: "decided-declined", style: Style { color: Some((0xb3261eff, 0xb3261eff)), border_color: Some((0xb3261eff, 0xb3261eff)), border_width: Some(1.0), ..Style::NONE } },
  Rule { class: "time", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.12), ..Style::NONE } },
  Rule { class: "time-link", style: Style { decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "pinned", style: Style { color: Some((0xe9d9a7ff, 0xe9d9a7ff)), ..Style::NONE } },
  Rule { class: "notice", style: Style { padding_top: Some(5.6), padding_right: Some(9.6), padding_bottom: Some(5.6), padding_left: Some(9.6), background: Some((0xf5d5c5ff, 0xf5d5c5ff)), color: Some((0x842f27ff, 0x842f27ff)), radius_top_left: Some(4.8), radius_top_right: Some(4.8), radius_bottom_right: Some(4.8), radius_bottom_left: Some(4.8), font_size: Some(14.72), ..Style::NONE } },
  Rule { class: "written", style: Style { row: Some(false), gap: Some(11.2), ..Style::NONE } },
  Rule { class: "folded", style: Style { clip: Some(true), max_height: Some(288.0), ..Style::NONE } },
  Rule { class: "words", style: Style { flow: Some(true), ..Style::NONE } },
  Rule { class: "body", style: Style { line_height: Some(1.75), ..Style::NONE } },
  Rule { class: "heading-1", style: Style { font_size: Some(21.6), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "heading-2", style: Style { font_size: Some(18.4), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "heading-3", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "text-strong", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "text-em", style: Style { italic: Some(true), ..Style::NONE } },
  Rule { class: "text-del", style: Style { decoration: Some("through"), ..Style::NONE } },
  Rule { class: "text-code", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), font: Some("monospace"), ..Style::NONE } },
  Rule { class: "text-link", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "text-mention", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "spoiler", style: Style { background: Some((0x24364aff, 0xe8e4d8ff)), color: Some((0x24364aff, 0xe8e4d8ff)), ..Style::NONE } },
  Rule { class: "text-spoiler", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), ..Style::NONE } },
  Rule { class: "code-block", style: Style { padding_top: Some(9.6), padding_right: Some(12.0), padding_bottom: Some(9.6), padding_left: Some(12.0), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "code", style: Style { font_size: Some(14.4), font: Some("monospace"), ..Style::NONE } },
  Rule { class: "list", style: Style { row: Some(false), gap: Some(3.2), padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(12.8), ..Style::NONE } },
  Rule { class: "list-item", style: Style { row: Some(true), gap: Some(9.6), ..Style::NONE } },
  Rule { class: "quote", style: Style { row: Some(true), background: Some((0xe7efd9ff, 0x253c30ff)), radius_top_left: Some(0.0), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(0.0), ..Style::NONE } },
  Rule { class: "quote-strip", style: Style { width: Some(4.0), background: Some((0xcbbd9fff, 0x3d4d61ff)), ..Style::NONE } },
  Rule { class: "quote-text", style: Style { row: Some(false), padding_top: Some(5.6), padding_right: Some(14.4), padding_bottom: Some(5.6), padding_left: Some(14.4), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "pictures", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "picture-button", style: Style { min_height: Some(48.0), max_height: Some(352.0), ..Style::NONE } },
  Rule { class: "picture", style: Style { max_height: Some(352.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), ..Style::NONE } },
  Rule { class: "waiting", style: Style { row: Some(true), gap: Some(6.4), padding_top: Some(5.6), padding_right: Some(11.2), padding_bottom: Some(5.6), padding_left: Some(11.2), align: Some("center"), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "replies", style: Style { row: Some(false), gap: Some(4.8), padding_top: Some(8.8), padding_right: Some(12.0), padding_bottom: Some(8.8), padding_left: Some(12.0), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(8.8), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(8.8), ..Style::NONE } },
  Rule { class: "replies-title", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.48), ..Style::NONE } },
  Rule { class: "reply", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "reply-name", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "reply-text", style: Style { grow: Some(1.0), clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "reply-time", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.48), ..Style::NONE } },
  Rule { class: "poll", style: Style { row: Some(false), gap: Some(4.8), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), ..Style::NONE } },
  Rule { class: "poll-question", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "poll-row", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "poll-label", style: Style { max_width: Some(224.0), ..Style::NONE } },
  Rule { class: "poll-bar", style: Style { clip: Some(true), height: Some(10.4), grow: Some(1.0), background: Some((0xc8e2e9ff, 0x2a3d52ff)), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "poll-fill", style: Style { height: Some(10.4), background: Some((0x397357ff, 0x378255ff)), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "poll-share", style: Style { width: Some(51.2), color: Some((0x52606fff, 0xa4aebaff)), text_align: Some("end"), ..Style::NONE } },
  Rule { class: "history", style: Style { row: Some(false), gap: Some(8.0), padding_top: Some(12.0), padding_right: Some(12.0), padding_bottom: Some(12.0), padding_left: Some(12.0), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(8.8), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(8.8), ..Style::NONE } },
  Rule { class: "history-version", style: Style { row: Some(false), ..Style::NONE } },
  Rule { class: "new-chip", style: Style { padding_top: Some(1.0), padding_right: Some(8.0), padding_bottom: Some(1.0), padding_left: Some(8.0), background: Some((0xb84f42ff, 0xb84f42ff)), color: Some((0xffffffff, 0xffffffff)), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(12.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "in-reply-to", style: Style { row: Some(false), color: Some((0x245f49ff, 0x7fd0a2ff)), font_size: Some(14.4), decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "one-line", style: Style { clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "glance", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "jumps", style: Style { row: Some(false), gap: Some(8.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "entries", style: Style { row: Some(false), scroll: Some(true), max_height: Some(288.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "entry", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), padding_top: Some(0.0), padding_right: Some(9.6), padding_bottom: Some(0.0), padding_left: Some(9.6), min_height: Some(32.0), align: Some("center"), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "entry-here", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), ..Style::NONE } },
  Rule { class: "news", style: Style { row: Some(true), gap: Some(9.6), align: Some("center"), color: Some((0xb84f42ff, 0xb84f42ff)), font_size: Some(13.6), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "news-line", style: Style { height: Some(2.0), grow: Some(1.0), background: Some((0xb84f42ff, 0xb84f42ff)), ..Style::NONE } },
  Rule { class: "under", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(22.4), ..Style::NONE } },
  Rule { class: "under-line", style: Style { width: Some(3.0), background: Some((0xcbbd9fff, 0x3d4d61ff)), ..Style::NONE } },
  Rule { class: "under-replies", style: Style { row: Some(false), gap: Some(11.2), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "post-tag", style: Style { padding_top: Some(2.4), padding_right: Some(9.6), padding_bottom: Some(2.4), padding_left: Some(9.6), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "suggested", style: Style { row: Some(false), gap: Some(6.4), padding_top: Some(24.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "suggested-post", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "buttons", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.8), align: Some("center"), ..Style::NONE } },
  Rule { class: "reply-count", style: Style { row: Some(true), gap: Some(5.6), padding_top: Some(0.0), padding_right: Some(6.4), padding_bottom: Some(0.0), padding_left: Some(6.4), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "heat-low", style: Style { color: Some((0x7a5200ff, 0xf0c674ff)), ..Style::NONE } },
  Rule { class: "heat-medium", style: Style { color: Some((0x9a4313ff, 0xf6a26bff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "heat-high", style: Style { color: Some((0xa11d1dff, 0xff8f86ff)), weight: Some(800.0), ..Style::NONE } },
  Rule { class: "online", style: Style { row: Some(false), gap: Some(3.2), padding_top: Some(9.6), padding_right: Some(12.0), padding_bottom: Some(9.6), padding_left: Some(12.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "online-corner", style: Style { width: Some(220.0), floats: Some(true), bottom: Some(16.0), left: Some(16.0), ..Style::NONE } },
  Rule { class: "online-title", style: Style { row: Some(true), gap: Some(6.4), align: Some("center"), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "online-count", style: Style { color: Some((0x397357ff, 0x378255ff)), weight: Some(800.0), ..Style::NONE } },
  Rule { class: "online-group", style: Style { row: Some(false), ..Style::NONE } },
  Rule { class: "online-names", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), ..Style::NONE } },
  Rule { class: "online-name", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "footer", style: Style { row: Some(false), gap: Some(6.4), padding_top: Some(24.0), padding_right: Some(0.0), padding_bottom: Some(24.0), padding_left: Some(0.0), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "footer-links", style: Style { row: Some(true), wrap: Some(true), gap: Some(14.4), justify: Some("center"), ..Style::NONE } },
  Rule { class: "footer-link", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "cover", style: Style { row: Some(false), gap: Some(16.0), padding_top: Some(24.0), padding_right: Some(24.0), padding_bottom: Some(24.0), padding_left: Some(24.0), align: Some("center"), justify: Some("center"), background: Some((0x0c1219e6, 0x0c1219e6)), floats: Some(true), top: Some(0.0), right: Some(0.0), bottom: Some(0.0), left: Some(0.0), ..Style::NONE } },
  Rule { class: "warning", style: Style { max_width: Some(544.0), ..Style::NONE } },
  Rule { class: "cover-picture", style: Style { grow: Some(1.0), ..Style::NONE } },
];
