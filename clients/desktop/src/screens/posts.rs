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

// Made from clients/screens/posts.js by clients/screens/build.js. Change that file, not this one.
#![allow(non_snake_case, unused_variables, unused_parens, unreachable_code, dead_code, clippy::all)]
use web_to_native::{js, Rule, Style, Value};

fn ICONS() -> Value {
  return js::object(vec![("home", js::text("")), ("list", js::text("")), ("bell", js::text("")), ("logout", js::text("")), ("dots", js::text("")), ("sun", js::text("")), ("moon", js::text("")), ("magnifier", js::text("")), ("mark", js::text("")), ("lightbulb", js::text("")), ("trophy", js::text("")), ("scroll", js::text("")), ("tag", js::text("")), ("thumbUp", js::text("")), ("thumbDown", js::text("")), ("eye", js::text("")), ("chat", js::text("")), ("open", js::text("")), ("link", js::text("")), ("pin", js::text("")), ("image", js::text("")), ("lock", js::text("")), ("languages", js::text("")), ("poll", js::text("")), ("person", js::text("")), ("back", js::text("")), ("forward", js::text("")), ("cross", js::text(""))]);
}

fn TAG_LOOKS() -> Value {
  return js::list(vec![js::text(""), js::text("tag-red"), js::text("tag-yellow")]);
}

fn STRIPS() -> Value {
  return js::list(vec![js::text("strip-green"), js::text("strip-orange"), js::text("strip-blue")]);
}

fn CROWN() -> Value {
  return js::text("art:crown");
}

fn HOME() -> Value {
  return js::text("/");
}

fn SIGN_IN() -> Value {
  return js::text("/signin");
}

fn PLACES() -> Value {
  return js::list(vec![js::object(vec![("icon", js::get(ICONS(), js::text("trophy"))), ("word", js::text("nav.leaderboard")), ("href", js::text("/leaderboard"))]), js::object(vec![("icon", js::get(ICONS(), js::text("scroll"))), ("word", js::text("nav.rules")), ("href", js::text("/rules"))]), js::object(vec![("icon", js::get(ICONS(), js::text("tag"))), ("word", js::text("nav.tags")), ("href", js::text("/tags"))])]);
}

fn SCRAPS() -> Value {
  return js::list(vec![js::text("scrap-green"), js::text("scrap-orange"), js::text("scrap-blue"), js::text("scrap-yellow"), js::text("scrap-red")]);
}

fn FOOTER() -> Value {
  return js::list(vec![js::object(vec![("word", js::text("shell.sourceCode")), ("href", js::text("https://github.com/Wempo-s-Silly-Projects/wempos-forum"))]), js::object(vec![("word", js::text("shell.terms")), ("href", js::text("/terms"))]), js::object(vec![("word", js::text("shell.privacy")), ("href", js::text("/privacy"))]), js::object(vec![("word", js::text("shell.copyright")), ("href", js::text("/copyright"))]), js::object(vec![("word", js::text("shell.takeItDown")), ("href", js::text("/take-it-down"))])]);
}

fn icon(letter: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", js::text("icon")), ("text", letter.clone())]), js::list(vec![]));
}

fn countIcon(letter: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", js::text("icon in-button")), ("text", letter.clone())]), js::list(vec![]));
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
  return js::el(js::text("div"), js::object(vec![("class", js::text("author"))]), js::list(vec![place.clone(), js::el(js::text("div"), js::object(vec![]), js::list(vec![avatar(author.clone(), js::text("")), js::both(js::get(author.clone(), js::text("crowned")), || js::el(js::text("img"), js::object(vec![("class", js::text("crown")), ("src", CROWN()), ("alt", js::text(""))]), js::list(vec![])))])), js::el(js::text("button"), js::object(vec![("class", js::text("name name-link")), ("text", js::get(author.clone(), js::text("name"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(author.clone(), js::text("href"))]))])]))]))]), js::list(vec![])), js::map(js::get(author.clone(), js::text("chips")), |given6_: Value, unused1_: Value| -> Value {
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
  return js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("render.openPost"))), ("title", js::get(words.clone(), js::text("render.openPost"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("open")))]));
}

fn reaction(letter: Value, label: Value, count: Value, heat: Value) -> Value {
  let name = (if js::same(count.clone(), js::nothing()).truthy() { label.clone() } else { js::glue(js::list(vec![label.clone(), js::text(" ("), count.clone(), js::text(")")])) });
  return js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("disabled", js::yes()), ("aria-label", name.clone()), ("title", name.clone())]), js::list(vec![countIcon(letter.clone()), js::both(js::different(count.clone(), js::nothing()), || js::el(js::text("span"), js::object(vec![("class", (if heat.clone().truthy() { js::glue(js::list(vec![js::text("heat-"), heat.clone()])) } else { js::text("") })), ("text", count.clone())]), js::list(vec![])))]));
}

fn buttons(post: Value, toggle: Value, given18_: Value) -> Value {
  let from19_ = given18_.clone();
  let words = js::get(from19_.clone(), js::text("words"));
  let room = js::get(from19_.clone(), js::text("room"));
  let copied = js::get(from19_.clone(), js::text("copied"));
  let thread = js::get(from19_.clone(), js::text("thread"));
  let starts = js::both(js::both(thread.clone(), || js::get(thread.clone(), js::text("post"))), || js::same(js::get(js::get(thread.clone(), js::text("post")), js::text("id")), js::get(post.clone(), js::text("id"))));
  let opens = js::both(js::not(starts.clone()), || js::either(js::different(room.clone(), js::text("phone")), || thread.clone()));
  return js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![reaction(js::get(ICONS(), js::text("thumbUp")), js::get(words.clone(), js::text("render.like")), js::get(post.clone(), js::text("likes")), js::get(post.clone(), js::text("likeHeat"))), reaction(js::get(ICONS(), js::text("thumbDown")), js::get(words.clone(), js::text("render.dislike")), js::get(post.clone(), js::text("dislikes")), js::nothing()), js::both(js::different(js::get(post.clone(), js::text("views")), js::nothing()), || js::el(js::text("div"), js::object(vec![("class", js::text("button quiet")), ("aria-label", js::glue(js::list(vec![js::get(words.clone(), js::text("render.views")), js::text(" ("), js::get(post.clone(), js::text("views")), js::text(")")]))), ("title", js::get(words.clone(), js::text("render.views")))]), js::list(vec![countIcon(js::get(ICONS(), js::text("eye"))), js::el(js::text("span"), js::object(vec![("class", (if js::get(post.clone(), js::text("viewHeat")).truthy() { js::glue(js::list(vec![js::text("heat-"), js::get(post.clone(), js::text("viewHeat"))])) } else { js::text("") })), ("text", js::get(post.clone(), js::text("views")))]), js::list(vec![]))]))), js::both(js::more(js::get(post.clone(), js::text("replies")), js::number(0.0)), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("aria-label", js::glue(js::list(vec![js::get(words.clone(), js::text("render.replies")), js::text(" ("), js::get(post.clone(), js::text("replies")), js::text(")")]))), ("title", js::get(words.clone(), js::text("render.replies"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("chat"))), js::get(post.clone(), js::text("replies"))]))), js::both(starts.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("share.button"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyLink")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![]))), js::both(opens.clone(), || openButton(post.clone(), words.clone())), js::both(toggle.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("text", toggle.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleReplies")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![]))), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("threadActions.more"))), ("title", js::get(words.clone(), js::text("threadActions.more"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("dots")))])), js::both(js::same(copied.clone(), js::get(post.clone(), js::text("id"))), || js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("render.linkCopied")))]), js::list(vec![])))]));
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
  let look = js::glue(js::list(vec![js::text("card "), (if wide.clone().truthy() { js::text("") } else { js::text("card-narrow") }), js::text(" "), (if js::get(post.clone(), js::text("hidden")).truthy() { js::text("card-hidden") } else { js::text("") }), js::text(" "), (if fresh.clone().truthy() { js::text("strip-new") } else { js::get(STRIPS(), js::remainder(index.clone(), js::number(3.0))) }), js::text(" "), (if here.clone().truthy() { js::text("card-here") } else { js::text("") })]));
  let inside = js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("top-line") } else { js::text("top-line top-line-narrow") }))]), js::list(vec![byline(post.clone(), words.clone()), marks(post.clone(), words.clone()), js::both(fresh.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("new-chip")), ("text", js::get(words.clone(), js::text("catchUp.newChip")))]), js::list(vec![])))])), js::both(js::get(post.clone(), js::text("notice")), || js::el(js::text("p"), js::object(vec![("class", js::text("notice")), ("text", js::get(post.clone(), js::text("notice")))]), js::list(vec![]))), written(post.clone(), words.clone()), js::both(js::get(post.clone(), js::text("inReplyTo")), || js::el(js::text("button"), js::object(vec![("class", js::text("in-reply-to")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(js::get(post.clone(), js::text("inReplyTo")), js::text("href"))]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("three-lines")), ("text", js::get(js::get(post.clone(), js::text("inReplyTo")), js::text("text")))]), js::list(vec![]))]))), js::both(js::more(js::get(js::get(post.clone(), js::text("pictures")), js::text("length")), js::number(0.0)), || pictures(post.clone(), words.clone())), js::both(js::more(js::get(js::get(post.clone(), js::text("latestReplies")), js::text("length")), js::number(0.0)), || replies(post.clone(), words.clone())), js::both(js::get(post.clone(), js::text("poll")), || poll(js::get(post.clone(), js::text("poll")))), buttons(post.clone(), toggle.clone(), state.clone()), js::both(js::get(post.clone(), js::text("history")), || history(post.clone(), words.clone()))]);
  if js::either(wide.clone(), || thread.clone()).truthy() {
    return js::el(js::text("article"), js::object(vec![("id", js::glue(js::list(vec![js::text("post-"), js::get(post.clone(), js::text("id"))]))), ("class", look.clone()), ("on", js::object(vec![("contextmenu", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![inside.clone()]));
  }
  return js::el(js::text("article"), js::object(vec![("id", js::glue(js::list(vec![js::text("post-"), js::get(post.clone(), js::text("id"))]))), ("class", js::glue(js::list(vec![look.clone(), js::text(" card-tap")]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])])), ("contextmenu", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![inside.clone()]));
}

fn slipCount(letter: Value, label: Value, count: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", js::text("slip-count")), ("aria-label", js::glue(js::list(vec![label.clone(), js::text(" ("), count.clone(), js::text(")")])))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", letter.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("text", count.clone())]), js::list(vec![]))]));
}

fn slip(post: Value, index: Value, given23_: Value) -> Value {
  let from24_ = given23_.clone();
  let words = js::get(from24_.clone(), js::text("words"));
  let thread = js::get(from24_.clone(), js::text("thread"));
  let copied = js::get(from24_.clone(), js::text("copied"));
  let from25_ = post.clone();
  let author = js::get(from25_.clone(), js::text("author"));
  let open = js::both(thread.clone(), || js::same(js::get(thread.clone(), js::text("id")), js::get(post.clone(), js::text("id"))));
  return js::el(js::text("article"), js::object(vec![("id", js::glue(js::list(vec![js::text("slip-"), js::get(post.clone(), js::text("id"))]))), ("class", js::glue(js::list(vec![js::text("slip "), (if js::get(post.clone(), js::text("hidden")).truthy() { js::text("card-hidden") } else { js::text("") }), js::text(" "), (if open.clone().truthy() { js::text("slip-open") } else { js::get(STRIPS(), js::remainder(index.clone(), js::number(3.0))) })]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pick")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])])), ("contextmenu", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("slip-top"))]), js::list(vec![js::both(author.clone(), || js::el(js::text("div"), js::object(vec![]), js::list(vec![avatar(author.clone(), js::text("avatar-slip")), js::both(js::get(author.clone(), js::text("crowned")), || js::el(js::text("img"), js::object(vec![("class", js::text("crown crown-slip")), ("src", CROWN()), ("alt", js::text(""))]), js::list(vec![])))]))), js::el(js::text("span"), js::object(vec![("class", js::text("slip-name")), ("text", (if author.clone().truthy() { js::get(author.clone(), js::text("name")) } else { js::get(words.clone(), js::text("render.removedAccount")) }))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("slip-time")), ("title", js::get(post.clone(), js::text("full"))), ("text", js::get(post.clone(), js::text("ago")))]), js::list(vec![]))])), js::el(js::text("p"), js::object(vec![("class", js::text("slip-text")), ("text", js::get(post.clone(), js::text("gist")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("slip-marks"))]), js::list(vec![js::both(js::get(post.clone(), js::text("rank")), || js::el(js::text("span"), js::object(vec![("class", js::text("rank")), ("text", js::glue(js::list(vec![js::text("#"), js::get(post.clone(), js::text("rank"))])))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("pinned")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon pinned")), ("text", js::get(ICONS(), js::text("pin"))), ("aria-label", js::get(words.clone(), js::text("render.pinned")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("locked")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", js::get(ICONS(), js::text("lock"))), ("aria-label", js::get(words.clone(), js::text("threadLock.note")))]), js::list(vec![]))), js::both(js::more(js::get(js::get(post.clone(), js::text("pictures")), js::text("length")), js::number(0.0)), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", js::get(ICONS(), js::text("image")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("poll")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", js::get(ICONS(), js::text("poll")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("decided")), || js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("chip decided-"), js::get(post.clone(), js::text("decided"))]))), ("text", js::get(words.clone(), (if js::same(js::get(post.clone(), js::text("decided")), js::text("resolved")).truthy() { js::text("render.resolved") } else { js::text("render.declined") })))]), js::list(vec![]))), js::both(js::different(js::get(post.clone(), js::text("likes")), js::nothing()), || slipCount(js::get(ICONS(), js::text("thumbUp")), js::get(words.clone(), js::text("render.like")), js::get(post.clone(), js::text("likes")))), slipCount(js::get(ICONS(), js::text("chat")), js::get(words.clone(), js::text("render.replies")), js::get(post.clone(), js::text("replies"))), js::both(js::same(copied.clone(), js::get(post.clone(), js::text("id"))), || js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("render.linkCopied")))]), js::list(vec![])))]))]));
}

fn inList(post: Value, index: Value, state: Value) -> Value {
  return (if js::same(js::get(state.clone(), js::text("room")), js::text("three")).truthy() { slip(post.clone(), index.clone(), state.clone()) } else { card(post.clone(), js::object(vec![("index", index.clone()), ("toggle", js::nothing()), ("fresh", js::no())]), state.clone()) });
}

fn tape() -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("tape"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("tape-end"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("tape-end"))]), js::list(vec![]))]));
}

fn introduction(given26_: Value) -> Value {
  let from27_ = given26_.clone();
  let words = js::get(from27_.clone(), js::text("words"));
  let wide = js::get(from27_.clone(), js::text("wide"));
  let lively = js::get(from27_.clone(), js::text("lively"));
  return js::el(js::text("section"), js::object(vec![("class", (if wide.clone().truthy() { js::text("intro") } else { js::text("intro intro-narrow") }))]), js::list(vec![tape(), js::el(js::text("h1"), js::object(vec![("class", (if wide.clone().truthy() { js::text("intro-title") } else { js::text("intro-title intro-title-narrow") })), ("data-enter", js::both(lively.clone(), || js::text("type"))), ("text", js::get(words.clone(), js::text("feed.introTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("intro-text")), ("text", js::get(words.clone(), js::text("intro.welcome")))]), js::list(vec![])), js::both(wide.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("tags"))]), js::list(vec![js::map(js::list(vec![js::text("intro.interestOnline"), js::text("intro.interestThemes"), js::text("intro.interestFlairs"), js::text("intro.interestBanners"), js::text("intro.interestMore")]), |word: Value, index: Value| -> Value {
    return js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("tag "), js::fallback(js::get(TAG_LOOKS(), index.clone()), || js::text(""))]))), ("text", js::get(words.clone(), word.clone()))]), js::list(vec![]));
  })]))), js::both(js::not(wide.clone()), || js::el(js::text("button"), js::object(vec![("class", js::text("button primary panel-button")), ("text", js::get(words.clone(), js::text("common.signIn"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![]))), js::el(js::text("span"), js::object(vec![("class", (if wide.clone().truthy() { js::text("doodle doodle-wide") } else { js::text("doodle doodle-narrow") })), ("text", js::text(":3"))]), js::list(vec![]))]));
}

fn door(given28_: Value) -> Value {
  let from29_ = given28_.clone();
  let words = js::get(from29_.clone(), js::text("words"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("panel-title")), ("text", js::get(words.clone(), js::text("auth.doorTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("auth.signInBody")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button primary panel-button")), ("text", js::get(words.clone(), js::text("common.signIn"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![]))]));
}

fn view(label: Value, picked: Value, id: Value, wide: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::glue(js::list(vec![js::text("view "), (if picked.clone().truthy() { js::text("picked") } else { js::text("") }), js::text(" "), (if wide.clone().truthy() { js::text("") } else { js::text("view-narrow") })]))), ("text", label.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openView")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![]));
}

fn views(given30_: Value) -> Value {
  let from31_ = given30_.clone();
  let words = js::get(from31_.clone(), js::text("words"));
  let newest = js::get(from31_.clone(), js::text("newest"));
  let wide = js::get(from31_.clone(), js::text("wide"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("feed.viewLabel")))]), js::list(vec![view(js::get(words.clone(), js::text("feed.viewActive")), js::not(newest.clone()), js::text("latest"), wide.clone()), view(js::get(words.clone(), js::text("feed.viewNewest")), newest.clone(), js::text("new"), wide.clone())]));
}

fn posts_(state: Value) -> Value {
  let from32_ = state.clone();
  let words = js::get(from32_.clone(), js::text("words"));
  let status = js::get(from32_.clone(), js::text("status"));
  let message = js::get(from32_.clone(), js::text("message"));
  let posts = js::get(from32_.clone(), js::text("posts"));
  let board = js::get(from32_.clone(), js::text("board"));
  let hasMore = js::get(from32_.clone(), js::text("hasMore"));
  let loadingMore = js::get(from32_.clone(), js::text("loadingMore"));
  let ended = js::get(from32_.clone(), js::text("ended"));
  if js::same(status.clone(), js::text("loading")).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![]));
  }
  if js::same(status.clone(), js::text("failed")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", message.clone())]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.retry"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("list")]))])]))]))]), js::list(vec![]))]));
  }
  if js::not(js::get(posts.clone(), js::text("length"))).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", js::get(state.clone(), js::text("empty")))]), js::list(vec![]));
  }
  let older = js::get(words.clone(), (if js::same(board.clone(), js::text("suggestions")).truthy() { js::text("feed.loadOlderSuggestions") } else { js::text("feed.loadOlderPosts") }));
  return js::list(vec![js::map(posts.clone(), |post: Value, index: Value| -> Value {
    return inList(post.clone(), index.clone(), state.clone());
  }), js::both(hasMore.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("text", (if loadingMore.clone().truthy() { js::get(words.clone(), js::text("common.loading")) } else { older.clone() })), ("disabled", loadingMore.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))), js::both(ended.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("end"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("text", js::get(words.clone(), js::text("feed.endOfFeed")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("text", js::get(words.clone(), js::text("feed.backToTop"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toTop")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))])))]);
}

fn glance(given33_: Value) -> Value {
  let from34_ = given33_.clone();
  let words = js::get(from34_.clone(), js::text("words"));
  let thread = js::get(from34_.clone(), js::text("thread"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("glance")), ("aria-label", js::get(words.clone(), js::text("glance.label")))]), js::list(vec![js::el(js::text("span"), js::object(vec![("text", js::get(thread.clone(), js::text("people")))]), js::list(vec![])), js::both(js::get(thread.clone(), js::text("top")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(js::get(thread.clone(), js::text("top")), js::text("label"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![js::get(js::get(thread.clone(), js::text("top")), js::text("id"))]))])]))]))]), js::list(vec![])))]));
}

fn ways(given35_: Value) -> Value {
  let from36_ = given35_.clone();
  let words = js::get(from36_.clone(), js::text("words"));
  let thread = js::get(from36_.clone(), js::text("thread"));
  let from37_ = thread.clone();
  let enough = js::get(from37_.clone(), js::text("enough"));
  let byAuthor = js::get(from37_.clone(), js::text("byAuthor"));
  let listed = js::get(from37_.clone(), js::text("listed"));
  let jumping = js::get(from37_.clone(), js::text("jumping"));
  let entries = js::get(from37_.clone(), js::text("entries"));
  return js::list(vec![js::both(js::either(js::either(enough.clone(), || byAuthor.clone()), || listed.clone()), || js::el(js::text("nav"), js::object(vec![("class", js::text("jumps")), ("aria-label", js::get(words.clone(), js::text("outline.label")))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", (if jumping.clone().truthy() { js::text("button quiet small-button button-open") } else { js::text("button quiet small-button") })), ("text", js::get(words.clone(), js::text("outline.toggle"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleJumps")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::both(jumping.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::both(enough.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(words.clone(), js::text("post.latestReply"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToLatest")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))), js::both(byAuthor.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(words.clone(), js::text("post.nextAuthorReply"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToAuthor")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))), js::both(enough.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("text", js::get(words.clone(), js::text("post.firstPost"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![js::get(js::get(thread.clone(), js::text("post")), js::text("id"))]))])]))]))]), js::list(vec![])))]))), js::both(js::more(js::get(entries.clone(), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("entries"))]), js::list(vec![js::map(entries.clone(), |given38_: Value, unused1_: Value| -> Value {
    let from39_ = given38_.clone();
    let id = js::get(from39_.clone(), js::text("id"));
    let name = js::get(from39_.clone(), js::text("name"));
    let ago = js::get(from39_.clone(), js::text("ago"));
    return js::el(js::text("button"), js::object(vec![("class", (if js::same(js::get(thread.clone(), js::text("at")), id.clone()).truthy() { js::text("entry entry-here") } else { js::text("entry") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("reply-name")), ("text", name.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("text", ago.clone())]), js::list(vec![]))]));
  })])))])))]);
}

fn filterBox(given40_: Value) -> Value {
  let from41_ = given40_.clone();
  let words = js::get(from41_.clone(), js::text("words"));
  let thread = js::get(from41_.clone(), js::text("thread"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("filter")), ("aria-label", js::get(words.clone(), js::text("replyFilter.label")))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", js::text("filter")), ("type", js::text("search")), ("aria-label", js::get(words.clone(), js::text("replyFilter.label"))), ("placeholder", js::get(words.clone(), js::text("replyFilter.placeholder"))), ("value", js::get(js::get(thread.clone(), js::text("filter")), js::text("text"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("filter")]))])]))]))]), js::list(vec![])), js::both(js::get(js::get(thread.clone(), js::text("filter")), js::text("matches")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("text", js::get(words.clone(), js::text("replyFilter.clear"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("clearFilter")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])))])), js::both(js::get(js::get(thread.clone(), js::text("filter")), js::text("matches")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(js::get(thread.clone(), js::text("filter")), js::text("matches")))]), js::list(vec![])))]));
}

fn answer(one: Value, index: Value, state: Value) -> Value {
  return js::list(vec![js::both(js::get(one.clone(), js::text("firstNew")), || js::el(js::text("div"), js::object(vec![("id", js::text("new")), ("class", js::text("news"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("news-line"))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("text", js::get(js::get(state.clone(), js::text("words")), js::text("catchUp.divider")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("news-line"))]), js::list(vec![]))]))), card(js::get(one.clone(), js::text("card")), js::object(vec![("index", index.clone()), ("toggle", js::get(one.clone(), js::text("toggle"))), ("fresh", js::get(one.clone(), js::text("new")))]), state.clone()), js::both(js::get(one.clone(), js::text("under")), || js::el(js::text("div"), js::object(vec![("class", js::text("under"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("under-line"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("under-replies"))]), js::list(vec![js::both(js::get(one.clone(), js::text("waiting")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(js::get(state.clone(), js::text("words")), js::text("common.loading")))]), js::list(vec![]))), js::both(js::both(js::not(js::get(one.clone(), js::text("waiting"))), || js::same(js::get(js::get(one.clone(), js::text("under")), js::text("length")), js::number(0.0))), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(js::get(state.clone(), js::text("words")), js::text("render.noReplies")))]), js::list(vec![]))), js::map(js::get(one.clone(), js::text("under")), |reply: Value, place: Value| -> Value {
    return card(reply.clone(), js::object(vec![("index", place.clone()), ("toggle", js::nothing()), ("fresh", js::no())]), state.clone());
  })]))])))]);
}

fn conversation(state: Value) -> Value {
  let from42_ = state.clone();
  let words = js::get(from42_.clone(), js::text("words"));
  let thread = js::get(from42_.clone(), js::text("thread"));
  let wide = js::get(from42_.clone(), js::text("wide"));
  let from43_ = thread.clone();
  let slow = js::get(from43_.clone(), js::text("slow"));
  let locked = js::get(from43_.clone(), js::text("locked"));
  let any = js::get(from43_.clone(), js::text("any"));
  let filter = js::get(from43_.clone(), js::text("filter"));
  let all = js::get(from43_.clone(), js::text("replies"));
  let news = js::get(from43_.clone(), js::text("news"));
  let hasOlder = js::get(from43_.clone(), js::text("hasOlder"));
  let loadingOlder = js::get(from43_.clone(), js::text("loadingOlder"));
  if js::not(any.clone()).truthy() {
    return js::list(vec![js::both(locked.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("threadLock.note")))]), js::list(vec![]))), js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(words.clone(), js::text("post.repliesTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", js::get(words.clone(), js::text("post.noReplies")))]), js::list(vec![]))]);
  }
  return js::list(vec![glance(state.clone()), js::both(slow.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", slow.clone())]), js::list(vec![]))), js::both(locked.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("threadLock.note")))]), js::list(vec![]))), js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(words.clone(), js::text("post.repliesTitle")))]), js::list(vec![])), js::both(wide.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("post.keysHint")))]), js::list(vec![]))), ways(state.clone()), js::both(filter.clone(), || filterBox(state.clone())), js::both(news.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", news.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToNew")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]))), js::map(all.clone(), |one: Value, index: Value| -> Value {
    return answer(one.clone(), index.clone(), state.clone());
  }), js::both(hasOlder.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("text", js::get(words.clone(), (if loadingOlder.clone().truthy() { js::text("common.loading") } else { js::text("post.loadOlderReplies") }))), ("disabled", loadingOlder.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadOlder")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])))]);
}

fn suggested(given44_: Value) -> Value {
  let from45_ = given44_.clone();
  let words = js::get(from45_.clone(), js::text("words"));
  let thread = js::get(from45_.clone(), js::text("thread"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("suggested"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("panel-title")), ("text", js::get(words.clone(), js::text("suggestedTopics.title")))]), js::list(vec![])), js::map(js::get(thread.clone(), js::text("suggested")), |given46_: Value, unused1_: Value| -> Value {
    let from47_ = given46_.clone();
    let href = js::get(from47_.clone(), js::text("href"));
    let text = js::get(from47_.clone(), js::text("text"));
    let by = js::get(from47_.clone(), js::text("by"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("suggested-post")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("text-link")), ("text", text.clone())]), js::list(vec![])), js::both(by.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", by.clone())]), js::list(vec![])))]));
  })]));
}

fn pageTop(given48_: Value) -> Value {
  let from49_ = given48_.clone();
  let words = js::get(from49_.clone(), js::text("words"));
  let room = js::get(from49_.clone(), js::text("room"));
  let deep = js::get(from49_.clone(), js::text("deep"));
  let rightToLeft = js::get(from49_.clone(), js::text("rightToLeft"));
  if js::same(room.clone(), js::text("phone")).truthy() {
    return js::nothing();
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("page-top"))]), js::list(vec![js::both(js::either(deep.clone(), || js::same(room.clone(), js::text("two"))), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("common.back"))), ("title", js::get(words.clone(), js::text("common.back"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("back")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon((if rightToLeft.clone().truthy() { js::get(ICONS(), js::text("forward")) } else { js::get(ICONS(), js::text("back")) }))]))), js::el(js::text("h2"), js::object(vec![("class", js::text("page-heading grow")), ("text", js::get(words.clone(), js::text("post.conversationTitle")))]), js::list(vec![])), js::both(js::same(room.clone(), js::text("three")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("common.close"))), ("title", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("closePosts")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("cross")))])))]));
}

fn page(state: Value) -> Value {
  let from50_ = state.clone();
  let words = js::get(from50_.clone(), js::text("words"));
  let thread = js::get(from50_.clone(), js::text("thread"));
  if js::same(js::get(thread.clone(), js::text("status")), js::text("loading")).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![]));
  }
  if js::same(js::get(thread.clone(), js::text("status")), js::text("gone")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", (if js::get(state.clone(), js::text("wide")).truthy() { js::text("code-404") } else { js::text("code-404 code-404-narrow") })), ("aria-hidden", js::text("true")), ("text", js::text("404"))]), js::list(vec![])), js::el(js::text("h2"), js::object(vec![("class", js::text("page-heading")), ("text", js::get(words.clone(), js::text("app.notFoundHeading")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("app.notFoundBody")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("home-link")), ("text", js::get(words.clone(), js::text("app.notFoundHome"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![HOME()]))])]))]))]), js::list(vec![]))]));
  }
  if js::same(js::get(thread.clone(), js::text("status")), js::text("failed")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(thread.clone(), js::text("message")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.retry"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("post")]))])]))]))]), js::list(vec![]))]));
  }
  return js::list(vec![pageTop(state.clone()), card(js::get(thread.clone(), js::text("post")), js::object(vec![("index", js::number(0.0)), ("toggle", js::nothing()), ("fresh", js::no())]), state.clone()), js::both(js::more(js::get(js::get(thread.clone(), js::text("tags")), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("tags.chipsLabel")))]), js::list(vec![js::map(js::get(thread.clone(), js::text("tags")), |given51_: Value, unused1_: Value| -> Value {
    let from52_ = given51_.clone();
    let label = js::get(from52_.clone(), js::text("label"));
    let href = js::get(from52_.clone(), js::text("href"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("post-tag")), ("text", label.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![]));
  })]))), conversation(state.clone()), js::both(js::more(js::get(js::get(thread.clone(), js::text("suggested")), js::text("length")), js::number(0.0)), || suggested(state.clone()))]);
}

fn marked(part: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", (if js::get(part.clone(), js::text("hit")).truthy() { js::text("hit") } else { js::text("") })), ("text", js::get(part.clone(), js::text("text")))]), js::list(vec![]));
}

fn nothing(text: Value) -> Value {
  return js::el(js::text("p"), js::object(vec![("class", js::text("empty")), ("text", text.clone())]), js::list(vec![]));
}

fn choices(given53_: Value) -> Value {
  let from54_ = given53_.clone();
  let label = js::get(from54_.clone(), js::text("label"));
  let all = js::get(from54_.clone(), js::text("all"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", label.clone())]), js::list(vec![js::map(all.clone(), |given55_: Value, unused1_: Value| -> Value {
    let from56_ = given55_.clone();
    let text = js::get(from56_.clone(), js::text("text"));
    let href = js::get(from56_.clone(), js::text("href"));
    let picked = js::get(from56_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("view picked") } else { js::text("view") })), ("text", text.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![]));
  })]));
}

fn findBox(given57_: Value) -> Value {
  let from58_ = given57_.clone();
  let words = js::get(from58_.clone(), js::text("words"));
  let wanted = js::get(from58_.clone(), js::text("wanted"));
  let wide = js::get(from58_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", js::text("search")), ("type", js::text("search")), ("aria-label", js::get(words.clone(), js::text("shell.searchLabel"))), ("placeholder", js::get(words.clone(), js::text("shell.searchPlaceholder"))), ("maxlength", js::number(100.0)), ("value", wanted.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("search")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("search")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::both(js::not(wide.clone()), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary icon-button box-button")), ("aria-label", js::get(words.clone(), js::text("shell.search"))), ("title", js::get(words.clone(), js::text("shell.search"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("search")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("magnifier")))])))]));
}

fn foundReply(given59_: Value, words: Value) -> Value {
  let from60_ = given59_.clone();
  let where_ = js::get(from60_.clone(), js::text("where"));
  let parts = js::get(from60_.clone(), js::text("parts"));
  let href = js::get(from60_.clone(), js::text("href"));
  return js::el(js::text("article"), js::object(vec![("class", js::text("panel"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", where_.clone())]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("words"))]), js::list(vec![js::map(parts.clone(), |item0_: Value, item1_: Value| -> Value {
    return marked(item0_.clone());
  })])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("text", js::get(words.clone(), js::text("feed.openThread"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![]))]));
}

fn foundPerson(given61_: Value) -> Value {
  let from62_ = given61_.clone();
  let parts = js::get(from62_.clone(), js::text("parts"));
  let href = js::get(from62_.clone(), js::text("href"));
  let bio = js::get(from62_.clone(), js::text("bio"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("found"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("found-title")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("words"))]), js::list(vec![js::map(parts.clone(), |item0_: Value, item1_: Value| -> Value {
    return marked(item0_.clone());
  })]))])), js::both(bio.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", bio.clone())]), js::list(vec![])))]));
}

fn foundPost(given63_: Value) -> Value {
  let from64_ = given63_.clone();
  let parts = js::get(from64_.clone(), js::text("parts"));
  let href = js::get(from64_.clone(), js::text("href"));
  let about = js::get(from64_.clone(), js::text("line"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("found"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("found-title")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("words"))]), js::list(vec![js::map(parts.clone(), |item0_: Value, item1_: Value| -> Value {
    return marked(item0_.clone());
  })]))])), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", about.clone())]), js::list(vec![]))]));
}

fn everyWord(given65_: Value) -> Value {
  let from66_ = given65_.clone();
  let words = js::get(from66_.clone(), js::text("words"));
  let search = js::get(from66_.clone(), js::text("search"));
  return js::list(vec![js::both(js::not(js::get(search.clone(), js::text("asked"))), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("search.fullHint")))]), js::list(vec![]))), js::both(js::both(js::get(search.clone(), js::text("asked")), || js::same(js::get(js::get(search.clone(), js::text("found")), js::text("length")), js::number(0.0))), || nothing(js::get(words.clone(), js::text("search.fullEmpty")))), js::both(js::more(js::get(js::get(search.clone(), js::text("found")), js::text("length")), js::number(0.0)), || js::el(js::text("section"), js::object(vec![("class", js::text("panel"))]), js::list(vec![js::map(js::get(search.clone(), js::text("found")), |item0_: Value, item1_: Value| -> Value {
    return foundPost(item0_.clone());
  })]))), js::both(js::get(search.clone(), js::text("hasMore")), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("text", js::get(words.clone(), (if js::get(search.clone(), js::text("loadingMore")).truthy() { js::text("common.loading") } else { js::text("longPost.showMore") }))), ("disabled", js::get(search.clone(), js::text("loadingMore"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])))]);
}

fn quickly(state: Value) -> Value {
  let from67_ = state.clone();
  let words = js::get(from67_.clone(), js::text("words"));
  let search = js::get(from67_.clone(), js::text("search"));
  let foundPosts = js::get(from67_.clone(), js::text("foundPosts"));
  return js::list(vec![js::both(js::get(search.clone(), js::text("replies")), || js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(words.clone(), js::text("feed.repliesTitle")))]), js::list(vec![]))), js::both(js::get(search.clone(), js::text("replies")), || (if js::get(js::get(search.clone(), js::text("replies")), js::text("length")).truthy() { js::map(js::get(search.clone(), js::text("replies")), |one: Value, unused1_: Value| -> Value {
    return foundReply(one.clone(), words.clone());
  }) } else { nothing(js::get(words.clone(), js::text("feed.noReplyMatches"))) })), js::el(js::text("section"), js::object(vec![("class", js::text("panel"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("panel-title")), ("text", js::get(words.clone(), js::text("feed.peopleTitle")))]), js::list(vec![])), (if js::get(js::get(search.clone(), js::text("people")), js::text("length")).truthy() { js::map(js::get(search.clone(), js::text("people")), |item0_: Value, item1_: Value| -> Value {
    return foundPerson(item0_.clone());
  }) } else { js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("feed.noUserMatches")))]), js::list(vec![])) })])), js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(words.clone(), js::text("feed.postsTitle")))]), js::list(vec![])), (if js::get(foundPosts.clone(), js::text("length")).truthy() { js::map(foundPosts.clone(), |post: Value, index: Value| -> Value {
    return inList(post.clone(), index.clone(), state.clone());
  }) } else { nothing(js::get(words.clone(), js::text("render.noPosts"))) })]);
}

fn results(state: Value) -> Value {
  let from68_ = state.clone();
  let words = js::get(from68_.clone(), js::text("words"));
  let search = js::get(from68_.clone(), js::text("search"));
  return js::list(vec![js::both(js::get(state.clone(), js::text("wide")), || js::el(js::text("div"), js::object(vec![("class", js::text("page-top"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("heading grow")), ("text", js::get(words.clone(), (if js::get(search.clone(), js::text("full")).truthy() { js::text("modules.label.search") } else { js::text("feed.searchResults") })))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("common.close"))), ("title", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("closeSearch")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("cross")))]))]))), js::both(js::get(search.clone(), js::text("asked")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(search.clone(), js::text("title")))]), js::list(vec![]))), js::both(js::get(search.clone(), js::text("asked")), || js::map(js::get(search.clone(), js::text("choices")), |item0_: Value, item1_: Value| -> Value {
    return choices(item0_.clone());
  })), js::both(js::both(js::get(search.clone(), js::text("asked")), || js::get(search.clone(), js::text("full"))), || js::el(js::text("button"), js::object(vec![("class", js::text("found-title")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(search.clone(), js::text("classic"))]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("text-link")), ("text", js::get(words.clone(), js::text("search.fullClassic")))]), js::list(vec![]))]))), js::both(js::same(js::get(search.clone(), js::text("status")), js::text("loading")), || nothing(js::get(words.clone(), js::text("common.loading")))), js::both(js::same(js::get(search.clone(), js::text("status")), js::text("failed")), || js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(search.clone(), js::text("message")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.retry"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("list")]))])]))]))]), js::list(vec![]))]))), js::both(js::same(js::get(search.clone(), js::text("status")), js::text("ready")), || (if js::get(search.clone(), js::text("full")).truthy() { everyWord(state.clone()) } else { js::both(js::get(search.clone(), js::text("asked")), || quickly(state.clone())) }))]);
}

fn online(given69_: Value) -> Value {
  let from70_ = given69_.clone();
  let words = js::get(from70_.clone(), js::text("words"));
  let here = js::get(from70_.clone(), js::text("online"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("online"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("online-title"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("online.heading")))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("online-count")), ("text", js::get(here.clone(), js::text("count")))]), js::list(vec![]))])), js::el(js::text("p"), js::object(vec![("class", js::text("online-note")), ("text", js::get(words.clone(), js::text("online.note")))]), js::list(vec![])), js::map(js::get(here.clone(), js::text("groups")), |given71_: Value, unused1_: Value| -> Value {
    let from72_ = given71_.clone();
    let heading = js::get(from72_.clone(), js::text("heading"));
    let names = js::get(from72_.clone(), js::text("names"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("online-group"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", heading.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("online-names"))]), js::list(vec![js::map(names.clone(), |name: Value, unused1_: Value| -> Value {
      return js::el(js::text("button"), js::object(vec![("class", js::text("online-name")), ("text", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::glue(js::list(vec![js::text("/users/"), name.clone()]))]))])]))]))]), js::list(vec![]));
    })]))]));
  }), js::both(js::get(here.clone(), js::text("more")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(here.clone(), js::text("more")))]), js::list(vec![])))]));
}

fn footer(given73_: Value) -> Value {
  let from74_ = given73_.clone();
  let words = js::get(from74_.clone(), js::text("words"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("footer"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(words.clone(), js::text("shell.footer")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("footer-links"))]), js::list(vec![js::map(FOOTER(), |given75_: Value, unused1_: Value| -> Value {
    let from76_ = given75_.clone();
    let word = js::get(from76_.clone(), js::text("word"));
    let href = js::get(from76_.clone(), js::text("href"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("footer-link")), ("text", js::get(words.clone(), word.clone())), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![]));
  })]))]));
}

fn boardOf(given77_: Value) -> Value {
  let from78_ = given77_.clone();
  let boards = js::get(from78_.clone(), js::text("boards"));
  let board = js::get(from78_.clone(), js::text("board"));
  return js::find(boards.clone(), |given79_: Value, unused1_: Value| -> Value {
    let from80_ = given79_.clone();
    let id = js::get(from80_.clone(), js::text("id"));
    return js::same(id.clone(), board.clone());
  });
}

fn trouble(state: Value) -> Value {
  return js::both(js::get(state.clone(), js::text("trouble")), || js::el(js::text("p"), js::object(vec![("class", js::text("trouble")), ("text", js::get(state.clone(), js::text("trouble")))]), js::list(vec![])));
}

fn content(state: Value) -> Value {
  let from81_ = state.clone();
  let words = js::get(from81_.clone(), js::text("words"));
  let board = js::get(from81_.clone(), js::text("board"));
  let wide = js::get(from81_.clone(), js::text("wide"));
  if js::get(state.clone(), js::text("thread")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![trouble(state.clone()), page(state.clone()), footer(state.clone())]));
  }
  if js::get(state.clone(), js::text("search")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![trouble(state.clone()), js::both(js::not(wide.clone()), || findBox(state.clone())), results(state.clone()), footer(state.clone())]));
  }
  let here = boardOf(state.clone());
  return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![trouble(state.clone()), (if here.clone().truthy() { js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(here.clone(), js::text("blurb")))]), js::list(vec![])) } else { js::el(js::text("div"), js::object(vec![("class", js::text("opening"))]), js::list(vec![introduction(state.clone()), js::both(wide.clone(), || door(state.clone()))])) }), js::el(js::text("div"), js::object(vec![("class", js::text("list-top"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("heading grow")), ("text", (if here.clone().truthy() { js::get(here.clone(), js::text("label")) } else { js::get(words.clone(), js::text("feed.recentActivity")) }))]), js::list(vec![])), js::both(js::different(board.clone(), js::text("suggestions")), || views(state.clone()))])), posts_(state.clone()), footer(state.clone())]));
}

fn sideItem(letter: Value, label: Value, picked: Value, href: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("side-item side-picked") } else { js::text("side-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon side-icon")), ("text", letter.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", label.clone())]), js::list(vec![]))]));
}

fn sideBoard(given82_: Value, index: Value, picked: Value) -> Value {
  let from83_ = given82_.clone();
  let id = js::get(from83_.clone(), js::text("id"));
  let label = js::get(from83_.clone(), js::text("label"));
  let blurb = js::get(from83_.clone(), js::text("blurb"));
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("side-item side-picked") } else { js::text("side-item") })), ("title", blurb.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openBoard")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("side-scrap"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::glue(js::list(vec![js::text("scrap "), js::get(SCRAPS(), js::remainder(index.clone(), js::get(SCRAPS(), js::text("length"))))])))]), js::list(vec![]))])), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", label.clone())]), js::list(vec![]))]));
}

fn brand(given84_: Value) -> Value {
  let from85_ = given84_.clone();
  let words = js::get(from85_.clone(), js::text("words"));
  return js::el(js::text("button"), js::object(vec![("class", js::text("brand")), ("aria-label", js::get(words.clone(), js::text("shell.brandHome"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![HOME()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("brand-mark"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("brand-letter")), ("text", js::get(ICONS(), js::text("mark")))]), js::list(vec![]))])), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", js::get(words.clone(), js::text("shell.brand")))]), js::list(vec![]))]));
}

fn theme(given86_: Value) -> Value {
  let from87_ = given86_.clone();
  let words = js::get(from87_.clone(), js::text("words"));
  let dark = js::get(from87_.clone(), js::text("dark"));
  let name = js::get(words.clone(), (if dark.clone().truthy() { js::text("theme.switchToLight") } else { js::text("theme.switchToDark") }));
  return js::el(js::text("button"), js::object(vec![("class", js::text("button secondary icon-button")), ("aria-label", name.clone()), ("title", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchTheme")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon((if dark.clone().truthy() { js::get(ICONS(), js::text("moon")) } else { js::get(ICONS(), js::text("sun")) }))]));
}

fn sidebar(state: Value) -> Value {
  let from88_ = state.clone();
  let words = js::get(from88_.clone(), js::text("words"));
  let boards = js::get(from88_.clone(), js::text("boards"));
  let board = js::get(from88_.clone(), js::text("board"));
  let search = js::get(from88_.clone(), js::text("search"));
  let thread = js::get(from88_.clone(), js::text("thread"));
  let room = js::get(from88_.clone(), js::text("room"));
  let inFront = js::both(js::not(search.clone()), || js::either(js::same(room.clone(), js::text("three")), || js::not(thread.clone())));
  return js::el(js::text("div"), js::object(vec![("class", js::text("side"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("side-top"))]), js::list(vec![brand(state.clone()), findBox(state.clone())])), js::el(js::text("nav"), js::object(vec![("class", js::text("side-list")), ("aria-label", js::get(words.clone(), js::text("nav.browse")))]), js::list(vec![sideItem(js::get(ICONS(), js::text("home")), js::get(words.clone(), js::text("feed.recentActivity")), js::both(inFront.clone(), || js::same(board.clone(), js::nothing())), HOME()), sideItem(js::get(ICONS(), js::text("list")), js::get(words.clone(), js::text("shell.myPosts")), js::no(), js::text("/mine")), sideItem(js::get(ICONS(), js::text("bell")), js::get(words.clone(), js::text("shell.alertsShort")), js::no(), js::text("/notifications")), js::el(js::text("p"), js::object(vec![("class", js::text("side-title")), ("text", js::get(words.clone(), js::text("nav.boards")))]), js::list(vec![])), js::map(boards.clone(), |one: Value, index: Value| -> Value {
    return sideBoard(one.clone(), index.clone(), js::both(inFront.clone(), || js::same(board.clone(), js::get(one.clone(), js::text("id")))));
  }), js::el(js::text("p"), js::object(vec![("class", js::text("side-title")), ("text", js::get(words.clone(), js::text("nav.browse")))]), js::list(vec![])), js::map(PLACES(), |given89_: Value, unused1_: Value| -> Value {
    let from90_ = given89_.clone();
    let letter = js::get(from90_.clone(), js::text("icon"));
    let word = js::get(from90_.clone(), js::text("word"));
    let href = js::get(from90_.clone(), js::text("href"));
    return sideItem(letter.clone(), js::get(words.clone(), word.clone()), js::no(), href.clone());
  }), js::both(js::get(state.clone(), js::text("online")), || js::el(js::text("div"), js::object(vec![("class", js::text("side-online"))]), js::list(vec![online(state.clone())])))])), js::el(js::text("div"), js::object(vec![("class", js::text("side-foot"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary grow")), ("text", js::get(words.clone(), js::text("common.signIn"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![])), theme(state.clone()), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("language.label"))), ("title", js::get(words.clone(), js::text("language.label"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("language")]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("languages")))]))]))]));
}

fn pile(state: Value) -> Value {
  let from91_ = state.clone();
  let words = js::get(from91_.clone(), js::text("words"));
  let board = js::get(from91_.clone(), js::text("board"));
  let search = js::get(from91_.clone(), js::text("search"));
  let here = boardOf(state.clone());
  if search.clone().truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("pile"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("pile-list")), ("data-place", js::get(state.clone(), js::text("listPlace")))]), js::list(vec![results(state.clone())]))]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("pile"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("pile-top"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("list-top"))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("pile-title grow")), ("text", (if here.clone().truthy() { js::get(here.clone(), js::text("label")) } else { js::get(words.clone(), js::text("feed.recentActivity")) }))]), js::list(vec![])), js::both(js::different(board.clone(), js::text("suggestions")), || views(state.clone()))])), js::both(here.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(here.clone(), js::text("blurb")))]), js::list(vec![])))])), js::el(js::text("div"), js::object(vec![("class", js::text("pile-list")), ("data-place", js::get(state.clone(), js::text("listPlace")))]), js::list(vec![posts_(state.clone())]))]));
}

fn desk(state: Value) -> Value {
  let from92_ = state.clone();
  let thread = js::get(from92_.clone(), js::text("thread"));
  let room = js::get(from92_.clone(), js::text("room"));
  if js::same(room.clone(), js::text("two")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("desk"))]), js::list(vec![sidebar(state.clone()), js::el(js::text("main"), js::object(vec![("class", js::text("page")), ("data-place", (if thread.clone().truthy() { js::get(state.clone(), js::text("pagePlace")) } else { js::get(state.clone(), js::text("listPlace")) }))]), js::list(vec![content(state.clone())]))]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("desk"))]), js::list(vec![sidebar(state.clone()), pile(state.clone()), js::el(js::text("main"), js::object(vec![("class", js::text("page")), ("data-place", (if thread.clone().truthy() { js::get(state.clone(), js::text("pagePlace")) } else { js::text("welcome") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![trouble(state.clone()), (if thread.clone().truthy() { page(state.clone()) } else { js::el(js::text("div"), js::object(vec![("class", js::text("opening"))]), js::list(vec![introduction(state.clone()), door(state.clone())])) }), footer(state.clone())]))]))]));
}

fn phoneTop(state: Value) -> Value {
  let from93_ = state.clone();
  let words = js::get(from93_.clone(), js::text("words"));
  let thread = js::get(from93_.clone(), js::text("thread"));
  let search = js::get(from93_.clone(), js::text("search"));
  let rightToLeft = js::get(from93_.clone(), js::text("rightToLeft"));
  if js::both(js::not(thread.clone()), || js::not(search.clone())).truthy() {
    return js::el(js::text("header"), js::object(vec![("class", js::text("phone-top"))]), js::list(vec![brand(state.clone()), js::el(js::text("div"), js::object(vec![("class", js::text("grow"))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("top-button")), ("aria-label", js::get(words.clone(), js::text("shell.search"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("startSearch")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon top-icon")), ("text", js::get(ICONS(), js::text("magnifier")))]), js::list(vec![]))]))]));
  }
  return js::el(js::text("header"), js::object(vec![("class", js::text("phone-top"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("top-button")), ("aria-label", js::get(words.clone(), js::text("common.back"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("back")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon top-icon")), ("text", (if rightToLeft.clone().truthy() { js::get(ICONS(), js::text("forward")) } else { js::get(ICONS(), js::text("back")) }))]), js::list(vec![]))])), js::el(js::text("h2"), js::object(vec![("class", js::text("phone-title grow")), ("text", js::get(words.clone(), (if thread.clone().truthy() { js::text("post.conversationTitle") } else { js::text("shell.search") })))]), js::list(vec![])), js::both(js::both(thread.clone(), || js::get(thread.clone(), js::text("post"))), || js::el(js::text("button"), js::object(vec![("class", js::text("top-button")), ("aria-label", js::get(words.clone(), js::text("threadActions.more"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(js::get(thread.clone(), js::text("post")), js::text("id"))]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon top-icon")), ("text", js::get(ICONS(), js::text("dots")))]), js::list(vec![]))])))]));
}

fn chip(label: Value, picked: Value, id: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("tab picked") } else { js::text("tab") })), ("text", label.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openBoard")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![]));
}

fn strip(given94_: Value) -> Value {
  let from95_ = given94_.clone();
  let words = js::get(from95_.clone(), js::text("words"));
  let boards = js::get(from95_.clone(), js::text("boards"));
  let board = js::get(from95_.clone(), js::text("board"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("strip")), ("data-place", js::text("boards")), ("aria-label", js::get(words.clone(), js::text("nav.boards")))]), js::list(vec![chip(js::get(words.clone(), js::text("feed.recentActivity")), js::same(board.clone(), js::nothing()), js::nothing()), js::map(boards.clone(), |given96_: Value, unused1_: Value| -> Value {
    let from97_ = given96_.clone();
    let id = js::get(from97_.clone(), js::text("id"));
    let label = js::get(from97_.clone(), js::text("label"));
    return chip(label.clone(), js::same(id.clone(), board.clone()), id.clone());
  })]));
}

fn barItem(letter: Value, label: Value, picked: Value, href: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("bar-item bar-picked") } else { js::text("bar-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if picked.clone().truthy() { js::text("bar-mark bar-mark-picked") } else { js::text("bar-mark") }))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", letter.clone())]), js::list(vec![])), label.clone()]));
}

fn bar(given98_: Value) -> Value {
  let from99_ = given98_.clone();
  let words = js::get(from99_.clone(), js::text("words"));
  let board = js::get(from99_.clone(), js::text("board"));
  let thread = js::get(from99_.clone(), js::text("thread"));
  let search = js::get(from99_.clone(), js::text("search"));
  let menu = js::get(from99_.clone(), js::text("menu"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("bar")), ("aria-label", js::get(words.clone(), js::text("shell.mobileNav")))]), js::list(vec![barItem(js::get(ICONS(), js::text("home")), js::get(words.clone(), js::text("shell.home")), js::both(js::both(js::same(board.clone(), js::nothing()), || js::not(thread.clone())), || js::not(search.clone())), HOME()), js::el(js::text("button"), js::object(vec![("class", (if search.clone().truthy() { js::text("bar-item bar-picked") } else { js::text("bar-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("startSearch")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if search.clone().truthy() { js::text("bar-mark bar-mark-picked") } else { js::text("bar-mark") }))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", js::get(ICONS(), js::text("magnifier")))]), js::list(vec![])), js::get(words.clone(), js::text("shell.search"))])), barItem(js::get(ICONS(), js::text("bell")), js::get(words.clone(), js::text("shell.alertsShort")), js::no(), js::text("/notifications")), barItem(js::get(ICONS(), js::text("person")), js::get(words.clone(), js::text("shell.signIn")), js::no(), SIGN_IN()), js::el(js::text("button"), js::object(vec![("class", js::text("bar-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("more")]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if js::same(menu.clone(), js::text("more")).truthy() { js::text("bar-mark bar-mark-picked") } else { js::text("bar-mark") }))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", js::get(ICONS(), js::text("dots")))]), js::list(vec![])), js::get(words.clone(), js::text("nav.more"))]))]));
}

fn phone(state: Value) -> Value {
  return js::list(vec![phoneTop(state.clone()), js::both(js::both(js::not(js::get(state.clone(), js::text("thread"))), || js::not(js::get(state.clone(), js::text("search")))), || strip(state.clone())), js::el(js::text("main"), js::object(vec![("class", js::text("page page-narrow")), ("data-place", (if js::get(state.clone(), js::text("thread")).truthy() { js::get(state.clone(), js::text("pagePlace")) } else { js::get(state.clone(), js::text("listPlace")) }))]), js::list(vec![content(state.clone())])), bar(state.clone())]);
}

fn menuLink(letter: Value, label: Value, href: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![icon(letter.clone()), label.clone()]));
}

fn heldItems(given100_: Value) -> Value {
  let from101_ = given100_.clone();
  let words = js::get(from101_.clone(), js::text("words"));
  let held = js::get(from101_.clone(), js::text("held"));
  let room = js::get(from101_.clone(), js::text("room"));
  return js::list(vec![js::both(js::not(js::get(held.clone(), js::text("open"))), || (if js::both(js::same(room.clone(), js::text("three")), || js::not(js::get(held.clone(), js::text("reply")))).truthy() { js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pick")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("open"))), js::get(words.clone(), js::text("render.openPost"))])) } else { menuLink(js::get(ICONS(), js::text("open")), js::get(words.clone(), js::text("render.openPost")), js::get(held.clone(), js::text("href"))) })), js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyLink")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("link"))), js::get(words.clone(), (if js::get(held.clone(), js::text("reply")).truthy() { js::text("render.copyReplyLink") } else { js::text("render.copyLink") }))])), js::both(js::get(held.clone(), js::text("profile")), || menuLink(js::get(ICONS(), js::text("person")), js::glue(js::list(vec![js::get(words.clone(), js::text("userCard.viewProfile")), js::text(" ("), js::get(held.clone(), js::text("name")), js::text(")")])), js::get(held.clone(), js::text("profile"))))]);
}

fn languages(given102_: Value) -> Value {
  let from103_ = given102_.clone();
  let all = js::get(from103_.clone(), js::text("languages"));
  let language = js::get(from103_.clone(), js::text("language"));
  return js::map(all.clone(), |given104_: Value, unused1_: Value| -> Value {
    let from105_ = given104_.clone();
    let code = js::get(from105_.clone(), js::text("code"));
    let name = js::get(from105_.clone(), js::text("name"));
    return js::el(js::text("button"), js::object(vec![("class", (if js::same(code.clone(), language.clone()).truthy() { js::text("menu-item picked") } else { js::text("menu-item") })), ("text", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("setLanguage")), ("with", js::list(vec![code.clone()]))])]))]))]), js::list(vec![]));
  });
}

fn more(state: Value) -> Value {
  let from106_ = state.clone();
  let words = js::get(from106_.clone(), js::text("words"));
  let dark = js::get(from106_.clone(), js::text("dark"));
  return js::list(vec![menuLink(js::get(ICONS(), js::text("list")), js::get(words.clone(), js::text("shell.myPosts")), js::text("/mine")), js::map(PLACES(), |given107_: Value, unused1_: Value| -> Value {
    let from108_ = given107_.clone();
    let letter = js::get(from108_.clone(), js::text("icon"));
    let word = js::get(from108_.clone(), js::text("word"));
    let href = js::get(from108_.clone(), js::text("href"));
    return menuLink(letter.clone(), js::get(words.clone(), word.clone()), href.clone());
  }), js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchTheme")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon((if dark.clone().truthy() { js::get(ICONS(), js::text("moon")) } else { js::get(ICONS(), js::text("sun")) })), js::get(words.clone(), (if dark.clone().truthy() { js::text("theme.switchToLight") } else { js::text("theme.switchToDark") }))])), js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("language")]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("languages"))), js::get(words.clone(), js::text("language.label"))])), js::both(js::get(state.clone(), js::text("online")), || online(state.clone()))]);
}

fn sheet(title: Value, items: Value) -> Value {
  return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("dim")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("section"), js::object(vec![("class", js::text("sheet")), ("aria-label", title.clone()), ("data-enter", js::text("rise"))]), js::list(vec![tape(), js::el(js::text("p"), js::object(vec![("class", js::text("sheet-title")), ("text", title.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("sheet-list"))]), js::list(vec![items.clone()]))]))]);
}

fn menus(state: Value) -> Value {
  let from109_ = state.clone();
  let words = js::get(from109_.clone(), js::text("words"));
  let menu = js::get(from109_.clone(), js::text("menu"));
  let held = js::get(from109_.clone(), js::text("held"));
  let wide = js::get(from109_.clone(), js::text("wide"));
  if js::not(wide.clone()).truthy() {
    if held.clone().truthy() {
      return sheet(js::fallback(js::get(held.clone(), js::text("name")), || js::get(words.clone(), js::text("threadActions.more"))), heldItems(state.clone()));
    }
    if js::same(menu.clone(), js::text("more")).truthy() {
      return sheet(js::get(words.clone(), js::text("nav.more")), more(state.clone()));
    }
    return js::both(js::same(menu.clone(), js::text("language")), || sheet(js::get(words.clone(), js::text("language.label")), languages(state.clone())));
  }
  if held.clone().truthy() {
    return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("veil")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])])), ("contextmenu", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("menu")), ("data-at", js::text("mouse"))]), js::list(vec![heldItems(state.clone())]))]);
  }
  return js::both(js::same(menu.clone(), js::text("language")), || js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("veil")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])])), ("contextmenu", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("menu menu-side")), ("aria-label", js::get(words.clone(), js::text("language.label")))]), js::list(vec![languages(state.clone())]))]));
}

fn warning(given110_: Value) -> Value {
  let from111_ = given110_.clone();
  let words = js::get(from111_.clone(), js::text("words"));
  let leaving = js::get(from111_.clone(), js::text("leaving"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("section"), js::object(vec![("class", js::text("panel warning")), ("aria-label", js::get(words.clone(), js::text("safety.linkWarningTitle")))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("panel-title")), ("text", js::get(words.clone(), js::text("safety.linkWarningTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("text", js::get(words.clone(), js::text("safety.linkWarningBody")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("code bold")), ("text", leaving.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("text", js::get(words.clone(), js::text("safety.linkWarningBack"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button danger")), ("text", js::get(words.clone(), js::text("safety.linkWarningContinue"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goOn")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]))]))]));
}

fn lightbox(given112_: Value) -> Value {
  let from113_ = given112_.clone();
  let words = js::get(from113_.clone(), js::text("words"));
  let picture = js::get(from113_.clone(), js::text("picture"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("img"), js::object(vec![("class", js::text("cover-picture")), ("src", picture.clone()), ("alt", js::get(words.clone(), js::text("shell.lightbox"))), ("data-fit", js::text("whole"))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]));
}

fn SHORTCUTS() -> Value {
  return js::list(vec![js::text("ux.keysHome"), js::text("ux.keysSearch"), js::text("ux.keysHelp"), js::text("shortcuts.posts"), js::text("shortcuts.close")]);
}

fn MORE_KEYS() -> Value {
  return js::list(vec![js::object(vec![("keys", js::list(vec![js::text("Ctrl / ⌘"), js::text("1 – 8")])), ("word", js::text("nav.boards"))]), js::object(vec![("keys", js::list(vec![js::text("↑"), js::text("↓")])), ("word", js::text("feed.postsTitle"))]), js::object(vec![("keys", js::list(vec![js::text("Ctrl / ⌘"), js::text("F")])), ("word", js::text("shell.search"))]), js::object(vec![("keys", js::list(vec![js::text("F5")])), ("word", js::text("app.reload"))]), js::object(vec![("keys", js::list(vec![js::text("Alt"), js::text("←")])), ("word", js::text("common.back"))]), js::object(vec![("keys", js::list(vec![js::text("Ctrl / ⌘"), js::text("W")])), ("word", js::text("common.close"))])]);
}

fn shortcuts(given114_: Value) -> Value {
  let from115_ = given114_.clone();
  let words = js::get(from115_.clone(), js::text("words"));
  let keysOn = js::get(from115_.clone(), js::text("keysOn"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("section"), js::object(vec![("class", js::text("panel warning")), ("aria-label", js::get(words.clone(), js::text("shortcuts.title")))]), js::list(vec![js::el(js::text("h2"), js::object(vec![("class", js::text("panel-title")), ("text", js::get(words.clone(), js::text("shortcuts.title")))]), js::list(vec![])), js::map(SHORTCUTS(), |key: Value, unused1_: Value| -> Value {
    return js::el(js::text("p"), js::object(vec![("text", js::get(words.clone(), key.clone()))]), js::list(vec![]));
  }), js::map(MORE_KEYS(), |given116_: Value, unused1_: Value| -> Value {
    let from117_ = given116_.clone();
    let keys = js::get(from117_.clone(), js::text("keys"));
    let word = js::get(from117_.clone(), js::text("word"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::map(keys.clone(), |key: Value, unused1_: Value| -> Value {
      return js::el(js::text("span"), js::object(vec![("class", js::text("key")), ("text", key.clone())]), js::list(vec![]));
    }), js::el(js::text("span"), js::object(vec![("text", js::get(words.clone(), word.clone()))]), js::list(vec![]))]));
  }), js::el(js::text("button"), js::object(vec![("class", js::text("check")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchKeys")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if keysOn.clone().truthy() { js::text("check-box check-on") } else { js::text("check-box") }))]), js::list(vec![js::both(keysOn.clone(), || js::el(js::text("span"), js::object(vec![("text", js::text("✓"))]), js::list(vec![])))])), js::get(words.clone(), js::text("ux.keysToggle"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("text", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]))]));
}

pub fn posts(state: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("screen")), ("dir", (if js::get(state.clone(), js::text("rightToLeft")).truthy() { js::text("rtl") } else { js::text("ltr") }))]), js::list(vec![js::both(js::get(state.clone(), js::text("announcement")), || js::el(js::text("p"), js::object(vec![("class", js::text("announcement")), ("text", js::get(state.clone(), js::text("announcement")))]), js::list(vec![]))), (if js::get(state.clone(), js::text("wide")).truthy() { desk(state.clone()) } else { phone(state.clone()) }), menus(state.clone()), js::both(js::get(state.clone(), js::text("leaving")), || warning(state.clone())), js::both(js::get(state.clone(), js::text("help")), || shortcuts(state.clone())), js::both(js::get(state.clone(), js::text("picture")), || lightbox(state.clone()))]));
}

pub static STYLES: &[Rule] = &[
  Rule { class: "screen", when: "", style: Style { row: Some(false), grow: Some(1.0), background: Some((0xf7efdcff, 0x131b27ff)), color: Some((0x24364aff, 0xe8e4d8ff)), font_size: Some(16.0), line_height: Some(1.6), dot_gap: Some(12.0), dot_size: Some(1.2), dot_color: Some((0xcfbf9cff, 0x26344aff)), ..Style::NONE } },
  Rule { class: "page", when: "", style: Style { row: Some(false), scroll: Some(true), padding_top: Some(25.6), padding_right: Some(20.0), padding_bottom: Some(48.0), padding_left: Some(20.0), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "page-narrow", when: "", style: Style { padding_top: Some(23.2), padding_right: Some(10.0), padding_bottom: Some(40.0), padding_left: Some(10.0), ..Style::NONE } },
  Rule { class: "column", when: "", style: Style { row: Some(false), centered: Some(true), gap: Some(16.0), max_width: Some(780.0), ..Style::NONE } },
  Rule { class: "grow", when: "", style: Style { grow: Some(1.0), ..Style::NONE } },
  Rule { class: "icon", when: "", style: Style { font_size: Some(18.0), line_height: Some(1.1), weight: Some(400.0), font: Some("Wempos Forum Icons"), ..Style::NONE } },
  Rule { class: "muted", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), ..Style::NONE } },
  Rule { class: "small", when: "", style: Style { font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "bold", when: "", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "center", when: "", style: Style { text_align: Some("center"), ..Style::NONE } },
  Rule { class: "heading", when: "", style: Style { font_size: Some(24.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "page-heading", when: "", style: Style { font_size: Some(37.6), line_height: Some(1.2), weight: Some(700.0), letter_spacing: Some(-0.035), ..Style::NONE } },
  Rule { class: "code-404", when: "", style: Style { color: Some((0xc65343ff, 0xc45744ff)), font_size: Some(120.0), line_height: Some(1.0), weight: Some(700.0), letter_spacing: Some(0.04), ..Style::NONE } },
  Rule { class: "code-404-narrow", when: "", style: Style { font_size: Some(75.2), ..Style::NONE } },
  Rule { class: "home-link", when: "", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), weight: Some(700.0), decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "button", when: "", style: Style { row: Some(true), gap: Some(5.6), padding_top: Some(6.4), padding_right: Some(14.4), padding_bottom: Some(6.4), padding_left: Some(14.4), min_height: Some(44.0), align: Some("center"), justify: Some("center"), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), line_height: Some(1.2), weight: Some(700.0), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "button", when: "hover", style: Style { tilt: Some(-0.3), lift: Some(-1.0), ..Style::NONE } },
  Rule { class: "button", when: "active", style: Style { shadow_x: Some(1.0), shadow_y: Some(2.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), shadow_blur: Some(0.0), ..Style::NONE } },
  Rule { class: "button", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "primary", when: "", style: Style { background: Some((0x397357ff, 0x378255ff)), color: Some((0xffffffff, 0xffffffff)), ..Style::NONE } },
  Rule { class: "primary", when: "hover", style: Style { background: Some((0x28583fff, 0x2d6543ff)), ..Style::NONE } },
  Rule { class: "secondary", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x33240dff)), ..Style::NONE } },
  Rule { class: "secondary", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0xd8b74aff)), ..Style::NONE } },
  Rule { class: "danger", when: "", style: Style { background: Some((0xc65343ff, 0xc45744ff)), color: Some((0xffffffff, 0xffffffff)), ..Style::NONE } },
  Rule { class: "quiet", when: "", style: Style { min_height: Some(38.4), background: Some((0xfffdf8ff, 0x232f40ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x87917eff, 0x87917eff)), border_width: Some(2.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "danger", when: "hover", style: Style { background: Some((0x9c4035ff, 0xa03d2cff)), ..Style::NONE } },
  Rule { class: "quiet", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "icon-button", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), width: Some(40.0), min_height: Some(40.0), ..Style::NONE } },
  Rule { class: "button-open", when: "", style: Style { border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "small-button", when: "", style: Style { font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "search", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "box-button", when: "", style: Style { width: Some(44.8), min_height: Some(44.8), ..Style::NONE } },
  Rule { class: "box", when: "", style: Style { row: Some(false), padding_top: Some(6.4), padding_right: Some(12.8), padding_bottom: Some(6.4), padding_left: Some(12.8), min_height: Some(44.8), justify: Some("center"), background: Some((0xfffdf8ff, 0x232f40ff)), color: Some((0x24364aff, 0xe8e4d8ff)), border_color: Some((0x9a9d82ff, 0x4e5e74ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(7.2), radius_bottom_right: Some(7.2), radius_bottom_left: Some(7.2), line_height: Some(1.4), dashed: Some(false), ..Style::NONE } },
  Rule { class: "filter", when: "", style: Style { row: Some(false), gap: Some(5.6), ..Style::NONE } },
  Rule { class: "brand", when: "", style: Style { row: Some(true), gap: Some(9.6), align: Some("center"), font_size: Some(17.92), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "brand-mark", when: "", style: Style { row: Some(true), width: Some(34.4), height: Some(34.4), align: Some("center"), justify: Some("center"), background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x33240dff)), border_color: Some((0x24364aff, 0x33240dff)), border_width: Some(2.0), radius_top_left: Some(15.2), radius_top_right: Some(19.2), radius_bottom_right: Some(17.6), radius_bottom_left: Some(16.8), tilt: Some(-5.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "brand-letter", when: "", style: Style { font_size: Some(19.2), line_height: Some(1.0), weight: Some(400.0), font: Some("Wempos Forum Icons"), ..Style::NONE } },
  Rule { class: "announcement", when: "", style: Style { padding_top: Some(8.0), padding_right: Some(20.0), padding_bottom: Some(8.0), padding_left: Some(20.0), background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x33240dff)), weight: Some(700.0), text_align: Some("center"), ..Style::NONE } },
  Rule { class: "veil", when: "", style: Style { floats: Some(true), top: Some(0.0), right: Some(0.0), bottom: Some(0.0), left: Some(0.0), ..Style::NONE } },
  Rule { class: "menu", when: "", style: Style { row: Some(false), padding_top: Some(5.6), padding_right: Some(5.6), padding_bottom: Some(5.6), padding_left: Some(5.6), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(12.8), radius_bottom_right: Some(8.0), radius_bottom_left: Some(11.2), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0x00000033, 0x00000033)), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "menu-side", when: "", style: Style { scroll: Some(true), width: Some(240.0), max_height: Some(384.0), floats: Some(true), bottom: Some(73.6), left: Some(12.8), ..Style::NONE } },
  Rule { class: "menu-item", when: "", style: Style { row: Some(true), gap: Some(8.8), padding_top: Some(0.0), padding_right: Some(12.0), padding_bottom: Some(0.0), padding_left: Some(12.0), min_height: Some(40.0), align: Some("center"), color: Some((0x334a3aff, 0xc9e4cdff)), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "menu-item", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "bar", when: "", style: Style { row: Some(true), background: Some((0xfffaf0ff, 0x1d2836ff)), edge: Some("top"), edge_width: Some(2.0), edge_color: Some((0x24364aff, 0xe8e4d8ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "bar-item", when: "", style: Style { row: Some(false), gap: Some(4.0), padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(6.4), padding_left: Some(0.0), min_height: Some(57.6), grow: Some(1.0), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(11.52), line_height: Some(1.3), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "bar-picked", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), ..Style::NONE } },
  Rule { class: "bar-mark", when: "", style: Style { width: Some(30.4), height: Some(3.2), ..Style::NONE } },
  Rule { class: "bar-mark-picked", when: "", style: Style { background: Some((0x397357ff, 0x378255ff)), ..Style::NONE } },
  Rule { class: "bar-icon", when: "", style: Style { font_size: Some(24.0), ..Style::NONE } },
  Rule { class: "opening", when: "", style: Style { row: Some(false), gap: Some(25.6), ..Style::NONE } },
  Rule { class: "list-top", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "intro", when: "", style: Style { row: Some(false), gap: Some(16.0), padding_top: Some(27.2), padding_right: Some(27.2), padding_bottom: Some(27.2), padding_left: Some(27.2), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0x687f5fff, 0x687f5fff)), border_width: Some(2.0), radius_top_left: Some(18.4), radius_top_right: Some(12.0), radius_bottom_right: Some(16.0), radius_bottom_left: Some(9.6), shadow_x: Some(5.0), shadow_y: Some(6.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), tilt: Some(-0.25), shadow_blur: Some(0.0), dashed: Some(false), rule_gap: Some(31.68), rule_width: Some(0.64), rule_color: Some((0x5b7c5b1f, 0x5b7c5b1f)), ..Style::NONE } },
  Rule { class: "intro-narrow", when: "", style: Style { padding_top: Some(18.4), padding_right: Some(18.4), padding_bottom: Some(18.4), padding_left: Some(18.4), tilt: Some(-0.15), ..Style::NONE } },
  Rule { class: "tape", when: "", style: Style { row: Some(true), width: Some(88.0), height: Some(21.6), justify: Some("between"), background: Some((0xf3cf67b8, 0xf3cf67b8)), floats: Some(true), top: Some(-12.8), left: Some(22.4), tilt: Some(-3.0), ..Style::NONE } },
  Rule { class: "tape-end", when: "", style: Style { width: Some(1.0), background: Some((0xd3a954ff, 0xd3a954ff)), ..Style::NONE } },
  Rule { class: "intro-title", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), font_size: Some(44.0), line_height: Some(1.15), weight: Some(700.0), letter_spacing: Some(-0.045), ..Style::NONE } },
  Rule { class: "intro-title-narrow", when: "", style: Style { font_size: Some(32.0), ..Style::NONE } },
  Rule { class: "intro-text", when: "", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), font_size: Some(17.28), line_height: Some(1.85), ..Style::NONE } },
  Rule { class: "tags", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.8), padding_top: Some(0.0), padding_right: Some(48.0), padding_bottom: Some(0.0), padding_left: Some(0.0), ..Style::NONE } },
  Rule { class: "tag", when: "", style: Style { padding_top: Some(4.0), padding_right: Some(11.2), padding_bottom: Some(4.0), padding_left: Some(11.2), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x2d573fff, 0xd7ecd9ff)), border_color: Some((0x667c61ff, 0x667c61ff)), border_width: Some(1.0), radius_top_left: Some(7.2), radius_top_right: Some(12.0), radius_bottom_right: Some(6.4), radius_bottom_left: Some(11.2), font_size: Some(14.4), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "tag-red", when: "", style: Style { background: Some((0xf5d5c5ff, 0x41201fff)), color: Some((0x842f27ff, 0xf4b0a4ff)), border_color: Some((0x9d5749ff, 0x9d5749ff)), border_width: Some(1.0), tilt: Some(1.4), dashed: Some(false), ..Style::NONE } },
  Rule { class: "tag-yellow", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x33240dff)), tilt: Some(-1.0), ..Style::NONE } },
  Rule { class: "doodle", when: "", style: Style { color: Some((0xc65343ff, 0xc45744ff)), font_size: Some(23.2), weight: Some(700.0), floats: Some(true), tilt: Some(8.0), ..Style::NONE } },
  Rule { class: "doodle-wide", when: "", style: Style { right: Some(19.2), bottom: Some(16.0), ..Style::NONE } },
  Rule { class: "doodle-narrow", when: "", style: Style { top: Some(11.2), right: Some(16.0), ..Style::NONE } },
  Rule { class: "panel", when: "", style: Style { row: Some(false), gap: Some(18.4), padding_top: Some(23.2), padding_right: Some(23.2), padding_bottom: Some(23.2), padding_left: Some(23.2), align: Some("start"), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(10.4), radius_top_right: Some(16.0), radius_bottom_right: Some(9.6), radius_bottom_left: Some(14.4), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "panel-narrow", when: "", style: Style { gap: Some(16.0), padding_top: Some(16.8), padding_right: Some(16.8), padding_bottom: Some(16.8), padding_left: Some(16.8), ..Style::NONE } },
  Rule { class: "panel-title", when: "", style: Style { font_size: Some(24.0), weight: Some(700.0), letter_spacing: Some(-0.025), ..Style::NONE } },
  Rule { class: "panel-button", when: "", style: Style { min_height: Some(44.0), ..Style::NONE } },
  Rule { class: "tab", when: "", style: Style { padding_top: Some(7.2), padding_right: Some(16.0), padding_bottom: Some(7.2), padding_left: Some(16.0), color: Some((0x52606fff, 0xa4aebaff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "views", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(5.6), ..Style::NONE } },
  Rule { class: "view", when: "", style: Style { row: Some(true), padding_top: Some(4.0), padding_right: Some(12.8), padding_bottom: Some(4.0), padding_left: Some(12.8), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(19.2), radius_top_right: Some(19.2), radius_bottom_right: Some(19.2), radius_bottom_left: Some(19.2), font_size: Some(14.4), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "view-narrow", when: "", style: Style { min_height: Some(46.4), ..Style::NONE } },
  Rule { class: "picked", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x33240dff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "hit", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x24364aff, 0xe8e4d8ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "found", when: "", style: Style { row: Some(false), align: Some("start"), ..Style::NONE } },
  Rule { class: "found-title", when: "", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "key", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(8.0), padding_bottom: Some(0.0), padding_left: Some(8.0), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(5.6), radius_top_right: Some(5.6), radius_bottom_right: Some(5.6), radius_bottom_left: Some(5.6), shadow_x: Some(1.0), shadow_y: Some(2.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), font_size: Some(13.6), weight: Some(700.0), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "check", when: "", style: Style { row: Some(true), gap: Some(9.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "check-box", when: "", style: Style { row: Some(true), width: Some(24.0), height: Some(24.0), align: Some("center"), justify: Some("center"), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(4.8), radius_top_right: Some(4.8), radius_bottom_right: Some(4.8), radius_bottom_left: Some(4.8), line_height: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "check-on", when: "", style: Style { background: Some((0x397357ff, 0x378255ff)), color: Some((0xffffffff, 0xffffffff)), ..Style::NONE } },
  Rule { class: "empty", when: "", style: Style { row: Some(false), gap: Some(16.0), padding_top: Some(48.0), padding_right: Some(16.0), padding_bottom: Some(48.0), padding_left: Some(16.0), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), text_align: Some("center"), ..Style::NONE } },
  Rule { class: "trouble", when: "", style: Style { padding_top: Some(9.6), padding_right: Some(14.4), padding_bottom: Some(9.6), padding_left: Some(14.4), background: Some((0xf5d5c5ff, 0x41201fff)), color: Some((0x842f27ff, 0xf4b0a4ff)), radius_top_left: Some(8.8), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(8.8), ..Style::NONE } },
  Rule { class: "older", when: "", style: Style { centered: Some(true), max_width: Some(320.0), ..Style::NONE } },
  Rule { class: "end", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(16.0), padding_top: Some(8.0), padding_right: Some(0.0), padding_bottom: Some(8.0), padding_left: Some(0.0), align: Some("center"), justify: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), ..Style::NONE } },
  Rule { class: "card", when: "", style: Style { row: Some(false), gap: Some(16.0), padding_top: Some(21.6), padding_right: Some(21.6), padding_bottom: Some(21.6), padding_left: Some(21.6), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(10.4), radius_top_right: Some(16.0), radius_bottom_right: Some(9.6), radius_bottom_left: Some(14.4), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), shadow_blur: Some(0.0), dashed: Some(false), edge: Some("left"), edge_width: Some(6.0), edge_color: Some((0x7d9b66ff, 0x7d9b66ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "card-hidden", when: "", style: Style { background: Some((0xe5d7bcff, 0x0c1219ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), dashed: Some(true), ..Style::NONE } },
  Rule { class: "strip-new", when: "", style: Style { edge: Some("left"), edge_width: Some(6.0), edge_color: Some((0xc65343ff, 0xc45744ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "strip-green", when: "", style: Style { edge: Some("left"), edge_width: Some(6.0), edge_color: Some((0x7d9b66ff, 0x7d9b66ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "strip-orange", when: "", style: Style { edge: Some("left"), edge_width: Some(6.0), edge_color: Some((0xd48764ff, 0xd48764ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "strip-blue", when: "", style: Style { edge: Some("left"), edge_width: Some(6.0), edge_color: Some((0x6d9ba4ff, 0x6d9ba4ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "card-here", when: "", style: Style { border_color: Some((0xc65343ff, 0xc45744ff)), border_width: Some(2.0), dashed: Some(false), edge: Some("left"), edge_width: Some(6.0), edge_color: Some((0xc65343ff, 0xc45744ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "card-tap", when: "active", style: Style { background: Some((0xfffdf8ff, 0x232f40ff)), ..Style::NONE } },
  Rule { class: "card-narrow", when: "", style: Style { padding_top: Some(16.8), padding_right: Some(16.8), padding_bottom: Some(16.8), padding_left: Some(16.8), ..Style::NONE } },
  Rule { class: "top-line", when: "", style: Style { row: Some(true), gap: Some(16.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "top-line-narrow", when: "", style: Style { row: Some(false), gap: Some(3.2), align: Some("stretch"), ..Style::NONE } },
  Rule { class: "author", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), grow: Some(1.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "marks", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "rank", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), weight: Some(800.0), ..Style::NONE } },
  Rule { class: "avatar", when: "", style: Style { clip: Some(true), width: Some(40.0), height: Some(40.0), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x738467ff, 0x738467ff)), border_width: Some(2.0), radius_top_left: Some(20.0), radius_top_right: Some(20.0), radius_bottom_right: Some(20.0), radius_bottom_left: Some(20.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "avatar-drawn", when: "", style: Style { row: Some(false), padding_top: Some(6.75), padding_right: Some(6.75), padding_bottom: Some(6.75), padding_left: Some(6.75), ..Style::NONE } },
  Rule { class: "avatar-row", when: "", style: Style { row: Some(true), ..Style::NONE } },
  Rule { class: "avatar-square", when: "", style: Style { width: Some(4.5), height: Some(4.5), ..Style::NONE } },
  Rule { class: "avatar-small", when: "", style: Style { width: Some(24.0), height: Some(24.0), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(12.0), radius_top_right: Some(12.0), radius_bottom_right: Some(12.0), radius_bottom_left: Some(12.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "crown", when: "", style: Style { width: Some(23.4), height: Some(20.9), floats: Some(true), top: Some(-12.0), left: Some(8.32), ..Style::NONE } },
  Rule { class: "name", when: "", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "name-link", when: "", style: Style { line_height: Some(1.3), edge: Some("bottom"), edge_width: Some(2.0), edge_color: Some((0x397357ff, 0x378255ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "chip", when: "", style: Style { padding_top: Some(0.8), padding_right: Some(7.2), padding_bottom: Some(0.8), padding_left: Some(7.2), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(11.52), weight: Some(700.0), letter_spacing: Some(0.04), dashed: Some(false), ..Style::NONE } },
  Rule { class: "chip-owner", when: "", style: Style { color: Some((0x8d690fff, 0x8d690fff)), border_color: Some((0x8d690fff, 0x8d690fff)), border_width: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "chip-admin", when: "", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), ..Style::NONE } },
  Rule { class: "chip-flair", when: "", style: Style { border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(1.0), letter_spacing: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "featured", when: "", style: Style { max_width: Some(256.0), color: Some((0x52606fff, 0xa4aebaff)), weight: Some(400.0), clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "decided-resolved", when: "", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x334a3aff, 0xc9e4cdff)), border_width: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "decided-declined", when: "", style: Style { color: Some((0xb3261eff, 0xb3261eff)), border_color: Some((0xb3261eff, 0xb3261eff)), border_width: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "time", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.12), ..Style::NONE } },
  Rule { class: "time-link", when: "", style: Style { decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "in-button", when: "", style: Style { font_size: Some(16.0), ..Style::NONE } },
  Rule { class: "pinned", when: "", style: Style { color: Some((0xe9d9a7ff, 0xd8b74aff)), ..Style::NONE } },
  Rule { class: "notice", when: "", style: Style { padding_top: Some(5.6), padding_right: Some(9.6), padding_bottom: Some(5.6), padding_left: Some(9.6), background: Some((0xf5d5c5ff, 0x41201fff)), color: Some((0x842f27ff, 0xf4b0a4ff)), radius_top_left: Some(4.8), radius_top_right: Some(4.8), radius_bottom_right: Some(4.8), radius_bottom_left: Some(4.8), font_size: Some(14.72), ..Style::NONE } },
  Rule { class: "written", when: "", style: Style { row: Some(false), gap: Some(11.2), ..Style::NONE } },
  Rule { class: "folded", when: "", style: Style { clip: Some(true), max_height: Some(288.0), ..Style::NONE } },
  Rule { class: "words", when: "", style: Style { flow: Some(true), ..Style::NONE } },
  Rule { class: "body", when: "", style: Style { line_height: Some(1.75), ..Style::NONE } },
  Rule { class: "heading-1", when: "", style: Style { font_size: Some(21.6), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "heading-2", when: "", style: Style { font_size: Some(18.4), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "heading-3", when: "", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "text-strong", when: "", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "text-em", when: "", style: Style { italic: Some(true), ..Style::NONE } },
  Rule { class: "text-del", when: "", style: Style { decoration: Some("through"), ..Style::NONE } },
  Rule { class: "text-code", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), font: Some("monospace"), ..Style::NONE } },
  Rule { class: "text-link", when: "", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "text-mention", when: "", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "spoiler", when: "", style: Style { background: Some((0x24364aff, 0xe8e4d8ff)), color: Some((0x24364aff, 0xe8e4d8ff)), ..Style::NONE } },
  Rule { class: "text-spoiler", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), ..Style::NONE } },
  Rule { class: "code-block", when: "", style: Style { padding_top: Some(9.6), padding_right: Some(12.0), padding_bottom: Some(9.6), padding_left: Some(12.0), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), dashed: Some(false), ..Style::NONE } },
  Rule { class: "code", when: "", style: Style { font_size: Some(14.4), font: Some("monospace"), ..Style::NONE } },
  Rule { class: "list", when: "", style: Style { row: Some(false), gap: Some(3.2), padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(12.8), ..Style::NONE } },
  Rule { class: "list-item", when: "", style: Style { row: Some(true), gap: Some(9.6), ..Style::NONE } },
  Rule { class: "quote", when: "", style: Style { row: Some(true), background: Some((0xe7efd9ff, 0x253c30ff)), radius_top_left: Some(0.0), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(0.0), ..Style::NONE } },
  Rule { class: "quote-strip", when: "", style: Style { width: Some(4.0), background: Some((0xcbbd9fff, 0x3d4d61ff)), ..Style::NONE } },
  Rule { class: "quote-text", when: "", style: Style { row: Some(false), padding_top: Some(5.6), padding_right: Some(14.4), padding_bottom: Some(5.6), padding_left: Some(14.4), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "pictures", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "picture-button", when: "", style: Style { min_height: Some(48.0), max_height: Some(352.0), ..Style::NONE } },
  Rule { class: "picture", when: "", style: Style { max_height: Some(352.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "waiting", when: "", style: Style { row: Some(true), gap: Some(6.4), padding_top: Some(5.6), padding_right: Some(11.2), padding_bottom: Some(5.6), padding_left: Some(11.2), align: Some("center"), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), font_size: Some(13.6), dashed: Some(false), ..Style::NONE } },
  Rule { class: "replies", when: "", style: Style { row: Some(false), gap: Some(4.8), padding_top: Some(8.8), padding_right: Some(12.0), padding_bottom: Some(8.8), padding_left: Some(12.0), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(8.8), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "replies-title", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.48), ..Style::NONE } },
  Rule { class: "reply", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "reply-name", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "reply-text", when: "", style: Style { grow: Some(1.0), clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "reply-time", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.48), ..Style::NONE } },
  Rule { class: "poll", when: "", style: Style { row: Some(false), gap: Some(4.8), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "poll-question", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "poll-row", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "poll-label", when: "", style: Style { max_width: Some(224.0), ..Style::NONE } },
  Rule { class: "poll-bar", when: "", style: Style { clip: Some(true), height: Some(10.4), grow: Some(1.0), background: Some((0xc8e2e9ff, 0x2a3d52ff)), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "poll-fill", when: "", style: Style { height: Some(10.4), background: Some((0x397357ff, 0x378255ff)), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "poll-share", when: "", style: Style { width: Some(51.2), color: Some((0x52606fff, 0xa4aebaff)), text_align: Some("end"), ..Style::NONE } },
  Rule { class: "history", when: "", style: Style { row: Some(false), gap: Some(8.0), padding_top: Some(12.0), padding_right: Some(12.0), padding_bottom: Some(12.0), padding_left: Some(12.0), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(8.8), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "history-version", when: "", style: Style { row: Some(false), ..Style::NONE } },
  Rule { class: "new-chip", when: "", style: Style { padding_top: Some(1.0), padding_right: Some(8.0), padding_bottom: Some(1.0), padding_left: Some(8.0), background: Some((0xc65343ff, 0xc45744ff)), color: Some((0xffffffff, 0xffffffff)), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(12.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "in-reply-to", when: "", style: Style { row: Some(false), color: Some((0x245f49ff, 0x7fd0a2ff)), font_size: Some(14.4), decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "three-lines", when: "", style: Style { clamp: Some(3.0), ..Style::NONE } },
  Rule { class: "glance", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "jumps", when: "", style: Style { row: Some(false), gap: Some(8.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "entries", when: "", style: Style { row: Some(false), scroll: Some(true), max_height: Some(288.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "entry", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), padding_top: Some(0.0), padding_right: Some(9.6), padding_bottom: Some(0.0), padding_left: Some(9.6), min_height: Some(32.0), align: Some("center"), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "entry-here", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), ..Style::NONE } },
  Rule { class: "news", when: "", style: Style { row: Some(true), gap: Some(9.6), align: Some("center"), color: Some((0xc65343ff, 0xc45744ff)), font_size: Some(13.6), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "news-line", when: "", style: Style { height: Some(2.0), grow: Some(1.0), background: Some((0xc65343ff, 0xc45744ff)), ..Style::NONE } },
  Rule { class: "under", when: "", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(22.4), ..Style::NONE } },
  Rule { class: "under-line", when: "", style: Style { width: Some(3.0), background: Some((0xcbbd9fff, 0x3d4d61ff)), ..Style::NONE } },
  Rule { class: "under-replies", when: "", style: Style { row: Some(false), gap: Some(11.2), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "post-tag", when: "", style: Style { padding_top: Some(2.4), padding_right: Some(9.6), padding_bottom: Some(2.4), padding_left: Some(9.6), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(13.6), dashed: Some(false), ..Style::NONE } },
  Rule { class: "suggested", when: "", style: Style { row: Some(false), gap: Some(6.4), padding_top: Some(24.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "suggested-post", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "buttons", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.8), align: Some("center"), ..Style::NONE } },
  Rule { class: "heat-low", when: "", style: Style { color: Some((0x7a5200ff, 0xf0c674ff)), ..Style::NONE } },
  Rule { class: "heat-medium", when: "", style: Style { color: Some((0x9a4313ff, 0xf6a26bff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "heat-high", when: "", style: Style { color: Some((0xa11d1dff, 0xff8f86ff)), weight: Some(800.0), ..Style::NONE } },
  Rule { class: "online", when: "", style: Style { row: Some(false), gap: Some(3.2), padding_top: Some(9.6), padding_right: Some(12.0), padding_bottom: Some(9.6), padding_left: Some(12.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), shadow_x: Some(0.0), shadow_y: Some(6.0), shadow_color: Some((0x00000033, 0x00000033)), font_size: Some(13.6), shadow_blur: Some(18.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "online-title", when: "", style: Style { row: Some(true), gap: Some(6.4), align: Some("center"), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "online-count", when: "", style: Style { color: Some((0x28583fff, 0x2d6543ff)), font_size: Some(12.8), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "online-note", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.0), ..Style::NONE } },
  Rule { class: "online-group", when: "", style: Style { row: Some(false), ..Style::NONE } },
  Rule { class: "online-names", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), ..Style::NONE } },
  Rule { class: "online-name", when: "", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "online-name", when: "hover", style: Style { decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "footer", when: "", style: Style { row: Some(false), gap: Some(6.4), padding_top: Some(24.0), padding_right: Some(0.0), padding_bottom: Some(24.0), padding_left: Some(0.0), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "footer-links", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(14.4), justify: Some("center"), ..Style::NONE } },
  Rule { class: "footer-link", when: "", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "cover", when: "", style: Style { row: Some(false), gap: Some(16.0), padding_top: Some(24.0), padding_right: Some(24.0), padding_bottom: Some(24.0), padding_left: Some(24.0), align: Some("center"), justify: Some("center"), background: Some((0x0c1219e6, 0x0c1219e6)), floats: Some(true), top: Some(0.0), right: Some(0.0), bottom: Some(0.0), left: Some(0.0), ..Style::NONE } },
  Rule { class: "warning", when: "", style: Style { scroll: Some(true), max_width: Some(544.0), ..Style::NONE } },
  Rule { class: "cover-picture", when: "", style: Style { grow: Some(1.0), ..Style::NONE } },
  Rule { class: "desk", when: "", style: Style { row: Some(true), min_height: Some(0.0), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "side", when: "", style: Style { row: Some(false), width: Some(256.0), background: Some((0xfffaf0ff, 0x1d2836ff)), edge: Some("right"), edge_width: Some(3.0), edge_color: Some((0xa79a7aff, 0xa79a7aff)), edge_dashed: Some(true), ..Style::NONE } },
  Rule { class: "side-top", when: "", style: Style { row: Some(false), gap: Some(14.4), padding_top: Some(16.0), padding_right: Some(16.0), padding_bottom: Some(12.8), padding_left: Some(14.4), ..Style::NONE } },
  Rule { class: "side-list", when: "", style: Style { row: Some(false), scroll: Some(true), gap: Some(2.4), padding_top: Some(3.2), padding_right: Some(14.4), padding_bottom: Some(16.0), padding_left: Some(12.8), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "side-title", when: "", style: Style { padding_top: Some(14.4), padding_right: Some(9.6), padding_bottom: Some(3.2), padding_left: Some(9.6), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.8), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "side-item", when: "", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(1.6), padding_right: Some(9.6), padding_bottom: Some(1.6), padding_left: Some(9.6), min_height: Some(36.0), align: Some("center"), border_color: Some((0x00000000, 0x00000000)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), line_height: Some(1.3), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "side-item", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "side-item", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "side-picked", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x33240dff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), shadow_x: Some(2.0), shadow_y: Some(3.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), tilt: Some(-0.6), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "side-picked", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0xd8b74aff)), ..Style::NONE } },
  Rule { class: "side-icon", when: "", style: Style { width: Some(18.4), ..Style::NONE } },
  Rule { class: "side-scrap", when: "", style: Style { row: Some(true), width: Some(18.4), align: Some("center"), justify: Some("center"), ..Style::NONE } },
  Rule { class: "scrap", when: "", style: Style { width: Some(12.8), height: Some(12.8), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(1.5), radius_top_left: Some(2.4), radius_top_right: Some(4.8), radius_bottom_right: Some(3.2), radius_bottom_left: Some(5.6), tilt: Some(-7.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "scrap-green", when: "", style: Style { background: Some((0x7d9b66ff, 0x7d9b66ff)), ..Style::NONE } },
  Rule { class: "scrap-orange", when: "", style: Style { background: Some((0xd48764ff, 0xd48764ff)), tilt: Some(9.0), ..Style::NONE } },
  Rule { class: "scrap-blue", when: "", style: Style { background: Some((0x6d9ba4ff, 0x6d9ba4ff)), ..Style::NONE } },
  Rule { class: "scrap-yellow", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), tilt: Some(5.0), ..Style::NONE } },
  Rule { class: "scrap-red", when: "", style: Style { background: Some((0xc65343ff, 0xc65343ff)), tilt: Some(-11.0), ..Style::NONE } },
  Rule { class: "side-online", when: "", style: Style { row: Some(false), padding_top: Some(17.6), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), ..Style::NONE } },
  Rule { class: "side-foot", when: "", style: Style { row: Some(true), gap: Some(8.0), padding_top: Some(11.2), padding_right: Some(16.0), padding_bottom: Some(14.4), padding_left: Some(12.8), align: Some("center"), edge: Some("top"), edge_width: Some(2.0), edge_color: Some((0xcbbd9fff, 0x3d4d61ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "pile", when: "", style: Style { row: Some(false), width: Some(384.0), edge: Some("right"), edge_width: Some(2.0), edge_color: Some((0xcbbd9fff, 0x3d4d61ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "pile-top", when: "", style: Style { row: Some(false), gap: Some(4.8), padding_top: Some(16.0), padding_right: Some(16.0), padding_bottom: Some(9.6), padding_left: Some(16.0), ..Style::NONE } },
  Rule { class: "pile-title", when: "", style: Style { font_size: Some(20.8), weight: Some(700.0), letter_spacing: Some(-0.02), ..Style::NONE } },
  Rule { class: "pile-list", when: "", style: Style { row: Some(false), scroll: Some(true), gap: Some(11.2), padding_top: Some(8.0), padding_right: Some(16.0), padding_bottom: Some(32.0), padding_left: Some(16.0), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "slip", when: "", style: Style { row: Some(false), gap: Some(3.2), padding_top: Some(9.6), padding_right: Some(12.0), padding_bottom: Some(9.6), padding_left: Some(12.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(12.8), radius_bottom_right: Some(8.0), radius_bottom_left: Some(11.2), shadow_x: Some(2.0), shadow_y: Some(3.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "slip", when: "hover", style: Style { tilt: Some(-0.3), lift: Some(-1.0), ..Style::NONE } },
  Rule { class: "slip", when: "active", style: Style { shadow_x: Some(1.0), shadow_y: Some(1.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), shadow_blur: Some(0.0), ..Style::NONE } },
  Rule { class: "slip", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "slip-open", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), dashed: Some(false), edge: Some("left"), edge_width: Some(6.0), edge_color: Some((0xc65343ff, 0xc45744ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "slip-top", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "avatar-slip", when: "", style: Style { width: Some(30.4), height: Some(30.4), radius_top_left: Some(15.2), radius_top_right: Some(15.2), radius_bottom_right: Some(15.2), radius_bottom_left: Some(15.2), ..Style::NONE } },
  Rule { class: "crown-slip", when: "", style: Style { width: Some(18.7), height: Some(16.7), top: Some(-9.6), left: Some(5.6), ..Style::NONE } },
  Rule { class: "slip-name", when: "", style: Style { grow: Some(1.0), weight: Some(700.0), clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "slip-time", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.48), ..Style::NONE } },
  Rule { class: "slip-text", when: "", style: Style { line_height: Some(1.45), clamp: Some(2.0), ..Style::NONE } },
  Rule { class: "slip-marks", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(11.2), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.12), ..Style::NONE } },
  Rule { class: "slip-icon", when: "", style: Style { font_size: Some(15.2), ..Style::NONE } },
  Rule { class: "slip-count", when: "", style: Style { row: Some(true), gap: Some(4.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "page-top", when: "", style: Style { row: Some(true), gap: Some(12.8), align: Some("center"), ..Style::NONE } },
  Rule { class: "phone-top", when: "", style: Style { row: Some(true), gap: Some(4.8), padding_top: Some(5.6), padding_right: Some(8.0), padding_bottom: Some(5.6), padding_left: Some(8.0), min_height: Some(56.0), align: Some("center"), background: Some((0xfffaf0ff, 0x1d2836ff)), edge: Some("bottom"), edge_width: Some(3.0), edge_color: Some((0xa79a7aff, 0xa79a7aff)), edge_dashed: Some(true), ..Style::NONE } },
  Rule { class: "phone-title", when: "", style: Style { font_size: Some(20.0), weight: Some(700.0), letter_spacing: Some(-0.02), ..Style::NONE } },
  Rule { class: "top-button", when: "", style: Style { row: Some(true), width: Some(46.4), height: Some(46.4), align: Some("center"), justify: Some("center"), color: Some((0x24364aff, 0xe8e4d8ff)), radius_top_left: Some(23.2), radius_top_right: Some(23.2), radius_bottom_right: Some(23.2), radius_bottom_left: Some(23.2), ..Style::NONE } },
  Rule { class: "top-button", when: "active", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "top-icon", when: "", style: Style { font_size: Some(24.0), ..Style::NONE } },
  Rule { class: "strip", when: "", style: Style { row: Some(true), gap: Some(7.2), padding_top: Some(9.6), padding_right: Some(10.0), padding_bottom: Some(8.0), padding_left: Some(10.0), swipe: Some(true), ..Style::NONE } },
  Rule { class: "dim", when: "", style: Style { background: Some((0x0c1219a6, 0x0c1219a6)), floats: Some(true), top: Some(0.0), right: Some(0.0), bottom: Some(0.0), left: Some(0.0), ..Style::NONE } },
  Rule { class: "sheet", when: "", style: Style { row: Some(false), padding_top: Some(24.0), padding_right: Some(12.8), padding_bottom: Some(19.2), padding_left: Some(12.8), max_height: Some(544.0), background: Some((0xfffaf0ff, 0x1d2836ff)), radius_top_left: Some(25.6), radius_top_right: Some(19.2), radius_bottom_right: Some(0.0), radius_bottom_left: Some(0.0), floats: Some(true), right: Some(0.0), bottom: Some(0.0), left: Some(0.0), ..Style::NONE } },
  Rule { class: "sheet-title", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(12.0), padding_bottom: Some(8.0), padding_left: Some(12.0), font_size: Some(19.2), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "sheet-list", when: "", style: Style { row: Some(false), scroll: Some(true), ..Style::NONE } },
];
