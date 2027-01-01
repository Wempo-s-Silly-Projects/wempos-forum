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
use wempiler::{js, Rule, Style, Value};

fn ICONS() -> Value {
  return js::object(vec![("home", js::text("")), ("list", js::text("")), ("bell", js::text("")), ("logout", js::text("")), ("dots", js::text("")), ("sun", js::text("")), ("moon", js::text("")), ("magnifier", js::text("")), ("mark", js::text("")), ("lightbulb", js::text("")), ("trophy", js::text("")), ("scroll", js::text("")), ("tag", js::text("")), ("thumbUp", js::text("")), ("thumbDown", js::text("")), ("eye", js::text("")), ("chat", js::text("")), ("open", js::text("")), ("link", js::text("")), ("pin", js::text("")), ("image", js::text("")), ("lock", js::text("")), ("languages", js::text("")), ("poll", js::text("")), ("person", js::text("")), ("back", js::text("")), ("forward", js::text("")), ("cross", js::text("")), ("flag", js::text("")), ("reply", js::text("")), ("quote", js::text("")), ("shield", js::text("")), ("share", js::text("")), ("signIn", js::text("")), ("refresh", js::text("")), ("up", js::text("")), ("down", js::text("")), ("history", js::text("")), ("arrowUp", js::text("")), ("arrowDown", js::text("")), ("compass", js::text("")), ("personRound", js::text("")), ("award", js::text("")), ("check", js::text("")), ("activity", js::text("")), ("clock", js::text("")), ("calendar", js::text("")), ("sort", js::text("")), ("chats", js::text("")), ("people", js::text("")), ("newspaper", js::text("")), ("hourglass", js::text("")), ("warning", js::text("")), ("inbox", js::text("")), ("loader", js::text("")), ("puzzle", js::text("")), ("palette", js::text("")), ("question", js::text("")), ("megaphone", js::text("")), ("hash", js::text("")), ("code", js::text("")), ("page", js::text("")), ("scale", js::text("")), ("globe", js::text("")), ("sparkles", js::text("")), ("keyboard", js::text("")), ("funnel", js::text("")), ("pen", js::text("")), ("key", js::text("")), ("newPerson", js::text("")), ("undo", js::text("")), ("trash", js::text("")), ("bookmark", js::text("")), ("bookmarks", js::text("")), ("quietBell", js::text("")), ("mute", js::text("")), ("readAll", js::text("")), ("ban", js::text("")), ("unpin", js::text("")), ("followed", js::text("")), ("chart", js::text("")), ("bold", js::text("")), ("italic", js::text("")), ("strike", js::text("")), ("textQuote", js::text("")), ("title", js::text("")), ("codeBlock", js::text("")), ("eyeOff", js::text("")), ("paperclip", js::text("")), ("images", js::text("")), ("upload", js::text("")), ("quoting", js::text("")), ("copy", js::text("")), ("smile", js::text("")), ("marker", js::text("")), ("clipboard", js::text("")), ("capitals", js::text("")), ("unlock", js::text("")), ("folder", js::text("")), ("plus", js::text("")), ("rising", js::text("")), ("answer", js::text("")), ("box", js::text("")), ("boxDone", js::text("")), ("tree", js::text("")), ("rss", js::text("")), ("sliders", js::text("")), ("gavel", js::text("")), ("unfollow", js::text("")), ("terminal", js::text("")), ("smartphone", js::text("")), ("database", js::text("")), ("save", js::text("")), ("fingerprint", js::text("")), ("send", js::text("")), ("download", js::text("")), ("play", js::text("")), ("film", js::text("")), ("music", js::text(""))]);
}

fn TAG_ICONS() -> Value {
  return js::list(vec![js::get(ICONS(), js::text("globe")), js::get(ICONS(), js::text("palette")), js::get(ICONS(), js::text("tag")), js::get(ICONS(), js::text("image")), js::get(ICONS(), js::text("sparkles"))]);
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

fn BELL() -> Value {
  return js::text("/notifications");
}

fn SAVED() -> Value {
  return js::text("/bookmarks");
}

fn PLACES() -> Value {
  return js::list(vec![js::object(vec![("icon", js::get(ICONS(), js::text("rising"))), ("word", js::text("app.pageTop")), ("href", js::text("/top")), ("needs", js::text("top")), ("kind", js::text("top"))]), js::object(vec![("icon", js::get(ICONS(), js::text("trophy"))), ("word", js::text("nav.leaderboard")), ("href", js::text("/leaderboard")), ("needs", js::text("leaderboard")), ("kind", js::text("leaders"))]), js::object(vec![("icon", js::get(ICONS(), js::text("people"))), ("word", js::text("app.pageUsers")), ("href", js::text("/users")), ("needs", js::text("members")), ("kind", js::text("members"))]), js::object(vec![("icon", js::get(ICONS(), js::text("scroll"))), ("word", js::text("nav.rules")), ("href", js::text("/rules")), ("needs", js::text("rules")), ("kind", js::text("rules"))]), js::object(vec![("icon", js::get(ICONS(), js::text("tag"))), ("word", js::text("nav.tags")), ("href", js::text("/tags")), ("needs", js::text("tags")), ("kind", js::text("tags"))]), js::object(vec![("icon", js::get(ICONS(), js::text("funnel"))), ("word", js::text("app.pageFilter")), ("href", js::text("/filter")), ("needs", js::text("filter")), ("kind", js::text("filter"))])]);
}

fn BOARD_ICONS() -> Value {
  return js::object(vec![("general", js::get(ICONS(), js::text("chat"))), ("game-dev", js::get(ICONS(), js::text("puzzle"))), ("showcase", js::get(ICONS(), js::text("palette"))), ("help", js::get(ICONS(), js::text("question"))), ("suggestions", js::get(ICONS(), js::text("lightbulb"))), ("updates", js::get(ICONS(), js::text("megaphone"))), ("polls", js::get(ICONS(), js::text("poll")))]);
}

fn boardIcon(id: Value) -> Value {
  return js::fallback(js::get(BOARD_ICONS(), id.clone()), || js::get(ICONS(), js::text("hash")));
}

fn SCRAPS() -> Value {
  return js::list(vec![js::text("scrap-green"), js::text("scrap-orange"), js::text("scrap-blue"), js::text("scrap-yellow"), js::text("scrap-red")]);
}

fn FOOTER_ICONS() -> Value {
  return js::object(vec![("source", js::get(ICONS(), js::text("code"))), ("terms", js::get(ICONS(), js::text("page"))), ("privacy", js::get(ICONS(), js::text("shield"))), ("faq", js::get(ICONS(), js::text("question"))), ("copyright", js::get(ICONS(), js::text("scale"))), ("takeDown", js::get(ICONS(), js::text("flag")))]);
}

fn FOOTER_WORDS() -> Value {
  return js::object(vec![("source", js::text("shell.sourceCode")), ("terms", js::text("shell.terms")), ("privacy", js::text("shell.privacy")), ("faq", js::text("shell.faq")), ("copyright", js::text("shell.copyright")), ("takeDown", js::text("shell.takeItDown"))]);
}

fn icon(letter: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", js::text("icon")), ("text", letter.clone())]), js::list(vec![]));
}

fn places(given1_: Value) -> Value {
  let from2_ = given1_.clone();
  let can = js::get(from2_.clone(), js::text("can"));
  return js::filter(PLACES(), |given3_: Value, unused1_: Value| -> Value {
    let from4_ = given3_.clone();
    let needs = js::get(from4_.clone(), js::text("needs"));
    return js::get(can.clone(), needs.clone());
  });
}

fn LIST_ICONS() -> Value {
  return js::object(vec![("tags", js::get(ICONS(), js::text("tag"))), ("tag", js::get(ICONS(), js::text("tag"))), ("leaders", js::get(ICONS(), js::text("trophy"))), ("top", js::get(ICONS(), js::text("rising"))), ("filter", js::get(ICONS(), js::text("funnel"))), ("members", js::get(ICONS(), js::text("people"))), ("rules", js::get(ICONS(), js::text("scroll"))), ("about", js::get(ICONS(), js::text("question"))), ("legal", js::get(ICONS(), js::text("scale"))), ("published", js::get(ICONS(), js::text("newspaper")))]);
}

fn countIcon(letter: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", js::text("icon in-button")), ("text", letter.clone())]), js::list(vec![]));
}

fn heading(letter: Value, text: Value, look: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("heading-row"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon heading-icon")), ("text", letter.clone())]), js::list(vec![])), js::el(js::text("h2"), js::object(vec![("class", look.clone()), ("text", text.clone())]), js::list(vec![]))]));
}

fn inRow(title: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("grow"))]), js::list(vec![title.clone()]));
}

fn note(letter: Value, text: Value, look: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::glue(js::list(vec![js::text("note "), look.clone()])))]), js::list(vec![icon(letter.clone()), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", text.clone())]), js::list(vec![]))]));
}

fn nothing(letter: Value, text: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", letter.clone())]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", text.clone())]), js::list(vec![]))]));
}

fn piece(post: Value, part: Value) -> Value {
  if js::get(part.clone(), js::text("href")).truthy() {
    return js::el(js::text("span"), js::object(vec![("class", (if js::same(js::get(part.clone(), js::text("type")), js::text("link")).truthy() { js::text("text-link") } else { js::text("text-mention") })), ("text", js::get(part.clone(), js::text("text"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(part.clone(), js::text("href"))]))])]))]))]), js::list(vec![]));
  }
  if js::both(js::same(js::get(part.clone(), js::text("type")), js::text("spoiler")), || js::not(js::get(part.clone(), js::text("open")))).truthy() {
    return js::el(js::text("span"), js::object(vec![("class", js::text("spoiler")), ("text", js::get(part.clone(), js::text("text"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("showSpoiler")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), js::get(part.clone(), js::text("spoiler"))]))])]))]))]), js::list(vec![]));
  }
  if js::same(js::get(part.clone(), js::text("type")), js::text("note")).truthy() {
    return js::el(js::text("span"), js::object(vec![("class", js::text("text-note")), ("text", js::glue(js::list(vec![js::text(" "), js::get(part.clone(), js::text("text")), js::text(" ")]))), ("title", js::get(part.clone(), js::text("title"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pressIn")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), js::get(part.clone(), js::text("name"))]))])]))]))]), js::list(vec![]));
  }
  if js::same(js::get(part.clone(), js::text("type")), js::text("check")).truthy() {
    let mark = (if js::get(part.clone(), js::text("done")).truthy() { js::get(ICONS(), js::text("boxDone")) } else { js::get(ICONS(), js::text("box")) });
    if js::either(js::not(js::get(post.clone(), js::text("ticks"))), || js::get(part.clone(), js::text("fixed"))).truthy() {
      return js::el(js::text("span"), js::object(vec![("class", js::text("tick-fixed")), ("text", mark.clone()), ("title", js::get(part.clone(), js::text("title")))]), js::list(vec![]));
    }
    return js::el(js::text("span"), js::object(vec![("class", js::text("tick")), ("text", mark.clone()), ("title", js::get(part.clone(), js::text("title"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("tickBox")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), js::get(part.clone(), js::text("box")), js::not(js::get(part.clone(), js::text("done")))]))])]))]))]), js::list(vec![]));
  }
  return js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("text-"), js::get(part.clone(), js::text("type"))]))), ("text", js::get(part.clone(), js::text("text"))), ("title", js::get(part.clone(), js::text("title")))]), js::list(vec![]));
}

fn drawnMath(given5_: Value) -> Value {
  let from6_ = given5_.clone();
  let text = js::get(from6_.clone(), js::text("text"));
  let picture = js::get(from6_.clone(), js::text("picture"));
  let width = js::get(from6_.clone(), js::text("width"));
  let height = js::get(from6_.clone(), js::text("height"));
  return js::el(js::text("img"), js::object(vec![("style", js::object(vec![("width", width.clone()), ("height", height.clone())])), ("src", picture.clone()), ("alt", text.clone()), ("data-fit", js::text("whole"))]), js::list(vec![]));
}

fn word(post: Value, parts: Value, look: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("math-word"))]), js::list(vec![js::map(parts.clone(), |part: Value, unused1_: Value| -> Value {
    return (if js::get(part.clone(), js::text("picture")).truthy() { drawnMath(part.clone()) } else { js::el(js::text("p"), js::object(vec![("class", js::glue(js::list(vec![js::text("words "), look.clone()])))]), js::list(vec![piece(post.clone(), part.clone())])) });
  })]));
}

fn mathRow(post: Value, given7_: Value, look: Value) -> Value {
  let from8_ = given7_.clone();
  let own = js::get(from8_.clone(), js::text("own"));
  let words = js::get(from8_.clone(), js::text("words"));
  return js::el(js::text("div"), js::object(vec![("class", (if own.clone().truthy() { js::text("math-own") } else { js::text("math-row") }))]), js::list(vec![js::map(words.clone(), |parts: Value, unused1_: Value| -> Value {
    return word(post.clone(), parts.clone(), look.clone());
  })]));
}

fn line(post: Value, parts: Value, look: Value, rows: Value) -> Value {
  if rows.clone().truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("math-lines"))]), js::list(vec![js::map(rows.clone(), |row: Value, unused1_: Value| -> Value {
      return mathRow(post.clone(), row.clone(), look.clone());
    })]));
  }
  return js::el(js::text("p"), js::object(vec![("class", js::glue(js::list(vec![js::text("words "), look.clone()])))]), js::list(vec![js::map(parts.clone(), |part: Value, unused1_: Value| -> Value {
    return piece(post.clone(), part.clone());
  })]));
}

fn behind(preview: Value, words: Value) -> Value {
  let from9_ = preview.clone();
  let href = js::get(from9_.clone(), js::text("href"));
  let status = js::get(from9_.clone(), js::text("status"));
  let found = js::get(from9_.clone(), js::text("found"));
  if js::same(status.clone(), js::text("failed")).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("safety.previewUnavailable")))]), js::list(vec![]));
  }
  if js::different(status.clone(), js::text("ready")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("disabled", js::same(status.clone(), js::text("asked"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("showPreview")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon((if js::same(status.clone(), js::text("asked")).truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("eye")) })), js::get(words.clone(), (if js::same(status.clone(), js::text("asked")).truthy() { js::text("common.loading") } else { js::text("safety.previewShow") }))]))]));
  }
  return js::el(js::text("button"), js::object(vec![("class", js::text("behind")), ("aria-label", js::get(words.clone(), js::text("safety.previewLabel"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("box-title"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("link"))), js::get(found.clone(), js::text("site"))])), js::both(js::get(found.clone(), js::text("title")), || js::el(js::text("span"), js::object(vec![("class", js::text("found-title")), ("text", js::get(found.clone(), js::text("title")))]), js::list(vec![]))), js::both(js::get(found.clone(), js::text("about")), || js::el(js::text("p"), js::object(vec![("class", js::text("small")), ("text", js::get(found.clone(), js::text("about")))]), js::list(vec![])))]));
}

fn player(given10_: Value, words: Value) -> Value {
  let from11_ = given10_.clone();
  let plays = js::get(from11_.clone(), js::text("plays"));
  let href = js::get(from11_.clone(), js::text("href"));
  let text = js::get(from11_.clone(), js::text("text"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("player"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("box-title"))]), js::list(vec![countIcon((if js::same(plays.clone(), js::text("audio")).truthy() { js::get(ICONS(), js::text("music")) } else { (if js::same(plays.clone(), js::text("model")).truthy() { js::get(ICONS(), js::text("puzzle")) } else { js::get(ICONS(), js::text("film")) }) })), js::el(js::text("p"), js::object(vec![("class", js::text("words grow")), ("text", text.clone())]), js::list(vec![]))])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon((if js::same(plays.clone(), js::text("youtube")).truthy() { js::get(ICONS(), js::text("open")) } else { js::get(ICONS(), js::text("play")) })), js::get(words.clone(), (if js::same(plays.clone(), js::text("youtube")).truthy() { js::text("embed.youtubeOpen") } else { (if js::same(plays.clone(), js::text("model")).truthy() { js::text("embed.modelLoad") } else { js::text("embed.player.play") }) }))]))]))]));
}

fn coloured(given12_: Value) -> Value {
  let from13_ = given12_.clone();
  let look = js::get(from13_.clone(), js::text("look"));
  let text = js::get(from13_.clone(), js::text("text"));
  return js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("code-"), js::either(look.clone(), || js::text("plain"))]))), ("text", text.clone())]), js::list(vec![]));
}

fn codeLine(given14_: Value) -> Value {
  let from15_ = given14_.clone();
  let number = js::get(from15_.clone(), js::text("number"));
  let parts = js::get(from15_.clone(), js::text("parts"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("code-line"))]), js::list(vec![js::both(number.clone(), || js::el(js::text("span"), js::object(vec![("class", (if js::either(js::same(number.clone(), js::text("$")), || js::same(number.clone(), js::text(" "))).truthy() { js::text("line-prompt") } else { js::text("line-number") })), ("text", number.clone())]), js::list(vec![]))), js::el(js::text("p"), js::object(vec![("class", js::text("words code grow"))]), js::list(vec![(if js::get(parts.clone(), js::text("length")).truthy() { js::map(parts.clone(), |part: Value, unused1_: Value| -> Value {
    return coloured(part.clone());
  }) } else { js::text(" ") })]))]));
}

fn treeRow(post: Value, given16_: Value) -> Value {
  let from17_ = given16_.clone();
  let key = js::get(from17_.clone(), js::text("key"));
  let look = js::get(from17_.clone(), js::text("look"));
  let text = js::get(from17_.clone(), js::text("text"));
  let space = js::get(from17_.clone(), js::text("space"));
  let name = js::get(from17_.clone(), js::text("name"));
  let open = js::get(from17_.clone(), js::text("open"));
  let said = js::list(vec![js::both(key.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("code-keyword")), ("text", js::glue(js::list(vec![key.clone(), js::text(": ")])))]), js::list(vec![]))), js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("code-"), look.clone()]))), ("text", text.clone())]), js::list(vec![]))]);
  return js::el(js::text("div"), js::object(vec![("class", js::text("code-line"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("style", js::object(vec![("width", space.clone())]))]), js::list(vec![])), (if name.clone().truthy() { js::el(js::text("button"), js::object(vec![("class", js::text("tree-row")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pressIn")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), name.clone()]))])]))]))]), js::list(vec![countIcon((if open.clone().truthy() { js::get(ICONS(), js::text("up")) } else { js::get(ICONS(), js::text("down")) })), js::el(js::text("p"), js::object(vec![("class", js::text("code"))]), js::list(vec![said.clone()]))])) } else { js::el(js::text("p"), js::object(vec![("class", js::text("words code tree-leaf grow"))]), js::list(vec![said.clone()])) })]));
}

fn codeBlock(post: Value, given18_: Value, words: Value) -> Value {
  let from19_ = given18_.clone();
  let info = js::get(from19_.clone(), js::text("info"));
  let text = js::get(from19_.clone(), js::text("text"));
  let lines = js::get(from19_.clone(), js::text("lines"));
  let tree = js::get(from19_.clone(), js::text("tree"));
  let copied = js::get(from19_.clone(), js::text("copied"));
  let showsTree = js::both(tree.clone(), || js::get(tree.clone(), js::text("open")));
  return js::el(js::text("div"), js::object(vec![("class", js::text("code-block"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("code-top"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("code-name grow")), ("text", info.clone())]), js::list(vec![])), js::both(tree.clone(), || js::el(js::text("button"), js::object(vec![("class", js::glue(js::list(vec![js::text("button quiet small-button "), (if showsTree.clone().truthy() { js::text("chosen") } else { js::text("") })]))), ("aria-pressed", (if showsTree.clone().truthy() { js::text("true") } else { js::text("false") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pressIn")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), js::get(tree.clone(), js::text("name"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("tree"))), js::get(words.clone(), js::text("render.jsonTree"))]))), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyCode")), ("with", js::list(vec![text.clone()]))])]))]))]), js::list(vec![countIcon((if copied.clone().truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("copy")) })), js::get(words.clone(), (if copied.clone().truthy() { js::text("render.codeCopied") } else { js::text("render.copyCode") }))]))])), (if showsTree.clone().truthy() { js::map(js::get(tree.clone(), js::text("rows")), |row: Value, unused1_: Value| -> Value {
    return treeRow(post.clone(), row.clone());
  }) } else { (if lines.clone().truthy() { js::map(lines.clone(), |one: Value, unused1_: Value| -> Value {
    return codeLine(one.clone());
  }) } else { js::el(js::text("p"), js::object(vec![("class", js::text("words code"))]), js::list(vec![text.clone()])) }) })]));
}

fn details(post: Value, given20_: Value, words: Value) -> Value {
  let from21_ = given20_.clone();
  let name = js::get(from21_.clone(), js::text("name"));
  let text = js::get(from21_.clone(), js::text("text"));
  let open = js::get(from21_.clone(), js::text("open"));
  let blocks = js::get(from21_.clone(), js::text("blocks"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("details"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("details-head")), ("aria-expanded", (if open.clone().truthy() { js::text("true") } else { js::text("false") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pressIn")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), name.clone()]))])]))]))]), js::list(vec![countIcon((if open.clone().truthy() { js::get(ICONS(), js::text("up")) } else { js::get(ICONS(), js::text("down")) })), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", text.clone())]), js::list(vec![]))])), js::both(open.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("details-inside"))]), js::list(vec![js::map(blocks.clone(), |one: Value, unused1_: Value| -> Value {
    return block(post.clone(), one.clone(), words.clone());
  })])))]));
}

fn block(post: Value, one: Value, words: Value) -> Value {
  let from22_ = one.clone();
  let kind = js::get(from22_.clone(), js::text("kind"));
  let level = js::get(from22_.clone(), js::text("level"));
  let lines = js::get(from22_.clone(), js::text("lines"));
  let rows = js::either(js::get(one.clone(), js::text("rows")), || js::list(vec![]));
  if js::same(kind.clone(), js::text("code")).truthy() {
    return codeBlock(post.clone(), one.clone(), words.clone());
  }
  if js::same(kind.clone(), js::text("details")).truthy() {
    return details(post.clone(), one.clone(), words.clone());
  }
  if js::same(kind.clone(), js::text("player")).truthy() {
    return player(one.clone(), words.clone());
  }
  if js::same(kind.clone(), js::text("heading")).truthy() {
    let look = js::glue(js::list(vec![js::text("heading-"), (if js::more(level.clone(), js::number(2.0)).truthy() { js::number(3.0) } else { level.clone() })]));
    if js::get(rows.clone(), js::text("length")).truthy() {
      return line(post.clone(), js::get(lines.clone(), js::number(0.0)), look.clone(), js::get(rows.clone(), js::number(0.0)));
    }
    return js::el(js::text("h3"), js::object(vec![("class", js::glue(js::list(vec![js::text("words "), look.clone()])))]), js::list(vec![js::map(js::get(lines.clone(), js::number(0.0)), |part: Value, unused1_: Value| -> Value {
      return piece(post.clone(), part.clone());
    })]));
  }
  if js::same(kind.clone(), js::text("list")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("list"))]), js::list(vec![js::map(lines.clone(), |parts: Value, index: Value| -> Value {
      return js::el(js::text("div"), js::object(vec![("class", js::text("list-item"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("text", js::text("•"))]), js::list(vec![])), line(post.clone(), parts.clone(), js::text("grow"), js::get(rows.clone(), index.clone()))]));
    })]));
  }
  if js::same(kind.clone(), js::text("notes")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("notes")), ("aria-label", js::get(one.clone(), js::text("label")))]), js::list(vec![js::map(lines.clone(), |parts: Value, index: Value| -> Value {
      return js::el(js::text("div"), js::object(vec![("class", js::text("list-item"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("small")), ("text", js::glue(js::list(vec![js::add(index.clone(), js::number(1.0)), js::text(".")])))]), js::list(vec![])), line(post.clone(), parts.clone(), js::text("small grow"), js::nothing())]));
    })]));
  }
  if js::same(kind.clone(), js::text("quote")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("quote"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("quote-strip"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("quote-text"))]), js::list(vec![js::map(lines.clone(), |parts: Value, index: Value| -> Value {
      return line(post.clone(), parts.clone(), js::text(""), js::get(rows.clone(), index.clone()));
    })]))]));
  }
  return line(post.clone(), js::get(lines.clone(), js::number(0.0)), js::text("body"), js::get(rows.clone(), js::number(0.0)));
}

fn translation(post: Value, given23_: Value, words: Value) -> Value {
  let from24_ = given23_.clone();
  let said = js::get(from24_.clone(), js::text("said"));
  let on = js::get(from24_.clone(), js::text("on"));
  let original = js::get(from24_.clone(), js::text("original"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("translation"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("languages"))), js::el(js::text("p"), js::object(vec![("class", js::text("small")), ("text", said.clone())]), js::list(vec![])), js::both(on.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("aria-pressed", original.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchOriginal")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon((if original.clone().truthy() { js::get(ICONS(), js::text("languages")) } else { js::get(ICONS(), js::text("eye")) })), js::get(words.clone(), (if original.clone().truthy() { js::text("render.showTranslation") } else { js::text("render.showOriginal") }))]))), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("turnTranslation")), ("with", js::list(vec![js::not(on.clone())]))])]))]))]), js::list(vec![countIcon((if on.clone().truthy() { js::get(ICONS(), js::text("cross")) } else { js::get(ICONS(), js::text("languages")) })), js::get(words.clone(), (if on.clone().truthy() { js::text("autoTranslate.turnOff") } else { js::text("autoTranslate.turnOn") }))]))]));
}

fn written(post: Value, words: Value) -> Value {
  let blocks = js::map(js::get(post.clone(), js::text("blocks")), |one: Value, unused1_: Value| -> Value {
    return js::list(vec![block(post.clone(), one.clone(), words.clone()), js::both(js::get(one.clone(), js::text("preview")), || behind(js::get(one.clone(), js::text("preview")), words.clone()))]);
  });
  let line = js::both(js::get(post.clone(), js::text("translation")), || translation(post.clone(), js::get(post.clone(), js::text("translation")), words.clone()));
  if js::not(js::get(post.clone(), js::text("long"))).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("written"))]), js::list(vec![blocks.clone(), line.clone()]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("written"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if js::get(post.clone(), js::text("unfolded")).truthy() { js::text("written") } else { js::text("written folded") }))]), js::list(vec![blocks.clone()])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleFold")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon((if js::get(post.clone(), js::text("unfolded")).truthy() { js::get(ICONS(), js::text("up")) } else { js::get(ICONS(), js::text("down")) })), js::get(words.clone(), (if js::get(post.clone(), js::text("unfolded")).truthy() { js::text("longPost.showLess") } else { js::text("longPost.showMore") }))])), line.clone()]));
}

fn avatar(given25_: Value, look: Value) -> Value {
  let from26_ = given25_.clone();
  let picture = js::get(from26_.clone(), js::text("picture"));
  let drawing = js::get(from26_.clone(), js::text("drawing"));
  let about = js::get(from26_.clone(), js::text("about"));
  if picture.clone().truthy() {
    return js::el(js::text("img"), js::object(vec![("class", js::glue(js::list(vec![js::text("avatar "), look.clone()]))), ("src", picture.clone()), ("alt", about.clone())]), js::list(vec![]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::glue(js::list(vec![js::text("avatar avatar-drawn "), (if js::same(look.clone(), js::text("avatar-big")).truthy() { js::text("avatar-big avatar-drawn-big") } else { look.clone() })]))), ("aria-label", about.clone())]), js::list(vec![js::map(js::get(drawing.clone(), js::text("rows")), |row: Value, unused1_: Value| -> Value {
    return js::el(js::text("div"), js::object(vec![("class", js::text("avatar-row"))]), js::list(vec![js::map(row.clone(), |filled: Value, unused1_: Value| -> Value {
      return js::el(js::text("div"), js::object(vec![("class", (if js::same(look.clone(), js::text("avatar-big")).truthy() { js::text("avatar-square avatar-square-big") } else { js::text("avatar-square") })), ("style", (if filled.clone().truthy() { js::object(vec![("background", js::get(drawing.clone(), js::text("color")))]) } else { js::nothing() }))]), js::list(vec![]));
    })]));
  })]));
}

fn chipsOf(all: Value) -> Value {
  return js::map(all.clone(), |given27_: Value, unused1_: Value| -> Value {
    let from28_ = given27_.clone();
    let kind = js::get(from28_.clone(), js::text("kind"));
    let text = js::get(from28_.clone(), js::text("text"));
    let title = js::get(from28_.clone(), js::text("title"));
    return js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("chip chip-"), kind.clone()]))), ("title", title.clone()), ("text", (if js::either(js::same(kind.clone(), js::text("flair")), || js::same(kind.clone(), js::text("badge"))).truthy() { text.clone() } else { js::upper(text.clone()) }))]), js::list(vec![]));
  });
}

fn byline(post: Value, words: Value) -> Value {
  let from29_ = post.clone();
  let author = js::get(from29_.clone(), js::text("author"));
  let rank = js::get(from29_.clone(), js::text("rank"));
  let place = js::both(rank.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("rank")), ("text", js::glue(js::list(vec![js::text("#"), rank.clone()])))]), js::list(vec![])));
  if js::not(author.clone()).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("author"))]), js::list(vec![place.clone(), js::el(js::text("span"), js::object(vec![("class", js::text("name")), ("text", js::get(words.clone(), js::text("render.removedAccount")))]), js::list(vec![]))]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("author"))]), js::list(vec![place.clone(), js::el(js::text("div"), js::object(vec![]), js::list(vec![avatar(author.clone(), js::text("")), js::both(js::get(author.clone(), js::text("crowned")), || js::el(js::text("img"), js::object(vec![("class", js::text("crown")), ("src", CROWN()), ("alt", js::text(""))]), js::list(vec![])))])), js::el(js::text("button"), js::object(vec![("class", js::text("name name-link")), ("text", js::get(author.clone(), js::text("name"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openMember")), ("with", js::list(vec![js::get(author.clone(), js::text("name"))]))])]))]))]), js::list(vec![])), chipsOf(js::get(author.clone(), js::text("chips")))]));
}

fn marks(post: Value, words: Value, fresh: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("marks"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("title", js::get(post.clone(), js::text("full"))), ("text", js::get(post.clone(), js::text("ago")))]), js::list(vec![])), js::both(js::get(post.clone(), js::text("edited")), || js::el(js::text("button"), js::object(vec![("class", js::text("time time-link")), ("text", js::glue(js::list(vec![js::get(words.clone(), js::text("render.edited")), js::text(" "), js::get(words.clone(), js::text("render.history"))]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleHistory")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("pinned")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon pinned")), ("text", js::get(ICONS(), js::text("pin"))), ("aria-label", js::get(words.clone(), js::text("render.pinned"))), ("title", js::get(words.clone(), js::text("render.pinned")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("featured")), || (if js::get(js::get(post.clone(), js::text("featured")), js::text("href")).truthy() { js::el(js::text("button"), js::object(vec![("class", js::text("chip featured")), ("text", js::get(js::get(post.clone(), js::text("featured")), js::text("host"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(js::get(post.clone(), js::text("featured")), js::text("href"))]))])]))]))]), js::list(vec![])) } else { js::el(js::text("span"), js::object(vec![("class", js::text("chip featured")), ("title", js::get(words.clone(), js::text("render.newMemberTitle"))), ("text", js::get(js::get(post.clone(), js::text("featured")), js::text("host")))]), js::list(vec![])) })), js::both(js::get(post.clone(), js::text("locked")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon muted")), ("text", js::get(ICONS(), js::text("lock"))), ("aria-label", js::get(words.clone(), js::text("threadLock.note"))), ("title", js::get(words.clone(), js::text("threadLock.note")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("decided")), || js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("chip decided-"), js::get(post.clone(), js::text("decided"))]))), ("text", js::get(words.clone(), (if js::same(js::get(post.clone(), js::text("decided")), js::text("resolved")).truthy() { js::text("render.resolved") } else { js::text("render.declined") })))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("solved")), || js::el(js::text("span"), js::object(vec![("class", js::text("chip decided-resolved")), ("text", js::get(words.clone(), js::text("solved.badge")))]), js::list(vec![]))), js::both(js::both(js::get(post.clone(), js::text("more")), || js::get(js::get(post.clone(), js::text("more")), js::text("answer"))), || js::el(js::text("span"), js::object(vec![("class", js::text("chip answer-chip")), ("text", js::get(words.clone(), js::text("solved.answer")))]), js::list(vec![]))), js::both(js::both(js::get(post.clone(), js::text("more")), || js::get(js::get(post.clone(), js::text("more")), js::text("wiki"))), || js::el(js::text("span"), js::object(vec![("class", js::text("chip")), ("text", js::get(words.clone(), js::text("wiki.badge")))]), js::list(vec![]))), js::both(fresh.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("new-chip")), ("text", js::get(words.clone(), js::text("catchUp.newChip")))]), js::list(vec![])))]));
}

fn pictures(post: Value, words: Value) -> Value {
  let all = js::get(post.clone(), js::text("pictures"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("pictures"))]), js::list(vec![js::map(all.clone(), |given30_: Value, index: Value| -> Value {
    let from31_ = given30_.clone();
    let src = js::get(from31_.clone(), js::text("src"));
    let awaiting = js::get(from31_.clone(), js::text("awaiting"));
    return js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("picture-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openPicture")), ("with", js::list(vec![src.clone()]))])]))])), ("aria-label", (if js::more(js::get(all.clone(), js::text("length")), js::number(1.0)).truthy() { js::join(js::split(js::join(js::split(js::get(words.clone(), js::text("render.viewFullImageOf")), js::text("{index}")), js::add(index.clone(), js::number(1.0))), js::text("{total}")), js::get(all.clone(), js::text("length"))) } else { js::get(words.clone(), js::text("render.viewFullImage")) }))]), js::list(vec![js::el(js::text("img"), js::object(vec![("class", js::text("picture")), ("src", src.clone()), ("alt", js::text("")), ("data-gif", js::get(words.clone(), js::text("chat.gifAlt")))]), js::list(vec![]))])), js::both(awaiting.clone(), || note(js::get(ICONS(), js::text("image")), js::get(words.clone(), js::text("render.imageAwaitingReview")), js::text("")))]);
  })]));
}

fn reply(post: Value, given32_: Value) -> Value {
  let from33_ = given32_.clone();
  let name = js::get(from33_.clone(), js::text("name"));
  let picture = js::get(from33_.clone(), js::text("picture"));
  let text = js::get(from33_.clone(), js::text("text"));
  let ago = js::get(from33_.clone(), js::text("ago"));
  let full = js::get(from33_.clone(), js::text("full"));
  return js::el(js::text("button"), js::object(vec![("class", js::text("reply")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])]))]))]), js::list(vec![js::both(picture.clone(), || js::el(js::text("img"), js::object(vec![("class", js::text("avatar avatar-small")), ("src", picture.clone()), ("alt", js::text(""))]), js::list(vec![]))), js::el(js::text("span"), js::object(vec![("class", js::text("reply-name")), ("text", name.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("reply-text")), ("text", text.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("reply-time")), ("title", full.clone()), ("text", ago.clone())]), js::list(vec![]))]));
}

fn replies(post: Value, words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("replies"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("box-title"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("chats"))), js::get(words.clone(), js::text("render.repliesCaption"))])), js::map(js::get(post.clone(), js::text("latestReplies")), |one: Value, unused1_: Value| -> Value {
    return reply(post.clone(), one.clone());
  })]));
}

fn pollRow(post: Value, given34_: Value, given36_: Value) -> Value {
  let from35_ = given34_.clone();
  let id = js::get(from35_.clone(), js::text("id"));
  let label = js::get(from35_.clone(), js::text("label"));
  let count = js::get(from35_.clone(), js::text("count"));
  let share = js::get(from35_.clone(), js::text("share"));
  let mine = js::get(from35_.clone(), js::text("mine"));
  let vote = js::get(from35_.clone(), js::text("vote"));
  let from37_ = given36_.clone();
  let words = js::get(from37_.clone(), js::text("words"));
  let me = js::get(from37_.clone(), js::text("me"));
  let inside = js::list(vec![js::both(me.clone(), || js::el(js::text("div"), js::object(vec![("class", (if mine.clone().truthy() { js::text("poll-mark poll-mine") } else { js::text("poll-mark") }))]), js::list(vec![js::both(mine.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", js::get(ICONS(), js::text("check")))]), js::list(vec![])))]))), js::el(js::text("span"), js::object(vec![("class", js::text("poll-label")), ("text", label.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("poll-bar"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("poll-fill")), ("style", js::object(vec![("width", share.clone())]))]), js::list(vec![]))])), js::both(mine.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("chip")), ("text", js::get(words.clone(), js::text("polls.yourVote")))]), js::list(vec![]))), js::el(js::text("span"), js::object(vec![("class", js::text("muted")), ("text", count.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("poll-share")), ("text", share.clone())]), js::list(vec![]))]);
  if js::either(js::not(me.clone()), || js::not(js::get(js::get(post.clone(), js::text("poll")), js::text("open")))).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("poll-row"))]), js::list(vec![inside.clone()]));
  }
  return js::el(js::text("button"), js::object(vec![("class", js::text("poll-row poll-choice")), ("aria-label", vote.clone()), ("aria-pressed", mine.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("vote")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), id.clone()]))])]))]))]), js::list(vec![inside.clone()]));
}

fn poll(post: Value, state: Value) -> Value {
  let from38_ = state.clone();
  let words = js::get(from38_.clone(), js::text("words"));
  let can = js::get(from38_.clone(), js::text("can"));
  let from39_ = js::get(post.clone(), js::text("poll"));
  let question = js::get(from39_.clone(), js::text("question"));
  let options = js::get(from39_.clone(), js::text("options"));
  let total = js::get(from39_.clone(), js::text("total"));
  let when = js::get(from39_.clone(), js::text("note"));
  let voted = js::get(from39_.clone(), js::text("voted"));
  let open = js::get(from39_.clone(), js::text("open"));
  let runs = js::get(from39_.clone(), js::text("runs"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("poll"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("poll-question"))]), js::list(vec![icon(js::get(ICONS(), js::text("poll"))), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", question.clone())]), js::list(vec![]))])), js::map(options.clone(), |option: Value, unused1_: Value| -> Value {
    return pollRow(post.clone(), option.clone(), state.clone());
  }), js::el(js::text("div"), js::object(vec![("class", js::text("poll-foot"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("people"))), total.clone()])), js::both(when.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("clock"))), when.clone()])))])), js::both(voted.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("polls.changeHint")))]), js::list(vec![]))), js::both(js::both(voted.clone(), || js::get(can.clone(), js::text("unvote"))), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("vote")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), js::nothing()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("undo"))), js::get(words.clone(), js::text("polls.unvote"))]))]))), js::both(runs.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("runPoll")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), open.clone()]))])]))]))]), js::list(vec![countIcon((if open.clone().truthy() { js::get(ICONS(), js::text("lock")) } else { js::get(ICONS(), js::text("unlock")) })), js::get(words.clone(), (if open.clone().truthy() { js::text("polls.close") } else { js::text("polls.reopen") }))])), js::both(open.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openPollTime")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("clock"))), js::get(words.clone(), js::text("polls.deadlineLabel"))])))])))]));
}

fn history(post: Value, words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("history"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("box-title"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("history"))), js::get(words.clone(), js::text("render.earlierVersions"))])), js::both(js::same(js::get(js::get(post.clone(), js::text("history")), js::text("length")), js::number(0.0)), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("render.noEarlierVersions")))]), js::list(vec![]))), js::map(js::get(post.clone(), js::text("history")), |given40_: Value, unused1_: Value| -> Value {
    let from41_ = given40_.clone();
    let ago = js::get(from41_.clone(), js::text("ago"));
    let full = js::get(from41_.clone(), js::text("full"));
    let text = js::get(from41_.clone(), js::text("text"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("history-version"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("title", full.clone()), ("text", ago.clone())]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("words"))]), js::list(vec![text.clone()]))]));
  })]));
}

fn openButton(post: Value, words: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("title", js::get(words.clone(), js::text("render.openPost"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("open"))), js::get(words.clone(), js::text("feed.openThread"))]));
}

fn reaction(post: Value, value: Value, label: Value, count: Value, heat: Value, face: Value) -> Value {
  let name = (if js::same(count.clone(), js::nothing()).truthy() { label.clone() } else { js::glue(js::list(vec![label.clone(), js::text(" ("), count.clone(), js::text(")")])) });
  let chosen = js::same(js::get(post.clone(), js::text("opinion")), value.clone());
  return js::el(js::text("button"), js::object(vec![("class", (if chosen.clone().truthy() { js::text("button quiet count-button chosen") } else { js::text("button quiet count-button") })), ("aria-pressed", chosen.clone()), ("aria-label", name.clone()), ("title", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("react")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), value.clone()]))])]))]))]), js::list(vec![(if face.clone().truthy() { js::el(js::text("span"), js::object(vec![("class", js::text("emoji-face")), ("text", face.clone())]), js::list(vec![])) } else { countIcon((if js::same(value.clone(), js::text("like")).truthy() { js::get(ICONS(), js::text("thumbUp")) } else { js::get(ICONS(), js::text("thumbDown")) })) }), js::both(js::different(count.clone(), js::nothing()), || js::el(js::text("span"), js::object(vec![("class", (if heat.clone().truthy() { js::glue(js::list(vec![js::text("heat-"), heat.clone()])) } else { js::text("") })), ("text", count.clone())]), js::list(vec![])))]));
}

fn voteButton(post: Value, up: Value, chosen: Value, given42_: Value) -> Value {
  let from43_ = given42_.clone();
  let words = js::get(from43_.clone(), js::text("words"));
  return js::el(js::text("button"), js::object(vec![("class", (if chosen.clone().truthy() { js::text("button quiet icon-button chosen") } else { js::text("button quiet icon-button") })), ("disabled", js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("busy"))), ("aria-pressed", chosen.clone()), ("aria-label", js::get(words.clone(), (if up.clone().truthy() { js::text("postVotes.up") } else { js::text("postVotes.down") }))), ("title", js::get(words.clone(), (if up.clone().truthy() { js::text("postVotes.up") } else { js::text("postVotes.down") }))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("voteOn")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), up.clone()]))])]))]))]), js::list(vec![icon((if up.clone().truthy() { js::get(ICONS(), js::text("arrowUp")) } else { js::get(ICONS(), js::text("arrowDown")) }))]));
}

fn votes(post: Value, state: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("votes"))]), js::list(vec![js::both(js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("can")), || voteButton(post.clone(), js::yes(), js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("up")), state.clone())), js::both(js::different(js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("score")), js::nothing()), || js::el(js::text("span"), js::object(vec![("class", js::text("vote-score")), ("aria-label", js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("label"))), ("title", js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("label"))), ("text", js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("score")))]), js::list(vec![]))), js::both(js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("can")), || voteButton(post.clone(), js::no(), js::get(js::get(js::get(post.clone(), js::text("more")), js::text("votes")), js::text("down")), state.clone()))]));
}

fn emoji(post: Value, given44_: Value, me: Value) -> Value {
  let from45_ = given44_.clone();
  let face = js::get(from45_.clone(), js::text("emoji"));
  let count = js::get(from45_.clone(), js::text("count"));
  let mine = js::get(from45_.clone(), js::text("mine"));
  let frozen = js::get(from45_.clone(), js::text("frozen"));
  let label = js::get(from45_.clone(), js::text("label"));
  return (if js::either(frozen.clone(), || js::not(me.clone())).truthy() { js::el(js::text("span"), js::object(vec![("class", (if frozen.clone().truthy() { js::text("emoji-reaction emoji-old") } else { js::text("emoji-reaction") })), ("aria-label", label.clone()), ("title", label.clone()), ("text", (if js::same(count.clone(), js::nothing()).truthy() { face.clone() } else { js::glue(js::list(vec![face.clone(), js::text(" "), count.clone()])) }))]), js::list(vec![])) } else { js::el(js::text("button"), js::object(vec![("class", (if mine.clone().truthy() { js::text("emoji-reaction emoji-choice emoji-mine") } else { js::text("emoji-reaction emoji-choice") })), ("aria-pressed", mine.clone()), ("aria-label", label.clone()), ("title", label.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reactWith")), ("with", js::list(vec![js::get(post.clone(), js::text("id")), face.clone()]))])]))])), ("text", (if js::same(count.clone(), js::nothing()).truthy() { face.clone() } else { js::glue(js::list(vec![face.clone(), js::text(" "), count.clone()])) }))]), js::list(vec![])) });
}

fn policy(post: Value, given46_: Value, words: Value) -> Value {
  let from47_ = given46_.clone();
  let version = js::get(from47_.clone(), js::text("version"));
  let count = js::get(from47_.clone(), js::text("count"));
  let accepted = js::get(from47_.clone(), js::text("accepted"));
  let accepts = js::get(from47_.clone(), js::text("accepts"));
  let manages = js::get(from47_.clone(), js::text("manages"));
  let names = js::get(from47_.clone(), js::text("names"));
  let busy = js::get(from47_.clone(), js::text("busy"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("poll"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("poll-question"))]), js::list(vec![icon(js::get(ICONS(), js::text("scroll"))), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", js::get(words.clone(), js::text("policy.title")))]), js::list(vec![]))])), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::glue(js::list(vec![version.clone(), js::text(" · "), count.clone()])))]), js::list(vec![])), (if accepted.clone().truthy() { js::el(js::text("p"), js::object(vec![("class", js::text("agreed")), ("text", js::get(words.clone(), js::text("policy.accepted")))]), js::list(vec![])) } else { (if accepts.clone().truthy() { js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", busy.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("changePolicy")), ("with", js::list(vec![js::text("accept"), js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("check"))), js::get(words.clone(), js::text("policy.accept"))]))])) } else { js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("policy.signIn")))]), js::list(vec![])) }) }), js::both(manages.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("disabled", busy.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("changePolicy")), ("with", js::list(vec![js::text("bump"), js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("megaphone"))), js::get(words.clone(), js::text("policy.bump"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("disabled", busy.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("changePolicy")), ("with", js::list(vec![js::text("stop"), js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("policy.stop"))]))]))), js::both(names.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("small")), ("text", js::glue(js::list(vec![js::get(words.clone(), js::text("policy.members")), js::text(": "), (if js::get(names.clone(), js::text("length")).truthy() { js::join(names.clone(), js::text(", ")) } else { js::get(words.clone(), js::text("policy.noMembers")) })])))]), js::list(vec![])))]));
}

fn besides(post: Value, given48_: Value) -> Value {
  let from49_ = given48_.clone();
  let words = js::get(from49_.clone(), js::text("words"));
  let me = js::get(from49_.clone(), js::text("me"));
  return js::list(vec![js::both(js::more(js::get(js::get(js::get(post.clone(), js::text("more")), js::text("reactions")), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("emoji-reactions")), ("aria-label", js::get(words.clone(), js::text("emojiReactions.label")))]), js::list(vec![js::map(js::get(js::get(post.clone(), js::text("more")), js::text("reactions")), |one: Value, unused1_: Value| -> Value {
    return emoji(post.clone(), one.clone(), me.clone());
  })]))), js::both(js::get(js::get(post.clone(), js::text("more")), js::text("reminder")), || js::el(js::text("div"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("clock"))), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", js::get(js::get(post.clone(), js::text("more")), js::text("reminder")))]), js::list(vec![]))]))), js::both(js::get(js::get(post.clone(), js::text("more")), js::text("slug")), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(js::get(post.clone(), js::text("more")), js::text("slug"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("page"))), js::get(words.clone(), js::text("publishedPage.link"))]))]))), js::both(js::get(js::get(post.clone(), js::text("more")), js::text("policy")), || policy(post.clone(), js::get(js::get(post.clone(), js::text("more")), js::text("policy")), words.clone()))]);
}

fn buttons(post: Value, given50_: Value, state: Value) -> Value {
  let from51_ = given50_.clone();
  let toggle = js::get(from51_.clone(), js::text("toggle"));
  let opened = js::get(from51_.clone(), js::text("opened"));
  let answers = js::get(from51_.clone(), js::text("answers"));
  let from52_ = state.clone();
  let words = js::get(from52_.clone(), js::text("words"));
  let room = js::get(from52_.clone(), js::text("room"));
  let copied = js::get(from52_.clone(), js::text("copied"));
  let thread = js::get(from52_.clone(), js::text("thread"));
  let starts = js::both(js::both(thread.clone(), || js::get(thread.clone(), js::text("post"))), || js::same(js::get(js::get(thread.clone(), js::text("post")), js::text("id")), js::get(post.clone(), js::text("id"))));
  let opens = js::both(js::not(starts.clone()), || js::either(js::different(room.clone(), js::text("phone")), || thread.clone()));
  return js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::both(js::both(js::get(post.clone(), js::text("more")), || js::get(js::get(post.clone(), js::text("more")), js::text("votes"))), || votes(post.clone(), state.clone())), reaction(post.clone(), js::text("like"), js::get(words.clone(), js::text("render.like")), js::get(post.clone(), js::text("likes")), js::get(post.clone(), js::text("likeHeat")), (if js::get(post.clone(), js::text("more")).truthy() { js::get(js::get(post.clone(), js::text("more")), js::text("face")) } else { js::nothing() })), reaction(post.clone(), js::text("dislike"), js::get(words.clone(), js::text("render.dislike")), js::get(post.clone(), js::text("dislikes")), js::nothing(), js::nothing()), js::both(js::different(js::get(post.clone(), js::text("views")), js::nothing()), || js::el(js::text("div"), js::object(vec![("class", js::text("button quiet count-button")), ("aria-label", js::glue(js::list(vec![js::get(words.clone(), js::text("render.views")), js::text(" ("), js::get(post.clone(), js::text("views")), js::text(")")]))), ("title", js::get(words.clone(), js::text("render.views")))]), js::list(vec![countIcon(js::get(ICONS(), js::text("eye"))), js::el(js::text("span"), js::object(vec![("class", (if js::get(post.clone(), js::text("viewHeat")).truthy() { js::glue(js::list(vec![js::text("heat-"), js::get(post.clone(), js::text("viewHeat"))])) } else { js::text("") })), ("text", js::get(post.clone(), js::text("views")))]), js::list(vec![]))]))), js::both(js::more(js::get(post.clone(), js::text("replies")), js::number(0.0)), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet count-button")), ("aria-label", js::glue(js::list(vec![js::get(words.clone(), js::text("render.replies")), js::text(" ("), js::get(post.clone(), js::text("replies")), js::text(")")]))), ("title", js::get(words.clone(), js::text("render.replies"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("chat"))), js::get(post.clone(), js::text("replies"))]))), js::both(js::both(starts.clone(), || js::get(thread.clone(), js::text("share"))), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("share")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("share"))), js::get(words.clone(), js::text("share.button"))]))), js::both(opens.clone(), || openButton(post.clone(), words.clone())), js::both(answers.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("answer")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("reply"))), js::get(words.clone(), js::text("common.reply"))]))), js::both(toggle.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleReplies")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon((if opened.clone().truthy() { js::get(ICONS(), js::text("up")) } else { js::get(ICONS(), js::text("down")) })), toggle.clone()]))), js::both(js::both(js::get(post.clone(), js::text("more")), || js::different(js::get(js::get(post.clone(), js::text("more")), js::text("see")), js::nothing())), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![js::get(js::get(post.clone(), js::text("more")), js::text("see"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("answer"))), js::get(words.clone(), js::text("solved.jump"))]))), js::both(js::both(js::get(post.clone(), js::text("more")), || js::get(js::get(post.clone(), js::text("more")), js::text("marks"))), || js::el(js::text("button"), js::object(vec![("class", (if js::get(js::get(post.clone(), js::text("more")), js::text("answer")).truthy() { js::text("button secondary") } else { js::text("button quiet") })), ("disabled", js::get(js::get(post.clone(), js::text("more")), js::text("marking"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("markAnswer")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon((if js::get(js::get(post.clone(), js::text("more")), js::text("answer")).truthy() { js::get(ICONS(), js::text("undo")) } else { js::get(ICONS(), js::text("answer")) })), js::get(words.clone(), (if js::get(js::get(post.clone(), js::text("more")), js::text("answer")).truthy() { js::text("solved.unmark") } else { js::text("solved.mark") }))]))), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("threadActions.more"))), ("title", js::get(words.clone(), js::text("threadActions.more"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("dots")))])), js::both(js::same(copied.clone(), js::get(post.clone(), js::text("id"))), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("check"))), js::get(words.clone(), js::text("render.linkCopied"))])))]));
}

fn card(post: Value, about: Value, state: Value) -> Value {
  let from53_ = about.clone();
  let index = js::get(from53_.clone(), js::text("index"));
  let fresh = js::get(from53_.clone(), js::text("fresh"));
  let from54_ = state.clone();
  let words = js::get(from54_.clone(), js::text("words"));
  let wide = js::get(from54_.clone(), js::text("wide"));
  let thread = js::get(from54_.clone(), js::text("thread"));
  let here = js::both(thread.clone(), || js::same(js::get(thread.clone(), js::text("at")), js::get(post.clone(), js::text("id"))));
  let look = js::glue(js::list(vec![js::text("card "), (if wide.clone().truthy() { js::text("") } else { js::text("card-narrow") }), js::text(" "), (if js::get(post.clone(), js::text("hidden")).truthy() { js::text("card-hidden") } else { js::text("") }), js::text(" "), (if fresh.clone().truthy() { js::text("strip-new") } else { js::get(STRIPS(), js::remainder(index.clone(), js::number(3.0))) }), js::text(" "), (if here.clone().truthy() { js::text("card-here") } else { (if js::both(js::get(post.clone(), js::text("more")), || js::get(js::get(post.clone(), js::text("more")), js::text("answer"))).truthy() { js::text("card-answer") } else { js::text("") }) })]));
  let inside = js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("top-line") } else { js::text("top-line top-line-narrow") }))]), js::list(vec![byline(post.clone(), words.clone()), marks(post.clone(), words.clone(), fresh.clone())])), js::both(js::get(post.clone(), js::text("notice")), || note(js::get(ICONS(), js::text("hourglass")), js::get(post.clone(), js::text("notice")), js::text("note-red"))), written(post.clone(), words.clone()), js::both(js::get(post.clone(), js::text("inReplyTo")), || js::el(js::text("button"), js::object(vec![("class", js::text("in-reply-to")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(js::get(post.clone(), js::text("inReplyTo")), js::text("href"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("reply"))), js::el(js::text("span"), js::object(vec![("class", js::text("two-lines grow")), ("text", js::get(js::get(post.clone(), js::text("inReplyTo")), js::text("text")))]), js::list(vec![]))]))), js::both(js::more(js::get(js::get(post.clone(), js::text("pictures")), js::text("length")), js::number(0.0)), || pictures(post.clone(), words.clone())), js::both(js::more(js::get(js::get(post.clone(), js::text("latestReplies")), js::text("length")), js::number(0.0)), || replies(post.clone(), words.clone())), js::both(js::get(post.clone(), js::text("poll")), || poll(post.clone(), state.clone())), buttons(post.clone(), about.clone(), state.clone()), js::both(js::get(post.clone(), js::text("more")), || besides(post.clone(), state.clone())), js::both(js::get(post.clone(), js::text("history")), || history(post.clone(), words.clone()))]);
  if js::either(wide.clone(), || thread.clone()).truthy() {
    return js::el(js::text("article"), js::object(vec![("id", js::glue(js::list(vec![js::text("post-"), js::get(post.clone(), js::text("id"))]))), ("class", look.clone()), ("on", js::object(vec![("contextmenu", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![inside.clone()]));
  }
  return js::el(js::text("article"), js::object(vec![("id", js::glue(js::list(vec![js::text("post-"), js::get(post.clone(), js::text("id"))]))), ("class", js::glue(js::list(vec![look.clone(), js::text(" card-tap")]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])])), ("contextmenu", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![inside.clone()]));
}

fn slipCount(letter: Value, label: Value, count: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", js::text("slip-count")), ("aria-label", js::glue(js::list(vec![label.clone(), js::text(" ("), count.clone(), js::text(")")])))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", letter.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("text", count.clone())]), js::list(vec![]))]));
}

fn slip(post: Value, index: Value, given55_: Value) -> Value {
  let from56_ = given55_.clone();
  let words = js::get(from56_.clone(), js::text("words"));
  let thread = js::get(from56_.clone(), js::text("thread"));
  let copied = js::get(from56_.clone(), js::text("copied"));
  let from57_ = post.clone();
  let author = js::get(from57_.clone(), js::text("author"));
  let open = js::both(thread.clone(), || js::same(js::get(thread.clone(), js::text("id")), js::get(post.clone(), js::text("id"))));
  return js::el(js::text("article"), js::object(vec![("id", js::glue(js::list(vec![js::text("slip-"), js::get(post.clone(), js::text("id"))]))), ("class", js::glue(js::list(vec![js::text("slip "), (if js::get(post.clone(), js::text("hidden")).truthy() { js::text("card-hidden") } else { js::text("") }), js::text(" "), (if open.clone().truthy() { js::text("slip-open") } else { js::get(STRIPS(), js::remainder(index.clone(), js::number(3.0))) })]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pick")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])])), ("contextmenu", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("slip-top"))]), js::list(vec![js::both(author.clone(), || js::el(js::text("div"), js::object(vec![]), js::list(vec![avatar(author.clone(), js::text("avatar-slip")), js::both(js::get(author.clone(), js::text("crowned")), || js::el(js::text("img"), js::object(vec![("class", js::text("crown crown-slip")), ("src", CROWN()), ("alt", js::text(""))]), js::list(vec![])))]))), js::el(js::text("span"), js::object(vec![("class", js::text("slip-name")), ("text", (if author.clone().truthy() { js::get(author.clone(), js::text("name")) } else { js::get(words.clone(), js::text("render.removedAccount")) }))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("slip-time")), ("title", js::get(post.clone(), js::text("full"))), ("text", js::get(post.clone(), js::text("ago")))]), js::list(vec![]))])), js::el(js::text("p"), js::object(vec![("class", js::text("slip-text")), ("text", js::get(post.clone(), js::text("gist")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("slip-marks"))]), js::list(vec![js::both(js::get(post.clone(), js::text("rank")), || js::el(js::text("span"), js::object(vec![("class", js::text("rank")), ("text", js::glue(js::list(vec![js::text("#"), js::get(post.clone(), js::text("rank"))])))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("pinned")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon pinned")), ("text", js::get(ICONS(), js::text("pin"))), ("aria-label", js::get(words.clone(), js::text("render.pinned")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("locked")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", js::get(ICONS(), js::text("lock"))), ("aria-label", js::get(words.clone(), js::text("threadLock.note")))]), js::list(vec![]))), js::both(js::more(js::get(js::get(post.clone(), js::text("pictures")), js::text("length")), js::number(0.0)), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", js::get(ICONS(), js::text("image")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("poll")), || js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", js::get(ICONS(), js::text("poll")))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("decided")), || js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("chip decided-"), js::get(post.clone(), js::text("decided"))]))), ("text", js::get(words.clone(), (if js::same(js::get(post.clone(), js::text("decided")), js::text("resolved")).truthy() { js::text("render.resolved") } else { js::text("render.declined") })))]), js::list(vec![]))), js::both(js::get(post.clone(), js::text("solved")), || js::el(js::text("span"), js::object(vec![("class", js::text("chip decided-resolved")), ("text", js::get(words.clone(), js::text("solved.badge")))]), js::list(vec![]))), js::both(js::different(js::get(post.clone(), js::text("likes")), js::nothing()), || slipCount(js::get(ICONS(), js::text("thumbUp")), js::get(words.clone(), js::text("render.like")), js::get(post.clone(), js::text("likes")))), js::both(js::different(js::get(post.clone(), js::text("replies")), js::nothing()), || slipCount(js::get(ICONS(), js::text("chat")), js::get(words.clone(), js::text("render.replies")), js::get(post.clone(), js::text("replies")))), js::both(js::same(copied.clone(), js::get(post.clone(), js::text("id"))), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("check"))), js::get(words.clone(), js::text("render.linkCopied"))])))]))]));
}

fn inList(post: Value, index: Value, state: Value) -> Value {
  return (if js::same(js::get(state.clone(), js::text("room")), js::text("three")).truthy() { slip(post.clone(), index.clone(), state.clone()) } else { card(post.clone(), js::object(vec![("index", index.clone()), ("toggle", js::nothing()), ("opened", js::no()), ("answers", js::no()), ("fresh", js::no())]), state.clone()) });
}

fn tape() -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("tape"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("tape-end"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("tape-end"))]), js::list(vec![]))]));
}

fn introduction(given58_: Value) -> Value {
  let from59_ = given58_.clone();
  let words = js::get(from59_.clone(), js::text("words"));
  let wide = js::get(from59_.clone(), js::text("wide"));
  let lively = js::get(from59_.clone(), js::text("lively"));
  let me = js::get(from59_.clone(), js::text("me"));
  return js::el(js::text("section"), js::object(vec![("class", (if wide.clone().truthy() { js::text("intro") } else { js::text("intro intro-narrow") }))]), js::list(vec![tape(), js::el(js::text("h1"), js::object(vec![("class", (if wide.clone().truthy() { js::text("intro-title") } else { js::text("intro-title intro-title-narrow") })), ("data-enter", js::both(lively.clone(), || js::text("type"))), ("text", js::get(words.clone(), js::text("feed.introTitle")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("intro-text")), ("text", js::get(words.clone(), js::text("intro.welcome")))]), js::list(vec![])), js::both(wide.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("tags"))]), js::list(vec![js::map(js::list(vec![js::text("intro.interestOnline"), js::text("intro.interestThemes"), js::text("intro.interestFlairs"), js::text("intro.interestBanners"), js::text("intro.interestMore")]), |word: Value, index: Value| -> Value {
    return js::el(js::text("span"), js::object(vec![("class", js::glue(js::list(vec![js::text("tag "), js::fallback(js::get(TAG_LOOKS(), index.clone()), || js::text(""))])))]), js::list(vec![countIcon(js::get(TAG_ICONS(), index.clone())), js::get(words.clone(), word.clone())]));
  })]))), js::both(js::both(js::not(wide.clone()), || js::not(me.clone())), || js::el(js::text("button"), js::object(vec![("class", js::text("button primary panel-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("signIn"))), js::get(words.clone(), js::text("common.signIn"))]))), js::el(js::text("span"), js::object(vec![("class", (if wide.clone().truthy() { js::text("doodle doodle-wide") } else { js::text("doodle doodle-narrow") })), ("text", js::text(":3"))]), js::list(vec![]))]));
}

fn greeting(given60_: Value) -> Value {
  let from61_ = given60_.clone();
  let words = js::get(from61_.clone(), js::text("words"));
  let card = js::get(from61_.clone(), js::text("greeting"));
  let touch = js::get(from61_.clone(), js::text("touch"));
  return js::both(card.clone(), || js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide")), ("aria-label", js::get(card.clone(), js::text("title")))]), js::list(vec![heading(js::get(ICONS(), js::text("sparkles")), js::get(card.clone(), js::text("title")), js::text("panel-title")), js::map(js::get(card.clone(), js::text("texts")), |text: Value, unused1_: Value| -> Value {
    return js::el(js::text("p"), js::object(vec![("text", text.clone())]), js::list(vec![]));
  }), js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::map(js::get(card.clone(), js::text("links")), |given62_: Value, unused1_: Value| -> Value {
    let from63_ = given62_.clone();
    let name = js::get(from63_.clone(), js::text("icon"));
    let href = js::get(from63_.clone(), js::text("href"));
    let outside = js::get(from63_.clone(), js::text("outside"));
    let text = js::get(from63_.clone(), js::text("text"));
    return (if outside.clone().truthy() { js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openOutside")), ("with", js::list(vec![outside.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), name.clone())), js::el(js::text("span"), js::object(vec![("class", js::text("grow start")), ("text", text.clone())]), js::list(vec![])), icon(js::get(ICONS(), js::text("open")))])) } else { js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), name.clone())), js::el(js::text("span"), js::object(vec![("class", js::text("grow start")), ("text", text.clone())]), js::list(vec![]))])) });
  })])), js::map(js::get(card.clone(), js::text("tips")), |given64_: Value, unused1_: Value| -> Value {
    let from65_ = given64_.clone();
    let text = js::get(from65_.clone(), js::text("text"));
    let keyboard = js::get(from65_.clone(), js::text("keyboard"));
    return js::both(js::not(js::both(keyboard.clone(), || touch.clone())), || js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![icon((if keyboard.clone().truthy() { js::get(ICONS(), js::text("keyboard")) } else { js::get(ICONS(), js::text("lightbulb")) })), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", text.clone())]), js::list(vec![]))])));
  }), js::both(js::get(card.clone(), js::text("after")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(card.clone(), js::text("after")))]), js::list(vec![]))), js::both(js::get(card.clone(), js::text("hint")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(card.clone(), js::text("hint")))]), js::list(vec![]))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::both(js::get(card.clone(), js::text("tour")), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("startTour")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("compass"))), js::get(words.clone(), js::text("newcomer.tourStart"))]))), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("hideCard")), ("with", js::list(vec![js::get(card.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(card.clone(), js::text("hide"))]))]))])));
}

fn hello(given66_: Value) -> Value {
  let from67_ = given66_.clone();
  let words = js::get(from67_.clone(), js::text("words"));
  let text = js::get(from67_.clone(), js::text("hello"));
  return js::both(text.clone(), || js::el(js::text("section"), js::object(vec![("class", js::text("note hello")), ("aria-label", js::get(words.clone(), js::text("welcome.label")))]), js::list(vec![icon(js::get(ICONS(), js::text("sparkles"))), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", text.clone())]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("hideHello")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("banner.dismiss"))]))])));
}

fn door(given68_: Value) -> Value {
  let from69_ = given68_.clone();
  let words = js::get(from69_.clone(), js::text("words"));
  let me = js::get(from69_.clone(), js::text("me"));
  return js::both(js::not(me.clone()), || js::el(js::text("section"), js::object(vec![("class", js::text("panel"))]), js::list(vec![heading(js::get(ICONS(), js::text("chat")), js::get(words.clone(), js::text("auth.doorTitle")), js::text("panel-title")), js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("auth.signInBody")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button primary panel-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("signIn"))), js::get(words.clone(), js::text("common.signIn"))]))])));
}

fn view(letter: Value, label: Value, picked: Value, id: Value, wide: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::glue(js::list(vec![js::text("view "), (if picked.clone().truthy() { js::text("picked") } else { js::text("") }), js::text(" "), (if wide.clone().truthy() { js::text("") } else { js::text("view-narrow") })]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openView")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![countIcon(letter.clone()), label.clone()]));
}

fn views(given70_: Value) -> Value {
  let from71_ = given70_.clone();
  let words = js::get(from71_.clone(), js::text("words"));
  let chips = js::get(from71_.clone(), js::text("chips"));
  let wide = js::get(from71_.clone(), js::text("wide"));
  let can = js::get(from71_.clone(), js::text("can"));
  return js::both(js::get(can.clone(), js::text("sort")), || js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("feed.viewLabel")))]), js::list(vec![js::map(chips.clone(), |chip: Value, unused1_: Value| -> Value {
    return view(js::get(ICONS(), js::get(chip.clone(), js::text("icon"))), js::get(chip.clone(), js::text("label")), js::get(chip.clone(), js::text("picked")), js::get(chip.clone(), js::text("id")), wide.clone());
  })])));
}

fn savedCopies(given72_: Value) -> Value {
  let from73_ = given72_.clone();
  let words = js::get(from73_.clone(), js::text("words"));
  let copies = js::get(from73_.clone(), js::text("copies"));
  return js::both(copies.clone(), || js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("newspaper")), js::get(words.clone(), js::text("offline.savedListTitle")), js::text("panel-title")), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", (if js::get(copies.clone(), js::text("length")).truthy() { js::get(words.clone(), js::text("offline.savedListIntro")) } else { js::get(words.clone(), js::text("offline.savedListEmpty")) }))]), js::list(vec![])), js::map(copies.clone(), |given74_: Value, unused1_: Value| -> Value {
    let from75_ = given74_.clone();
    let href = js::get(from75_.clone(), js::text("href"));
    let text = js::get(from75_.clone(), js::text("text"));
    let ago = js::get(from75_.clone(), js::text("ago"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("found")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("chat"))), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("found-title")), ("text", text.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", ago.clone())]), js::list(vec![]))]))]));
  })])));
}

fn posts_(state: Value) -> Value {
  let from76_ = state.clone();
  let words = js::get(from76_.clone(), js::text("words"));
  let status = js::get(from76_.clone(), js::text("status"));
  let message = js::get(from76_.clone(), js::text("message"));
  let posts = js::get(from76_.clone(), js::text("posts"));
  let board = js::get(from76_.clone(), js::text("board"));
  let hasMore = js::get(from76_.clone(), js::text("hasMore"));
  let loadingMore = js::get(from76_.clone(), js::text("loadingMore"));
  let ended = js::get(from76_.clone(), js::text("ended"));
  if js::same(status.clone(), js::text("loading")).truthy() {
    return nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")));
  }
  if js::same(status.clone(), js::text("failed")).truthy() {
    return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(ICONS(), js::text("warning")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", message.clone())]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("list")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))]))])), savedCopies(state.clone())]);
  }
  if js::both(js::not(js::get(posts.clone(), js::text("length"))), || js::not(js::both(hasMore.clone(), || js::get(state.clone(), js::text("savedList"))))).truthy() {
    return nothing(js::get(ICONS(), js::text("inbox")), js::get(state.clone(), js::text("empty")));
  }
  let older = js::get(words.clone(), (if js::get(state.clone(), js::text("saved")).truthy() { js::text("feed.loadOlderSaved") } else { (if js::same(board.clone(), js::text("suggestions")).truthy() { js::text("feed.loadOlderSuggestions") } else { js::text("feed.loadOlderPosts") }) }));
  return js::list(vec![js::both(js::not(js::get(posts.clone(), js::text("length"))), || nothing(js::get(ICONS(), js::text("magnifier")), js::get(state.clone(), js::text("empty")))), js::map(posts.clone(), |post: Value, index: Value| -> Value {
    return inList(post.clone(), index.clone(), state.clone());
  }), js::both(hasMore.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("disabled", loadingMore.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("history"))), (if loadingMore.clone().truthy() { js::get(words.clone(), js::text("common.loading")) } else { older.clone() })]))), js::both(ended.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("end"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("text", js::get(words.clone(), js::text("feed.endOfFeed")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toTop")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("arrowUp"))), js::get(words.clone(), js::text("feed.backToTop"))]))])))]);
}

fn glance(given77_: Value) -> Value {
  let from78_ = given77_.clone();
  let words = js::get(from78_.clone(), js::text("words"));
  let thread = js::get(from78_.clone(), js::text("thread"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("glance")), ("aria-label", js::get(words.clone(), js::text("glance.label")))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("people"))), js::get(thread.clone(), js::text("people"))])), js::both(js::get(thread.clone(), js::text("top")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![js::get(js::get(thread.clone(), js::text("top")), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("award"))), js::get(js::get(thread.clone(), js::text("top")), js::text("label"))])))]));
}

fn ways(given79_: Value) -> Value {
  let from80_ = given79_.clone();
  let words = js::get(from80_.clone(), js::text("words"));
  let thread = js::get(from80_.clone(), js::text("thread"));
  let from81_ = thread.clone();
  let enough = js::get(from81_.clone(), js::text("enough"));
  let byAuthor = js::get(from81_.clone(), js::text("byAuthor"));
  let listed = js::get(from81_.clone(), js::text("listed"));
  let jumping = js::get(from81_.clone(), js::text("jumping"));
  let entries = js::get(from81_.clone(), js::text("entries"));
  return js::list(vec![js::both(js::either(js::either(enough.clone(), || byAuthor.clone()), || listed.clone()), || js::el(js::text("nav"), js::object(vec![("class", js::text("jumps")), ("aria-label", js::get(words.clone(), js::text("outline.label")))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", (if jumping.clone().truthy() { js::text("button quiet small-button button-open") } else { js::text("button quiet small-button") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleJumps")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("compass"))), js::get(words.clone(), js::text("outline.toggle"))])), js::both(jumping.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::both(enough.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToLatest")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("arrowDown"))), js::get(words.clone(), js::text("post.latestReply"))]))), js::both(byAuthor.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToAuthor")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("personRound"))), js::get(words.clone(), js::text("post.nextAuthorReply"))]))), js::both(enough.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![js::get(js::get(thread.clone(), js::text("post")), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("arrowUp"))), js::get(words.clone(), js::text("post.firstPost"))])))]))), js::both(js::more(js::get(entries.clone(), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("entries"))]), js::list(vec![js::map(entries.clone(), |given82_: Value, unused1_: Value| -> Value {
    let from83_ = given82_.clone();
    let id = js::get(from83_.clone(), js::text("id"));
    let name = js::get(from83_.clone(), js::text("name"));
    let ago = js::get(from83_.clone(), js::text("ago"));
    return js::el(js::text("button"), js::object(vec![("class", (if js::same(js::get(thread.clone(), js::text("at")), id.clone()).truthy() { js::text("entry entry-here") } else { js::text("entry") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpTo")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("chat"))), js::el(js::text("span"), js::object(vec![("class", js::text("reply-name")), ("text", name.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("text", ago.clone())]), js::list(vec![]))]));
  })])))])))]);
}

fn filterBox(given84_: Value) -> Value {
  let from85_ = given84_.clone();
  let words = js::get(from85_.clone(), js::text("words"));
  let thread = js::get(from85_.clone(), js::text("thread"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("filter")), ("aria-label", js::get(words.clone(), js::text("replyFilter.label")))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", js::text("filter")), ("type", js::text("search")), ("aria-label", js::get(words.clone(), js::text("replyFilter.label"))), ("placeholder", js::get(words.clone(), js::text("replyFilter.placeholder"))), ("value", js::get(js::get(thread.clone(), js::text("filter")), js::text("text"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("filter")]))])]))]))]), js::list(vec![])), js::both(js::get(js::get(thread.clone(), js::text("filter")), js::text("matches")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("clearFilter")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("replyFilter.clear"))])))])), js::both(js::get(js::get(thread.clone(), js::text("filter")), js::text("matches")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(js::get(thread.clone(), js::text("filter")), js::text("matches")))]), js::list(vec![])))]));
}

fn answer(one: Value, index: Value, state: Value) -> Value {
  return js::list(vec![js::both(js::get(one.clone(), js::text("firstNew")), || js::el(js::text("div"), js::object(vec![("id", js::text("new")), ("class", js::text("news"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("news-line"))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("text", js::get(js::get(state.clone(), js::text("words")), js::text("catchUp.divider")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("news-line"))]), js::list(vec![]))]))), card(js::get(one.clone(), js::text("card")), js::object(vec![("index", index.clone()), ("toggle", js::get(one.clone(), js::text("toggle"))), ("opened", js::different(js::get(one.clone(), js::text("under")), js::nothing())), ("answers", js::get(one.clone(), js::text("answers"))), ("fresh", js::get(one.clone(), js::text("new")))]), state.clone()), js::both(js::get(one.clone(), js::text("under")), || js::el(js::text("div"), js::object(vec![("class", js::text("under"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("under-line"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("under-replies"))]), js::list(vec![js::both(js::get(one.clone(), js::text("waiting")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(js::get(state.clone(), js::text("words")), js::text("common.loading")))]), js::list(vec![]))), js::both(js::both(js::not(js::get(one.clone(), js::text("waiting"))), || js::same(js::get(js::get(one.clone(), js::text("under")), js::text("length")), js::number(0.0))), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(js::get(state.clone(), js::text("words")), js::text("render.noReplies")))]), js::list(vec![]))), js::map(js::get(one.clone(), js::text("under")), |reply: Value, place: Value| -> Value {
    return card(reply.clone(), js::object(vec![("index", place.clone()), ("toggle", js::nothing()), ("opened", js::no()), ("answers", js::no()), ("fresh", js::no())]), state.clone());
  })]))])))]);
}

fn conversation(state: Value) -> Value {
  let from86_ = state.clone();
  let words = js::get(from86_.clone(), js::text("words"));
  let thread = js::get(from86_.clone(), js::text("thread"));
  let wide = js::get(from86_.clone(), js::text("wide"));
  let from87_ = thread.clone();
  let slow = js::get(from87_.clone(), js::text("slow"));
  let locked = js::get(from87_.clone(), js::text("locked"));
  let any = js::get(from87_.clone(), js::text("any"));
  let filter = js::get(from87_.clone(), js::text("filter"));
  let all = js::get(from87_.clone(), js::text("replies"));
  let news = js::get(from87_.clone(), js::text("news"));
  let hasOlder = js::get(from87_.clone(), js::text("hasOlder"));
  let loadingOlder = js::get(from87_.clone(), js::text("loadingOlder"));
  if js::not(any.clone()).truthy() {
    return js::list(vec![js::both(locked.clone(), || note(js::get(ICONS(), js::text("lock")), js::get(words.clone(), js::text("threadLock.note")), js::text(""))), heading(js::get(ICONS(), js::text("chats")), js::get(words.clone(), js::text("post.repliesTitle")), js::text("heading")), nothing(js::get(ICONS(), js::text("chats")), js::get(words.clone(), js::text("post.noReplies")))]);
  }
  return js::list(vec![glance(state.clone()), js::both(slow.clone(), || note(js::get(ICONS(), js::text("hourglass")), slow.clone(), js::text(""))), js::both(locked.clone(), || note(js::get(ICONS(), js::text("lock")), js::get(words.clone(), js::text("threadLock.note")), js::text(""))), heading(js::get(ICONS(), js::text("chats")), js::get(words.clone(), js::text("post.repliesTitle")), js::text("heading")), js::both(js::both(wide.clone(), || js::not(js::get(state.clone(), js::text("touch")))), || note(js::get(ICONS(), js::text("lightbulb")), js::get(words.clone(), js::text("post.keysHint")), js::text(""))), ways(state.clone()), js::both(filter.clone(), || filterBox(state.clone())), js::both(news.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("jumpToNew")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("arrowDown"))), news.clone()]))]))), js::both(js::different(js::get(thread.clone(), js::text("byVotes")), js::nothing()), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("aria-pressed", js::get(thread.clone(), js::text("byVotes"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("sortByVotes")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("sort"))), js::get(words.clone(), (if js::get(thread.clone(), js::text("byVotes")).truthy() { js::text("postVotes.sortOldest") } else { js::text("postVotes.sortByVotes") }))]))]))), js::map(all.clone(), |one: Value, index: Value| -> Value {
    return answer(one.clone(), index.clone(), state.clone());
  }), js::both(hasOlder.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("disabled", loadingOlder.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadOlder")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("history"))), js::get(words.clone(), (if loadingOlder.clone().truthy() { js::text("common.loading") } else { js::text("post.loadOlderReplies") }))])))]);
}

fn FORMATS() -> Value {
  return js::list(vec![js::object(vec![("kind", js::text("bold")), ("icon", js::get(ICONS(), js::text("bold"))), ("word", js::text("format.bold")), ("typed", js::text("**…**"))]), js::object(vec![("kind", js::text("italic")), ("icon", js::get(ICONS(), js::text("italic"))), ("word", js::text("format.italic")), ("typed", js::text("*…*"))]), js::object(vec![("kind", js::text("strike")), ("icon", js::get(ICONS(), js::text("strike"))), ("word", js::text("format.strike")), ("typed", js::text("~~…~~"))]), js::object(vec![("kind", js::text("code")), ("icon", js::get(ICONS(), js::text("code"))), ("word", js::text("format.code")), ("typed", js::text("`…`"))]), js::object(vec![("kind", js::text("spoiler")), ("icon", js::get(ICONS(), js::text("eyeOff"))), ("word", js::text("format.spoiler")), ("typed", js::text("||…||"))]), js::object(vec![("kind", js::text("link")), ("icon", js::get(ICONS(), js::text("link"))), ("word", js::text("format.link")), ("typed", js::text("[…](https://…)"))]), js::object(vec![("kind", js::text("quote")), ("icon", js::get(ICONS(), js::text("textQuote"))), ("word", js::text("format.quote")), ("typed", js::text("> …"))]), js::object(vec![("kind", js::text("list")), ("icon", js::get(ICONS(), js::text("list"))), ("word", js::text("format.list")), ("typed", js::text("- …"))]), js::object(vec![("kind", js::text("heading")), ("icon", js::get(ICONS(), js::text("title"))), ("word", js::text("format.heading")), ("typed", js::text("# …"))]), js::object(vec![("kind", js::text("codeBlock")), ("icon", js::get(ICONS(), js::text("codeBlock"))), ("word", js::text("format.codeBlock")), ("typed", js::text("```"))])]);
}

fn formatHelp(words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("format-help"))]), js::list(vec![js::map(FORMATS(), |one: Value, unused1_: Value| -> Value {
    return js::el(js::text("div"), js::object(vec![("class", js::text("format-line"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("format-typed")), ("text", js::get(one.clone(), js::text("typed")))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("small grow")), ("text", js::get(words.clone(), js::get(one.clone(), js::text("word"))))]), js::list(vec![]))]));
  }), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("format.note")))]), js::list(vec![]))]));
}

fn toolbar(given88_: Value, given90_: Value) -> Value {
  let from89_ = given88_.clone();
  let name = js::get(from89_.clone(), js::text("name"));
  let emoji = js::get(from89_.clone(), js::text("emoji"));
  let saved = js::get(from89_.clone(), js::text("saved"));
  let from91_ = given90_.clone();
  let words = js::get(from91_.clone(), js::text("words"));
  let touch = js::get(from91_.clone(), js::text("touch"));
  let helping = js::get(from91_.clone(), js::text("formatHelp"));
  return js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if touch.clone().truthy() { js::text("tools-touch") } else { js::text("tools") })), ("data-place", (if touch.clone().truthy() { js::glue(js::list(vec![js::text("tools-"), name.clone()])) } else { js::nothing() })), ("role", js::text("toolbar")), ("aria-label", js::get(words.clone(), js::text("composer.toolbarLabel")))]), js::list(vec![js::map(FORMATS(), |one: Value, unused1_: Value| -> Value {
    return js::el(js::text("button"), js::object(vec![("class", (if touch.clone().truthy() { js::text("button quiet tool tool-touch") } else { js::text("button quiet tool") })), ("aria-label", js::get(words.clone(), js::get(one.clone(), js::text("word")))), ("title", js::get(words.clone(), js::get(one.clone(), js::text("word")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("format")), ("with", js::list(vec![name.clone(), js::get(one.clone(), js::text("kind"))]))])]))]))]), js::list(vec![icon(js::get(one.clone(), js::text("icon")))]));
  }), js::both(emoji.clone(), || js::el(js::text("button"), js::object(vec![("class", (if touch.clone().truthy() { js::text("button quiet tool tool-touch") } else { js::text("button quiet tool") })), ("aria-label", js::get(words.clone(), js::text("emojiPicker.open"))), ("title", js::get(words.clone(), js::text("emojiPicker.open"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openEmoji")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("smile")))]))), js::both(saved.clone(), || js::el(js::text("button"), js::object(vec![("class", (if touch.clone().truthy() { js::text("button quiet tool tool-touch") } else { js::text("button quiet tool") })), ("aria-label", js::get(words.clone(), js::text("modules.label.cannedReplies"))), ("title", js::get(words.clone(), js::text("cannedReplies.tooltip"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openSaved")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("clipboard")))]))), js::el(js::text("button"), js::object(vec![("class", (if touch.clone().truthy() { js::text("button quiet tool-words tool-words-touch") } else { js::text("button quiet tool-words") })), ("aria-expanded", helping.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("formatHelp")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("question"))), js::get(words.clone(), js::text("format.summary"))]))])), js::both(helping.clone(), || formatHelp(words.clone()))]);
}

fn nameList(name: Value, names: Value, given92_: Value) -> Value {
  let from93_ = given92_.clone();
  let words = js::get(from93_.clone(), js::text("words"));
  let touch = js::get(from93_.clone(), js::text("touch"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("names")), ("role", js::text("listbox")), ("aria-label", js::get(words.clone(), js::text("mentions.listLabel")))]), js::list(vec![js::map(names.clone(), |one: Value, unused1_: Value| -> Value {
    return js::el(js::text("button"), js::object(vec![("class", (if js::both(js::get(one.clone(), js::text("here")), || js::not(touch.clone())).truthy() { js::text("menu-item picked") } else { js::text("menu-item") })), ("role", js::text("option")), ("aria-selected", js::get(one.clone(), js::text("here"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("mention")), ("with", js::list(vec![name.clone(), js::get(one.clone(), js::text("name"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("person"))), js::get(one.clone(), js::text("name"))]));
  })]));
}

fn DEADLINES() -> Value {
  return js::list(vec![js::object(vec![("seconds", js::number(0.0)), ("word", js::text("polls.deadlineNone"))]), js::object(vec![("seconds", js::number(3600.0)), ("word", js::text("polls.deadlineHour"))]), js::object(vec![("seconds", js::number(86400.0)), ("word", js::text("polls.deadlineDay"))]), js::object(vec![("seconds", js::number(604800.0)), ("word", js::text("polls.deadlineWeek"))]), js::object(vec![("seconds", js::number(2592000.0)), ("word", js::text("polls.deadlineMonth"))])]);
}

fn EMOJI_GROUPS() -> Value {
  return js::object(vec![("recent", js::text("emojiPicker.group.recent")), ("results", js::text("emojiPicker.group.results")), ("smileys", js::text("emojiPicker.group.smileys")), ("people", js::text("emojiPicker.group.people")), ("animals", js::text("emojiPicker.group.animals")), ("food", js::text("emojiPicker.group.food")), ("travel", js::text("emojiPicker.group.travel")), ("activities", js::text("emojiPicker.group.activities")), ("objects", js::text("emojiPicker.group.objects")), ("symbols", js::text("emojiPicker.group.symbols")), ("flags", js::text("emojiPicker.group.flags"))]);
}

fn POLL_OPTIONS() -> Value {
  return js::list(vec![js::text("shell.pollOption1"), js::text("shell.pollOption2"), js::text("shell.pollOption3"), js::text("shell.pollOption4")]);
}

fn pollPreview(given94_: Value) -> Value {
  let from95_ = given94_.clone();
  let question = js::get(from95_.clone(), js::text("question"));
  let options = js::get(from95_.clone(), js::text("options"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("poll"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("poll-question"))]), js::list(vec![icon(js::get(ICONS(), js::text("poll"))), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", question.clone())]), js::list(vec![]))])), js::map(options.clone(), |option: Value, unused1_: Value| -> Value {
    return js::el(js::text("div"), js::object(vec![("class", js::text("poll-row"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("poll-mark"))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("text", option.clone())]), js::list(vec![]))]));
  })]));
}

fn thumb(src: Value, label: Value, remove: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("thumb"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("thumb-button")), ("aria-label", label.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openPicture")), ("with", js::list(vec![src.clone()]))])]))]))]), js::list(vec![js::el(js::text("img"), js::object(vec![("class", js::text("thumb-picture")), ("src", src.clone()), ("alt", label.clone())]), js::list(vec![]))])), remove.clone()]));
}

fn thumbs(name: Value, attached: Value, words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("thumbs"))]), js::list(vec![js::map(js::get(attached.clone(), js::text("pictures")), |one: Value, index: Value| -> Value {
    return thumb(js::get(one.clone(), js::text("src")), js::get(one.clone(), js::text("name")), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("title", js::get(words.clone(), js::text("gifs.removeImage"))), ("aria-label", js::get(words.clone(), js::text("gifs.removeImage"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("dropPicture")), ("with", js::list(vec![name.clone(), index.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("trash"))), js::get(words.clone(), js::text("common.remove"))])));
  }), js::map(js::get(attached.clone(), js::text("gifs")), |one: Value, unused1_: Value| -> Value {
    return thumb(js::get(one.clone(), js::text("src")), js::get(words.clone(), js::text("gifs.selectedImage")), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("title", js::get(words.clone(), js::text("gifs.removeImage"))), ("aria-label", js::get(words.clone(), js::text("gifs.removeImage"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("dropGif")), ("with", js::list(vec![name.clone(), js::get(one.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("trash"))), js::get(words.clone(), js::text("common.remove"))])));
  })]));
}

fn extras(name: Value, attached: Value, words: Value) -> Value {
  return js::list(vec![js::both(js::either(js::more(js::get(js::get(attached.clone(), js::text("pictures")), js::text("length")), js::number(0.0)), || js::more(js::get(js::get(attached.clone(), js::text("gifs")), js::text("length")), js::number(0.0))), || thumbs(name.clone(), attached.clone(), words.clone())), js::both(js::get(attached.clone(), js::text("poll")), || js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![pollPreview(js::get(attached.clone(), js::text("poll"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("composer.pollAttached")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("dropPoll")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("trash"))), js::get(words.clone(), js::text("common.remove"))]))]))]))), js::both(js::get(attached.clone(), js::text("preparing")), || js::el(js::text("div"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("loader"))), js::get(words.clone(), js::text("common.loading"))]))), js::both(js::get(attached.clone(), js::text("trouble")), || note(js::get(ICONS(), js::text("warning")), js::get(attached.clone(), js::text("trouble")), js::text("note-red"))), js::both(js::get(attached.clone(), js::text("said")), || note(js::get(ICONS(), js::text("check")), js::get(attached.clone(), js::text("said")), js::text(""))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("disabled", js::not(js::get(attached.clone(), js::text("free")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pickPictures")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("paperclip"))), js::get(words.clone(), js::text("composer.attachImagesLabel"))])), js::both(js::get(attached.clone(), js::text("gallery")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("disabled", js::not(js::get(attached.clone(), js::text("free")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openGallery")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("images"))), js::get(words.clone(), js::text("composer.gallery"))]))), js::both(js::both(js::get(attached.clone(), js::text("polls")), || js::not(js::get(attached.clone(), js::text("poll")))), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openPoll")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("poll"))), js::get(words.clone(), js::text("composer.pollLabel"))])))])), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(attached.clone(), js::text("note")))]), js::list(vec![]))]);
}

fn aside(letter: Value, text: Value, look: Value, button: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::glue(js::list(vec![js::text("note "), look.clone()])))]), js::list(vec![icon(letter.clone()), js::el(js::text("div"), js::object(vec![("class", js::text("aside grow"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("text", text.clone())]), js::list(vec![])), button.clone()]))]));
}

fn capsNote(name: Value, caps: Value, words: Value) -> Value {
  return (if js::same(caps.clone(), js::text("loud")).truthy() { aside(js::get(ICONS(), js::text("capitals")), js::get(words.clone(), js::text("capsGuard.notice")), js::text(""), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("lowerCaps")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("capitals"))), js::get(words.clone(), js::text("capsGuard.fix"))]))) } else { aside(js::get(ICONS(), js::text("check")), js::get(words.clone(), js::text("capsGuard.lowered")), js::text(""), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("undoCaps")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("undo"))), js::get(words.clone(), js::text("capsGuard.undo"))]))) });
}

fn hintNote(given96_: Value, words: Value) -> Value {
  let from97_ = given96_.clone();
  let post = js::get(from97_.clone(), js::text("post"));
  let text = js::get(from97_.clone(), js::text("text"));
  let urgent = js::get(from97_.clone(), js::text("urgent"));
  return aside((if urgent.clone().truthy() { js::get(ICONS(), js::text("warning")) } else { js::get(ICONS(), js::text("lightbulb")) }), text.clone(), (if urgent.clone().truthy() { js::text("note-red") } else { js::text("") }), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("dismissHint")), ("with", js::list(vec![post.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("check"))), js::get(words.clone(), js::text("composerMessages.dismiss"))])));
}

fn writeBox(given98_: Value, label: Value, state: Value) -> Value {
  let from99_ = given98_.clone();
  let name = js::get(from99_.clone(), js::text("name"));
  let text = js::get(from99_.clone(), js::text("text"));
  let count = js::get(from99_.clone(), js::text("count"));
  let full = js::get(from99_.clone(), js::text("full"));
  let why = js::get(from99_.clone(), js::text("trouble"));
  let report = js::get(from99_.clone(), js::text("report"));
  let plain = js::get(from99_.clone(), js::text("plain"));
  let attached = js::get(from99_.clone(), js::text("attached"));
  let names = js::get(from99_.clone(), js::text("names"));
  let caps = js::get(from99_.clone(), js::text("caps"));
  let hint = js::get(from99_.clone(), js::text("hint"));
  let template = js::get(from99_.clone(), js::text("template"));
  let emoji = js::get(from99_.clone(), js::text("emoji"));
  let saved = js::get(from99_.clone(), js::text("saved"));
  let restored = js::get(from99_.clone(), js::text("restored"));
  return js::list(vec![js::both(hint.clone(), || hintNote(hint.clone(), js::get(state.clone(), js::text("words")))), js::both(js::both(js::not(report.clone()), || js::not(plain.clone())), || toolbar(js::object(vec![("name", name.clone()), ("emoji", emoji.clone()), ("saved", saved.clone())]), state.clone())), js::el(js::text("textarea"), js::object(vec![("class", js::text("box write-box")), ("name", name.clone()), ("aria-label", label.clone()), ("placeholder", label.clone()), ("data-paste", (if js::either(report.clone(), || plain.clone()).truthy() { js::text("") } else { js::text("page") })), ("value", text.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![name.clone()]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("send")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![])), js::both(js::more(js::get(names.clone(), js::text("length")), js::number(0.0)), || nameList(name.clone(), names.clone(), state.clone())), js::both(restored.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("answering"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("history"))), js::el(js::text("span"), js::object(vec![("class", js::text("muted small grow")), ("text", restored.clone())]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("tossDraft")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("trash"))), js::get(js::get(state.clone(), js::text("words")), js::text("drafts.discard"))]))]))), js::el(js::text("p"), js::object(vec![("class", (if full.clone().truthy() { js::text("small too-long") } else { js::text("muted small") })), ("text", count.clone())]), js::list(vec![])), js::both(caps.clone(), || capsNote(name.clone(), caps.clone(), js::get(state.clone(), js::text("words")))), js::both(template.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("startOver")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("undo"))), js::get(js::get(state.clone(), js::text("words")), js::text("boardTemplates.reset"))]))]))), js::both(attached.clone(), || extras(name.clone(), attached.clone(), js::get(state.clone(), js::text("words")))), js::both(js::both(js::get(state.clone(), js::text("wide")), || js::not(js::get(state.clone(), js::text("touch")))), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(js::get(state.clone(), js::text("words")), js::text("composer.sendShortcut")))]), js::list(vec![]))), js::both(why.clone(), || note(js::get(ICONS(), js::text("warning")), why.clone(), js::text("note-red")))]);
}

fn sendButton(given100_: Value, letter: Value, label: Value, words: Value) -> Value {
  let from101_ = given100_.clone();
  let name = js::get(from101_.clone(), js::text("name"));
  let empty = js::get(from101_.clone(), js::text("empty"));
  let full = js::get(from101_.clone(), js::text("full"));
  let busy = js::get(from101_.clone(), js::text("busy"));
  return js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", js::either(js::either(empty.clone(), || full.clone()), || busy.clone())), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("send")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![countIcon((if busy.clone().truthy() { js::get(ICONS(), js::text("loader")) } else { letter.clone() })), (if busy.clone().truthy() { js::get(words.clone(), js::text("common.loading")) } else { label.clone() })]));
}

fn writingAbout(state: Value) -> Value {
  let from102_ = state.clone();
  let words = js::get(from102_.clone(), js::text("words"));
  let about = js::get(from102_.clone(), js::text("about"));
  let wide = js::get(from102_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::both(js::get(about.clone(), js::text("report")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("shell.reportIntro")))]), js::list(vec![]))), writeBox(about.clone(), js::get(words.clone(), (if js::get(about.clone(), js::text("report")).truthy() { js::text("shell.reportReason") } else { js::text("render.editPostLabel") })), state.clone()), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![sendButton(about.clone(), (if js::get(about.clone(), js::text("report")).truthy() { js::get(ICONS(), js::text("flag")) } else { js::get(ICONS(), js::text("check")) }), js::get(words.clone(), (if js::get(about.clone(), js::text("report")).truthy() { js::text("shell.reportSend") } else { js::text("common.save") })), words.clone()), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("common.cancel"))]))])), js::both(js::get(about.clone(), js::text("report")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openOutside")), ("with", js::list(vec![js::get(about.clone(), js::text("removal"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("shield"))), js::el(js::text("p"), js::object(vec![("class", js::text("small grow")), ("text", js::get(words.clone(), js::text("shell.reportTakeItDown")))]), js::list(vec![]))]))), js::both(js::both(js::get(about.clone(), js::text("report")), || js::get(about.clone(), js::text("illegal"))), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openOutside")), ("with", js::list(vec![js::get(about.clone(), js::text("illegal"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("scale"))), js::el(js::text("p"), js::object(vec![("class", js::text("small grow")), ("text", js::get(words.clone(), js::text("dsaReports.reason")))]), js::list(vec![]))])))]));
}

fn ASKING() -> Value {
  return js::object(vec![("undo", js::get(ICONS(), js::text("undo"))), ("block", js::get(ICONS(), js::text("ban"))), ("delete", js::get(ICONS(), js::text("trash")))]);
}

fn question(given103_: Value) -> Value {
  let from104_ = given103_.clone();
  let words = js::get(from104_.clone(), js::text("words"));
  let asking = js::get(from104_.clone(), js::text("asking"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("section"), js::object(vec![("class", js::text("panel warning")), ("aria-label", js::get(asking.clone(), js::text("title")))]), js::list(vec![heading(js::get(ICONS(), js::text("warning")), js::get(asking.clone(), js::text("title")), js::text("panel-title")), js::both(js::get(asking.clone(), js::text("body")), || js::el(js::text("p"), js::object(vec![("text", js::get(asking.clone(), js::text("body")))]), js::list(vec![]))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button danger")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("yes")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ASKING(), js::get(asking.clone(), js::text("kind")))), js::get(asking.clone(), js::text("yes"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("common.cancel"))]))]))]))]));
}

fn questions(given105_: Value) -> Value {
  let from106_ = given105_.clone();
  let words = js::get(from106_.clone(), js::text("words"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("forums"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("facts.title")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("facts.lede")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openOutside")), ("with", js::list(vec![HOME()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("open"))), js::get(words.clone(), js::text("account.answerThere"))]))]))]));
}

fn replyBox(state: Value) -> Value {
  let from107_ = state.clone();
  let words = js::get(from107_.clone(), js::text("words"));
  let thread = js::get(from107_.clone(), js::text("thread"));
  let asked = js::get(from107_.clone(), js::text("asked"));
  let from108_ = thread.clone();
  let write = js::get(from108_.clone(), js::text("write"));
  return js::el(js::text("section"), js::object(vec![("id", js::text("write")), ("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("reply")), js::get(words.clone(), js::text("common.reply")), js::text("panel-title")), js::both(asked.clone(), || questions(state.clone())), js::both(js::both(js::not(asked.clone()), || js::get(write.clone(), js::text("to"))), || js::el(js::text("div"), js::object(vec![("class", js::text("answering"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("reply"))), js::el(js::text("span"), js::object(vec![("class", js::text("reply-name grow")), ("text", js::get(write.clone(), js::text("to")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("answer")), ("with", js::list(vec![js::get(thread.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("common.cancel"))]))]))), js::both(js::not(asked.clone()), || writeBox(write.clone(), js::get(words.clone(), (if js::get(write.clone(), js::text("to")).truthy() { js::text("post.miniReplyPlaceholder") } else { js::text("post.replyPlaceholder") })), state.clone())), js::both(js::get(write.clone(), js::text("said")), || note(js::get(ICONS(), js::text("hourglass")), js::get(write.clone(), js::text("said")), js::text(""))), js::both(js::not(asked.clone()), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![sendButton(write.clone(), js::get(ICONS(), js::text("reply")), js::get(words.clone(), js::text("common.reply")), words.clone())])))]));
}

fn suggested(given109_: Value) -> Value {
  let from110_ = given109_.clone();
  let words = js::get(from110_.clone(), js::text("words"));
  let thread = js::get(from110_.clone(), js::text("thread"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel"))]), js::list(vec![heading(js::get(ICONS(), js::text("newspaper")), js::get(words.clone(), js::text("suggestedTopics.title")), js::text("panel-title")), js::map(js::get(thread.clone(), js::text("suggested")), |given111_: Value, unused1_: Value| -> Value {
    let from112_ = given111_.clone();
    let href = js::get(from112_.clone(), js::text("href"));
    let text = js::get(from112_.clone(), js::text("text"));
    let by = js::get(from112_.clone(), js::text("by"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("found")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("chat"))), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("found-title")), ("text", text.clone())]), js::list(vec![])), js::both(by.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", by.clone())]), js::list(vec![])))]))]));
  })]));
}

fn waitingReplies(given113_: Value) -> Value {
  let from114_ = given113_.clone();
  let words = js::get(from114_.clone(), js::text("words"));
  let thread = js::get(from114_.clone(), js::text("thread"));
  return js::map(js::get(thread.clone(), js::text("waiting")), |one: Value, unused1_: Value| -> Value {
    return js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide")), ("aria-label", js::get(words.clone(), js::text("offline.yourReply")))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("marks"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("offline.yourReply")))]), js::list(vec![])), js::both(js::not(js::get(one.clone(), js::text("failed"))), || js::el(js::text("span"), js::object(vec![("class", js::text("chip waiting-chip"))]), js::list(vec![countIcon((if js::get(one.clone(), js::text("going")).truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("hourglass")) })), js::get(one.clone(), js::text("note"))])))])), js::both(js::get(one.clone(), js::text("failed")), || js::el(js::text("div"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("warning"))), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", js::get(one.clone(), js::text("note")))]), js::list(vec![]))]))), js::el(js::text("p"), js::object(vec![("class", js::text("words")), ("text", js::get(one.clone(), js::text("text")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("disabled", js::get(one.clone(), js::text("going"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("dropWaiting")), ("with", js::list(vec![js::get(one.clone(), js::text("key"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("trash"))), js::get(words.clone(), js::text("offline.discard"))]))]))]));
  });
}

fn pageTop(given115_: Value, letter: Value, title: Value) -> Value {
  let from116_ = given115_.clone();
  let words = js::get(from116_.clone(), js::text("words"));
  let room = js::get(from116_.clone(), js::text("room"));
  let deep = js::get(from116_.clone(), js::text("deep"));
  let rightToLeft = js::get(from116_.clone(), js::text("rightToLeft"));
  if js::same(room.clone(), js::text("phone")).truthy() {
    return js::nothing();
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("page-top"))]), js::list(vec![js::both(js::either(deep.clone(), || js::same(room.clone(), js::text("two"))), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("common.back"))), ("title", js::get(words.clone(), js::text("common.back"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("back")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon((if rightToLeft.clone().truthy() { js::get(ICONS(), js::text("forward")) } else { js::get(ICONS(), js::text("back")) }))]))), inRow(heading(letter.clone(), title.clone(), js::text("page-heading"))), js::both(js::same(room.clone(), js::text("three")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("common.close"))), ("title", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("closePosts")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("cross")))])))]));
}

fn page(state: Value) -> Value {
  let from117_ = state.clone();
  let words = js::get(from117_.clone(), js::text("words"));
  let thread = js::get(from117_.clone(), js::text("thread"));
  if js::same(js::get(thread.clone(), js::text("status")), js::text("loading")).truthy() {
    return nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")));
  }
  if js::same(js::get(thread.clone(), js::text("status")), js::text("gone")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", (if js::get(state.clone(), js::text("wide")).truthy() { js::text("code-404") } else { js::text("code-404 code-404-narrow") })), ("aria-hidden", js::text("true")), ("text", js::text("404"))]), js::list(vec![])), js::el(js::text("h2"), js::object(vec![("class", js::text("page-heading")), ("text", js::get(words.clone(), js::text("app.notFoundHeading")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("app.notFoundBody")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![HOME()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("home"))), js::get(words.clone(), js::text("app.notFoundHome"))]))]))]));
  }
  if js::same(js::get(thread.clone(), js::text("status")), js::text("failed")).truthy() {
    return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(ICONS(), js::text("warning")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", (if js::get(state.clone(), js::text("copies")).truthy() { js::get(words.clone(), js::text("offline.notSaved")) } else { js::get(thread.clone(), js::text("message")) }))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("post")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))]))])), js::both(js::different(js::get(state.clone(), js::text("room")), js::text("three")), || savedCopies(state.clone()))]);
  }
  return js::list(vec![pageTop(state.clone(), js::get(ICONS(), js::text("chat")), js::get(words.clone(), js::text("post.conversationTitle"))), js::both(js::get(thread.clone(), js::text("copy")), || aside(js::get(ICONS(), js::text("history")), js::get(thread.clone(), js::text("copy")), js::text(""), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("post")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))])))), card(js::get(thread.clone(), js::text("post")), js::object(vec![("index", js::number(0.0)), ("toggle", js::nothing()), ("opened", js::no()), ("answers", js::no()), ("fresh", js::no())]), state.clone()), js::both(js::more(js::get(js::get(thread.clone(), js::text("tags")), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("tags.chipsLabel")))]), js::list(vec![js::map(js::get(thread.clone(), js::text("tags")), |given118_: Value, unused1_: Value| -> Value {
    let from119_ = given118_.clone();
    let label = js::get(from119_.clone(), js::text("label"));
    let href = js::get(from119_.clone(), js::text("href"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("post-tag")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("tag"))), label.clone()]));
  })]))), conversation(state.clone()), waitingReplies(state.clone()), js::both(js::get(thread.clone(), js::text("write")), || replyBox(state.clone())), js::both(js::more(js::get(js::get(thread.clone(), js::text("suggested")), js::text("length")), js::number(0.0)), || suggested(state.clone()))]);
}

fn postRow(post: Value, words: Value, pin: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("member-row"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("found grow")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(post.clone(), js::text("href"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("chat"))), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("found-title two-lines")), ("text", js::get(post.clone(), js::text("text")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("marks"))]), js::list(vec![js::both(js::different(js::get(post.clone(), js::text("likes")), js::nothing()), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("thumbUp"))), js::get(post.clone(), js::text("likes"))]))), js::both(js::get(post.clone(), js::text("day")), || js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("text", js::get(post.clone(), js::text("day")))]), js::list(vec![])))]))]))])), js::both(pin.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pinPost")), ("with", js::list(vec![js::get(post.clone(), js::text("id"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("pin"))), js::get(words.clone(), js::text("profile.pinThread"))])))]));
}

fn memberButtons(given120_: Value) -> Value {
  let from121_ = given120_.clone();
  let words = js::get(from121_.clone(), js::text("words"));
  let profile = js::get(from121_.clone(), js::text("profile"));
  return js::list(vec![js::both(js::get(profile.clone(), js::text("follow")), || js::el(js::text("button"), js::object(vec![("class", (if js::get(js::get(profile.clone(), js::text("follow")), js::text("on")).truthy() { js::text("button quiet chosen") } else { js::text("button primary") })), ("disabled", js::get(js::get(profile.clone(), js::text("follow")), js::text("busy"))), ("aria-pressed", js::get(js::get(profile.clone(), js::text("follow")), js::text("on"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("followMember")), ("with", js::list(vec![js::not(js::get(js::get(profile.clone(), js::text("follow")), js::text("on")))]))])]))]))]), js::list(vec![countIcon((if js::get(js::get(profile.clone(), js::text("follow")), js::text("busy")).truthy() { js::get(ICONS(), js::text("loader")) } else { (if js::get(js::get(profile.clone(), js::text("follow")), js::text("on")).truthy() { js::get(ICONS(), js::text("followed")) } else { js::get(ICONS(), js::text("newPerson")) }) })), js::get(words.clone(), (if js::get(js::get(profile.clone(), js::text("follow")), js::text("on")).truthy() { js::text("follow.following") } else { js::text("follow.follow") }))]))), js::both(js::get(profile.clone(), js::text("blocks")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("blockMember")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("ban"))), js::get(words.clone(), js::text("common.block"))]))), js::both(js::get(profile.clone(), js::text("reports")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reportMember")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("flag"))), js::get(words.clone(), js::text("profile.reportProfile"))]))), js::both(js::get(profile.clone(), js::text("own")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openOutside")), ("with", js::list(vec![js::text("/?settings")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("pen"))), js::get(words.clone(), js::text("profileEditor.title"))])))]);
}

fn memberTop(state: Value) -> Value {
  let from122_ = state.clone();
  let words = js::get(from122_.clone(), js::text("words"));
  let profile = js::get(from122_.clone(), js::text("profile"));
  let wide = js::get(from122_.clone(), js::text("wide"));
  let from123_ = profile.clone();
  let member = js::get(from123_.clone(), js::text("member"));
  let banner = js::get(from123_.clone(), js::text("banner"));
  let mood = js::get(from123_.clone(), js::text("mood"));
  let next = js::get(from123_.clone(), js::text("next"));
  let accent = js::get(from123_.clone(), js::text("accent"));
  return js::el(js::text("section"), js::object(vec![("class", (if wide.clone().truthy() { js::text("member") } else { js::text("member member-narrow") })), ("style", (if accent.clone().truthy() { js::object(vec![("borderColor", accent.clone())]) } else { js::nothing() }))]), js::list(vec![tape(), js::both(banner.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("member-banner")), ("style", (if js::get(banner.clone(), js::text("color")).truthy() { js::object(vec![("background", js::get(banner.clone(), js::text("color")))]) } else { js::nothing() }))]), js::list(vec![js::both(js::get(banner.clone(), js::text("text")), || js::el(js::text("p"), js::object(vec![("class", js::text("member-banner-text")), ("text", js::get(banner.clone(), js::text("text")))]), js::list(vec![])))]))), js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("member-head") } else { js::text("member-head member-head-narrow") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![]), js::list(vec![avatar(member.clone(), js::text("avatar-big")), js::both(js::get(member.clone(), js::text("crowned")), || js::el(js::text("img"), js::object(vec![("class", js::text("crown crown-big")), ("src", CROWN()), ("alt", js::text(""))]), js::list(vec![])))])), js::el(js::text("div"), js::object(vec![("class", js::text("member-lines grow"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("marks"))]), js::list(vec![js::el(js::text("h1"), js::object(vec![("class", (if wide.clone().truthy() { js::text("member-name") } else { js::text("member-name member-name-narrow") })), ("text", js::get(profile.clone(), js::text("name")))]), js::list(vec![])), js::both(js::get(profile.clone(), js::text("pronouns")), || js::el(js::text("span"), js::object(vec![("class", js::text("muted")), ("text", js::get(profile.clone(), js::text("pronouns")))]), js::list(vec![])))])), js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![chipsOf(js::get(profile.clone(), js::text("chips")))])), js::both(mood.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("words")), ("text", (if js::both(js::get(mood.clone(), js::text("emoji")), || js::get(mood.clone(), js::text("text"))).truthy() { js::glue(js::list(vec![js::get(mood.clone(), js::text("emoji")), js::text(" "), js::get(mood.clone(), js::text("text"))])) } else { js::either(js::get(mood.clone(), js::text("emoji")), || js::get(mood.clone(), js::text("text"))) }))]), js::list(vec![])))]))])), js::both(js::get(profile.clone(), js::text("awaiting")), || note(js::get(ICONS(), js::text("hourglass")), js::get(words.clone(), js::text("profile.avatarAwaitingReview")), js::text(""))), js::el(js::text("p"), js::object(vec![("class", (if js::get(profile.clone(), js::text("bio")).truthy() { js::text("words body") } else { js::text("muted") })), ("text", js::either(js::get(profile.clone(), js::text("bio")), || js::get(words.clone(), js::text("profile.noBio"))))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("poll-foot"))]), js::list(vec![js::both(js::get(profile.clone(), js::text("counts")), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("chats"))), js::get(profile.clone(), js::text("counts"))]))), js::both(js::get(profile.clone(), js::text("joined")), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("calendar"))), js::get(profile.clone(), js::text("joined"))])))])), js::both(next.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![(if js::get(js::get(state.clone(), js::text("fun")), js::text("gold")).truthy() { js::el(js::text("span"), js::object(vec![("class", js::text("icon in-button gold")), ("text", js::get(ICONS(), js::text("award")))]), js::list(vec![])) } else { countIcon(js::get(ICONS(), js::text("award"))) }), js::get(next.clone(), js::text("text"))])), js::both(js::get(next.clone(), js::text("share")), || js::el(js::text("div"), js::object(vec![("class", js::text("next-bar"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("poll-fill")), ("style", js::object(vec![("width", js::get(next.clone(), js::text("share")))]))]), js::list(vec![]))])))]))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![memberButtons(state.clone())]))]));
}

fn social(given124_: Value) -> Value {
  let from125_ = given124_.clone();
  let name = js::get(from125_.clone(), js::text("name"));
  let handle = js::get(from125_.clone(), js::text("handle"));
  let href = js::get(from125_.clone(), js::text("href"));
  return (if href.clone().truthy() { js::el(js::text("button"), js::object(vec![("class", js::text("social")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("link"))), js::el(js::text("span"), js::object(vec![("class", js::text("muted")), ("text", name.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("text-link")), ("text", handle.clone())]), js::list(vec![]))])) } else { js::el(js::text("div"), js::object(vec![("class", js::text("social"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("person"))), js::el(js::text("span"), js::object(vec![("class", js::text("muted")), ("text", name.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("text", handle.clone())]), js::list(vec![]))])) });
}

fn memberLinks(given126_: Value) -> Value {
  let from127_ = given126_.clone();
  let title = js::get(from127_.clone(), js::text("title"));
  let open = js::get(from127_.clone(), js::text("open"));
  let all = js::get(from127_.clone(), js::text("all"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("fold")), ("aria-expanded", open.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleLinks")), ("with", js::list(vec![js::not(open.clone())]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("globe"))), js::el(js::text("span"), js::object(vec![("class", js::text("grow bold")), ("text", title.clone())]), js::list(vec![])), icon((if open.clone().truthy() { js::get(ICONS(), js::text("up")) } else { js::get(ICONS(), js::text("down")) }))])), js::both(open.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("socials"))]), js::list(vec![js::map(all.clone(), |item0_: Value, item1_: Value| -> Value {
    return social(item0_.clone());
  })])))]));
}

fn memberSummary(given128_: Value) -> Value {
  let from129_ = given128_.clone();
  let words = js::get(from129_.clone(), js::text("words"));
  let from130_ = js::get(from129_.clone(), js::text("profile"));
  let summary = js::get(from130_.clone(), js::text("summary"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("chart")), js::get(words.clone(), js::text("userSummary.title")), js::text("panel-title")), js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::map(js::get(summary.clone(), js::text("stats")), |given131_: Value, unused1_: Value| -> Value {
    let from132_ = given131_.clone();
    let label = js::get(from132_.clone(), js::text("label"));
    let count = js::get(from132_.clone(), js::text("count"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("stat"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("stat-count")), ("text", count.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", label.clone())]), js::list(vec![]))]));
  })])), js::map(js::get(summary.clone(), js::text("lists")), |given133_: Value, unused1_: Value| -> Value {
    let from134_ = given133_.clone();
    let title = js::get(from134_.clone(), js::text("title"));
    let rows = js::get(from134_.clone(), js::text("rows"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("h3"), js::object(vec![("class", js::text("bold")), ("text", title.clone())]), js::list(vec![])), (if js::more(js::get(rows.clone(), js::text("length")), js::number(0.0)).truthy() { js::map(rows.clone(), |row: Value, unused1_: Value| -> Value {
      return postRow(row.clone(), words.clone(), js::no());
    }) } else { js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("userSummary.empty")))]), js::list(vec![])) })]));
  }), js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("h3"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("userSummary.topBoards")))]), js::list(vec![])), js::both(js::same(js::get(js::get(summary.clone(), js::text("boards")), js::text("length")), js::number(0.0)), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("userSummary.empty")))]), js::list(vec![]))), js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::map(js::get(summary.clone(), js::text("boards")), |given135_: Value, unused1_: Value| -> Value {
    let from136_ = given135_.clone();
    let id = js::get(from136_.clone(), js::text("id"));
    let label = js::get(from136_.clone(), js::text("label"));
    let count = js::get(from136_.clone(), js::text("count"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("post-tag")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openBoard")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![countIcon(boardIcon(id.clone())), js::glue(js::list(vec![label.clone(), js::text(" ("), count.clone(), js::text(")")]))]));
  })]))]))]));
}

fn memberYear(given137_: Value) -> Value {
  let from138_ = given137_.clone();
  let words = js::get(from138_.clone(), js::text("words"));
  let from139_ = js::get(from138_.clone(), js::text("profile"));
  let year = js::get(from139_.clone(), js::text("year"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("calendar")), js::get(year.clone(), js::text("title")), js::text("panel-title")), js::both(js::more(js::get(js::get(year.clone(), js::text("years")), js::text("length")), js::number(0.0)), || js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("rewind.yearsLabel")))]), js::list(vec![js::map(js::get(year.clone(), js::text("years")), |given140_: Value, unused1_: Value| -> Value {
    let from141_ = given140_.clone();
    let one = js::get(from141_.clone(), js::text("year"));
    let picked = js::get(from141_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("view picked") } else { js::text("view") })), ("aria-pressed", picked.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pickYear")), ("with", js::list(vec![one.clone()]))])]))]))]), js::list(vec![countIcon((if picked.clone().truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("calendar")) })), js::glue(js::list(vec![one.clone()]))]));
  })]))), (if js::get(year.clone(), js::text("empty")).truthy() { nothing(js::get(ICONS(), js::text("calendar")), js::get(year.clone(), js::text("empty"))) } else { js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::map(js::get(year.clone(), js::text("stats")), |given142_: Value, unused1_: Value| -> Value {
    let from143_ = given142_.clone();
    let label = js::get(from143_.clone(), js::text("label"));
    let count = js::get(from143_.clone(), js::text("count"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("stat"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("stat-count")), ("text", count.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", label.clone())]), js::list(vec![]))]));
  })])), js::map(js::get(year.clone(), js::text("lines")), |text: Value, unused1_: Value| -> Value {
    return js::el(js::text("p"), js::object(vec![("text", text.clone())]), js::list(vec![]));
  }), js::both(js::get(year.clone(), js::text("best")), || js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("h3"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("rewind.topPost")))]), js::list(vec![])), postRow(js::get(year.clone(), js::text("best")), words.clone(), js::no())])))]) })]));
}

fn memberPosts(given144_: Value) -> Value {
  let from145_ = given144_.clone();
  let words = js::get(from145_.clone(), js::text("words"));
  let profile = js::get(from145_.clone(), js::text("profile"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("newspaper")), js::get(words.clone(), js::text("profile.threadsTitle")), js::text("panel-title")), js::both(js::same(js::get(profile.clone(), js::text("postsStatus")), js::text("loading")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![]))), js::both(js::same(js::get(profile.clone(), js::text("postsStatus")), js::text("failed")), || note(js::get(ICONS(), js::text("warning")), js::get(words.clone(), js::text("profile.threadsLoadFailed")), js::text("note-red"))), js::both(js::both(js::same(js::get(profile.clone(), js::text("postsStatus")), js::text("ready")), || js::same(js::get(js::get(profile.clone(), js::text("posts")), js::text("length")), js::number(0.0))), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("profile.threadsEmpty")))]), js::list(vec![]))), js::map(js::get(profile.clone(), js::text("posts")), |post: Value, unused1_: Value| -> Value {
    return postRow(post.clone(), words.clone(), js::get(post.clone(), js::text("pins")));
  })]));
}

fn wallNote(one: Value, words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", (if js::get(one.clone(), js::text("pinned")).truthy() { js::text("wall-note wall-pinned") } else { js::text("wall-note") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("marks"))]), js::list(vec![js::both(js::get(one.clone(), js::text("author")), || js::el(js::text("button"), js::object(vec![("class", js::text("name name-link")), ("text", js::get(js::get(one.clone(), js::text("author")), js::text("name"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openMember")), ("with", js::list(vec![js::get(js::get(one.clone(), js::text("author")), js::text("name"))]))])]))]))]), js::list(vec![]))), chipsOf(js::get(one.clone(), js::text("chips"))), js::both(js::get(one.clone(), js::text("pinned")), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon pinned")), ("text", js::get(ICONS(), js::text("pin")))]), js::list(vec![])), js::get(words.clone(), js::text("wall.pinned"))]))), js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("title", js::get(one.clone(), js::text("full"))), ("text", js::get(one.clone(), js::text("ago")))]), js::list(vec![]))])), written(one.clone(), words.clone()), js::both(js::either(js::get(one.clone(), js::text("replies")), || js::get(one.clone(), js::text("pins"))), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::both(js::both(js::get(one.clone(), js::text("replies")), || js::get(one.clone(), js::text("author"))), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("wallReply")), ("with", js::list(vec![js::get(js::get(one.clone(), js::text("author")), js::text("name"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("reply"))), js::get(words.clone(), js::text("wall.reply"))]))), js::both(js::get(one.clone(), js::text("pins")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("wallPin")), ("with", js::list(vec![js::get(one.clone(), js::text("note")), js::not(js::get(one.clone(), js::text("pinned")))]))])]))]))]), js::list(vec![countIcon((if js::get(one.clone(), js::text("pinned")).truthy() { js::get(ICONS(), js::text("unpin")) } else { js::get(ICONS(), js::text("pin")) })), js::get(words.clone(), (if js::get(one.clone(), js::text("pinned")).truthy() { js::text("wall.unpin") } else { js::text("wall.pin") }))])))])))]));
}

fn memberWall(state: Value) -> Value {
  let from146_ = state.clone();
  let words = js::get(from146_.clone(), js::text("words"));
  let profile = js::get(from146_.clone(), js::text("profile"));
  let asked = js::get(from146_.clone(), js::text("asked"));
  let from147_ = js::get(profile.clone(), js::text("wall"));
  let status = js::get(from147_.clone(), js::text("status"));
  let notes = js::get(from147_.clone(), js::text("notes"));
  let empty = js::get(from147_.clone(), js::text("empty"));
  let write = js::get(from147_.clone(), js::text("write"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("chat")), js::get(words.clone(), js::text("wall.title")), js::text("panel-title")), js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("wall.intro")))]), js::list(vec![])), js::both(js::both(write.clone(), || asked.clone()), || questions(state.clone())), js::both(js::both(write.clone(), || js::not(asked.clone())), || writeBox(write.clone(), js::get(words.clone(), js::text("wall.postLabel")), state.clone())), js::both(js::both(write.clone(), || js::not(asked.clone())), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![sendButton(write.clone(), js::get(ICONS(), js::text("chat")), js::get(words.clone(), js::text("wall.postButton")), words.clone())]))), js::both(js::same(status.clone(), js::text("loading")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![]))), js::both(js::same(status.clone(), js::text("failed")), || note(js::get(ICONS(), js::text("warning")), js::get(words.clone(), js::text("wall.loadFailed")), js::text("note-red"))), js::both(js::both(js::same(status.clone(), js::text("ready")), || js::same(js::get(notes.clone(), js::text("length")), js::number(0.0))), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", empty.clone())]), js::list(vec![]))), js::map(notes.clone(), |one: Value, unused1_: Value| -> Value {
    return wallNote(one.clone(), words.clone());
  })]));
}

fn memberPage(state: Value) -> Value {
  let from148_ = state.clone();
  let words = js::get(from148_.clone(), js::text("words"));
  let profile = js::get(from148_.clone(), js::text("profile"));
  let from149_ = profile.clone();
  let status = js::get(from149_.clone(), js::text("status"));
  let closed = js::get(from149_.clone(), js::text("closed"));
  let pinned = js::get(from149_.clone(), js::text("pinned"));
  let banned = js::get(from149_.clone(), js::text("banned"));
  let links = js::get(from149_.clone(), js::text("links"));
  let summary = js::get(from149_.clone(), js::text("summary"));
  let fields = js::get(from149_.clone(), js::text("fields"));
  let title = pageTop(state.clone(), js::get(ICONS(), js::text("person")), js::get(words.clone(), js::text("common.profile")));
  if js::same(status.clone(), js::text("loading")).truthy() {
    return js::list(vec![title.clone(), nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")))]);
  }
  if js::same(status.clone(), js::text("failed")).truthy() {
    return js::list(vec![title.clone(), js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(ICONS(), js::text("warning")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(profile.clone(), js::text("message")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("post")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))]))]))]);
  }
  if closed.clone().truthy() {
    return js::list(vec![title.clone(), js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(ICONS(), js::text("lock")))]), js::list(vec![])), js::el(js::text("h2"), js::object(vec![("class", js::text("heading")), ("text", js::get(closed.clone(), js::text("title")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(closed.clone(), js::text("text")))]), js::list(vec![]))]))]);
  }
  return js::list(vec![title.clone(), memberTop(state.clone()), js::both(pinned.clone(), || js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("pin")), js::get(words.clone(), js::text("profile.pinnedTitle")), js::text("panel-title")), postRow(pinned.clone(), words.clone(), js::no()), js::both(js::get(profile.clone(), js::text("pins")), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pinPost")), ("with", js::list(vec![js::nothing()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("unpin"))), js::get(words.clone(), js::text("profile.unpinThread"))]))])))]))), js::both(banned.clone(), || note(js::get(ICONS(), js::text("ban")), banned.clone(), js::text("note-red"))), js::both(links.clone(), || memberLinks(links.clone())), js::both(summary.clone(), || memberSummary(state.clone())), js::both(js::get(profile.clone(), js::text("year")), || memberYear(state.clone())), js::both(js::more(js::get(fields.clone(), js::text("length")), js::number(0.0)), || js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("person")), js::get(words.clone(), js::text("userFields.profileTitle")), js::text("panel-title")), js::map(fields.clone(), |given150_: Value, unused1_: Value| -> Value {
    let from151_ = given150_.clone();
    let label = js::get(from151_.clone(), js::text("label"));
    let value = js::get(from151_.clone(), js::text("value"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("found-text"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", label.clone())]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("words")), ("text", value.clone())]), js::list(vec![]))]));
  })]))), memberPosts(state.clone()), js::both(js::get(profile.clone(), js::text("wall")), || memberWall(state.clone()))]);
}

fn memberCard(given152_: Value) -> Value {
  let from153_ = given152_.clone();
  let words = js::get(from153_.clone(), js::text("words"));
  let from154_ = js::get(from153_.clone(), js::text("card"));
  let status = js::get(from154_.clone(), js::text("status"));
  let member = js::get(from154_.clone(), js::text("member"));
  let chips = js::get(from154_.clone(), js::text("chips"));
  let why = js::get(from154_.clone(), js::text("note"));
  let bio = js::get(from154_.clone(), js::text("bio"));
  let joined = js::get(from154_.clone(), js::text("joined"));
  let count = js::get(from154_.clone(), js::text("posts"));
  let href = js::get(from154_.clone(), js::text("href"));
  let wide = js::get(from153_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums card-window") } else { js::text("forums") }))]), js::list(vec![js::both(js::same(status.clone(), js::text("loading")), || nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")))), js::both(js::different(status.clone(), js::text("loading")), || js::el(js::text("div"), js::object(vec![("class", js::text("marks"))]), js::list(vec![js::both(member.clone(), || js::el(js::text("div"), js::object(vec![]), js::list(vec![avatar(member.clone(), js::text("")), js::both(js::get(member.clone(), js::text("crowned")), || js::el(js::text("img"), js::object(vec![("class", js::text("crown")), ("src", CROWN()), ("alt", js::text(""))]), js::list(vec![])))]))), chipsOf(chips.clone())]))), js::both(why.clone(), || note(js::get(ICONS(), js::text("lock")), why.clone(), js::text(""))), js::both(bio.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("words")), ("text", bio.clone())]), js::list(vec![]))), js::both(js::either(joined.clone(), || count.clone()), || js::el(js::text("div"), js::object(vec![("class", js::text("poll-foot"))]), js::list(vec![js::both(joined.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("calendar"))), joined.clone()]))), js::both(count.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("chat"))), count.clone()])))]))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::both(js::both(js::same(status.clone(), js::text("ready")), || js::not(why.clone())), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("person"))), js::get(words.clone(), js::text("userCard.viewProfile"))]))), closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn marked(part: Value) -> Value {
  return js::el(js::text("span"), js::object(vec![("class", (if js::get(part.clone(), js::text("hit")).truthy() { js::text("hit") } else { js::text("") })), ("text", js::get(part.clone(), js::text("text")))]), js::list(vec![]));
}

fn choices(given155_: Value) -> Value {
  let from156_ = given155_.clone();
  let kind = js::get(from156_.clone(), js::text("kind"));
  let label = js::get(from156_.clone(), js::text("label"));
  let all = js::get(from156_.clone(), js::text("all"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", label.clone())]), js::list(vec![icon((if js::same(kind.clone(), js::text("since")).truthy() { js::get(ICONS(), js::text("calendar")) } else { js::get(ICONS(), js::text("sort")) })), js::map(all.clone(), |given157_: Value, unused1_: Value| -> Value {
    let from158_ = given157_.clone();
    let text = js::get(from158_.clone(), js::text("text"));
    let href = js::get(from158_.clone(), js::text("href"));
    let picked = js::get(from158_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("view picked") } else { js::text("view") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::both(picked.clone(), || countIcon(js::get(ICONS(), js::text("check")))), text.clone()]));
  })]));
}

fn findBox(given159_: Value) -> Value {
  let from160_ = given159_.clone();
  let words = js::get(from160_.clone(), js::text("words"));
  let wanted = js::get(from160_.clone(), js::text("wanted"));
  let wide = js::get(from160_.clone(), js::text("wide"));
  let recent = js::get(from160_.clone(), js::text("recent"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", js::text("search")), ("type", js::text("search")), ("aria-label", js::get(words.clone(), js::text("shell.searchLabel"))), ("placeholder", js::get(words.clone(), js::text("shell.searchPlaceholder"))), ("maxlength", js::number(100.0)), ("value", wanted.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("search")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("search")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::both(js::both(js::both(wide.clone(), || recent.clone()), || js::not(js::get(recent.clone(), js::text("open")))), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button box-button")), ("aria-label", js::get(words.clone(), js::text("search.recentTitle"))), ("title", js::get(words.clone(), js::text("search.recentTitle"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("recent")]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("history")))]))), js::both(js::not(wide.clone()), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary icon-button box-button")), ("aria-label", js::get(words.clone(), js::text("shell.search"))), ("title", js::get(words.clone(), js::text("shell.search"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("search")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("magnifier")))])))]));
}

fn lately(given161_: Value) -> Value {
  let from162_ = given161_.clone();
  let words = js::get(from162_.clone(), js::text("words"));
  let recent = js::get(from162_.clone(), js::text("recent"));
  return js::both(js::both(recent.clone(), || js::get(recent.clone(), js::text("open"))), || js::el(js::text("section"), js::object(vec![("class", js::text("names")), ("aria-label", js::get(words.clone(), js::text("search.recentTitle")))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("box-title"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("history"))), js::get(words.clone(), js::text("search.recentTitle"))])), js::map(js::get(recent.clone(), js::text("all")), |text: Value, unused1_: Value| -> Value {
    return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("searchAgain")), ("with", js::list(vec![text.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("magnifier"))), js::el(js::text("span"), js::object(vec![("class", js::text("grow recent-text")), ("text", text.clone())]), js::list(vec![]))]));
  }), js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("forgetSearches")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("trash"))), js::get(words.clone(), js::text("search.recentClear"))]))])));
}

fn found(letter: Value, title: Value, about: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("found"))]), js::list(vec![icon(letter.clone()), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![title.clone(), about.clone()]))]));
}

fn foundReply(given163_: Value, words: Value) -> Value {
  let from164_ = given163_.clone();
  let where_ = js::get(from164_.clone(), js::text("where"));
  let parts = js::get(from164_.clone(), js::text("parts"));
  let href = js::get(from164_.clone(), js::text("href"));
  return js::el(js::text("article"), js::object(vec![("class", js::text("panel"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("box-title"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("reply"))), where_.clone()])), js::el(js::text("p"), js::object(vec![("class", js::text("words"))]), js::list(vec![js::map(parts.clone(), |item0_: Value, item1_: Value| -> Value {
    return marked(item0_.clone());
  })])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("open"))), js::get(words.clone(), js::text("feed.openThread"))]))]));
}

fn foundPerson(given165_: Value) -> Value {
  let from166_ = given165_.clone();
  let parts = js::get(from166_.clone(), js::text("parts"));
  let href = js::get(from166_.clone(), js::text("href"));
  let bio = js::get(from166_.clone(), js::text("bio"));
  return found(js::get(ICONS(), js::text("person")), js::el(js::text("button"), js::object(vec![("class", js::text("found-title")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("words"))]), js::list(vec![js::map(parts.clone(), |item0_: Value, item1_: Value| -> Value {
    return marked(item0_.clone());
  })]))])), js::both(bio.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", bio.clone())]), js::list(vec![]))));
}

fn foundPost(given167_: Value) -> Value {
  let from168_ = given167_.clone();
  let parts = js::get(from168_.clone(), js::text("parts"));
  let href = js::get(from168_.clone(), js::text("href"));
  let about = js::get(from168_.clone(), js::text("line"));
  return found(js::get(ICONS(), js::text("newspaper")), js::el(js::text("button"), js::object(vec![("class", js::text("found-title")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("words"))]), js::list(vec![js::map(parts.clone(), |item0_: Value, item1_: Value| -> Value {
    return marked(item0_.clone());
  })]))])), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", about.clone())]), js::list(vec![])));
}

fn everyWord(given169_: Value) -> Value {
  let from170_ = given169_.clone();
  let words = js::get(from170_.clone(), js::text("words"));
  let search = js::get(from170_.clone(), js::text("search"));
  return js::list(vec![js::both(js::not(js::get(search.clone(), js::text("asked"))), || note(js::get(ICONS(), js::text("lightbulb")), js::get(words.clone(), js::text("search.fullHint")), js::text(""))), js::both(js::both(js::get(search.clone(), js::text("asked")), || js::same(js::get(js::get(search.clone(), js::text("found")), js::text("length")), js::number(0.0))), || nothing(js::get(ICONS(), js::text("magnifier")), js::get(words.clone(), js::text("search.fullEmpty")))), js::both(js::more(js::get(js::get(search.clone(), js::text("found")), js::text("length")), js::number(0.0)), || js::el(js::text("section"), js::object(vec![("class", js::text("panel"))]), js::list(vec![js::map(js::get(search.clone(), js::text("found")), |item0_: Value, item1_: Value| -> Value {
    return foundPost(item0_.clone());
  })]))), js::both(js::get(search.clone(), js::text("hasMore")), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("disabled", js::get(search.clone(), js::text("loadingMore"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("down"))), js::get(words.clone(), (if js::get(search.clone(), js::text("loadingMore")).truthy() { js::text("common.loading") } else { js::text("longPost.showMore") }))])))]);
}

fn quickly(state: Value) -> Value {
  let from171_ = state.clone();
  let words = js::get(from171_.clone(), js::text("words"));
  let search = js::get(from171_.clone(), js::text("search"));
  let foundPosts = js::get(from171_.clone(), js::text("foundPosts"));
  return js::list(vec![js::both(js::get(search.clone(), js::text("replies")), || heading(js::get(ICONS(), js::text("chats")), js::get(words.clone(), js::text("feed.repliesTitle")), js::text("heading"))), js::both(js::get(search.clone(), js::text("replies")), || (if js::get(js::get(search.clone(), js::text("replies")), js::text("length")).truthy() { js::map(js::get(search.clone(), js::text("replies")), |one: Value, unused1_: Value| -> Value {
    return foundReply(one.clone(), words.clone());
  }) } else { nothing(js::get(ICONS(), js::text("chats")), js::get(words.clone(), js::text("feed.noReplyMatches"))) })), js::el(js::text("section"), js::object(vec![("class", js::text("panel"))]), js::list(vec![heading(js::get(ICONS(), js::text("people")), js::get(words.clone(), js::text("feed.peopleTitle")), js::text("panel-title")), (if js::get(js::get(search.clone(), js::text("people")), js::text("length")).truthy() { js::map(js::get(search.clone(), js::text("people")), |item0_: Value, item1_: Value| -> Value {
    return foundPerson(item0_.clone());
  }) } else { js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("feed.noUserMatches")))]), js::list(vec![])) })])), heading(js::get(ICONS(), js::text("newspaper")), js::get(words.clone(), js::text("feed.postsTitle")), js::text("heading")), (if js::get(foundPosts.clone(), js::text("length")).truthy() { js::map(foundPosts.clone(), |post: Value, index: Value| -> Value {
    return inList(post.clone(), index.clone(), state.clone());
  }) } else { nothing(js::get(ICONS(), js::text("newspaper")), js::get(words.clone(), js::text("render.noPosts"))) })]);
}

fn results(state: Value) -> Value {
  let from172_ = state.clone();
  let words = js::get(from172_.clone(), js::text("words"));
  let search = js::get(from172_.clone(), js::text("search"));
  return js::list(vec![js::both(js::get(state.clone(), js::text("wide")), || js::el(js::text("div"), js::object(vec![("class", js::text("page-top"))]), js::list(vec![inRow(heading(js::get(ICONS(), js::text("magnifier")), js::get(words.clone(), (if js::get(search.clone(), js::text("full")).truthy() { js::text("modules.label.search") } else { js::text("feed.searchResults") })), js::text("heading"))), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("common.close"))), ("title", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("closeSearch")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("cross")))]))]))), js::both(js::get(search.clone(), js::text("asked")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(search.clone(), js::text("title")))]), js::list(vec![]))), js::both(js::get(search.clone(), js::text("asked")), || js::map(js::get(search.clone(), js::text("choices")), |item0_: Value, item1_: Value| -> Value {
    return choices(item0_.clone());
  })), js::both(js::both(js::get(search.clone(), js::text("asked")), || js::get(search.clone(), js::text("full"))), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(search.clone(), js::text("classic"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("magnifier"))), js::get(words.clone(), js::text("search.fullClassic"))]))]))), js::both(js::same(js::get(search.clone(), js::text("status")), js::text("loading")), || nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")))), js::both(js::same(js::get(search.clone(), js::text("status")), js::text("failed")), || js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(ICONS(), js::text("warning")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(search.clone(), js::text("message")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("list")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))]))]))), js::both(js::same(js::get(search.clone(), js::text("status")), js::text("ready")), || (if js::get(search.clone(), js::text("full")).truthy() { everyWord(state.clone()) } else { js::both(js::get(search.clone(), js::text("asked")), || quickly(state.clone())) }))]);
}

fn listedPost(given173_: Value, index: Value, words: Value) -> Value {
  let from174_ = given173_.clone();
  let id = js::get(from174_.clone(), js::text("id"));
  let text = js::get(from174_.clone(), js::text("text"));
  let board = js::get(from174_.clone(), js::text("board"));
  let boardLabel = js::get(from174_.clone(), js::text("boardLabel"));
  let boardIndex = js::get(from174_.clone(), js::text("boardIndex"));
  let by = js::get(from174_.clone(), js::text("by"));
  let answers = js::get(from174_.clone(), js::text("replies"));
  let likes = js::get(from174_.clone(), js::text("likes"));
  let day = js::get(from174_.clone(), js::text("day"));
  return js::el(js::text("article"), js::object(vec![("id", js::glue(js::list(vec![js::text("slip-"), id.clone()]))), ("class", js::glue(js::list(vec![js::text("slip "), js::get(STRIPS(), js::remainder(index.clone(), js::number(3.0)))]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pick")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("slip-top"))]), js::list(vec![scrap(board.clone(), boardIndex.clone()), js::el(js::text("span"), js::object(vec![("class", js::text("slip-name")), ("text", js::fallback(by.clone(), || js::get(words.clone(), js::text("render.removedAccount"))))]), js::list(vec![])), js::both(day.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("slip-time")), ("text", day.clone())]), js::list(vec![])))])), js::el(js::text("p"), js::object(vec![("class", js::text("slip-text")), ("text", text.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("slip-marks"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("text", boardLabel.clone())]), js::list(vec![])), js::both(js::different(likes.clone(), js::nothing()), || slipCount(js::get(ICONS(), js::text("thumbUp")), js::get(words.clone(), js::text("render.like")), likes.clone())), js::both(js::different(answers.clone(), js::nothing()), || slipCount(js::get(ICONS(), js::text("chat")), js::get(words.clone(), js::text("render.replies")), answers.clone()))]))]));
}

fn STAT_ICONS() -> Value {
  return js::object(vec![("threads", js::get(ICONS(), js::text("newspaper"))), ("posts", js::get(ICONS(), js::text("newspaper"))), ("replies", js::get(ICONS(), js::text("chats"))), ("reactionsReceived", js::get(ICONS(), js::text("smile"))), ("likesReceived", js::get(ICONS(), js::text("thumbUp"))), ("likesGiven", js::get(ICONS(), js::text("thumbUp")))]);
}

fn PLACE_LOOKS() -> Value {
  return js::list(vec![js::text("place place-first"), js::text("place place-second"), js::text("place place-third")]);
}

fn listedPerson(given175_: Value) -> Value {
  let from176_ = given175_.clone();
  let name = js::get(from176_.clone(), js::text("name"));
  let href = js::get(from176_.clone(), js::text("href"));
  let rank = js::get(from176_.clone(), js::text("rank"));
  let stats = js::get(from176_.clone(), js::text("stats"));
  let score = js::get(from176_.clone(), js::text("score"));
  let joined = js::get(from176_.clone(), js::text("joined"));
  return js::el(js::text("button"), js::object(vec![("class", js::text("slip person-row")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![(if rank.clone().truthy() { js::el(js::text("span"), js::object(vec![("class", js::fallback(js::get(PLACE_LOOKS(), js::subtract(rank.clone(), js::number(1.0))), || js::text("place"))), ("text", js::glue(js::list(vec![js::text("#"), rank.clone()])))]), js::list(vec![])) } else { icon(js::get(ICONS(), js::text("person"))) }), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("person-name")), ("text", name.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("slip-marks"))]), js::list(vec![js::map(stats.clone(), |stat: Value, unused1_: Value| -> Value {
    return js::el(js::text("span"), js::object(vec![("class", js::text("slip-count"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon slip-icon")), ("text", js::get(STAT_ICONS(), js::get(stat.clone(), js::text("name"))))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("text", js::glue(js::list(vec![js::get(stat.clone(), js::text("count")), js::text(" "), js::get(stat.clone(), js::text("label"))])))]), js::list(vec![]))]));
  })])), js::both(joined.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("text", joined.clone())]), js::list(vec![])))])), js::both(score.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("score"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("stat-count")), ("text", js::get(score.clone(), js::text("count")))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("text", js::get(score.clone(), js::text("label")))]), js::list(vec![]))])))]));
}

fn listBox(given177_: Value) -> Value {
  let from178_ = given177_.clone();
  let label = js::get(from178_.clone(), js::text("label"));
  let button = js::get(from178_.clone(), js::text("button"));
  let text = js::get(from178_.clone(), js::text("text"));
  let most = js::get(from178_.clone(), js::text("most"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", js::text("in-list")), ("type", js::text("search")), ("aria-label", label.clone()), ("placeholder", label.clone()), ("maxlength", most.clone()), ("value", text.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("in-list")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("findInList")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary icon-button box-button")), ("aria-label", button.clone()), ("title", button.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("findInList")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("magnifier")))]))]));
}

fn listRows(given179_: Value) -> Value {
  let from180_ = given179_.clone();
  let words = js::get(from180_.clone(), js::text("words"));
  let listed = js::get(from180_.clone(), js::text("listed"));
  return js::list(vec![js::both(js::get(listed.clone(), js::text("empty")), || nothing(js::get(LIST_ICONS(), js::get(listed.clone(), js::text("kind"))), js::get(listed.clone(), js::text("empty")))), js::both(js::more(js::get(js::get(listed.clone(), js::text("tags")), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::map(js::get(listed.clone(), js::text("tags")), |given181_: Value, unused1_: Value| -> Value {
    let from182_ = given181_.clone();
    let label = js::get(from182_.clone(), js::text("label"));
    let href = js::get(from182_.clone(), js::text("href"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("post-tag post-tag-big")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("tag"))), label.clone()]));
  })]))), js::map(js::get(listed.clone(), js::text("posts")), |one: Value, index: Value| -> Value {
    return listedPost(one.clone(), index.clone(), words.clone());
  }), js::map(js::get(listed.clone(), js::text("people")), |one: Value, unused1_: Value| -> Value {
    return listedPerson(one.clone());
  }), js::both(js::get(listed.clone(), js::text("hasMore")), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary older")), ("disabled", js::get(listed.clone(), js::text("loadingMore"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("loadMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("down"))), js::get(words.clone(), (if js::get(listed.clone(), js::text("loadingMore")).truthy() { js::text("common.loading") } else { js::text("longPost.showMore") }))])))]);
}

fn readingPage(text: Value, words: Value) -> Value {
  return js::el(js::text("article"), js::object(vec![("class", js::text("card reading"))]), js::list(vec![js::both(js::get(text.clone(), js::text("note")), || note(js::get(ICONS(), js::text("warning")), js::get(text.clone(), js::text("note")), js::text(""))), js::both(js::get(text.clone(), js::text("updated")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(text.clone(), js::text("updated")))]), js::list(vec![]))), js::map(js::get(text.clone(), js::text("blocks")), |one: Value, unused1_: Value| -> Value {
    return block(text.clone(), one.clone(), words.clone());
  }), js::both(js::get(text.clone(), js::text("post")), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(text.clone(), js::text("post"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("chat"))), js::get(words.clone(), js::text("publishedPage.discussion"))]))])))]));
}

fn readerPage(state: Value) -> Value {
  let from183_ = state.clone();
  let words = js::get(from183_.clone(), js::text("words"));
  let reader = js::get(from183_.clone(), js::text("reader"));
  return js::list(vec![pageTop(state.clone(), js::get(LIST_ICONS(), js::get(reader.clone(), js::text("kind"))), js::get(reader.clone(), js::text("title"))), js::both(js::same(js::get(reader.clone(), js::text("status")), js::text("loading")), || nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")))), js::both(js::same(js::get(reader.clone(), js::text("status")), js::text("failed")), || js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(ICONS(), js::text("warning")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(reader.clone(), js::text("message")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("post")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))]))]))), (if js::get(reader.clone(), js::text("empty")).truthy() { nothing(js::get(LIST_ICONS(), js::get(reader.clone(), js::text("kind"))), js::get(reader.clone(), js::text("empty"))) } else { js::both(js::get(reader.clone(), js::text("text")), || readingPage(js::get(reader.clone(), js::text("text")), words.clone())) })]);
}

fn listing(state: Value) -> Value {
  let from184_ = state.clone();
  let words = js::get(from184_.clone(), js::text("words"));
  let listed = js::get(from184_.clone(), js::text("listed"));
  return js::list(vec![js::both(js::get(state.clone(), js::text("wide")), || js::el(js::text("div"), js::object(vec![("class", js::text("page-top"))]), js::list(vec![inRow(heading(js::get(LIST_ICONS(), js::get(listed.clone(), js::text("kind"))), js::get(listed.clone(), js::text("title")), js::text("heading"))), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("common.close"))), ("title", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("closeList")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("cross")))]))]))), js::both(js::get(listed.clone(), js::text("find")), || listBox(js::get(listed.clone(), js::text("find")))), js::both(js::get(listed.clone(), js::text("syntax")), || js::el(js::text("div"), js::object(vec![("class", js::text("found-text"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("filter.help")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("code")), ("dir", js::text("ltr")), ("text", js::get(listed.clone(), js::text("syntax")))]), js::list(vec![]))]))), js::map(js::get(listed.clone(), js::text("choices")), |item0_: Value, item1_: Value| -> Value {
    return choices(item0_.clone());
  }), js::both(js::get(listed.clone(), js::text("points")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(listed.clone(), js::text("points")))]), js::list(vec![]))), js::both(js::get(listed.clone(), js::text("ignored")), || note(js::get(ICONS(), js::text("warning")), js::get(listed.clone(), js::text("ignored")), js::text(""))), js::both(js::same(js::get(listed.clone(), js::text("status")), js::text("loading")), || nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")))), js::both(js::same(js::get(listed.clone(), js::text("status")), js::text("failed")), || js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(ICONS(), js::text("warning")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(listed.clone(), js::text("message")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("list")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))]))]))), js::both(js::same(js::get(listed.clone(), js::text("status")), js::text("ready")), || listRows(state.clone())), js::both(js::get(listed.clone(), js::text("members")), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::text("/users")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("people"))), js::get(words.clone(), js::text("userDirectory.allMembers"))]))])))]);
}

fn savedTools(given185_: Value) -> Value {
  let from186_ = given185_.clone();
  let words = js::get(from186_.clone(), js::text("words"));
  let savedList = js::get(from186_.clone(), js::text("savedList"));
  return js::both(savedList.clone(), || js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("feed.savedPrivate")))]), js::list(vec![])), js::both(js::get(savedList.clone(), js::text("makes")), || js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("folders.filterLabel")))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", (if js::same(js::get(savedList.clone(), js::text("folder")), js::nothing()).truthy() { js::text("view picked") } else { js::text("view") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SAVED()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("bookmarks"))), js::get(words.clone(), js::text("folders.allSaved"))])), js::map(js::get(savedList.clone(), js::text("folders")), |given187_: Value, unused1_: Value| -> Value {
    let from188_ = given187_.clone();
    let name = js::get(from188_.clone(), js::text("name"));
    let href = js::get(from188_.clone(), js::text("href"));
    let picked = js::get(from188_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("view picked") } else { js::text("view") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("folder"))), name.clone()]));
  }), js::el(js::text("button"), js::object(vec![("class", js::text("view")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("newFolder")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("plus"))), js::get(words.clone(), js::text("folders.new"))]))]))), js::both(js::get(savedList.clone(), js::text("name")), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("renameFolder")), ("with", js::list(vec![js::get(savedList.clone(), js::text("folder"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("pen"))), js::get(words.clone(), js::text("folders.rename"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("deleteFolder")), ("with", js::list(vec![js::get(savedList.clone(), js::text("folder"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("trash"))), js::get(words.clone(), js::text("folders.delete"))]))]))), js::both(js::different(js::get(savedList.clone(), js::text("find")), js::nothing()), || js::el(js::text("input"), js::object(vec![("class", js::text("box")), ("name", js::text("in-saved")), ("type", js::text("search")), ("aria-label", js::get(words.clone(), js::text("feed.savedSearchLabel"))), ("placeholder", js::get(words.clone(), js::text("feed.savedSearchLabel"))), ("maxlength", js::number(100.0)), ("value", js::get(savedList.clone(), js::text("find"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("in-saved")]))])]))]))]), js::list(vec![])))]));
}

fn folderWindow(given189_: Value) -> Value {
  let from190_ = given189_.clone();
  let words = js::get(from190_.clone(), js::text("words"));
  let naming = js::get(from190_.clone(), js::text("naming"));
  let wide = js::get(from190_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("folders.namePrompt")))]), js::list(vec![])), js::el(js::text("input"), js::object(vec![("class", js::text("box")), ("name", js::text("folder")), ("type", js::text("text")), ("aria-label", js::get(words.clone(), js::text("folders.namePrompt"))), ("maxlength", js::number(40.0)), ("value", js::get(naming.clone(), js::text("text"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("folder")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("saveFolder")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))])), js::both(js::get(naming.clone(), js::text("trouble")), || note(js::get(ICONS(), js::text("warning")), js::get(naming.clone(), js::text("trouble")), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", js::either(js::get(naming.clone(), js::text("busy")), || js::not(js::get(naming.clone(), js::text("fits"))))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("saveFolder")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::get(naming.clone(), js::text("busy")).truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("check")) })), js::get(words.clone(), (if js::get(naming.clone(), js::text("busy")).truthy() { js::text("common.loading") } else { js::text("common.save") }))])), closeButton(js::get(words.clone(), js::text("common.cancel")))]))]));
}

fn shelfWindow(given191_: Value) -> Value {
  let from192_ = given191_.clone();
  let words = js::get(from192_.clone(), js::text("words"));
  let shelf = js::get(from192_.clone(), js::text("shelf"));
  let wide = js::get(from192_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::map(shelf.clone(), |given193_: Value, unused1_: Value| -> Value {
    let from194_ = given193_.clone();
    let id = js::get(from194_.clone(), js::text("id"));
    let name = js::get(from194_.clone(), js::text("name"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("shelve")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("folder"))), name.clone()]));
  })])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![closeButton(js::get(words.clone(), js::text("common.cancel")))]))]));
}

fn notice(given195_: Value, words: Value) -> Value {
  let from196_ = given195_.clone();
  let id = js::get(from196_.clone(), js::text("id"));
  let day = js::get(from196_.clone(), js::text("day"));
  let text = js::get(from196_.clone(), js::text("text"));
  let kind = js::get(from196_.clone(), js::text("kind"));
  let unread = js::get(from196_.clone(), js::text("unread"));
  let ago = js::get(from196_.clone(), js::text("ago"));
  let full = js::get(from196_.clone(), js::text("full"));
  return js::list(vec![js::both(day.clone(), || js::el(js::text("h3"), js::object(vec![("class", js::text("day")), ("text", day.clone())]), js::list(vec![]))), js::el(js::text("button"), js::object(vec![("class", (if unread.clone().truthy() { js::text("notice notice-new") } else { js::text("notice") })), ("aria-label", (if unread.clone().truthy() { js::glue(js::list(vec![js::get(words.clone(), js::text("bell.unreadTag")), js::text(", "), text.clone()])) } else { text.clone() })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openNotice")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![icon((if js::same(kind.clone(), js::text("reply")).truthy() { js::get(ICONS(), js::text("reply")) } else { js::get(ICONS(), js::text("megaphone")) })), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", (if unread.clone().truthy() { js::text("words bold") } else { js::text("words") })), ("text", text.clone())]), js::list(vec![])), js::both(ago.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("time")), ("title", full.clone()), ("text", ago.clone())]), js::list(vec![])))]))]))]);
}

fn notices(state: Value) -> Value {
  let from197_ = state.clone();
  let words = js::get(from197_.clone(), js::text("words"));
  let bell = js::get(from197_.clone(), js::text("bell"));
  if js::same(js::get(bell.clone(), js::text("status")), js::text("loading")).truthy() {
    return nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")));
  }
  if js::same(js::get(bell.clone(), js::text("status")), js::text("failed")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("empty"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(ICONS(), js::text("warning")))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(bell.clone(), js::text("message")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("list")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))]))]));
  }
  if js::not(js::get(bell.clone(), js::text("any"))).truthy() {
    return nothing(js::get(ICONS(), js::text("bell")), js::get(words.clone(), js::text("bell.empty")));
  }
  return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("check")), ("aria-pressed", js::get(bell.clone(), js::text("unreadOnly"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchUnread")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if js::get(bell.clone(), js::text("unreadOnly")).truthy() { js::text("check-box check-on") } else { js::text("check-box") }))]), js::list(vec![js::both(js::get(bell.clone(), js::text("unreadOnly")), || icon(js::get(ICONS(), js::text("check"))))])), js::get(words.clone(), js::text("bell.unreadOnly"))])), js::both(js::get(state.clone(), js::text("unread")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("readAll")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("readAll"))), js::get(words.clone(), js::text("bell.markAllRead"))])))])), js::both(js::same(js::get(js::get(bell.clone(), js::text("rows")), js::text("length")), js::number(0.0)), || nothing(js::get(ICONS(), js::text("check")), js::get(words.clone(), js::text("bell.noUnread")))), js::map(js::get(bell.clone(), js::text("rows")), |row: Value, unused1_: Value| -> Value {
    return notice(row.clone(), words.clone());
  })]);
}

fn bellTitle(given198_: Value, look: Value) -> Value {
  let from199_ = given198_.clone();
  let words = js::get(from199_.clone(), js::text("words"));
  return heading(js::get(ICONS(), js::text("bell")), js::get(words.clone(), js::text("bell.label")), look.clone());
}

fn settingButton(given200_: Value, busy: Value) -> Value {
  let from201_ = given200_.clone();
  let id = js::get(from201_.clone(), js::text("id"));
  let label = js::get(from201_.clone(), js::text("label"));
  let name = js::get(from201_.clone(), js::text("icon"));
  let look = js::get(from201_.clone(), js::text("look"));
  return js::el(js::text("button"), js::object(vec![("class", (if js::same(look.clone(), js::text("primary")).truthy() { js::text("button primary") } else { (if js::same(look.clone(), js::text("danger")).truthy() { js::text("button danger") } else { js::text("button quiet") }) })), ("disabled", busy.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pressSetting")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), name.clone())), label.clone()]));
}

fn settingLine(given202_: Value) -> Value {
  let from203_ = given202_.clone();
  let kind = js::get(from203_.clone(), js::text("kind"));
  let name = js::get(from203_.clone(), js::text("name"));
  let label = js::get(from203_.clone(), js::text("label"));
  let help = js::get(from203_.clone(), js::text("help"));
  let most = js::get(from203_.clone(), js::text("most"));
  let value = js::get(from203_.clone(), js::text("value"));
  let sends = js::get(from203_.clone(), js::text("sends"));
  let placeholder = js::get(from203_.clone(), js::text("placeholder"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", label.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::both(js::both(js::same(kind.clone(), js::text("color")), || value.clone()), || js::el(js::text("div"), js::object(vec![("class", js::text("swatch")), ("style", js::object(vec![("background", value.clone())]))]), js::list(vec![]))), js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", name.clone()), ("type", (if js::same(kind.clone(), js::text("password")).truthy() { js::text("password") } else { js::text("text") })), ("aria-label", label.clone()), ("placeholder", js::fallback(placeholder.clone(), || js::text(""))), ("maxlength", most.clone()), ("value", value.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![name.clone()]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("pressSetting")), ("with", js::list(vec![sends.clone()]))])]))]))]), js::list(vec![]))])), js::both(help.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", help.clone())]), js::list(vec![])))]));
}

fn settingText(given204_: Value) -> Value {
  let from205_ = given204_.clone();
  let kind = js::get(from205_.clone(), js::text("kind"));
  let name = js::get(from205_.clone(), js::text("name"));
  let label = js::get(from205_.clone(), js::text("label"));
  let help = js::get(from205_.clone(), js::text("help"));
  let value = js::get(from205_.clone(), js::text("value"));
  let placeholder = js::get(from205_.clone(), js::text("placeholder"));
  let bare = js::get(from205_.clone(), js::text("bare"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::both(js::not(bare.clone()), || js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", label.clone())]), js::list(vec![]))), js::el(js::text("textarea"), js::object(vec![("class", (if js::same(kind.clone(), js::text("code")).truthy() { js::text("box write-box code") } else { js::text("box write-box") })), ("name", name.clone()), ("aria-label", label.clone()), ("placeholder", js::fallback(placeholder.clone(), || js::text(""))), ("value", value.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![])), js::both(help.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", help.clone())]), js::list(vec![])))]));
}

fn settingSwitch(given206_: Value, busy: Value) -> Value {
  let from207_ = given206_.clone();
  let id = js::get(from207_.clone(), js::text("id"));
  let label = js::get(from207_.clone(), js::text("label"));
  let on = js::get(from207_.clone(), js::text("on"));
  let help = js::get(from207_.clone(), js::text("help"));
  let off = js::get(from207_.clone(), js::text("off"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("check")), ("aria-pressed", on.clone()), ("disabled", js::either(busy.clone(), || off.clone())), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("flipSetting")), ("with", js::list(vec![id.clone(), js::not(on.clone())]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if on.clone().truthy() { js::text("check-box check-on") } else { js::text("check-box") }))]), js::list(vec![js::both(on.clone(), || icon(js::get(ICONS(), js::text("check"))))])), js::el(js::text("span"), js::object(vec![("class", js::text("grow start")), ("text", label.clone())]), js::list(vec![]))])), js::both(help.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", help.clone())]), js::list(vec![])))]));
}

fn settingChoice(given208_: Value, busy: Value) -> Value {
  let from209_ = given208_.clone();
  let id = js::get(from209_.clone(), js::text("id"));
  let label = js::get(from209_.clone(), js::text("label"));
  let options = js::get(from209_.clone(), js::text("options"));
  let help = js::get(from209_.clone(), js::text("help"));
  let adds = js::get(from209_.clone(), js::text("adds"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::both(label.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", label.clone())]), js::list(vec![]))), js::el(js::text("div"), js::object(vec![("class", js::text("views")), ("aria-label", js::fallback(label.clone(), || js::text("")))]), js::list(vec![js::map(options.clone(), |given210_: Value, unused1_: Value| -> Value {
    let from211_ = given210_.clone();
    let value = js::get(from211_.clone(), js::text("value"));
    let name = js::get(from211_.clone(), js::text("label"));
    let picked = js::get(from211_.clone(), js::text("picked"));
    let color = js::get(from211_.clone(), js::text("color"));
    let letter = js::get(from211_.clone(), js::text("icon"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("view picked") } else { js::text("view") })), ("aria-pressed", picked.clone()), ("disabled", busy.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("chooseSetting")), ("with", js::list(vec![id.clone(), value.clone()]))])]))]))]), js::list(vec![(if color.clone().truthy() { js::el(js::text("div"), js::object(vec![("class", js::text("swatch swatch-small")), ("style", js::object(vec![("background", color.clone())]))]), js::list(vec![])) } else { countIcon((if letter.clone().truthy() { js::get(ICONS(), letter.clone()) } else { (if picked.clone().truthy() { js::get(ICONS(), js::text("check")) } else { (if adds.clone().truthy() { js::get(ICONS(), js::text("plus")) } else { js::get(ICONS(), js::text("box")) }) }) })) }), name.clone()]));
  })])), js::both(help.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", help.clone())]), js::list(vec![])))]));
}

fn settingRow(given212_: Value, busy: Value) -> Value {
  let from213_ = given212_.clone();
  let name = js::get(from213_.clone(), js::text("icon"));
  let picture = js::get(from213_.clone(), js::text("picture"));
  let title = js::get(from213_.clone(), js::text("title"));
  let about = js::get(from213_.clone(), js::text("about"));
  let help = js::get(from213_.clone(), js::text("help"));
  let href = js::get(from213_.clone(), js::text("href"));
  let all = js::get(from213_.clone(), js::text("buttons"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("setting-row"))]), js::list(vec![(if picture.clone().truthy() { js::el(js::text("img"), js::object(vec![("class", js::text("setting-picture")), ("src", picture.clone()), ("alt", js::text(""))]), js::list(vec![])) } else { icon(js::get(ICONS(), name.clone())) }), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![(if href.clone().truthy() { js::el(js::text("button"), js::object(vec![("class", js::text("found-title")), ("text", title.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![])) } else { js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", title.clone())]), js::list(vec![])) }), js::both(about.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", about.clone())]), js::list(vec![]))), js::both(help.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", help.clone())]), js::list(vec![])))])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::map(all.clone(), |one: Value, unused1_: Value| -> Value {
    return settingButton(one.clone(), busy.clone());
  })]))]));
}

fn settingItem(item: Value, busy: Value, given214_: Value) -> Value {
  let from215_ = given214_.clone();
  let words = js::get(from215_.clone(), js::text("words"));
  let me = js::get(from215_.clone(), js::text("me"));
  let from216_ = item.clone();
  let kind = js::get(from216_.clone(), js::text("kind"));
  let text = js::get(from216_.clone(), js::text("text"));
  let label = js::get(from216_.clone(), js::text("label"));
  if js::same(kind.clone(), js::text("text")).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::fallback(js::get(item.clone(), js::text("look")), || js::text(""))), ("text", text.clone())]), js::list(vec![]));
  }
  if js::same(kind.clone(), js::text("title")).truthy() {
    return js::el(js::text("h3"), js::object(vec![("class", js::text("bold")), ("text", text.clone())]), js::list(vec![]));
  }
  if js::same(kind.clone(), js::text("loading")).truthy() {
    return js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![]));
  }
  if js::same(kind.clone(), js::text("failed")).truthy() {
    return aside(js::get(ICONS(), js::text("warning")), text.clone(), js::text("note-red"), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("reload")), ("with", js::list(vec![js::text("post")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("refresh"))), js::get(words.clone(), js::text("common.retry"))])));
  }
  if js::same(kind.clone(), js::text("warning")).truthy() {
    return aside(js::get(ICONS(), js::text("warning")), text.clone(), js::text(""), js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("swatch")), ("style", js::object(vec![("background", js::get(item.clone(), js::text("color")))]))]), js::list(vec![])), settingButton(js::get(item.clone(), js::text("button")), busy.clone())])));
  }
  if js::same(kind.clone(), js::text("step")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", (if js::get(item.clone(), js::text("done")).truthy() { js::text("icon agreed") } else { js::text("icon muted") })), ("text", (if js::get(item.clone(), js::text("done")).truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("box")) }))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", (if js::get(item.clone(), js::text("done")).truthy() { js::text("grow") } else { js::text("grow muted") })), ("text", text.clone())]), js::list(vec![]))]));
  }
  if js::same(kind.clone(), js::text("quote")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("quote"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("quote-strip"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("quote-text"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("words")), ("text", text.clone())]), js::list(vec![]))]))]));
  }
  if js::same(kind.clone(), js::text("switch")).truthy() {
    return settingSwitch(item.clone(), busy.clone());
  }
  if js::same(kind.clone(), js::text("choice")).truthy() {
    return settingChoice(item.clone(), busy.clone());
  }
  if js::either(js::same(kind.clone(), js::text("text-box")), || js::same(kind.clone(), js::text("code"))).truthy() {
    return settingText(item.clone());
  }
  if js::same(kind.clone(), js::text("buttons")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::map(js::get(item.clone(), js::text("buttons")), |one: Value, unused1_: Value| -> Value {
      return settingButton(one.clone(), busy.clone());
    })]));
  }
  if js::same(kind.clone(), js::text("row")).truthy() {
    return settingRow(item.clone(), busy.clone());
  }
  if js::same(kind.clone(), js::text("face")).truthy() {
    return js::both(me.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![avatar(me.clone(), js::text("avatar-big")), js::el(js::text("p"), js::object(vec![("class", js::text("muted small grow")), ("text", text.clone())]), js::list(vec![]))])));
  }
  if js::same(kind.clone(), js::text("code-to-scan")).truthy() {
    return js::el(js::text("img"), js::object(vec![("class", js::text("to-scan")), ("src", js::get(item.clone(), js::text("address"))), ("alt", label.clone())]), js::list(vec![]));
  }
  if js::same(kind.clone(), js::text("outside")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("title", js::get(words.clone(), js::text("account.answerThere"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openOutside")), ("with", js::list(vec![js::get(item.clone(), js::text("href"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("open"))), label.clone()]))]));
  }
  if js::same(kind.clone(), js::text("copy")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", label.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("code-block"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("words code")), ("dir", js::text("ltr")), ("text", text.clone())]), js::list(vec![]))])), js::both(js::not(js::get(item.clone(), js::text("bare"))), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copySetting")), ("with", js::list(vec![text.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("copy"))), js::get(words.clone(), js::text("render.copyCode"))]))])))]));
  }
  return settingLine(item.clone());
}

fn settingPanel(given217_: Value, state: Value) -> Value {
  let from218_ = given217_.clone();
  let name = js::get(from218_.clone(), js::text("icon"));
  let title = js::get(from218_.clone(), js::text("title"));
  let about = js::get(from218_.clone(), js::text("note"));
  let items = js::get(from218_.clone(), js::text("items"));
  let busy = js::get(from218_.clone(), js::text("busy"));
  let said = js::get(from218_.clone(), js::text("said"));
  let good = js::get(from218_.clone(), js::text("good"));
  return js::el(js::text("section"), js::object(vec![("class", (if js::get(state.clone(), js::text("wide")).truthy() { js::text("panel panel-wide") } else { js::text("panel panel-wide panel-narrow") })), ("aria-label", title.clone())]), js::list(vec![heading(js::get(ICONS(), name.clone()), title.clone(), js::text("panel-title")), js::both(about.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", about.clone())]), js::list(vec![]))), js::map(items.clone(), |item: Value, unused1_: Value| -> Value {
    return settingItem(item.clone(), busy.clone(), state.clone());
  }), js::both(busy.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("said"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("loader"))), js::get(js::get(state.clone(), js::text("words")), js::text("common.loading"))]))), js::both(said.clone(), || note((if good.clone().truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("warning")) }), said.clone(), (if good.clone().truthy() { js::text("") } else { js::text("note-red") })))]));
}

fn modNotices(state: Value) -> Value {
  return js::map(js::get(state.clone(), js::text("notices")), |panel: Value, unused1_: Value| -> Value {
    return settingPanel(panel.clone(), state.clone());
  });
}

fn settingsPage(state: Value) -> Value {
  return js::list(vec![pageTop(state.clone(), js::get(ICONS(), js::get(js::get(state.clone(), js::text("group")), js::text("icon"))), js::get(js::get(state.clone(), js::text("group")), js::text("title"))), js::map(js::get(js::get(state.clone(), js::text("group")), js::text("panels")), |panel: Value, unused1_: Value| -> Value {
    return settingPanel(panel.clone(), state.clone());
  })]);
}

fn settingGroups(state: Value) -> Value {
  let from219_ = state.clone();
  let words = js::get(from219_.clone(), js::text("words"));
  let from220_ = js::get(from219_.clone(), js::text("settings"));
  let find = js::get(from220_.clone(), js::text("find"));
  let groups = js::get(from220_.clone(), js::text("groups"));
  let hits = js::get(from220_.clone(), js::text("found"));
  return js::list(vec![js::both(js::get(state.clone(), js::text("wide")), || js::el(js::text("div"), js::object(vec![("class", js::text("page-top"))]), js::list(vec![inRow(heading(js::get(ICONS(), js::text("sliders")), js::get(words.clone(), js::text("common.settings")), (if js::same(js::get(state.clone(), js::text("room")), js::text("three")).truthy() { js::text("pile-title") } else { js::text("heading") }))), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("common.close"))), ("title", js::get(words.clone(), js::text("common.close"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("back")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("cross")))]))]))), js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![icon(js::get(ICONS(), js::text("magnifier"))), js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", js::text("find-setting")), ("type", js::text("search")), ("aria-label", js::get(words.clone(), js::text("settings.filterLabel"))), ("placeholder", js::get(words.clone(), js::text("settings.filterLabel"))), ("maxlength", js::number(60.0)), ("value", find.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("find-setting")]))])]))]))]), js::list(vec![]))])), js::both(js::both(hits.clone(), || js::same(js::get(hits.clone(), js::text("length")), js::number(0.0))), || nothing(js::get(ICONS(), js::text("magnifier")), js::get(words.clone(), js::text("settings.filterEmpty")))), (if hits.clone().truthy() { js::map(hits.clone(), |given221_: Value, unused1_: Value| -> Value {
    let from222_ = given221_.clone();
    let group = js::get(from222_.clone(), js::text("group"));
    let name = js::get(from222_.clone(), js::text("icon"));
    let title = js::get(from222_.clone(), js::text("title"));
    let about = js::get(from222_.clone(), js::text("about"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("slip person-row")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openGroup")), ("with", js::list(vec![group.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), name.clone())), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold start")), ("text", title.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", about.clone())]), js::list(vec![]))]))]));
  }) } else { js::map(groups.clone(), |given223_: Value, unused1_: Value| -> Value {
    let from224_ = given223_.clone();
    let key = js::get(from224_.clone(), js::text("key"));
    let name = js::get(from224_.clone(), js::text("icon"));
    let title = js::get(from224_.clone(), js::text("title"));
    let picked = js::get(from224_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("slip person-row slip-open") } else { js::text("slip person-row") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openGroup")), ("with", js::list(vec![key.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), name.clone())), js::el(js::text("span"), js::object(vec![("class", js::text("grow bold start")), ("text", title.clone())]), js::list(vec![])), icon((if js::get(state.clone(), js::text("rightToLeft")).truthy() { js::get(ICONS(), js::text("back")) } else { js::get(ICONS(), js::text("forward")) }))]));
  }) })]);
}

fn online(given225_: Value) -> Value {
  let from226_ = given225_.clone();
  let words = js::get(from226_.clone(), js::text("words"));
  let here = js::get(from226_.clone(), js::text("online"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("online"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("online-title"))]), js::list(vec![icon(js::get(ICONS(), js::text("people"))), js::el(js::text("h2"), js::object(vec![("class", js::text("bold grow")), ("text", js::get(words.clone(), js::text("online.heading")))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("online-count")), ("text", js::get(here.clone(), js::text("count")))]), js::list(vec![]))])), js::el(js::text("p"), js::object(vec![("class", js::text("online-note")), ("text", js::get(words.clone(), js::text("online.note")))]), js::list(vec![])), js::map(js::get(here.clone(), js::text("groups")), |given227_: Value, unused1_: Value| -> Value {
    let from228_ = given227_.clone();
    let heading = js::get(from228_.clone(), js::text("heading"));
    let names = js::get(from228_.clone(), js::text("names"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("online-group"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", heading.clone())]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("online-names"))]), js::list(vec![js::map(names.clone(), |name: Value, unused1_: Value| -> Value {
      return js::el(js::text("button"), js::object(vec![("class", js::text("online-name")), ("text", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openMember")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![]));
    })]))]));
  }), js::both(js::get(here.clone(), js::text("more")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(here.clone(), js::text("more")))]), js::list(vec![])))]));
}

fn footer(given229_: Value) -> Value {
  let from230_ = given229_.clone();
  let words = js::get(from230_.clone(), js::text("words"));
  let can = js::get(from230_.clone(), js::text("can"));
  let links = js::get(from230_.clone(), js::text("links"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("footer"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("center")), ("text", js::get(words.clone(), js::text("shell.footer")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("footer-links"))]), js::list(vec![js::map(links.clone(), |given231_: Value, unused1_: Value| -> Value {
    let from232_ = given231_.clone();
    let name = js::get(from232_.clone(), js::text("name"));
    let href = js::get(from232_.clone(), js::text("href"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("footer-link")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![countIcon(js::get(FOOTER_ICONS(), name.clone())), js::el(js::text("span"), js::object(vec![("class", js::text("footer-word")), ("text", js::get(words.clone(), js::get(FOOTER_WORDS(), name.clone())))]), js::list(vec![]))]));
  }), js::both(js::get(can.clone(), js::text("feed")), || js::el(js::text("button"), js::object(vec![("class", js::text("footer-link")), ("title", js::get(words.clone(), js::text("render.copyLink"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyFeed")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("rss"))), js::el(js::text("span"), js::object(vec![("class", js::text("footer-word")), ("text", js::text("RSS"))]), js::list(vec![]))])))]))]));
}

fn boardOf(given233_: Value) -> Value {
  let from234_ = given233_.clone();
  let boards = js::get(from234_.clone(), js::text("boards"));
  let board = js::get(from234_.clone(), js::text("board"));
  return js::find(boards.clone(), |given235_: Value, unused1_: Value| -> Value {
    let from236_ = given235_.clone();
    let id = js::get(from236_.clone(), js::text("id"));
    return js::same(id.clone(), board.clone());
  });
}

fn newPost(given237_: Value, look: Value) -> Value {
  let from238_ = given237_.clone();
  let words = js::get(from238_.clone(), js::text("words"));
  let me = js::get(from238_.clone(), js::text("me"));
  let board = js::get(from238_.clone(), js::text("board"));
  return js::both(me.clone(), || js::el(js::text("button"), js::object(vec![("class", js::glue(js::list(vec![js::text("button primary "), look.clone()]))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("startPost")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::same(board.clone(), js::text("suggestions")).truthy() { js::get(ICONS(), js::text("lightbulb")) } else { js::get(ICONS(), js::text("pen")) })), js::get(words.clone(), (if js::same(board.clone(), js::text("suggestions")).truthy() { js::text("composer.shareSuggestion") } else { js::text("composer.startConversation") }))])));
}

fn happened(state: Value) -> Value {
  return js::list(vec![modNotices(state.clone()), js::both(js::get(state.clone(), js::text("said")), || note(js::get(ICONS(), js::text("check")), js::get(state.clone(), js::text("said")), js::text(""))), js::both(js::get(state.clone(), js::text("trouble")), || note(js::get(ICONS(), js::text("warning")), js::get(state.clone(), js::text("trouble")), js::text("note-red")))]);
}

fn listName(state: Value) -> Value {
  let here = boardOf(state.clone());
  if here.clone().truthy() {
    return js::object(vec![("letter", boardIcon(js::get(here.clone(), js::text("id")))), ("label", js::get(here.clone(), js::text("label")))]);
  }
  if js::get(state.clone(), js::text("saved")).truthy() {
    return js::object(vec![("letter", js::get(ICONS(), js::text("bookmarks"))), ("label", js::get(js::get(state.clone(), js::text("words")), js::text("nav.savedPosts")))]);
  }
  return (if js::get(state.clone(), js::text("mine")).truthy() { js::object(vec![("letter", js::get(ICONS(), js::text("list"))), ("label", js::get(js::get(state.clone(), js::text("words")), js::text("feed.myPosts")))]) } else { js::object(vec![("letter", js::get(ICONS(), js::text("activity"))), ("label", js::get(js::get(state.clone(), js::text("words")), js::text("feed.recentActivity")))]) });
}

fn LEVEL_ICONS() -> Value {
  return js::object(vec![("normal", js::get(ICONS(), js::text("bell"))), ("first", js::get(ICONS(), js::text("newspaper"))), ("watch", js::get(ICONS(), js::text("chats"))), ("mute", js::get(ICONS(), js::text("quietBell")))]);
}

fn watching(given239_: Value) -> Value {
  let from240_ = given239_.clone();
  let onBoard = js::get(from240_.clone(), js::text("onBoard"));
  let words = js::get(from240_.clone(), js::text("words"));
  let wide = js::get(from240_.clone(), js::text("wide"));
  let watch = js::both(onBoard.clone(), || js::get(onBoard.clone(), js::text("watching")));
  if js::not(watch.clone()).truthy() {
    return js::nothing();
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("watching"))]), js::list(vec![js::both(js::get(watch.clone(), js::text("level")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("aria-expanded", (if js::get(watch.clone(), js::text("open")).truthy() { js::text("true") } else { js::text("false") })), ("disabled", js::get(watch.clone(), js::text("busy"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openWatching")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::get(watch.clone(), js::text("busy")).truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(LEVEL_ICONS(), js::get(watch.clone(), js::text("level"))) })), js::el(js::text("span"), js::object(vec![("text", js::glue(js::list(vec![js::get(words.clone(), js::text("boardWatch.label")), js::text(" "), js::get(watch.clone(), js::text("name"))])))]), js::list(vec![])), countIcon((if js::get(watch.clone(), js::text("open")).truthy() { js::get(ICONS(), js::text("up")) } else { js::get(ICONS(), js::text("down")) }))]))), js::both(js::get(watch.clone(), js::text("open")), || js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::map(js::get(watch.clone(), js::text("choices")), |given241_: Value, unused1_: Value| -> Value {
    let from242_ = given241_.clone();
    let id = js::get(from242_.clone(), js::text("id"));
    let label = js::get(from242_.clone(), js::text("label"));
    let picked = js::get(from242_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", js::glue(js::list(vec![js::text("view "), (if picked.clone().truthy() { js::text("picked") } else { js::text("") }), js::text(" "), (if wide.clone().truthy() { js::text("") } else { js::text("view-narrow") })]))), ("aria-pressed", (if picked.clone().truthy() { js::text("true") } else { js::text("false") })), ("disabled", js::get(watch.clone(), js::text("busy"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("watchBoard")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![countIcon(js::get(LEVEL_ICONS(), id.clone())), label.clone()]));
  })]))), js::both(js::get(watch.clone(), js::text("said")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("role", js::text("status")), ("text", js::get(watch.clone(), js::text("said")))]), js::list(vec![])))]));
}

fn tile(given243_: Value) -> Value {
  let from244_ = given243_.clone();
  let href = js::get(from244_.clone(), js::text("href"));
  let src = js::get(from244_.clone(), js::text("src"));
  let title = js::get(from244_.clone(), js::text("title"));
  let about = js::get(from244_.clone(), js::text("about"));
  let author = js::get(from244_.clone(), js::text("author"));
  return js::el(js::text("button"), js::object(vec![("class", js::text("tile")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("img"), js::object(vec![("class", js::text("tile-picture")), ("src", src.clone()), ("alt", about.clone())]), js::list(vec![])), js::both(title.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("tile-title")), ("text", title.clone())]), js::list(vec![]))), js::both(author.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("tile-author")), ("text", author.clone())]), js::list(vec![])))]));
}

fn showcase(given245_: Value) -> Value {
  let from246_ = given245_.clone();
  let onBoard = js::get(from246_.clone(), js::text("onBoard"));
  let words = js::get(from246_.clone(), js::text("words"));
  let gallery = js::both(onBoard.clone(), || js::get(onBoard.clone(), js::text("gallery")));
  if js::not(gallery.clone()).truthy() {
    return js::nothing();
  }
  let from247_ = gallery.clone();
  let status = js::get(from247_.clone(), js::text("status"));
  let items = js::get(from247_.clone(), js::text("items"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("images")), js::get(words.clone(), js::text("traditions.galleryTitle")), js::text("panel-title")), (if js::get(items.clone(), js::text("length")).truthy() { js::el(js::text("div"), js::object(vec![("class", js::text("tiles"))]), js::list(vec![js::map(items.clone(), |item: Value, unused1_: Value| -> Value {
    return tile(item.clone());
  })])) } else { js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), (if js::same(status.clone(), js::text("loading")).truthy() { js::text("common.loading") } else { (if js::same(status.clone(), js::text("failed")).truthy() { js::text("traditions.galleryLoadFailed") } else { js::text("traditions.galleryEmpty") }) })))]), js::list(vec![])) })]));
}

fn quietIdeas(given248_: Value) -> Value {
  let from249_ = given248_.clone();
  let onBoard = js::get(from249_.clone(), js::text("onBoard"));
  let words = js::get(from249_.clone(), js::text("words"));
  return js::both(js::both(onBoard.clone(), || js::get(onBoard.clone(), js::text("ideas"))), || js::el(js::text("section"), js::object(vec![("class", js::text("panel panel-wide"))]), js::list(vec![heading(js::get(ICONS(), js::text("lightbulb")), js::get(words.clone(), js::text("quietBoard.title")), js::text("bold")), js::map(js::get(onBoard.clone(), js::text("ideas")), |idea: Value, unused1_: Value| -> Value {
    return js::el(js::text("div"), js::object(vec![("class", js::text("list-item"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("text", js::text("•"))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", idea.clone())]), js::list(vec![]))]));
  })])));
}

fn content(state: Value) -> Value {
  let from250_ = state.clone();
  let board = js::get(from250_.clone(), js::text("board"));
  let wide = js::get(from250_.clone(), js::text("wide"));
  if js::either(js::get(state.clone(), js::text("thread")), || js::get(state.clone(), js::text("profile"))).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), (if js::get(state.clone(), js::text("profile")).truthy() { memberPage(state.clone()) } else { page(state.clone()) }), footer(state.clone())]));
  }
  if js::get(state.clone(), js::text("reader")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), readerPage(state.clone()), footer(state.clone())]));
  }
  if js::get(state.clone(), js::text("group")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), settingsPage(state.clone()), footer(state.clone())]));
  }
  if js::get(state.clone(), js::text("settings")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), settingGroups(state.clone()), footer(state.clone())]));
  }
  if js::get(state.clone(), js::text("search")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), js::both(js::not(wide.clone()), || js::list(vec![findBox(state.clone()), lately(state.clone())])), results(state.clone()), footer(state.clone())]));
  }
  if js::get(state.clone(), js::text("listed")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), listing(state.clone()), footer(state.clone())]));
  }
  if js::get(state.clone(), js::text("bell")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), js::both(wide.clone(), || bellTitle(state.clone(), js::text("heading"))), notices(state.clone()), footer(state.clone())]));
  }
  let here = boardOf(state.clone());
  let from251_ = listName(state.clone());
  let letter = js::get(from251_.clone(), js::text("letter"));
  let label = js::get(from251_.clone(), js::text("label"));
  let own = js::either(js::get(state.clone(), js::text("mine")), || js::get(state.clone(), js::text("saved")));
  return js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), js::both(here.clone(), || note(boardIcon(js::get(here.clone(), js::text("id"))), js::get(here.clone(), js::text("blurb")), js::text(""))), watching(state.clone()), js::both(js::both(js::not(here.clone()), || js::not(own.clone())), || js::el(js::text("div"), js::object(vec![("class", js::text("opening"))]), js::list(vec![hello(state.clone()), introduction(state.clone()), js::both(wide.clone(), || door(state.clone())), greeting(state.clone())]))), js::both(js::not(wide.clone()), || newPost(state.clone(), js::text(""))), js::el(js::text("div"), js::object(vec![("class", js::text("list-top"))]), js::list(vec![inRow(heading(letter.clone(), label.clone(), (if wide.clone().truthy() { js::text("heading") } else { js::text("pile-title") }))), js::both(js::both(js::not(own.clone()), || js::different(board.clone(), js::text("suggestions"))), || views(state.clone()))])), showcase(state.clone()), savedTools(state.clone()), posts_(state.clone()), quietIdeas(state.clone()), footer(state.clone())]));
}

fn sideItem(letter: Value, label: Value, picked: Value, href: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("side-item side-picked") } else { js::text("side-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon side-icon")), ("text", letter.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", label.clone())]), js::list(vec![]))]));
}

fn sideBell(given252_: Value, picked: Value) -> Value {
  let from253_ = given252_.clone();
  let words = js::get(from253_.clone(), js::text("words"));
  let unread = js::get(from253_.clone(), js::text("unread"));
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("side-item side-picked") } else { js::text("side-item") })), ("aria-label", (if unread.clone().truthy() { js::get(unread.clone(), js::text("label")) } else { js::get(words.clone(), js::text("bell.label")) })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![BELL()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon side-icon")), ("text", js::get(ICONS(), js::text("bell")))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", js::get(words.clone(), js::text("shell.alertsShort")))]), js::list(vec![])), js::both(unread.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("badge")), ("text", js::get(unread.clone(), js::text("count")))]), js::list(vec![])))]));
}

fn scrap(id: Value, index: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::glue(js::list(vec![js::text("scrap "), js::get(SCRAPS(), js::remainder(index.clone(), js::get(SCRAPS(), js::text("length"))))])))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon scrap-icon")), ("text", boardIcon(id.clone()))]), js::list(vec![]))]));
}

fn sideBoard(given254_: Value, index: Value, picked: Value) -> Value {
  let from255_ = given254_.clone();
  let id = js::get(from255_.clone(), js::text("id"));
  let label = js::get(from255_.clone(), js::text("label"));
  let blurb = js::get(from255_.clone(), js::text("blurb"));
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("side-item side-picked") } else { js::text("side-item") })), ("title", blurb.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openBoard")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![scrap(id.clone(), index.clone()), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", label.clone())]), js::list(vec![]))]));
}

fn brand(given256_: Value) -> Value {
  let from257_ = given256_.clone();
  let words = js::get(from257_.clone(), js::text("words"));
  return js::el(js::text("button"), js::object(vec![("class", js::text("brand")), ("aria-label", js::glue(js::list(vec![js::get(words.clone(), js::text("shell.brand")), js::text(", "), js::get(words.clone(), js::text("forums.title"))]))), ("title", js::get(words.clone(), js::text("forums.title"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("showForums")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("brand-mark"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("brand-letter")), ("text", js::get(ICONS(), js::text("mark")))]), js::list(vec![]))])), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", js::get(words.clone(), js::text("shell.brand")))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("icon muted")), ("text", js::get(ICONS(), js::text("down")))]), js::list(vec![]))]));
}

fn theme(given258_: Value) -> Value {
  let from259_ = given258_.clone();
  let words = js::get(from259_.clone(), js::text("words"));
  let dark = js::get(from259_.clone(), js::text("dark"));
  let name = js::get(words.clone(), (if dark.clone().truthy() { js::text("theme.switchToLight") } else { js::text("theme.switchToDark") }));
  return js::el(js::text("button"), js::object(vec![("class", js::text("button secondary icon-button")), ("aria-label", name.clone()), ("title", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchTheme")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon((if dark.clone().truthy() { js::get(ICONS(), js::text("moon")) } else { js::get(ICONS(), js::text("sun")) }))]));
}

fn sidebar(state: Value) -> Value {
  let from260_ = state.clone();
  let words = js::get(from260_.clone(), js::text("words"));
  let boards = js::get(from260_.clone(), js::text("boards"));
  let board = js::get(from260_.clone(), js::text("board"));
  let search = js::get(from260_.clone(), js::text("search"));
  let room = js::get(from260_.clone(), js::text("room"));
  let can = js::get(from260_.clone(), js::text("can"));
  let mine = js::get(from260_.clone(), js::text("mine"));
  let saved = js::get(from260_.clone(), js::text("saved"));
  let me = js::get(from260_.clone(), js::text("me"));
  let menu = js::get(from260_.clone(), js::text("menu"));
  let bell = js::get(from260_.clone(), js::text("bell"));
  let listed = js::get(from260_.clone(), js::text("listed"));
  let reader = js::get(from260_.clone(), js::text("reader"));
  let group = js::get(from260_.clone(), js::text("group"));
  let list = js::both(js::not(reader.clone()), || js::either(js::same(room.clone(), js::text("three")), || js::not(js::either(js::either(js::get(state.clone(), js::text("thread")), || js::get(state.clone(), js::text("profile"))), || group.clone()))));
  let inFront = js::both(js::both(js::both(js::both(js::not(search.clone()), || js::not(bell.clone())), || js::not(listed.clone())), || js::not(js::get(state.clone(), js::text("settings")))), || list.clone());
  return js::el(js::text("div"), js::object(vec![("class", js::text("side"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("side-top"))]), js::list(vec![brand(state.clone()), findBox(state.clone()), lately(state.clone()), newPost(state.clone(), js::text(""))])), js::el(js::text("nav"), js::object(vec![("class", js::text("side-list")), ("aria-label", js::get(words.clone(), js::text("nav.browse")))]), js::list(vec![sideItem(js::get(ICONS(), js::text("home")), js::get(words.clone(), js::text("feed.recentActivity")), js::both(js::both(js::both(inFront.clone(), || js::same(board.clone(), js::nothing())), || js::not(mine.clone())), || js::not(saved.clone())), HOME()), js::both(js::get(can.clone(), js::text("mine")), || sideItem(js::get(ICONS(), js::text("list")), js::get(words.clone(), js::text("shell.myPosts")), js::both(inFront.clone(), || mine.clone()), js::text("/mine"))), js::both(js::both(me.clone(), || js::get(can.clone(), js::text("saved"))), || sideItem(js::get(ICONS(), js::text("bookmarks")), js::get(words.clone(), js::text("nav.savedPosts")), js::both(inFront.clone(), || saved.clone()), SAVED())), js::both(js::get(can.clone(), js::text("alerts")), || sideBell(state.clone(), js::both(bell.clone(), || list.clone()))), js::both(js::more(js::get(boards.clone(), js::text("length")), js::number(0.0)), || js::el(js::text("p"), js::object(vec![("class", js::text("side-title")), ("text", js::get(words.clone(), js::text("nav.boards")))]), js::list(vec![]))), js::map(boards.clone(), |one: Value, index: Value| -> Value {
    return sideBoard(one.clone(), index.clone(), js::both(inFront.clone(), || js::same(board.clone(), js::get(one.clone(), js::text("id")))));
  }), js::both(js::more(js::get(places(state.clone()), js::text("length")), js::number(0.0)), || js::el(js::text("p"), js::object(vec![("class", js::text("side-title")), ("text", js::get(words.clone(), js::text("nav.browse")))]), js::list(vec![]))), js::map(places(state.clone()), |given261_: Value, unused1_: Value| -> Value {
    let from262_ = given261_.clone();
    let letter = js::get(from262_.clone(), js::text("icon"));
    let word = js::get(from262_.clone(), js::text("word"));
    let href = js::get(from262_.clone(), js::text("href"));
    let kind = js::get(from262_.clone(), js::text("kind"));
    return sideItem(letter.clone(), js::get(words.clone(), word.clone()), (if reader.clone().truthy() { js::same(js::get(reader.clone(), js::text("kind")), kind.clone()) } else { js::is_truthy(js::both(js::both(listed.clone(), || list.clone()), || js::same(js::get(listed.clone(), js::text("kind")), kind.clone()))) }), href.clone());
  }), js::map(js::get(state.clone(), js::text("menuLinks")), |given263_: Value, unused1_: Value| -> Value {
    let from264_ = given263_.clone();
    let label = js::get(from264_.clone(), js::text("label"));
    let href = js::get(from264_.clone(), js::text("href"));
    return sideItem(js::get(ICONS(), js::text("link")), label.clone(), js::no(), href.clone());
  }), js::el(js::text("button"), js::object(vec![("class", (if js::either(js::get(state.clone(), js::text("settings")), || group.clone()).truthy() { js::text("side-item side-picked") } else { js::text("side-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openSettings")), ("with", js::list(vec![js::text("")]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon side-icon")), ("text", js::get(ICONS(), js::text("sliders")))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("grow")), ("text", js::get(words.clone(), js::text("common.settings")))]), js::list(vec![]))])), js::both(js::get(state.clone(), js::text("online")), || js::el(js::text("div"), js::object(vec![("class", js::text("side-online"))]), js::list(vec![online(state.clone())])))])), js::el(js::text("div"), js::object(vec![("class", js::text("side-foot"))]), js::list(vec![(if me.clone().truthy() { js::el(js::text("button"), js::object(vec![("class", (if js::same(menu.clone(), js::text("me")).truthy() { js::text("side-item side-picked grow") } else { js::text("side-item grow") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("me")]))])]))]))]), js::list(vec![avatar(me.clone(), js::text("avatar-slip")), js::el(js::text("span"), js::object(vec![("class", js::text("slip-name")), ("text", js::get(me.clone(), js::text("name")))]), js::list(vec![])), icon(js::get(ICONS(), js::text("up")))])) } else { js::el(js::text("button"), js::object(vec![("class", js::text("button primary grow")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("signIn"))), js::get(words.clone(), js::text("common.signIn"))])) }), js::both(js::not(me.clone()), || theme(state.clone())), js::both(js::not(me.clone()), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet icon-button")), ("aria-label", js::get(words.clone(), js::text("language.label"))), ("title", js::get(words.clone(), js::text("language.label"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("language")]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("languages")))])))]))]));
}

fn pile(state: Value) -> Value {
  let from265_ = state.clone();
  let board = js::get(from265_.clone(), js::text("board"));
  let search = js::get(from265_.clone(), js::text("search"));
  let here = boardOf(state.clone());
  let from266_ = listName(state.clone());
  let letter = js::get(from266_.clone(), js::text("letter"));
  let label = js::get(from266_.clone(), js::text("label"));
  if search.clone().truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("pile"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("pile-list")), ("data-place", js::get(state.clone(), js::text("listPlace")))]), js::list(vec![results(state.clone())]))]));
  }
  if js::get(state.clone(), js::text("listed")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("pile"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("pile-list")), ("data-place", js::get(state.clone(), js::text("listPlace")))]), js::list(vec![listing(state.clone())]))]));
  }
  if js::get(state.clone(), js::text("settings")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("pile"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("pile-list")), ("data-place", js::get(state.clone(), js::text("listPlace")))]), js::list(vec![settingGroups(state.clone())]))]));
  }
  if js::get(state.clone(), js::text("bell")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("pile"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("pile-top"))]), js::list(vec![bellTitle(state.clone(), js::text("pile-title"))])), js::el(js::text("div"), js::object(vec![("class", js::text("pile-list")), ("data-place", js::get(state.clone(), js::text("listPlace")))]), js::list(vec![notices(state.clone())]))]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("pile"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("pile-top"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("list-top"))]), js::list(vec![inRow(heading(letter.clone(), label.clone(), js::text("pile-title"))), js::both(js::both(js::both(js::not(js::get(state.clone(), js::text("mine"))), || js::not(js::get(state.clone(), js::text("saved")))), || js::different(board.clone(), js::text("suggestions"))), || views(state.clone()))])), js::both(here.clone(), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(here.clone(), js::text("blurb")))]), js::list(vec![]))), watching(state.clone())])), js::el(js::text("div"), js::object(vec![("class", js::text("pile-list")), ("data-place", js::get(state.clone(), js::text("listPlace")))]), js::list(vec![savedTools(state.clone()), posts_(state.clone()), quietIdeas(state.clone())]))]));
}

fn desk(state: Value) -> Value {
  let from267_ = state.clone();
  let room = js::get(from267_.clone(), js::text("room"));
  let profile = js::get(from267_.clone(), js::text("profile"));
  let reader = js::get(from267_.clone(), js::text("reader"));
  let thread = js::either(js::either(js::either(js::get(state.clone(), js::text("thread")), || profile.clone()), || reader.clone()), || js::get(state.clone(), js::text("group")));
  if js::same(room.clone(), js::text("two")).truthy() {
    return js::el(js::text("div"), js::object(vec![("class", js::text("desk"))]), js::list(vec![sidebar(state.clone()), js::el(js::text("main"), js::object(vec![("class", js::text("page")), ("data-place", (if thread.clone().truthy() { js::get(state.clone(), js::text("pagePlace")) } else { js::get(state.clone(), js::text("listPlace")) }))]), js::list(vec![content(state.clone())]))]));
  }
  return js::el(js::text("div"), js::object(vec![("class", js::text("desk"))]), js::list(vec![sidebar(state.clone()), pile(state.clone()), js::el(js::text("main"), js::object(vec![("class", js::text("page")), ("data-place", (if thread.clone().truthy() { js::get(state.clone(), js::text("pagePlace")) } else { js::text("welcome") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("column"))]), js::list(vec![happened(state.clone()), (if reader.clone().truthy() { readerPage(state.clone()) } else { (if js::get(state.clone(), js::text("group")).truthy() { settingsPage(state.clone()) } else { (if profile.clone().truthy() { memberPage(state.clone()) } else { (if thread.clone().truthy() { page(state.clone()) } else { js::el(js::text("div"), js::object(vec![("class", js::text("opening"))]), js::list(vec![showcase(state.clone()), hello(state.clone()), introduction(state.clone()), door(state.clone()), greeting(state.clone())])) }) }) }) }), footer(state.clone())]))]))]));
}

fn phoneTop(state: Value) -> Value {
  let from268_ = state.clone();
  let words = js::get(from268_.clone(), js::text("words"));
  let thread = js::get(from268_.clone(), js::text("thread"));
  let search = js::get(from268_.clone(), js::text("search"));
  let rightToLeft = js::get(from268_.clone(), js::text("rightToLeft"));
  let bell = js::get(from268_.clone(), js::text("bell"));
  let profile = js::get(from268_.clone(), js::text("profile"));
  let listed = js::get(from268_.clone(), js::text("listed"));
  let reader = js::get(from268_.clone(), js::text("reader"));
  let group = js::get(from268_.clone(), js::text("group"));
  if js::both(js::both(js::both(js::both(js::both(js::both(js::both(js::not(thread.clone()), || js::not(profile.clone())), || js::not(reader.clone())), || js::not(search.clone())), || js::not(bell.clone())), || js::not(listed.clone())), || js::not(group.clone())), || js::not(js::get(state.clone(), js::text("settings")))).truthy() {
    return js::el(js::text("header"), js::object(vec![("class", js::text("phone-top"))]), js::list(vec![brand(state.clone()), js::el(js::text("div"), js::object(vec![("class", js::text("grow"))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("top-button")), ("aria-label", js::get(words.clone(), js::text("shell.search"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("startSearch")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon top-icon")), ("text", js::get(ICONS(), js::text("magnifier")))]), js::list(vec![]))]))]));
  }
  return js::el(js::text("header"), js::object(vec![("class", js::text("phone-top"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("top-button")), ("aria-label", js::get(words.clone(), js::text("common.back"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("back")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon top-icon")), ("text", (if rightToLeft.clone().truthy() { js::get(ICONS(), js::text("forward")) } else { js::get(ICONS(), js::text("back")) }))]), js::list(vec![]))])), js::el(js::text("h2"), js::object(vec![("class", js::text("phone-title grow")), ("text", (if reader.clone().truthy() { js::get(reader.clone(), js::text("title")) } else { (if group.clone().truthy() { js::get(group.clone(), js::text("title")) } else { (if js::get(state.clone(), js::text("settings")).truthy() { js::get(words.clone(), js::text("common.settings")) } else { (if js::both(js::both(listed.clone(), || js::not(thread.clone())), || js::not(profile.clone())).truthy() { js::get(listed.clone(), js::text("title")) } else { js::get(words.clone(), (if profile.clone().truthy() { js::text("common.profile") } else { (if thread.clone().truthy() { js::text("post.conversationTitle") } else { (if bell.clone().truthy() { js::text("bell.label") } else { js::text("shell.search") }) }) })) }) }) }) }))]), js::list(vec![])), js::both(js::both(thread.clone(), || js::get(thread.clone(), js::text("post"))), || js::el(js::text("button"), js::object(vec![("class", js::text("top-button")), ("aria-label", js::get(words.clone(), js::text("threadActions.more"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openMenu")), ("with", js::list(vec![js::get(js::get(thread.clone(), js::text("post")), js::text("id"))]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon top-icon")), ("text", js::get(ICONS(), js::text("dots")))]), js::list(vec![]))])))]));
}

fn chip(letter: Value, label: Value, picked: Value, id: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("tab picked") } else { js::text("tab") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openBoard")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![countIcon(letter.clone()), label.clone()]));
}

fn strip(given269_: Value) -> Value {
  let from270_ = given269_.clone();
  let words = js::get(from270_.clone(), js::text("words"));
  let boards = js::get(from270_.clone(), js::text("boards"));
  let board = js::get(from270_.clone(), js::text("board"));
  let mine = js::get(from270_.clone(), js::text("mine"));
  let saved = js::get(from270_.clone(), js::text("saved"));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("strip")), ("data-place", js::text("boards")), ("aria-label", js::get(words.clone(), js::text("nav.boards")))]), js::list(vec![chip(js::get(ICONS(), js::text("activity")), js::get(words.clone(), js::text("feed.recentActivity")), js::both(js::both(js::same(board.clone(), js::nothing()), || js::not(mine.clone())), || js::not(saved.clone())), js::nothing()), js::map(boards.clone(), |given271_: Value, unused1_: Value| -> Value {
    let from272_ = given271_.clone();
    let id = js::get(from272_.clone(), js::text("id"));
    let label = js::get(from272_.clone(), js::text("label"));
    return chip(boardIcon(id.clone()), label.clone(), js::same(id.clone(), board.clone()), id.clone());
  })]));
}

fn barItem(letter: Value, label: Value, picked: Value, href: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("bar-item bar-picked") } else { js::text("bar-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if picked.clone().truthy() { js::text("bar-mark bar-mark-picked") } else { js::text("bar-mark") }))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", letter.clone())]), js::list(vec![])), label.clone()]));
}

fn barMenu(letter: Value, label: Value, open: Value, name: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("bar-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![name.clone()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if open.clone().truthy() { js::text("bar-mark bar-mark-picked") } else { js::text("bar-mark") }))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", letter.clone())]), js::list(vec![])), label.clone()]));
}

fn barBell(given273_: Value, picked: Value) -> Value {
  let from274_ = given273_.clone();
  let words = js::get(from274_.clone(), js::text("words"));
  let unread = js::get(from274_.clone(), js::text("unread"));
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("bar-item bar-picked") } else { js::text("bar-item") })), ("aria-label", (if unread.clone().truthy() { js::get(unread.clone(), js::text("label")) } else { js::get(words.clone(), js::text("bell.label")) })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![BELL()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if picked.clone().truthy() { js::text("bar-mark bar-mark-picked") } else { js::text("bar-mark") }))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("bar-bell"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", js::get(ICONS(), js::text("bell")))]), js::list(vec![])), js::both(unread.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("badge")), ("text", js::get(unread.clone(), js::text("count")))]), js::list(vec![])))])), js::get(words.clone(), js::text("shell.alertsShort"))]));
}

fn bar(state: Value) -> Value {
  let from275_ = state.clone();
  let words = js::get(from275_.clone(), js::text("words"));
  let board = js::get(from275_.clone(), js::text("board"));
  let search = js::get(from275_.clone(), js::text("search"));
  let menu = js::get(from275_.clone(), js::text("menu"));
  let can = js::get(from275_.clone(), js::text("can"));
  let me = js::get(from275_.clone(), js::text("me"));
  let mine = js::get(from275_.clone(), js::text("mine"));
  let saved = js::get(from275_.clone(), js::text("saved"));
  let bell = js::get(from275_.clone(), js::text("bell"));
  let list = js::not(js::either(js::either(js::either(js::either(js::get(state.clone(), js::text("thread")), || js::get(state.clone(), js::text("profile"))), || js::get(state.clone(), js::text("reader"))), || js::get(state.clone(), js::text("group"))), || js::get(state.clone(), js::text("settings"))));
  return js::el(js::text("nav"), js::object(vec![("class", js::text("bar")), ("aria-label", js::get(words.clone(), js::text("shell.mobileNav")))]), js::list(vec![barItem(js::get(ICONS(), js::text("home")), js::get(words.clone(), js::text("shell.home")), js::both(js::both(js::both(js::both(js::both(js::both(js::same(board.clone(), js::nothing()), || js::not(mine.clone())), || js::not(saved.clone())), || list.clone()), || js::not(search.clone())), || js::not(bell.clone())), || js::not(js::get(state.clone(), js::text("listed")))), HOME()), js::el(js::text("button"), js::object(vec![("class", (if search.clone().truthy() { js::text("bar-item bar-picked") } else { js::text("bar-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("startSearch")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if search.clone().truthy() { js::text("bar-mark bar-mark-picked") } else { js::text("bar-mark") }))]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("icon bar-icon")), ("text", js::get(ICONS(), js::text("magnifier")))]), js::list(vec![])), js::get(words.clone(), js::text("shell.search"))])), js::both(js::get(can.clone(), js::text("alerts")), || barBell(state.clone(), js::both(bell.clone(), || list.clone()))), (if me.clone().truthy() { barMenu(js::get(ICONS(), js::text("person")), js::el(js::text("span"), js::object(vec![("class", js::text("bar-name")), ("text", js::get(me.clone(), js::text("name")))]), js::list(vec![])), js::same(menu.clone(), js::text("me")), js::text("me")) } else { barItem(js::get(ICONS(), js::text("person")), js::get(words.clone(), js::text("shell.signIn")), js::no(), SIGN_IN()) }), barMenu(js::get(ICONS(), js::text("dots")), js::get(words.clone(), js::text("nav.more")), js::same(menu.clone(), js::text("more")), js::text("more"))]));
}

fn phone(state: Value) -> Value {
  return js::list(vec![phoneTop(state.clone()), js::both(js::both(js::both(js::both(js::both(js::both(js::both(js::both(js::both(js::not(js::get(state.clone(), js::text("thread"))), || js::not(js::get(state.clone(), js::text("profile")))), || js::not(js::get(state.clone(), js::text("reader")))), || js::not(js::get(state.clone(), js::text("search")))), || js::not(js::get(state.clone(), js::text("bell")))), || js::not(js::get(state.clone(), js::text("listed")))), || js::not(js::get(state.clone(), js::text("settings")))), || js::not(js::get(state.clone(), js::text("group")))), || js::more(js::get(js::get(state.clone(), js::text("boards")), js::text("length")), js::number(0.0))), || strip(state.clone())), js::el(js::text("main"), js::object(vec![("class", js::text("page page-narrow")), ("data-place", (if js::either(js::either(js::either(js::get(state.clone(), js::text("thread")), || js::get(state.clone(), js::text("profile"))), || js::get(state.clone(), js::text("reader"))), || js::get(state.clone(), js::text("group"))).truthy() { js::get(state.clone(), js::text("pagePlace")) } else { js::get(state.clone(), js::text("listPlace")) }))]), js::list(vec![content(state.clone())])), bar(state.clone())]);
}

fn menuLink(letter: Value, label: Value, href: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![href.clone()]))])]))]))]), js::list(vec![icon(letter.clone()), label.clone()]));
}

fn heldMark(held: Value, letter: Value, label: Value, name: Value, on: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("mark")), ("with", js::list(vec![js::get(held.clone(), js::text("id")), name.clone(), js::not(on.clone())]))])]))]))]), js::list(vec![icon(letter.clone()), label.clone()]));
}

fn heldForm(held: Value, letter: Value, label: Value, kind: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openMore")), ("with", js::list(vec![kind.clone(), js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(letter.clone()), label.clone()]));
}

fn heldItems(given276_: Value) -> Value {
  let from277_ = given276_.clone();
  let words = js::get(from277_.clone(), js::text("words"));
  let held = js::get(from277_.clone(), js::text("held"));
  let room = js::get(from277_.clone(), js::text("room"));
  return js::list(vec![js::both(js::not(js::get(held.clone(), js::text("open"))), || (if js::both(js::same(room.clone(), js::text("three")), || js::not(js::get(held.clone(), js::text("reply")))).truthy() { js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pick")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("open"))), js::get(words.clone(), js::text("render.openPost"))])) } else { menuLink(js::get(ICONS(), js::text("open")), js::get(words.clone(), js::text("render.openPost")), js::get(held.clone(), js::text("href"))) })), js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyLink")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("link"))), js::get(words.clone(), (if js::get(held.clone(), js::text("reply")).truthy() { js::text("render.copyReplyLink") } else { js::text("render.copyLink") }))])), js::both(js::get(held.clone(), js::text("share")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("share")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("share"))), js::get(words.clone(), js::text("share.button"))]))), js::both(js::get(held.clone(), js::text("card")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openQuoteCard")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("images"))), js::get(words.clone(), js::text("quotecard.action"))]))), js::both(js::get(held.clone(), js::text("quotes")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("quote")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("quoting"))), js::get(words.clone(), js::text("render.quote"))]))), js::both(js::get(held.clone(), js::text("words")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openPart")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("marker"))), js::get(words.clone(), js::text("part.title"))]))), js::both(js::different(js::get(held.clone(), js::text("saved")), js::nothing()), || heldMark(held.clone(), (if js::get(held.clone(), js::text("saved")).truthy() { js::get(ICONS(), js::text("bookmarks")) } else { js::get(ICONS(), js::text("bookmark")) }), js::get(words.clone(), (if js::get(held.clone(), js::text("saved")).truthy() { js::text("render.unsavePost") } else { js::text("render.savePost") })), js::text("save"), js::get(held.clone(), js::text("saved")))), js::both(js::same(js::get(held.clone(), js::text("shelf")), js::text("in")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openShelf")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("folder"))), js::get(words.clone(), js::text("folders.addTo"))]))), js::both(js::same(js::get(held.clone(), js::text("shelf")), js::text("out")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("unshelve")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("folder"))), js::get(words.clone(), js::text("folders.removeFrom"))]))), js::both(js::different(js::get(held.clone(), js::text("follows")), js::nothing()), || heldMark(held.clone(), (if js::get(held.clone(), js::text("follows")).truthy() { js::get(ICONS(), js::text("quietBell")) } else { js::get(ICONS(), js::text("bell")) }), js::get(words.clone(), (if js::get(held.clone(), js::text("follows")).truthy() { js::text("render.unsubscribe") } else { js::text("render.subscribe") })), js::text("follow"), js::get(held.clone(), js::text("follows")))), js::both(js::different(js::get(held.clone(), js::text("muted")), js::nothing()), || heldMark(held.clone(), js::get(ICONS(), js::text("mute")), js::get(words.clone(), (if js::get(held.clone(), js::text("muted")).truthy() { js::text("render.unmuteThread") } else { js::text("render.muteThread") })), js::text("mute"), js::get(held.clone(), js::text("muted")))), js::both(js::get(js::get(held.clone(), js::text("more")), js::text("reminds")), || heldForm(held.clone(), js::get(ICONS(), js::text("clock")), js::get(words.clone(), js::text("bookmarkReminder.label")), js::text("remind"))), js::both(js::get(js::get(held.clone(), js::text("more")), js::text("unpins")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("unpinForMe")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("unpin"))), js::get(words.clone(), js::text("pinOptions.clear"))]))), js::both(js::both(js::get(js::get(held.clone(), js::text("more")), js::text("wikiEdits")), || js::not(js::get(held.clone(), js::text("edits")))), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("edit")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("pen"))), js::get(words.clone(), js::text("wiki.edit"))]))), js::both(js::different(js::get(js::get(held.clone(), js::text("more")), js::text("wiki")), js::nothing()), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("makeWiki")), ("with", js::list(vec![js::get(held.clone(), js::text("id")), js::not(js::get(js::get(held.clone(), js::text("more")), js::text("wiki")))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("people"))), js::get(words.clone(), (if js::get(js::get(held.clone(), js::text("more")), js::text("wiki")).truthy() { js::text("wiki.unmake") } else { js::text("wiki.make") }))]))), js::both(js::get(js::get(held.clone(), js::text("more")), js::text("tags")), || heldForm(held.clone(), js::get(ICONS(), js::text("tag")), js::get(words.clone(), js::text("tags.chipsLabel")), js::text("tags"))), js::both(js::different(js::get(js::get(held.clone(), js::text("more")), js::text("link")), js::nothing()), || heldForm(held.clone(), js::get(ICONS(), js::text("globe")), js::get(words.clone(), (if js::get(js::get(held.clone(), js::text("more")), js::text("link")).truthy() { js::text("featuredLink.change") } else { js::text("featuredLink.add") })), js::text("link"))), js::both(js::get(js::get(held.clone(), js::text("more")), js::text("makesPolicy")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("changePolicy")), ("with", js::list(vec![js::text("start"), js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("scroll"))), js::get(words.clone(), js::text("policy.make"))]))), js::both(js::get(js::get(held.clone(), js::text("more")), js::text("publishes")), || heldForm(held.clone(), js::get(ICONS(), js::text("page")), js::get(words.clone(), js::text("publishedPage.publish")), js::text("slug"))), js::both(js::get(held.clone(), js::text("edits")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("edit")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("pen"))), js::get(words.clone(), js::text("render.editPost"))]))), js::both(js::get(held.clone(), js::text("deletes")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("delete")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("trash"))), js::get(words.clone(), (if js::get(held.clone(), js::text("reply")).truthy() { js::text("render.deleteReply") } else { js::text("render.deleteThread") }))]))), js::both(js::get(held.clone(), js::text("reports")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("report")), ("with", js::list(vec![js::get(held.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("flag"))), js::get(words.clone(), js::text("render.reportPost"))]))), js::both(js::get(held.clone(), js::text("profile")), || menuLink(js::get(ICONS(), js::text("person")), js::glue(js::list(vec![js::get(words.clone(), js::text("userCard.viewProfile")), js::text(" ("), js::get(held.clone(), js::text("name")), js::text(")")])), js::get(held.clone(), js::text("profile"))))]);
}

fn languages(given278_: Value) -> Value {
  let from279_ = given278_.clone();
  let all = js::get(from279_.clone(), js::text("languages"));
  let language = js::get(from279_.clone(), js::text("language"));
  return js::map(all.clone(), |given280_: Value, unused1_: Value| -> Value {
    let from281_ = given280_.clone();
    let code = js::get(from281_.clone(), js::text("code"));
    let name = js::get(from281_.clone(), js::text("name"));
    return js::el(js::text("button"), js::object(vec![("class", (if js::same(code.clone(), language.clone()).truthy() { js::text("menu-item picked") } else { js::text("menu-item") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("setLanguage")), ("with", js::list(vec![code.clone()]))])]))]))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon side-icon")), ("text", (if js::same(code.clone(), language.clone()).truthy() { js::get(ICONS(), js::text("check")) } else { js::text("") }))]), js::list(vec![])), name.clone()]));
  });
}

fn settings(given282_: Value) -> Value {
  let from283_ = given282_.clone();
  let words = js::get(from283_.clone(), js::text("words"));
  let dark = js::get(from283_.clone(), js::text("dark"));
  return js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openSettings")), ("with", js::list(vec![js::text("")]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("sliders"))), js::get(words.clone(), js::text("common.settings"))])), js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchTheme")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon((if dark.clone().truthy() { js::get(ICONS(), js::text("moon")) } else { js::get(ICONS(), js::text("sun")) })), js::get(words.clone(), (if dark.clone().truthy() { js::text("theme.switchToLight") } else { js::text("theme.switchToDark") }))])), js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("toggleMenu")), ("with", js::list(vec![js::text("language")]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("languages"))), js::get(words.clone(), js::text("language.label"))]))]);
}

fn more(state: Value) -> Value {
  let from284_ = state.clone();
  let words = js::get(from284_.clone(), js::text("words"));
  let can = js::get(from284_.clone(), js::text("can"));
  return js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("showForums")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("globe"))), js::get(words.clone(), js::text("forums.title"))])), js::both(js::get(can.clone(), js::text("mine")), || menuLink(js::get(ICONS(), js::text("list")), js::get(words.clone(), js::text("shell.myPosts")), js::text("/mine"))), js::both(js::both(js::get(state.clone(), js::text("me")), || js::get(can.clone(), js::text("saved"))), || menuLink(js::get(ICONS(), js::text("bookmarks")), js::get(words.clone(), js::text("nav.savedPosts")), SAVED())), js::map(places(state.clone()), |given285_: Value, unused1_: Value| -> Value {
    let from286_ = given285_.clone();
    let letter = js::get(from286_.clone(), js::text("icon"));
    let word = js::get(from286_.clone(), js::text("word"));
    let href = js::get(from286_.clone(), js::text("href"));
    return menuLink(letter.clone(), js::get(words.clone(), word.clone()), href.clone());
  }), js::map(js::get(state.clone(), js::text("menuLinks")), |given287_: Value, unused1_: Value| -> Value {
    let from288_ = given287_.clone();
    let label = js::get(from288_.clone(), js::text("label"));
    let href = js::get(from288_.clone(), js::text("href"));
    return menuLink(js::get(ICONS(), js::text("link")), label.clone(), href.clone());
  }), settings(state.clone()), js::both(js::get(state.clone(), js::text("online")), || online(state.clone()))]);
}

fn own(given289_: Value) -> Value {
  let from290_ = given289_.clone();
  let words = js::get(from290_.clone(), js::text("words"));
  let me = js::get(from290_.clone(), js::text("me"));
  let can = js::get(from290_.clone(), js::text("can"));
  let wide = js::get(from290_.clone(), js::text("wide"));
  let dark = js::get(from290_.clone(), js::text("dark"));
  return js::list(vec![menuLink(js::get(ICONS(), js::text("person")), js::get(words.clone(), js::text("userCard.viewProfile")), js::get(me.clone(), js::text("href"))), js::both(js::get(can.clone(), js::text("mine")), || menuLink(js::get(ICONS(), js::text("list")), js::get(words.clone(), js::text("shell.myPosts")), js::text("/mine"))), js::both(js::get(can.clone(), js::text("saved")), || menuLink(js::get(ICONS(), js::text("bookmarks")), js::get(words.clone(), js::text("nav.savedPosts")), SAVED())), js::both(wide.clone(), || settings(js::object(vec![("words", words.clone()), ("dark", dark.clone())]))), js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("signOut")), ("with", js::list(vec![]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("logout"))), js::get(words.clone(), js::text("common.signOut"))]))]);
}

fn sheet(letter: Value, title: Value, items: Value) -> Value {
  return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("dim")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("section"), js::object(vec![("class", js::text("sheet")), ("aria-label", title.clone()), ("data-enter", js::text("rise"))]), js::list(vec![tape(), heading(letter.clone(), title.clone(), js::text("sheet-title")), js::el(js::text("div"), js::object(vec![("class", js::text("sheet-list"))]), js::list(vec![items.clone()]))]))]);
}

fn sideMenu(title: Value, items: Value) -> Value {
  return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("veil")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])])), ("contextmenu", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("menu menu-side")), ("aria-label", title.clone())]), js::list(vec![items.clone()]))]);
}

fn menus(state: Value) -> Value {
  let from291_ = state.clone();
  let words = js::get(from291_.clone(), js::text("words"));
  let menu = js::get(from291_.clone(), js::text("menu"));
  let held = js::get(from291_.clone(), js::text("held"));
  let wide = js::get(from291_.clone(), js::text("wide"));
  let me = js::get(from291_.clone(), js::text("me"));
  if js::not(wide.clone()).truthy() {
    if held.clone().truthy() {
      return sheet(js::get(ICONS(), js::text("dots")), js::fallback(js::get(held.clone(), js::text("name")), || js::get(words.clone(), js::text("threadActions.more"))), heldItems(state.clone()));
    }
    if js::both(js::same(menu.clone(), js::text("me")), || me.clone()).truthy() {
      return sheet(js::get(ICONS(), js::text("person")), js::get(me.clone(), js::text("name")), own(state.clone()));
    }
    if js::same(menu.clone(), js::text("more")).truthy() {
      return sheet(js::get(ICONS(), js::text("dots")), js::get(words.clone(), js::text("nav.more")), more(state.clone()));
    }
    return js::both(js::same(menu.clone(), js::text("language")), || sheet(js::get(ICONS(), js::text("languages")), js::get(words.clone(), js::text("language.label")), languages(state.clone())));
  }
  if held.clone().truthy() {
    return js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("veil")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])])), ("contextmenu", js::list(vec![js::object(vec![("do", js::text("close")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("menu")), ("data-at", js::text("mouse"))]), js::list(vec![heldItems(state.clone())]))]);
  }
  if js::both(js::same(menu.clone(), js::text("me")), || me.clone()).truthy() {
    return sideMenu(js::get(me.clone(), js::text("name")), own(state.clone()));
  }
  return js::both(js::same(menu.clone(), js::text("language")), || sideMenu(js::get(words.clone(), js::text("language.label")), languages(state.clone())));
}

fn warning(given292_: Value) -> Value {
  let from293_ = given292_.clone();
  let words = js::get(from293_.clone(), js::text("words"));
  let leaving = js::get(from293_.clone(), js::text("leaving"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("section"), js::object(vec![("class", js::text("panel warning")), ("aria-label", js::get(words.clone(), js::text("safety.linkWarningTitle")))]), js::list(vec![heading(js::get(ICONS(), js::text("warning")), js::get(words.clone(), js::text("safety.linkWarningTitle")), js::text("panel-title")), js::el(js::text("p"), js::object(vec![("text", js::get(words.clone(), js::text("safety.linkWarningBody")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("code-block"))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("code bold")), ("text", leaving.clone())]), js::list(vec![]))])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("back"))), js::get(words.clone(), js::text("safety.linkWarningBack"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button danger")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goOn")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("warning"))), js::get(words.clone(), js::text("safety.linkWarningContinue"))]))]))]))]));
}

fn lightbox(given294_: Value) -> Value {
  let from295_ = given294_.clone();
  let words = js::get(from295_.clone(), js::text("words"));
  let picture = js::get(from295_.clone(), js::text("picture"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("img"), js::object(vec![("class", js::text("cover-picture")), ("src", picture.clone()), ("alt", js::get(words.clone(), js::text("shell.lightbox"))), ("data-fit", js::text("whole")), ("data-gif", js::get(words.clone(), js::text("chat.gifAlt")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("common.close"))]))]));
}

fn MORE_KEYS() -> Value {
  return js::list(vec![js::object(vec![("keys", js::list(vec![js::text("Ctrl / ⌘"), js::text("1 – 8")])), ("word", js::text("nav.boards"))]), js::object(vec![("keys", js::list(vec![js::text("↑"), js::text("↓")])), ("word", js::text("feed.postsTitle"))]), js::object(vec![("keys", js::list(vec![js::text("Ctrl / ⌘"), js::text("N")])), ("word", js::text("composer.startConversation"))]), js::object(vec![("keys", js::list(vec![js::text("Ctrl / ⌘"), js::text("F")])), ("word", js::text("shell.search"))]), js::object(vec![("keys", js::list(vec![js::text("F5")])), ("word", js::text("app.reload"))]), js::object(vec![("keys", js::list(vec![js::text("Alt"), js::text("←")])), ("word", js::text("common.back"))]), js::object(vec![("keys", js::list(vec![js::text("Ctrl / ⌘"), js::text("W")])), ("word", js::text("common.close"))])]);
}

fn shortcuts(given296_: Value) -> Value {
  let from297_ = given296_.clone();
  let words = js::get(from297_.clone(), js::text("words"));
  let help = js::get(from297_.clone(), js::text("help"));
  let keysOn = js::get(from297_.clone(), js::text("keysOn"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("section"), js::object(vec![("class", js::text("panel warning")), ("aria-label", js::get(words.clone(), js::text("shortcuts.title")))]), js::list(vec![heading(js::get(ICONS(), js::text("keyboard")), js::get(words.clone(), js::text("shortcuts.title")), js::text("panel-title")), js::map(help.clone(), |given298_: Value, unused1_: Value| -> Value {
    let from299_ = given298_.clone();
    let key = js::get(from299_.clone(), js::text("key"));
    let text = js::get(from299_.clone(), js::text("text"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::both(key.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("key")), ("text", key.clone())]), js::list(vec![]))), js::el(js::text("span"), js::object(vec![("text", text.clone())]), js::list(vec![]))]));
  }), js::map(MORE_KEYS(), |given300_: Value, unused1_: Value| -> Value {
    let from301_ = given300_.clone();
    let keys = js::get(from301_.clone(), js::text("keys"));
    let word = js::get(from301_.clone(), js::text("word"));
    return js::el(js::text("div"), js::object(vec![("class", js::text("views"))]), js::list(vec![js::map(keys.clone(), |key: Value, unused1_: Value| -> Value {
      return js::el(js::text("span"), js::object(vec![("class", js::text("key")), ("text", key.clone())]), js::list(vec![]));
    }), js::el(js::text("span"), js::object(vec![("text", js::get(words.clone(), word.clone()))]), js::list(vec![]))]));
  }), js::el(js::text("button"), js::object(vec![("class", js::text("check")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("switchKeys")), ("with", js::list(vec![]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if keysOn.clone().truthy() { js::text("check-box check-on") } else { js::text("check-box") }))]), js::list(vec![js::both(keysOn.clone(), || icon(js::get(ICONS(), js::text("check"))))])), js::get(words.clone(), js::text("ux.keysToggle"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("common.close"))]))]))]));
}

fn forum(given302_: Value, words: Value) -> Value {
  let from303_ = given302_.clone();
  let origin = js::get(from303_.clone(), js::text("origin"));
  let name = js::get(from303_.clone(), js::text("name"));
  let about = js::get(from303_.clone(), js::text("about"));
  let open = js::get(from303_.clone(), js::text("open"));
  let removable = js::get(from303_.clone(), js::text("removable"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("forum-row"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", (if open.clone().truthy() { js::text("menu-item picked grow") } else { js::text("menu-item grow") })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openForum")), ("with", js::list(vec![origin.clone()]))])]))]))]), js::list(vec![icon((if open.clone().truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("globe")) })), js::el(js::text("div"), js::object(vec![("class", js::text("found-text"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", name.clone())]), js::list(vec![])), js::both(about.clone(), || js::el(js::text("span"), js::object(vec![("class", js::text("forum-about")), ("text", about.clone())]), js::list(vec![])))]))])), js::both(removable.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("removeForum")), ("with", js::list(vec![origin.clone()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("forums.remove"))])))]));
}

fn forumList(given304_: Value) -> Value {
  let from305_ = given304_.clone();
  let words = js::get(from305_.clone(), js::text("words"));
  let forums = js::get(from305_.clone(), js::text("forums"));
  let wide = js::get(from305_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::map(js::get(forums.clone(), js::text("all")), |one: Value, unused1_: Value| -> Value {
    return forum(one.clone(), words.clone());
  }), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("forums.about")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", js::text("address")), ("type", js::text("text")), ("aria-label", js::get(words.clone(), js::text("forums.address"))), ("placeholder", js::get(words.clone(), js::text("forums.address"))), ("maxlength", js::number(200.0)), ("value", js::get(forums.clone(), js::text("address"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("address")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("addForum")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))])), js::both(js::get(forums.clone(), js::text("trouble")), || note(js::get(ICONS(), js::text("warning")), js::get(forums.clone(), js::text("trouble")), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", js::get(forums.clone(), js::text("checking"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("addForum")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::get(forums.clone(), js::text("checking")).truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("globe")) })), js::get(words.clone(), (if js::get(forums.clone(), js::text("checking")).truthy() { js::text("common.loading") } else { js::text("forums.add") }))])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("common.close"))]))]))]));
}

fn onTop(letter: Value, title: Value, inside: Value, given306_: Value) -> Value {
  let from307_ = given306_.clone();
  let wide = js::get(from307_.clone(), js::text("wide"));
  return (if wide.clone().truthy() { js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("section"), js::object(vec![("class", js::text("panel warning")), ("aria-label", title.clone())]), js::list(vec![heading(letter.clone(), title.clone(), js::text("panel-title")), inside.clone()]))])) } else { sheet(letter.clone(), title.clone(), inside.clone()) });
}

fn closeButton(label: Value) -> Value {
  return js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("goBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), label.clone()]));
}

fn field(name: Value, label: Value, type_: Value, value: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", label.clone())]), js::list(vec![])), js::el(js::text("input"), js::object(vec![("class", js::text("box")), ("name", name.clone()), ("type", type_.clone()), ("aria-label", label.clone()), ("maxlength", js::number(200.0)), ("value", value.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![name.clone()]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("signIn")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]));
}

fn signingIn(given308_: Value) -> Value {
  let from309_ = given308_.clone();
  let words = js::get(from309_.clone(), js::text("words"));
  let from310_ = js::get(from309_.clone(), js::text("door"));
  let code = js::get(from310_.clone(), js::text("code"));
  let typed = js::get(from310_.clone(), js::text("typed"));
  let busy = js::get(from310_.clone(), js::text("busy"));
  let trouble = js::get(from310_.clone(), js::text("trouble"));
  let way = js::get(from310_.clone(), js::text("way"));
  let waiting = js::get(from310_.clone(), js::text("waiting"));
  return (if js::same(way.clone(), js::text("")).truthy() { js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![closeButton(js::get(words.clone(), js::text("common.close")))]))]) } else { (if js::same(way.clone(), js::text("browser")).truthy() { js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("door.browserNote")))]), js::list(vec![])), js::both(trouble.clone(), || note(js::get(ICONS(), js::text("warning")), trouble.clone(), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", busy.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("signIn")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::either(busy.clone(), || waiting.clone()).truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("signIn")) })), js::get(words.clone(), (if busy.clone().truthy() { js::text("common.loading") } else { js::text("door.inBrowser") }))])), js::both(waiting.clone(), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copySignIn")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("link"))), js::get(words.clone(), js::text("render.copyLink"))]))), closeButton(js::get(words.clone(), js::text("common.close")))]))]) } else { js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), (if code.clone().truthy() { js::text("errors.codeRequired") } else { js::text("auth.signInBody") })))]), js::list(vec![])), js::both(js::not(code.clone()), || field(js::text("username"), js::get(words.clone(), js::text("auth.username")), js::text("text"), js::get(typed.clone(), js::text("username")))), js::both(js::not(code.clone()), || field(js::text("password"), js::get(words.clone(), js::text("auth.password")), js::text("password"), js::get(typed.clone(), js::text("password")))), js::both(code.clone(), || field(js::text("code"), js::get(words.clone(), js::text("twofa.codeOrBackup")), js::text("text"), js::get(typed.clone(), js::text("code")))), js::both(trouble.clone(), || note(js::get(ICONS(), js::text("warning")), trouble.clone(), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", busy.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("signIn")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if busy.clone().truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("signIn")) })), js::get(words.clone(), (if busy.clone().truthy() { js::text("common.loading") } else { js::text("common.signIn") }))])), closeButton(js::get(words.clone(), js::text("common.close")))])), js::both(js::not(code.clone()), || js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openOutside")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("newPerson"))), js::get(words.clone(), js::text("auth.signUpTitle"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openOutside")), ("with", js::list(vec![SIGN_IN()]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("key"))), js::get(words.clone(), js::text("auth.forgotLink"))]))])))]) }) });
}

fn bannedWindow(given311_: Value) -> Value {
  let from312_ = given311_.clone();
  let words = js::get(from312_.clone(), js::text("words"));
  let from313_ = js::get(from312_.clone(), js::text("door"));
  let ban = js::get(from313_.clone(), js::text("ban"));
  let typed = js::get(from313_.clone(), js::text("typed"));
  let busy = js::get(from313_.clone(), js::text("busy"));
  let trouble = js::get(from313_.clone(), js::text("trouble"));
  let wide = js::get(from312_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("p"), js::object(vec![("text", js::get(ban.clone(), js::text("reason")))]), js::list(vec![])), js::both(js::get(ban.clone(), js::text("case")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(ban.clone(), js::text("case")))]), js::list(vec![]))), note(js::get(ICONS(), js::text("hourglass")), js::get(ban.clone(), js::text("until")), js::text("")), (if js::get(ban.clone(), js::text("sent")).truthy() { note(js::get(ICONS(), js::text("check")), js::get(words.clone(), js::text("appeals.received")), js::text("")) } else { js::both(js::get(ban.clone(), js::text("can")), || js::el(js::text("div"), js::object(vec![("class", js::text("forums"))]), js::list(vec![field(js::text("username"), js::get(words.clone(), js::text("banned.username")), js::text("text"), js::get(typed.clone(), js::text("username"))), field(js::text("password"), js::get(words.clone(), js::text("banned.password")), js::text("password"), js::get(typed.clone(), js::text("password"))), js::both(js::get(ban.clone(), js::text("wantsCode")), || field(js::text("code"), js::get(words.clone(), js::text("twofa.codeOrBackup")), js::text("text"), js::get(typed.clone(), js::text("code")))), js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("banned.appealBody")))]), js::list(vec![])), js::el(js::text("textarea"), js::object(vec![("class", js::text("box write-box")), ("name", js::text("appeal")), ("aria-label", js::get(words.clone(), js::text("banned.appealBody"))), ("maxlength", js::number(1000.0)), ("value", js::get(ban.clone(), js::text("text"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("appeal")]))])]))]))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(ban.clone(), js::text("count")))]), js::list(vec![]))]))]))) }), js::both(trouble.clone(), || note(js::get(ICONS(), js::text("warning")), trouble.clone(), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::both(js::both(js::get(ban.clone(), js::text("can")), || js::not(js::get(ban.clone(), js::text("sent")))), || js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", js::either(busy.clone(), || js::not(js::get(ban.clone(), js::text("ready"))))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("sendAppeal")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if busy.clone().truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("send")) })), js::get(words.clone(), (if busy.clone().truthy() { js::text("common.loading") } else { js::text("banned.appealButton") }))]))), closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn writingPost(state: Value) -> Value {
  let from314_ = state.clone();
  let words = js::get(from314_.clone(), js::text("words"));
  let writing = js::get(from314_.clone(), js::text("writing"));
  let wide = js::get(from314_.clone(), js::text("wide"));
  let asked = js::get(from314_.clone(), js::text("asked"));
  if asked.clone().truthy() {
    return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![questions(state.clone()), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![closeButton(js::get(words.clone(), js::text("common.close")))]))]));
  }
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums writer") } else { js::text("forums") }))]), js::list(vec![js::both(js::more(js::get(js::get(writing.clone(), js::text("boards")), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("composer.category")))]), js::list(vec![])), js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("composer.category")))]), js::list(vec![js::map(js::get(writing.clone(), js::text("boards")), |given315_: Value, unused1_: Value| -> Value {
    let from316_ = given315_.clone();
    let id = js::get(from316_.clone(), js::text("id"));
    let label = js::get(from316_.clone(), js::text("label"));
    let picked = js::get(from316_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("view picked") } else { js::text("view") })), ("aria-pressed", picked.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pickBoard")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![countIcon(boardIcon(id.clone())), label.clone()]));
  })]))]))), writeBox(writing.clone(), js::get(words.clone(), js::text("feed.composerLabel")), state.clone()), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![sendButton(writing.clone(), js::get(ICONS(), js::text("pen")), js::get(words.clone(), js::text("feed.postMessage")), words.clone()), closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn writer(letter: Value, title: Value, state: Value) -> Value {
  return (if js::get(state.clone(), js::text("wide")).truthy() { js::el(js::text("div"), js::object(vec![("class", js::text("cover"))]), js::list(vec![js::el(js::text("section"), js::object(vec![("class", js::text("panel writer-panel")), ("aria-label", title.clone())]), js::list(vec![heading(letter.clone(), title.clone(), js::text("panel-title")), writingPost(state.clone())]))])) } else { onTop(letter.clone(), title.clone(), writingPost(state.clone()), state.clone()) });
}

fn pollLine(name: Value, label: Value, value: Value, most: Value) -> Value {
  return js::el(js::text("input"), js::object(vec![("class", js::text("box")), ("name", name.clone()), ("type", js::text("text")), ("aria-label", label.clone()), ("placeholder", label.clone()), ("maxlength", most.clone()), ("value", value.clone()), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![name.clone()]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("addPoll")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]));
}

fn pollWindow(given317_: Value) -> Value {
  let from318_ = given317_.clone();
  let words = js::get(from318_.clone(), js::text("words"));
  let form = js::get(from318_.clone(), js::text("pollForm"));
  let wide = js::get(from318_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("shell.pollIntro")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("shell.pollQuestion")))]), js::list(vec![])), pollLine(js::text("poll-question"), js::get(words.clone(), js::text("shell.pollPlaceholder")), js::get(form.clone(), js::text("question")), js::number(200.0))])), js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::map(js::get(form.clone(), js::text("options")), |one: Value, index: Value| -> Value {
    return pollLine(js::get(one.clone(), js::text("name")), js::get(words.clone(), js::get(POLL_OPTIONS(), index.clone())), js::get(one.clone(), js::text("text")), js::number(80.0));
  }), js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("shell.pollOptionsNote")))]), js::list(vec![]))])), js::both(js::get(form.clone(), js::text("twice")), || note(js::get(ICONS(), js::text("warning")), js::get(words.clone(), js::text("composer.pollDuplicate")), js::text("note-red"))), js::both(js::get(form.clone(), js::text("deadline")), || js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("polls.deadlineLabel")))]), js::list(vec![])), js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("polls.deadlineLabel")))]), js::list(vec![js::map(DEADLINES(), |given319_: Value, unused1_: Value| -> Value {
    let from320_ = given319_.clone();
    let seconds = js::get(from320_.clone(), js::text("seconds"));
    let word = js::get(from320_.clone(), js::text("word"));
    return js::el(js::text("button"), js::object(vec![("class", (if js::same(js::get(form.clone(), js::text("closes")), seconds.clone()).truthy() { js::text("view picked") } else { js::text("view") })), ("aria-pressed", js::same(js::get(form.clone(), js::text("closes")), seconds.clone())), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pollCloses")), ("with", js::list(vec![seconds.clone()]))])]))]))]), js::list(vec![countIcon((if js::same(seconds.clone(), js::number(0.0)).truthy() { js::get(ICONS(), js::text("cross")) } else { js::get(ICONS(), js::text("clock")) })), js::get(words.clone(), word.clone())]));
  })]))]))), js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("composer.pollPreview")))]), js::list(vec![])), (if js::both(js::same(js::get(js::get(form.clone(), js::text("preview")), js::text("question")), js::text("")), || js::same(js::get(js::get(js::get(form.clone(), js::text("preview")), js::text("options")), js::text("length")), js::number(0.0))).truthy() { js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("composer.pollPreviewEmpty")))]), js::list(vec![])) } else { pollPreview(js::get(form.clone(), js::text("preview"))) })])), js::both(js::both(js::get(form.clone(), js::text("trouble")), || js::not(js::get(form.clone(), js::text("twice")))), || note(js::get(ICONS(), js::text("warning")), js::get(words.clone(), js::get(form.clone(), js::text("trouble"))), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("addPoll")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("poll"))), js::get(words.clone(), js::text("shell.pollAdd"))])), closeButton(js::get(words.clone(), js::text("common.cancel")))]))]));
}

fn gif(given321_: Value, words: Value) -> Value {
  let from322_ = given321_.clone();
  let id = js::get(from322_.clone(), js::text("id"));
  let src = js::get(from322_.clone(), js::text("src"));
  let picked = js::get(from322_.clone(), js::text("picked"));
  return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("gif gif-picked") } else { js::text("gif") })), ("aria-pressed", picked.clone()), ("aria-label", js::get(words.clone(), js::text("composer.libraryImage"))), ("title", js::get(words.clone(), js::text("composer.useImage"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pickGif")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![js::el(js::text("img"), js::object(vec![("class", js::text("gif-picture")), ("src", src.clone()), ("alt", js::text(""))]), js::list(vec![])), js::both(picked.clone(), || js::el(js::text("div"), js::object(vec![("class", js::text("check-box check-on gif-check"))]), js::list(vec![icon(js::get(ICONS(), js::text("check")))])))]));
}

fn gifs(all: Value, words: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("thumbs"))]), js::list(vec![js::map(all.clone(), |one: Value, unused1_: Value| -> Value {
    return gif(one.clone(), words.clone());
  })]));
}

fn galleryPictures(given323_: Value) -> Value {
  let from324_ = given323_.clone();
  let words = js::get(from324_.clone(), js::text("words"));
  let gallery = js::get(from324_.clone(), js::text("gallery"));
  return js::list(vec![js::both(js::more(js::get(js::get(gallery.clone(), js::text("recent")), js::text("length")), js::number(0.0)), || js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("box-title"))]), js::list(vec![countIcon(js::get(ICONS(), js::text("history"))), js::get(words.clone(), js::text("shell.galleryRecent"))])), gifs(js::get(gallery.clone(), js::text("recent")), words.clone())]))), js::el(js::text("nav"), js::object(vec![("class", js::text("views")), ("aria-label", js::get(words.clone(), js::text("shell.gallerySort")))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", (if js::get(gallery.clone(), js::text("popular")).truthy() { js::text("view") } else { js::text("view picked") })), ("aria-pressed", js::not(js::get(gallery.clone(), js::text("popular")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("sortGallery")), ("with", js::list(vec![js::text("newest")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("clock"))), js::get(words.clone(), js::text("shell.gallerySortNewest"))])), js::el(js::text("button"), js::object(vec![("class", (if js::get(gallery.clone(), js::text("popular")).truthy() { js::text("view picked") } else { js::text("view") })), ("aria-pressed", js::get(gallery.clone(), js::text("popular"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("sortGallery")), ("with", js::list(vec![js::text("popular")]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("people"))), js::get(words.clone(), js::text("shell.gallerySortPopular"))]))])), gifs(js::get(gallery.clone(), js::text("rest")), words.clone()), js::both(js::get(gallery.clone(), js::text("more")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("moreGifs")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("down"))), js::get(words.clone(), js::text("longPost.showMore"))])))]);
}

fn galleryWindow(state: Value) -> Value {
  let from325_ = state.clone();
  let words = js::get(from325_.clone(), js::text("words"));
  let gallery = js::get(from325_.clone(), js::text("gallery"));
  let wide = js::get(from325_.clone(), js::text("wide"));
  let empty = js::both(js::same(js::get(js::get(gallery.clone(), js::text("recent")), js::text("length")), js::number(0.0)), || js::same(js::get(js::get(gallery.clone(), js::text("rest")), js::text("length")), js::number(0.0)));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("shell.galleryNote")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("disabled", js::get(gallery.clone(), js::text("sending"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("addToGallery")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::get(gallery.clone(), js::text("sending")).truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("upload")) })), js::get(words.clone(), js::text("shell.galleryUpload"))])), js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", js::get(words.clone(), js::text("shell.galleryFormats")))]), js::list(vec![]))])), js::both(js::get(gallery.clone(), js::text("said")), || note(js::get(ICONS(), js::text("check")), js::get(gallery.clone(), js::text("said")), js::text(""))), js::both(js::same(js::get(gallery.clone(), js::text("status")), js::text("loading")), || nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")))), js::both(js::same(js::get(gallery.clone(), js::text("status")), js::text("failed")), || note(js::get(ICONS(), js::text("warning")), js::get(gallery.clone(), js::text("message")), js::text("note-red"))), js::both(js::same(js::get(gallery.clone(), js::text("status")), js::text("ready")), || (if empty.clone().truthy() { nothing(js::get(ICONS(), js::text("images")), js::get(words.clone(), js::text("traditions.galleryEmpty"))) } else { galleryPictures(state.clone()) })), js::both(js::get(gallery.clone(), js::text("trouble")), || note(js::get(ICONS(), js::text("warning")), js::get(gallery.clone(), js::text("trouble")), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", js::not(js::get(gallery.clone(), js::text("any")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("insertGifs")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("check"))), js::get(words.clone(), js::text("shell.galleryInsert"))])), closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn emojiWindow(given326_: Value) -> Value {
  let from327_ = given326_.clone();
  let words = js::get(from327_.clone(), js::text("words"));
  let picker = js::get(from327_.clone(), js::text("picker"));
  let wide = js::get(from327_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box")), ("name", js::text("emoji")), ("type", js::text("search")), ("aria-label", js::get(words.clone(), js::text("emojiPicker.search"))), ("placeholder", js::get(words.clone(), js::text("emojiPicker.search"))), ("maxlength", js::number(100.0)), ("value", js::get(picker.clone(), js::text("wanted"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("emoji")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("pickEmoji")), ("with", js::list(vec![(if js::more(js::get(js::get(picker.clone(), js::text("emoji")), js::text("length")), js::number(0.0)).truthy() { js::get(js::get(js::get(picker.clone(), js::text("emoji")), js::number(0.0)), js::text("id")) } else { js::text("") })]))])]))]))]), js::list(vec![])), js::el(js::text("nav"), js::object(vec![("class", js::text("emoji-row")), ("aria-label", js::get(words.clone(), js::text("emojiPicker.title")))]), js::list(vec![js::map(js::get(picker.clone(), js::text("groups")), |given328_: Value, unused1_: Value| -> Value {
    let from329_ = given328_.clone();
    let id = js::get(from329_.clone(), js::text("id"));
    let sign = js::get(from329_.clone(), js::text("sign"));
    let picked = js::get(from329_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("emoji picked") } else { js::text("emoji") })), ("aria-pressed", picked.clone()), ("aria-label", js::get(words.clone(), js::get(EMOJI_GROUPS(), id.clone()))), ("title", js::get(words.clone(), js::get(EMOJI_GROUPS(), id.clone()))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("emojiGroup")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![js::fallback(sign.clone(), || icon(js::get(ICONS(), js::text("history"))))]));
  })])), js::el(js::text("div"), js::object(vec![("class", js::text("box-title"))]), js::list(vec![js::get(words.clone(), js::get(EMOJI_GROUPS(), js::get(picker.clone(), js::text("group"))))])), js::both(js::get(picker.clone(), js::text("searching")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted small")), ("text", js::get(picker.clone(), js::text("found")))]), js::list(vec![]))), js::el(js::text("div"), js::object(vec![("class", js::text("emoji-row"))]), js::list(vec![js::map(js::get(picker.clone(), js::text("emoji")), |given330_: Value, unused1_: Value| -> Value {
    let from331_ = given330_.clone();
    let id = js::get(from331_.clone(), js::text("id"));
    let text = js::get(from331_.clone(), js::text("text"));
    let name = js::get(from331_.clone(), js::text("name"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("emoji")), ("aria-label", name.clone()), ("title", name.clone()), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pickEmoji")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![text.clone()]));
  })])), js::both(js::get(picker.clone(), js::text("more")), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("moreEmoji")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("down"))), js::get(words.clone(), js::text("longPost.showMore"))]))), js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("emojiPicker.tone")))]), js::list(vec![])), js::el(js::text("nav"), js::object(vec![("class", js::text("emoji-row")), ("aria-label", js::get(words.clone(), js::text("emojiPicker.tone")))]), js::list(vec![js::map(js::get(picker.clone(), js::text("tones")), |given332_: Value, unused1_: Value| -> Value {
    let from333_ = given332_.clone();
    let id = js::get(from333_.clone(), js::text("id"));
    let text = js::get(from333_.clone(), js::text("text"));
    let picked = js::get(from333_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", (if picked.clone().truthy() { js::text("emoji picked") } else { js::text("emoji") })), ("aria-pressed", picked.clone()), ("aria-label", (if js::same(id.clone(), js::number(0.0)).truthy() { js::get(words.clone(), js::text("emojiPicker.toneDefault")) } else { js::glue(js::list(vec![js::get(words.clone(), js::text("emojiPicker.tone")), js::text(" "), id.clone()])) })), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("skinTone")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![text.clone()]));
  })]))])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn savedWindow(given334_: Value) -> Value {
  let from335_ = given334_.clone();
  let words = js::get(from335_.clone(), js::text("words"));
  let saved = js::get(from335_.clone(), js::text("savedReplies"));
  let wide = js::get(from335_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box")), ("name", js::text("saved")), ("type", js::text("search")), ("aria-label", js::get(words.clone(), js::text("cannedReplies.search"))), ("placeholder", js::get(words.clone(), js::text("cannedReplies.search"))), ("maxlength", js::number(100.0)), ("value", js::get(saved.clone(), js::text("wanted"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("saved")]))])]))]))]), js::list(vec![])), js::both(js::same(js::get(saved.clone(), js::text("status")), js::text("loading")), || nothing(js::get(ICONS(), js::text("loader")), js::get(words.clone(), js::text("common.loading")))), js::both(js::same(js::get(saved.clone(), js::text("status")), js::text("failed")), || note(js::get(ICONS(), js::text("warning")), js::get(saved.clone(), js::text("message")), js::text("note-red"))), js::both(js::same(js::get(saved.clone(), js::text("status")), js::text("ready")), || (if js::more(js::get(js::get(saved.clone(), js::text("replies")), js::text("length")), js::number(0.0)).truthy() { js::map(js::get(saved.clone(), js::text("replies")), |given336_: Value, unused1_: Value| -> Value {
    let from337_ = given336_.clone();
    let id = js::get(from337_.clone(), js::text("id"));
    let title = js::get(from337_.clone(), js::text("title"));
    let text = js::get(from337_.clone(), js::text("text"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("found")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pickSaved")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("clipboard"))), js::el(js::text("div"), js::object(vec![("class", js::text("found-text grow"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("found-title")), ("text", title.clone())]), js::list(vec![])), js::el(js::text("span"), js::object(vec![("class", js::text("muted small")), ("text", text.clone())]), js::list(vec![]))]))]));
  }) } else { nothing(js::get(ICONS(), js::text("clipboard")), js::get(saved.clone(), js::text("nothing"))) })), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn pollTimes(given338_: Value) -> Value {
  let from339_ = given338_.clone();
  let words = js::get(from339_.clone(), js::text("words"));
  let wide = js::get(from339_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::map(DEADLINES(), |given340_: Value, unused1_: Value| -> Value {
    let from341_ = given340_.clone();
    let seconds = js::get(from341_.clone(), js::text("seconds"));
    let word = js::get(from341_.clone(), js::text("word"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pollTime")), ("with", js::list(vec![seconds.clone()]))])]))]))]), js::list(vec![icon((if js::same(seconds.clone(), js::number(0.0)).truthy() { js::get(ICONS(), js::text("cross")) } else { js::get(ICONS(), js::text("clock")) })), js::get(words.clone(), word.clone())]));
  })])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![closeButton(js::get(words.clone(), js::text("common.cancel")))]))]));
}

fn changePart(given342_: Value) -> Value {
  let from343_ = given342_.clone();
  let words = js::get(from343_.clone(), js::text("words"));
  let part = js::get(from343_.clone(), js::text("part"));
  let wide = js::get(from343_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("fastEdit.prompt")))]), js::list(vec![])), js::el(js::text("textarea"), js::object(vec![("class", js::text("box write-box")), ("name", js::text("part-new")), ("aria-label", js::get(words.clone(), js::text("fastEdit.prompt"))), ("value", js::get(part.clone(), js::text("instead"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("part-new")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("savePart")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("savePart")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("check"))), js::get(words.clone(), js::text("common.save"))])), closeButton(js::get(words.clone(), js::text("common.cancel")))]))]));
}

fn partWindow(given344_: Value) -> Value {
  let from345_ = given344_.clone();
  let words = js::get(from345_.clone(), js::text("words"));
  let part = js::get(from345_.clone(), js::text("part"));
  let wide = js::get(from345_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("part.note")))]), js::list(vec![])), js::el(js::text("textarea"), js::object(vec![("class", js::text("box write-box")), ("name", js::text("part")), ("readonly", js::yes()), ("aria-label", js::get(words.clone(), js::text("part.title"))), ("value", js::get(part.clone(), js::text("text"))), ("on", js::object(vec![("select", js::list(vec![js::object(vec![("do", js::text("pickedPart")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::both(js::get(part.clone(), js::text("quotes")), || js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", js::not(js::get(part.clone(), js::text("any")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("quotePart")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("quoting"))), js::get(words.clone(), js::text("render.quote"))]))), js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyPart")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::get(part.clone(), js::text("copied")).truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("copy")) })), js::get(words.clone(), (if js::get(part.clone(), js::text("copied")).truthy() { js::text("takeItDown.packetCopied") } else { js::text("takeItDown.packetCopy") }))])), js::both(js::get(part.clone(), js::text("edits")), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("disabled", js::not(js::get(part.clone(), js::text("any")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("editPart")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("pen"))), js::get(words.clone(), js::text("common.edit"))]))), closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn shareWindow(given346_: Value) -> Value {
  let from347_ = given346_.clone();
  let words = js::get(from347_.clone(), js::text("words"));
  let sharing = js::get(from347_.clone(), js::text("sharing"));
  let copied = js::get(from347_.clone(), js::text("copied"));
  let wide = js::get(from347_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyLink")), ("with", js::list(vec![js::get(sharing.clone(), js::text("id"))]))])]))]))]), js::list(vec![icon((if js::same(copied.clone(), js::get(sharing.clone(), js::text("id"))).truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("link")) })), js::get(words.clone(), (if js::same(copied.clone(), js::get(sharing.clone(), js::text("id"))).truthy() { js::text("render.linkCopied") } else { js::text("render.copyLink") }))])), js::map(js::get(sharing.clone(), js::text("services")), |one: Value, unused1_: Value| -> Value {
    return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("shareOn")), ("with", js::list(vec![js::get(one.clone(), js::text("name"))]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("open"))), js::get(one.clone(), js::text("label"))]));
  })])), js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("bold")), ("text", js::get(words.clone(), js::text("share.mastodonInstance")))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("input"), js::object(vec![("class", js::text("box grow")), ("name", js::text("mastodon")), ("type", js::text("text")), ("aria-label", js::get(words.clone(), js::text("share.mastodonInstance"))), ("placeholder", js::text("mastodon.social")), ("maxlength", js::number(253.0)), ("value", js::get(sharing.clone(), js::text("mastodon"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("mastodon")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("saveMastodon")), ("with", js::list(vec![]))])]))]))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("saveMastodon")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("check"))), js::get(words.clone(), js::text("share.mastodonSave"))]))])), js::both(js::get(sharing.clone(), js::text("wrong")), || note(js::get(ICONS(), js::text("warning")), js::get(words.clone(), js::text("share.mastodonInvalid")), js::text("note-red")))])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn quoteWindow(given348_: Value) -> Value {
  let from349_ = given348_.clone();
  let words = js::get(from349_.clone(), js::text("words"));
  let card = js::get(from349_.clone(), js::text("quoteCard"));
  let wide = js::get(from349_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::both(js::get(card.clone(), js::text("picture")), || js::el(js::text("img"), js::object(vec![("class", (if wide.clone().truthy() { js::text("quote-picture") } else { js::text("quote-picture quote-picture-small") })), ("src", js::get(card.clone(), js::text("picture"))), ("alt", js::get(card.clone(), js::text("text"))), ("data-fit", js::text("whole"))]), js::list(vec![]))), js::both(js::get(card.clone(), js::text("said")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("role", js::text("status")), ("text", js::get(card.clone(), js::text("said")))]), js::list(vec![]))), js::both(js::get(card.clone(), js::text("trouble")), || note(js::get(ICONS(), js::text("warning")), js::get(card.clone(), js::text("trouble")), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("aria-pressed", js::get(card.clone(), js::text("light"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("turnQuoteCard")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::get(card.clone(), js::text("light")).truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("sun")) })), js::get(words.clone(), js::text("quotecard.lightTheme"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", js::not(js::get(card.clone(), js::text("ready")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("saveQuoteCard")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("download"))), js::get(words.clone(), js::text("quotecard.download"))])), js::both(js::get(card.clone(), js::text("copies")), || js::el(js::text("button"), js::object(vec![("class", js::text("button secondary")), ("disabled", js::not(js::get(card.clone(), js::text("ready")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("copyQuoteCard")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("copy"))), js::get(words.clone(), js::text("quotecard.copy"))]))), closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn TOUR_ICONS() -> Value {
  return js::object(vec![("account", js::get(ICONS(), js::text("person"))), ("search", js::get(ICONS(), js::text("magnifier"))), ("theme", js::get(ICONS(), js::text("sun")))]);
}

fn tourWindow(given350_: Value) -> Value {
  let from351_ = given350_.clone();
  let words = js::get(from351_.clone(), js::text("words"));
  let tour = js::get(from351_.clone(), js::text("tour"));
  let wide = js::get(from351_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums card-window") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("search"))]), js::list(vec![js::el(js::text("span"), js::object(vec![("class", js::text("icon empty-icon")), ("text", js::get(TOUR_ICONS(), js::get(tour.clone(), js::text("place"))))]), js::list(vec![])), js::el(js::text("p"), js::object(vec![("class", js::text("grow")), ("text", js::get(tour.clone(), js::text("text")))]), js::list(vec![]))])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("tourOn")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::get(tour.clone(), js::text("last")).truthy() { js::get(ICONS(), js::text("check")) } else { js::get(ICONS(), js::text("forward")) })), js::get(words.clone(), (if js::get(tour.clone(), js::text("last")).truthy() { js::text("common.done") } else { js::text("common.next") }))])), js::both(js::not(js::get(tour.clone(), js::text("first"))), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("tourBack")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("back"))), js::get(words.clone(), js::text("common.back"))]))), js::both(js::not(js::get(tour.clone(), js::text("last"))), || closeButton(js::get(words.clone(), js::text("common.close"))))]))]));
}

fn REMINDERS() -> Value {
  return js::list(vec![js::object(vec![("when", js::text("later")), ("word", js::text("bookmarkReminder.later"))]), js::object(vec![("when", js::text("tomorrow")), ("word", js::text("bookmarkReminder.tomorrow"))]), js::object(vec![("when", js::text("nextWeek")), ("word", js::text("bookmarkReminder.nextWeek"))])]);
}

fn reminderChoices(given352_: Value) -> Value {
  let from353_ = given352_.clone();
  let words = js::get(from353_.clone(), js::text("words"));
  let form = js::get(from353_.clone(), js::text("form"));
  return js::list(vec![js::map(REMINDERS(), |given354_: Value, unused1_: Value| -> Value {
    let from355_ = given354_.clone();
    let when = js::get(from355_.clone(), js::text("when"));
    let word = js::get(from355_.clone(), js::text("word"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("disabled", js::get(form.clone(), js::text("busy"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("remind")), ("with", js::list(vec![when.clone()]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("clock"))), js::get(words.clone(), word.clone())]));
  }), js::both(js::get(form.clone(), js::text("there")), || js::el(js::text("button"), js::object(vec![("class", js::text("menu-item")), ("disabled", js::get(form.clone(), js::text("busy"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("remind")), ("with", js::list(vec![js::text("clear")]))])]))]))]), js::list(vec![icon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("bookmarkReminder.clear"))])))]);
}

fn tagChoices(given356_: Value) -> Value {
  let from357_ = given356_.clone();
  let words = js::get(from357_.clone(), js::text("words"));
  let form = js::get(from357_.clone(), js::text("form"));
  return js::list(vec![js::both(js::get(form.clone(), js::text("waiting")), || js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), js::text("common.loading")))]), js::list(vec![]))), js::both(js::both(js::both(js::not(js::get(form.clone(), js::text("waiting"))), || js::not(js::get(form.clone(), js::text("trouble")))), || js::same(js::get(js::get(form.clone(), js::text("choices")), js::text("length")), js::number(0.0))), || nothing(js::get(ICONS(), js::text("tag")), js::get(words.clone(), js::text("tags.none")))), js::map(js::get(form.clone(), js::text("choices")), |given358_: Value, unused1_: Value| -> Value {
    let from359_ = given358_.clone();
    let id = js::get(from359_.clone(), js::text("id"));
    let label = js::get(from359_.clone(), js::text("label"));
    let picked = js::get(from359_.clone(), js::text("picked"));
    return js::el(js::text("button"), js::object(vec![("class", js::text("check")), ("aria-pressed", picked.clone()), ("disabled", js::both(js::get(form.clone(), js::text("full")), || js::not(picked.clone()))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("pickTag")), ("with", js::list(vec![id.clone()]))])]))]))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", (if picked.clone().truthy() { js::text("check-box check-on") } else { js::text("check-box") }))]), js::list(vec![js::both(picked.clone(), || icon(js::get(ICONS(), js::text("check"))))])), label.clone()]));
  })]);
}

fn moreLine(given360_: Value) -> Value {
  let from361_ = given360_.clone();
  let words = js::get(from361_.clone(), js::text("words"));
  let form = js::get(from361_.clone(), js::text("form"));
  return js::list(vec![js::el(js::text("p"), js::object(vec![("class", js::text("muted")), ("text", js::get(words.clone(), (if js::same(js::get(form.clone(), js::text("kind")), js::text("link")).truthy() { js::text("featuredLink.prompt") } else { js::text("publishedPage.badSlug") })))]), js::list(vec![])), js::el(js::text("input"), js::object(vec![("class", js::text("box")), ("name", js::text("more")), ("type", js::text("text")), ("aria-label", js::get(words.clone(), (if js::same(js::get(form.clone(), js::text("kind")), js::text("link")).truthy() { js::text("featuredLink.add") } else { js::text("publishedPage.slugLabel") }))), ("maxlength", js::get(form.clone(), js::text("most"))), ("value", js::get(form.clone(), js::text("text"))), ("on", js::object(vec![("input", js::list(vec![js::object(vec![("do", js::text("typed")), ("with", js::list(vec![js::text("more")]))])])), ("enter", js::list(vec![js::object(vec![("do", js::text("saveMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![]))]);
}

fn formTitle(given362_: Value) -> Value {
  let from363_ = given362_.clone();
  let words = js::get(from363_.clone(), js::text("words"));
  let form = js::get(from363_.clone(), js::text("form"));
  return (if js::same(js::get(form.clone(), js::text("kind")), js::text("remind")).truthy() { js::get(words.clone(), js::text("bookmarkReminder.label")) } else { (if js::same(js::get(form.clone(), js::text("kind")), js::text("tags")).truthy() { js::get(form.clone(), js::text("tagsLabel")) } else { (if js::same(js::get(form.clone(), js::text("kind")), js::text("link")).truthy() { js::get(words.clone(), (if js::get(form.clone(), js::text("there")).truthy() { js::text("featuredLink.change") } else { js::text("featuredLink.add") })) } else { js::get(words.clone(), js::text("publishedPage.slugLabel")) }) }) });
}

fn FORM_ICONS() -> Value {
  return js::object(vec![("remind", js::get(ICONS(), js::text("clock"))), ("tags", js::get(ICONS(), js::text("tag"))), ("link", js::get(ICONS(), js::text("globe"))), ("slug", js::get(ICONS(), js::text("page")))]);
}

fn moreWindow(state: Value) -> Value {
  let from364_ = state.clone();
  let words = js::get(from364_.clone(), js::text("words"));
  let form = js::get(from364_.clone(), js::text("form"));
  let wide = js::get(from364_.clone(), js::text("wide"));
  return js::el(js::text("div"), js::object(vec![("class", (if wide.clone().truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("filter"))]), js::list(vec![(if js::same(js::get(form.clone(), js::text("kind")), js::text("remind")).truthy() { reminderChoices(state.clone()) } else { (if js::same(js::get(form.clone(), js::text("kind")), js::text("tags")).truthy() { tagChoices(state.clone()) } else { moreLine(state.clone()) }) })])), js::both(js::get(form.clone(), js::text("trouble")), || note(js::get(ICONS(), js::text("warning")), js::get(form.clone(), js::text("trouble")), js::text("note-red"))), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![js::both(js::different(js::get(form.clone(), js::text("kind")), js::text("remind")), || js::el(js::text("button"), js::object(vec![("class", js::text("button primary")), ("disabled", js::either(js::get(form.clone(), js::text("busy")), || js::get(form.clone(), js::text("waiting")))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("saveMore")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon((if js::get(form.clone(), js::text("busy")).truthy() { js::get(ICONS(), js::text("loader")) } else { js::get(ICONS(), js::text("check")) })), js::get(words.clone(), (if js::get(form.clone(), js::text("busy")).truthy() { js::text("common.loading") } else { (if js::same(js::get(form.clone(), js::text("kind")), js::text("slug")).truthy() { (if js::get(form.clone(), js::text("there")).truthy() { js::text("publishedPage.update") } else { js::text("publishedPage.publish") }) } else { js::text("common.save") }) }))]))), js::both(js::both(js::same(js::get(form.clone(), js::text("kind")), js::text("slug")), || js::get(form.clone(), js::text("there"))), || js::el(js::text("button"), js::object(vec![("class", js::text("button quiet")), ("disabled", js::get(form.clone(), js::text("busy"))), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("takeOff")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("trash"))), js::get(words.clone(), js::text("publishedPage.unpublish"))]))), closeButton(js::get(words.clone(), js::text("common.cancel")))]))]));
}

fn toyWindow(given365_: Value) -> Value {
  let from366_ = given365_.clone();
  let words = js::get(from366_.clone(), js::text("words"));
  return js::el(js::text("div"), js::object(vec![("class", js::text("forums"))]), js::list(vec![js::el(js::text("div"), js::object(vec![("class", js::text("toy")), ("data-enter", js::text("balls")), ("data-colors", js::text("#e8a33d #5b8def #e25d7a #4fb39a #9a6fd8"))]), js::list(vec![])), js::el(js::text("div"), js::object(vec![("class", js::text("buttons"))]), js::list(vec![closeButton(js::get(words.clone(), js::text("common.close")))]))]));
}

fn topBanner(given367_: Value) -> Value {
  let from368_ = given367_.clone();
  let words = js::get(from368_.clone(), js::text("words"));
  let banner = js::get(from368_.clone(), js::text("banner"));
  return js::el(js::text("section"), js::object(vec![("class", js::text("top-banner")), ("aria-label", js::get(words.clone(), js::text("banner.label")))]), js::list(vec![icon(js::get(ICONS(), js::text("megaphone"))), js::el(js::text("p"), js::object(vec![("class", js::text("two-lines grow")), ("text", js::get(banner.clone(), js::text("text")))]), js::list(vec![])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("openLink")), ("with", js::list(vec![js::get(banner.clone(), js::text("href"))]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("open"))), js::get(words.clone(), js::text("banner.readIt"))])), js::el(js::text("button"), js::object(vec![("class", js::text("button quiet small-button")), ("on", js::object(vec![("click", js::list(vec![js::object(vec![("do", js::text("hideBanner")), ("with", js::list(vec![]))])]))]))]), js::list(vec![countIcon(js::get(ICONS(), js::text("cross"))), js::get(words.clone(), js::text("banner.dismiss"))]))]));
}

pub fn posts(state: Value) -> Value {
  return js::el(js::text("div"), js::object(vec![("class", js::text("screen")), ("dir", (if js::get(state.clone(), js::text("rightToLeft")).truthy() { js::text("rtl") } else { js::text("ltr") }))]), js::list(vec![js::both(js::get(state.clone(), js::text("beta")), || js::el(js::text("p"), js::object(vec![("class", js::text("beta-strip")), ("text", js::get(js::get(state.clone(), js::text("words")), js::text("app.betaBanner")))]), js::list(vec![]))), js::both(js::get(state.clone(), js::text("announcement")), || js::el(js::text("p"), js::object(vec![("class", js::text("announcement")), ("text", js::get(state.clone(), js::text("announcement")))]), js::list(vec![]))), js::both(js::get(state.clone(), js::text("banner")), || topBanner(state.clone())), (if js::get(state.clone(), js::text("wide")).truthy() { desk(state.clone()) } else { phone(state.clone()) }), menus(state.clone()), js::both(js::get(state.clone(), js::text("leaving")), || warning(state.clone())), js::both(js::get(state.clone(), js::text("forums")), || onTop(js::get(ICONS(), js::text("globe")), js::get(js::get(state.clone(), js::text("words")), js::text("forums.title")), forumList(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("writing")), || writer((if js::get(js::get(state.clone(), js::text("writing")), js::text("idea")).truthy() { js::get(ICONS(), js::text("lightbulb")) } else { js::get(ICONS(), js::text("pen")) }), js::get(js::get(state.clone(), js::text("words")), (if js::get(js::get(state.clone(), js::text("writing")), js::text("idea")).truthy() { js::text("composer.shareSuggestion") } else { js::text("composer.startConversation") })), state.clone())), js::both(js::get(state.clone(), js::text("about")), || onTop((if js::get(js::get(state.clone(), js::text("about")), js::text("report")).truthy() { js::get(ICONS(), js::text("flag")) } else { js::get(ICONS(), js::text("pen")) }), js::get(js::get(state.clone(), js::text("words")), (if js::get(js::get(state.clone(), js::text("about")), js::text("member")).truthy() { js::text("reports.titleProfile") } else { (if js::get(js::get(state.clone(), js::text("about")), js::text("report")).truthy() { js::text("reports.titlePost") } else { js::text("render.editPost") }) })), writingAbout(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("card")), || onTop(js::get(ICONS(), js::text("person")), js::glue(js::list(vec![js::text("@"), js::get(js::get(js::get(state.clone(), js::text("card")), js::text("member")), js::text("name"))])), memberCard(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("pollForm")), || onTop(js::get(ICONS(), js::text("poll")), js::get(js::get(state.clone(), js::text("words")), js::text("shell.pollTitle")), pollWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("gallery")), || onTop(js::get(ICONS(), js::text("images")), js::get(js::get(state.clone(), js::text("words")), js::text("shell.galleryTitle")), galleryWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("sharing")), || onTop(js::get(ICONS(), js::text("share")), js::get(js::get(state.clone(), js::text("words")), js::text("share.menuLabel")), shareWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("quoteCard")), || onTop(js::get(ICONS(), js::text("images")), js::get(js::get(state.clone(), js::text("words")), js::text("quotecard.title")), quoteWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("picker")), || onTop(js::get(ICONS(), js::text("smile")), js::get(js::get(state.clone(), js::text("words")), js::text("emojiPicker.title")), emojiWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("savedReplies")), || onTop(js::get(ICONS(), js::text("clipboard")), js::get(js::get(state.clone(), js::text("words")), js::text("modules.label.cannedReplies")), savedWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("pollTime")), || onTop(js::get(ICONS(), js::text("clock")), js::get(js::get(state.clone(), js::text("words")), js::text("polls.deadlineLabel")), pollTimes(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("part")), || (if js::same(js::get(js::get(state.clone(), js::text("part")), js::text("instead")), js::nothing()).truthy() { onTop(js::get(ICONS(), js::text("marker")), js::get(js::get(state.clone(), js::text("words")), js::text("part.title")), partWindow(state.clone()), state.clone()) } else { onTop(js::get(ICONS(), js::text("pen")), js::get(js::get(state.clone(), js::text("words")), js::text("render.editPost")), changePart(state.clone()), state.clone()) })), js::both(js::get(state.clone(), js::text("naming")), || onTop(js::get(ICONS(), js::text("folder")), js::get(js::get(state.clone(), js::text("words")), (if js::get(js::get(state.clone(), js::text("naming")), js::text("new")).truthy() { js::text("folders.new") } else { js::text("folders.rename") })), folderWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("shelf")), || onTop(js::get(ICONS(), js::text("folder")), js::get(js::get(state.clone(), js::text("words")), js::text("folders.addTo")), shelfWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("form")), || onTop(js::get(FORM_ICONS(), js::get(js::get(state.clone(), js::text("form")), js::text("kind"))), formTitle(state.clone()), moreWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("tour")), || onTop(js::get(ICONS(), js::text("compass")), js::get(js::get(state.clone(), js::text("words")), js::text("newcomer.tourStart")), tourWindow(state.clone()), state.clone())), js::both(js::get(state.clone(), js::text("asking")), || question(state.clone())), js::both(js::both(js::get(state.clone(), js::text("door")), || js::get(js::get(state.clone(), js::text("door")), js::text("ban"))), || onTop(js::get(ICONS(), js::text("gavel")), js::get(js::get(state.clone(), js::text("words")), js::text("banned.heading")), bannedWindow(state.clone()), state.clone())), js::both(js::both(js::get(state.clone(), js::text("door")), || js::not(js::get(js::get(state.clone(), js::text("door")), js::text("ban")))), || onTop(js::get(ICONS(), js::text("signIn")), js::get(js::get(state.clone(), js::text("words")), (if js::get(js::get(state.clone(), js::text("door")), js::text("code")).truthy() { js::text("auth.totpTitle") } else { js::text("common.signIn") })), js::el(js::text("div"), js::object(vec![("class", (if js::get(state.clone(), js::text("wide")).truthy() { js::text("forums forums-wide") } else { js::text("forums") }))]), js::list(vec![signingIn(state.clone())])), state.clone())), js::both(js::get(state.clone(), js::text("help")), || shortcuts(state.clone())), js::both(js::get(state.clone(), js::text("picture")), || lightbox(state.clone())), js::both(js::get(js::get(state.clone(), js::text("fun")), js::text("toy")), || onTop(js::get(ICONS(), js::text("sparkles")), js::get(js::get(state.clone(), js::text("words")), js::text("fun.toyTitle")), toyWindow(state.clone()), state.clone())), js::both(js::get(js::get(state.clone(), js::text("fun")), js::text("party")), || js::el(js::text("div"), js::object(vec![("class", js::text("confetti")), ("data-enter", js::text("confetti")), ("data-colors", js::text("#26ccff #a25afd #ff5e7e #88ff5a #fcff42 #ffa62d #ff36ff"))]), js::list(vec![])))]));
}

pub static STYLES: &[Rule] = &[
  Rule { class: "screen", when: "", style: Style { row: Some(false), grow: Some(1.0), background: Some((0xf7efdcff, 0x131b27ff)), color: Some((0x24364aff, 0xe8e4d8ff)), font_size: Some(16.0), line_height: Some(1.6), dot_gap: Some(12.0), dot_size: Some(1.2), dot_color: Some((0xcfbf9cff, 0x26344aff)), ..Style::NONE } },
  Rule { class: "page", when: "", style: Style { row: Some(false), scroll: Some(true), padding_top: Some(25.6), padding_right: Some(20.0), padding_bottom: Some(48.0), padding_left: Some(20.0), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "page-narrow", when: "", style: Style { padding_top: Some(23.2), padding_right: Some(10.0), padding_bottom: Some(40.0), padding_left: Some(10.0), ..Style::NONE } },
  Rule { class: "column", when: "", style: Style { row: Some(false), centered: Some(true), gap: Some(16.0), max_width: Some(780.0), ..Style::NONE } },
  Rule { class: "grow", when: "", style: Style { grow: Some(1.0), ..Style::NONE } },
  Rule { class: "icon", when: "", style: Style { font_size: Some(18.0), line_height: Some(1.1), weight: Some(400.0), font: Some("Wempos Forum Icons"), ..Style::NONE } },
  Rule { class: "heading-row", when: "", style: Style { row: Some(true), gap: Some(8.8), align: Some("center"), ..Style::NONE } },
  Rule { class: "heading-icon", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), font_size: Some(23.2), ..Style::NONE } },
  Rule { class: "muted", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), ..Style::NONE } },
  Rule { class: "small", when: "", style: Style { font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "bold", when: "", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "center", when: "", style: Style { text_align: Some("center"), ..Style::NONE } },
  Rule { class: "heading", when: "", style: Style { font_size: Some(24.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "page-heading", when: "", style: Style { font_size: Some(37.6), line_height: Some(1.2), weight: Some(700.0), letter_spacing: Some(-0.035), ..Style::NONE } },
  Rule { class: "code-404", when: "", style: Style { color: Some((0xc65343ff, 0xc45744ff)), font_size: Some(120.0), line_height: Some(1.0), weight: Some(700.0), letter_spacing: Some(0.04), ..Style::NONE } },
  Rule { class: "code-404-narrow", when: "", style: Style { font_size: Some(75.2), ..Style::NONE } },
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
  Rule { class: "chosen", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x2d573fff, 0xd7ecd9ff)), border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(2.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "count-button", when: "", style: Style { padding_top: Some(6.4), padding_right: Some(11.2), padding_bottom: Some(6.4), padding_left: Some(11.2), ..Style::NONE } },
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
  Rule { class: "beta-strip", when: "", style: Style { padding_top: Some(7.2), padding_right: Some(14.4), padding_bottom: Some(7.2), padding_left: Some(14.4), background: Some((0xb3261eff, 0xb3261eff)), color: Some((0xffffffff, 0xffffffff)), font_size: Some(15.2), weight: Some(700.0), text_align: Some("center"), edge: Some("bottom"), edge_width: Some(2.0), edge_color: Some((0x5c0000ff, 0x5c0000ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "top-banner", when: "", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(7.2), padding_right: Some(16.0), padding_bottom: Some(7.2), padding_left: Some(16.0), align: Some("center"), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), edge: Some("bottom"), edge_width: Some(2.0), edge_color: Some((0xcbbd9fff, 0x3d4d61ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "translation", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), ..Style::NONE } },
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
  Rule { class: "bar-name", when: "", style: Style { max_width: Some(72.0), clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "bar-icon", when: "", style: Style { font_size: Some(24.0), ..Style::NONE } },
  Rule { class: "opening", when: "", style: Style { row: Some(false), gap: Some(25.6), ..Style::NONE } },
  Rule { class: "list-top", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "intro", when: "", style: Style { row: Some(false), gap: Some(16.0), padding_top: Some(27.2), padding_right: Some(27.2), padding_bottom: Some(27.2), padding_left: Some(27.2), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0x687f5fff, 0x687f5fff)), border_width: Some(2.0), radius_top_left: Some(18.4), radius_top_right: Some(12.0), radius_bottom_right: Some(16.0), radius_bottom_left: Some(9.6), shadow_x: Some(5.0), shadow_y: Some(6.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), tilt: Some(-0.25), shadow_blur: Some(0.0), dashed: Some(false), rule_gap: Some(31.68), rule_width: Some(0.64), rule_color: Some((0x5b7c5b1f, 0x5b7c5b1f)), ..Style::NONE } },
  Rule { class: "intro-narrow", when: "", style: Style { padding_top: Some(18.4), padding_right: Some(18.4), padding_bottom: Some(18.4), padding_left: Some(18.4), tilt: Some(-0.15), ..Style::NONE } },
  Rule { class: "tape", when: "", style: Style { row: Some(true), width: Some(88.0), height: Some(21.6), justify: Some("between"), background: Some((0xf3cf67b8, 0xf3cf67b8)), floats: Some(true), top: Some(-12.8), left: Some(22.4), tilt: Some(-3.0), ..Style::NONE } },
  Rule { class: "tape-end", when: "", style: Style { width: Some(1.0), background: Some((0xd3a954ff, 0xd3a954ff)), ..Style::NONE } },
  Rule { class: "intro-title", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), font_size: Some(44.0), line_height: Some(1.15), weight: Some(700.0), letter_spacing: Some(-0.045), ..Style::NONE } },
  Rule { class: "intro-title-narrow", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(28.8), padding_bottom: Some(0.0), padding_left: Some(0.0), font_size: Some(32.0), ..Style::NONE } },
  Rule { class: "intro-text", when: "", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), font_size: Some(17.28), line_height: Some(1.85), ..Style::NONE } },
  Rule { class: "tags", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.8), padding_top: Some(0.0), padding_right: Some(48.0), padding_bottom: Some(0.0), padding_left: Some(0.0), ..Style::NONE } },
  Rule { class: "tag", when: "", style: Style { row: Some(true), gap: Some(6.4), padding_top: Some(4.0), padding_right: Some(11.2), padding_bottom: Some(4.0), padding_left: Some(11.2), align: Some("center"), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x2d573fff, 0xd7ecd9ff)), border_color: Some((0x667c61ff, 0x667c61ff)), border_width: Some(1.0), radius_top_left: Some(7.2), radius_top_right: Some(12.0), radius_bottom_right: Some(6.4), radius_bottom_left: Some(11.2), font_size: Some(14.4), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "tag-red", when: "", style: Style { background: Some((0xf5d5c5ff, 0x41201fff)), color: Some((0x842f27ff, 0xf4b0a4ff)), border_color: Some((0x9d5749ff, 0x9d5749ff)), border_width: Some(1.0), tilt: Some(1.4), dashed: Some(false), ..Style::NONE } },
  Rule { class: "tag-yellow", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x33240dff)), tilt: Some(-1.0), ..Style::NONE } },
  Rule { class: "doodle", when: "", style: Style { color: Some((0xc65343ff, 0xc45744ff)), font_size: Some(23.2), weight: Some(700.0), floats: Some(true), tilt: Some(8.0), ..Style::NONE } },
  Rule { class: "doodle-wide", when: "", style: Style { right: Some(19.2), bottom: Some(16.0), ..Style::NONE } },
  Rule { class: "doodle-narrow", when: "", style: Style { top: Some(11.2), right: Some(16.0), ..Style::NONE } },
  Rule { class: "panel", when: "", style: Style { row: Some(false), gap: Some(18.4), padding_top: Some(23.2), padding_right: Some(23.2), padding_bottom: Some(23.2), padding_left: Some(23.2), align: Some("start"), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(10.4), radius_top_right: Some(16.0), radius_bottom_right: Some(9.6), radius_bottom_left: Some(14.4), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "panel-narrow", when: "", style: Style { gap: Some(16.0), padding_top: Some(16.8), padding_right: Some(16.8), padding_bottom: Some(16.8), padding_left: Some(16.8), ..Style::NONE } },
  Rule { class: "panel-wide", when: "", style: Style { gap: Some(12.8), align: Some("stretch"), ..Style::NONE } },
  Rule { class: "tools", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(4.8), ..Style::NONE } },
  Rule { class: "tools-touch", when: "", style: Style { row: Some(true), gap: Some(8.0), padding_top: Some(0.0), padding_right: Some(4.8), padding_bottom: Some(5.6), padding_left: Some(0.0), swipe: Some(true), ..Style::NONE } },
  Rule { class: "tool", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), width: Some(36.8), min_height: Some(36.8), ..Style::NONE } },
  Rule { class: "tool-touch", when: "", style: Style { width: Some(44.0), min_height: Some(44.0), ..Style::NONE } },
  Rule { class: "tool-words", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(11.2), padding_bottom: Some(0.0), padding_left: Some(11.2), min_height: Some(36.8), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "tool-words-touch", when: "", style: Style { min_height: Some(44.0), ..Style::NONE } },
  Rule { class: "format-help", when: "", style: Style { row: Some(false), gap: Some(4.8), padding_top: Some(9.6), padding_right: Some(12.8), padding_bottom: Some(9.6), padding_left: Some(12.8), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x87917eff, 0x87917eff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), line_height: Some(1.45), dashed: Some(false), ..Style::NONE } },
  Rule { class: "format-line", when: "", style: Style { row: Some(true), gap: Some(12.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "format-typed", when: "", style: Style { width: Some(136.0), font_size: Some(14.4), font: Some("monospace"), ..Style::NONE } },
  Rule { class: "names", when: "", style: Style { row: Some(false), padding_top: Some(5.6), padding_right: Some(5.6), padding_bottom: Some(5.6), padding_left: Some(5.6), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x87917eff, 0x87917eff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "thumbs", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("start"), ..Style::NONE } },
  Rule { class: "thumb", when: "", style: Style { row: Some(false), gap: Some(5.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "thumb-button", when: "", style: Style { width: Some(96.0), height: Some(96.0), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), ..Style::NONE } },
  Rule { class: "thumb-button", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "thumb-picture", when: "", style: Style { width: Some(96.0), height: Some(96.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "watching", when: "", style: Style { row: Some(false), gap: Some(8.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "tiles", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(11.2), align: Some("start"), ..Style::NONE } },
  Rule { class: "tile", when: "", style: Style { row: Some(false), gap: Some(3.2), width: Some(137.6), align: Some("start"), text_align: Some("start"), ..Style::NONE } },
  Rule { class: "tile", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "tile-picture", when: "", style: Style { width: Some(137.6), height: Some(112.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(9.6), radius_top_right: Some(12.8), radius_bottom_right: Some(8.0), radius_bottom_left: Some(11.2), dashed: Some(false), ..Style::NONE } },
  Rule { class: "tile-title", when: "", style: Style { font_size: Some(14.4), line_height: Some(1.3), weight: Some(700.0), clamp: Some(2.0), ..Style::NONE } },
  Rule { class: "tile-author", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), line_height: Some(1.3), ..Style::NONE } },
  Rule { class: "gif", when: "", style: Style { width: Some(102.4), height: Some(102.4), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(3.0), radius_top_left: Some(9.6), radius_top_right: Some(9.6), radius_bottom_right: Some(9.6), radius_bottom_left: Some(9.6), dashed: Some(false), ..Style::NONE } },
  Rule { class: "gif-picked", when: "", style: Style { border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(3.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "gif", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "gif-picture", when: "", style: Style { width: Some(96.0), height: Some(96.0), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "gif-check", when: "", style: Style { floats: Some(true), top: Some(4.0), right: Some(4.0), ..Style::NONE } },
  Rule { class: "emoji-row", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(3.2), ..Style::NONE } },
  Rule { class: "emoji", when: "", style: Style { row: Some(true), width: Some(44.0), height: Some(44.0), align: Some("center"), justify: Some("center"), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), font_size: Some(24.0), line_height: Some(1.0), ..Style::NONE } },
  Rule { class: "emoji", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "emoji", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "aside", when: "", style: Style { row: Some(false), gap: Some(8.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "behind", when: "", style: Style { row: Some(false), gap: Some(4.0), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), align: Some("start"), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "player", when: "", style: Style { row: Some(false), gap: Some(8.0), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "behind", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "behind", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "write-box", when: "", style: Style { min_height: Some(112.0), justify: Some("start"), ..Style::NONE } },
  Rule { class: "too-long", when: "", style: Style { color: Some((0x842f27ff, 0xf4b0a4ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "answering", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "panel-title", when: "", style: Style { font_size: Some(24.0), weight: Some(700.0), letter_spacing: Some(-0.025), ..Style::NONE } },
  Rule { class: "panel-button", when: "", style: Style { min_height: Some(44.0), ..Style::NONE } },
  Rule { class: "tab", when: "", style: Style { row: Some(true), gap: Some(6.4), padding_top: Some(7.2), padding_right: Some(14.4), padding_bottom: Some(7.2), padding_left: Some(14.4), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "views", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), align: Some("center"), ..Style::NONE } },
  Rule { class: "view", when: "", style: Style { row: Some(true), gap: Some(5.6), padding_top: Some(4.0), padding_right: Some(11.2), padding_bottom: Some(4.0), padding_left: Some(11.2), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(19.2), radius_top_right: Some(19.2), radius_bottom_right: Some(19.2), radius_bottom_left: Some(19.2), font_size: Some(14.4), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "view-narrow", when: "", style: Style { min_height: Some(46.4), ..Style::NONE } },
  Rule { class: "picked", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24364aff, 0x33240dff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "hit", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x24364aff, 0xe8e4d8ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "found", when: "", style: Style { row: Some(true), gap: Some(9.6), align: Some("start"), color: Some((0x52606fff, 0xa4aebaff)), ..Style::NONE } },
  Rule { class: "found-text", when: "", style: Style { row: Some(false), align: Some("start"), ..Style::NONE } },
  Rule { class: "found-title", when: "", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "forums", when: "", style: Style { row: Some(false), gap: Some(16.0), ..Style::NONE } },
  Rule { class: "forums-wide", when: "", style: Style { width: Some(480.0), ..Style::NONE } },
  Rule { class: "quote-picture", when: "", style: Style { width: Some(480.0), height: Some(252.0), ..Style::NONE } },
  Rule { class: "quote-picture-small", when: "", style: Style { width: Some(328.0), height: Some(172.8), ..Style::NONE } },
  Rule { class: "writer", when: "", style: Style { width: Some(704.0), ..Style::NONE } },
  Rule { class: "writer-panel", when: "", style: Style { scroll: Some(true), max_width: Some(768.0), ..Style::NONE } },
  Rule { class: "forum-row", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "forum-about", when: "", style: Style { font_size: Some(13.6), weight: Some(400.0), ..Style::NONE } },
  Rule { class: "key", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(8.0), padding_bottom: Some(0.0), padding_left: Some(8.0), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(5.6), radius_top_right: Some(5.6), radius_bottom_right: Some(5.6), radius_bottom_left: Some(5.6), shadow_x: Some(1.0), shadow_y: Some(2.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), font_size: Some(13.6), weight: Some(700.0), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "check", when: "", style: Style { row: Some(true), gap: Some(9.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "check-box", when: "", style: Style { row: Some(true), width: Some(24.0), height: Some(24.0), align: Some("center"), justify: Some("center"), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(4.8), radius_top_right: Some(4.8), radius_bottom_right: Some(4.8), radius_bottom_left: Some(4.8), line_height: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "check-on", when: "", style: Style { background: Some((0x397357ff, 0x378255ff)), color: Some((0xffffffff, 0xffffffff)), ..Style::NONE } },
  Rule { class: "empty", when: "", style: Style { row: Some(false), gap: Some(12.8), padding_top: Some(32.0), padding_right: Some(16.0), padding_bottom: Some(32.0), padding_left: Some(16.0), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), border_color: Some((0xa79a7aff, 0xa79a7aff)), border_width: Some(2.0), radius_top_left: Some(10.4), radius_top_right: Some(16.0), radius_bottom_right: Some(9.6), radius_bottom_left: Some(14.4), text_align: Some("center"), dashed: Some(true), ..Style::NONE } },
  Rule { class: "empty-icon", when: "", style: Style { color: Some((0x397357ff, 0x378255ff)), font_size: Some(32.0), ..Style::NONE } },
  Rule { class: "note", when: "", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(8.0), padding_right: Some(12.8), padding_bottom: Some(8.0), padding_left: Some(12.8), align: Some("start"), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x87917eff, 0x87917eff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), font_size: Some(14.72), line_height: Some(1.45), dashed: Some(false), ..Style::NONE } },
  Rule { class: "hello", when: "", style: Style { align: Some("center"), ..Style::NONE } },
  Rule { class: "note-red", when: "", style: Style { background: Some((0xf5d5c5ff, 0x41201fff)), color: Some((0x842f27ff, 0xf4b0a4ff)), border_color: Some((0xc65343ff, 0xc45744ff)), border_width: Some(1.5), dashed: Some(false), ..Style::NONE } },
  Rule { class: "said", when: "", style: Style { row: Some(true), gap: Some(5.6), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "box-title", when: "", style: Style { row: Some(true), gap: Some(6.4), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), weight: Some(700.0), ..Style::NONE } },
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
  Rule { class: "card-answer", when: "", style: Style { border_color: Some((0x334a3aff, 0xc9e4cdff)), border_width: Some(2.0), dashed: Some(false), edge: Some("left"), edge_width: Some(6.0), edge_color: Some((0x334a3aff, 0xc9e4cdff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "answer-chip", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x334a3aff, 0xc9e4cdff)), border_width: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "marks", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "rank", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), weight: Some(800.0), ..Style::NONE } },
  Rule { class: "avatar", when: "", style: Style { clip: Some(true), width: Some(40.0), height: Some(40.0), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x738467ff, 0x738467ff)), border_width: Some(2.0), radius_top_left: Some(20.0), radius_top_right: Some(20.0), radius_bottom_right: Some(20.0), radius_bottom_left: Some(20.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "avatar-drawn", when: "", style: Style { row: Some(false), padding_top: Some(6.75), padding_right: Some(6.75), padding_bottom: Some(6.75), padding_left: Some(6.75), ..Style::NONE } },
  Rule { class: "avatar-row", when: "", style: Style { row: Some(true), ..Style::NONE } },
  Rule { class: "avatar-square", when: "", style: Style { width: Some(4.5), height: Some(4.5), ..Style::NONE } },
  Rule { class: "avatar-small", when: "", style: Style { width: Some(24.0), height: Some(24.0), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(12.0), radius_top_right: Some(12.0), radius_bottom_right: Some(12.0), radius_bottom_left: Some(12.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "avatar-big", when: "", style: Style { width: Some(80.0), height: Some(80.0), radius_top_left: Some(40.0), radius_top_right: Some(40.0), radius_bottom_right: Some(40.0), radius_bottom_left: Some(40.0), ..Style::NONE } },
  Rule { class: "avatar-drawn-big", when: "", style: Style { padding_top: Some(15.5), padding_right: Some(15.5), padding_bottom: Some(15.5), padding_left: Some(15.5), ..Style::NONE } },
  Rule { class: "avatar-square-big", when: "", style: Style { width: Some(9.0), height: Some(9.0), ..Style::NONE } },
  Rule { class: "crown", when: "", style: Style { width: Some(23.4), height: Some(20.9), floats: Some(true), top: Some(-12.0), left: Some(8.32), ..Style::NONE } },
  Rule { class: "name", when: "", style: Style { weight: Some(700.0), ..Style::NONE } },
  Rule { class: "name-link", when: "", style: Style { line_height: Some(1.3), edge: Some("bottom"), edge_width: Some(2.0), edge_color: Some((0x397357ff, 0x378255ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "chip", when: "", style: Style { padding_top: Some(0.8), padding_right: Some(7.2), padding_bottom: Some(0.8), padding_left: Some(7.2), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.0), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(11.52), weight: Some(700.0), letter_spacing: Some(0.04), dashed: Some(false), ..Style::NONE } },
  Rule { class: "waiting-chip", when: "", style: Style { row: Some(true), gap: Some(5.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "chip-owner", when: "", style: Style { color: Some((0x8d690fff, 0xf0c674ff)), border_color: Some((0x8d690fff, 0xf0c674ff)), border_width: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "chip-admin", when: "", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), ..Style::NONE } },
  Rule { class: "chip-flair", when: "", style: Style { border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(1.0), letter_spacing: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "featured", when: "", style: Style { max_width: Some(256.0), color: Some((0x52606fff, 0xa4aebaff)), weight: Some(400.0), clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "decided-resolved", when: "", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x334a3aff, 0xc9e4cdff)), border_width: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "decided-declined", when: "", style: Style { color: Some((0xb3261eff, 0xb3261eff)), border_color: Some((0xb3261eff, 0xb3261eff)), border_width: Some(1.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "time", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.12), ..Style::NONE } },
  Rule { class: "time-link", when: "", style: Style { decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "in-button", when: "", style: Style { font_size: Some(16.0), ..Style::NONE } },
  Rule { class: "pinned", when: "", style: Style { color: Some((0x8d690fff, 0xf0c674ff)), ..Style::NONE } },
  Rule { class: "written", when: "", style: Style { row: Some(false), gap: Some(11.2), ..Style::NONE } },
  Rule { class: "folded", when: "", style: Style { clip: Some(true), max_height: Some(288.0), ..Style::NONE } },
  Rule { class: "words", when: "", style: Style { flow: Some(true), ..Style::NONE } },
  Rule { class: "body", when: "", style: Style { line_height: Some(1.75), ..Style::NONE } },
  Rule { class: "math-lines", when: "", style: Style { row: Some(false), gap: Some(3.2), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "math-row", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(4.48), align: Some("center"), ..Style::NONE } },
  Rule { class: "math-own", when: "", style: Style { row: Some(true), padding_top: Some(6.4), padding_right: Some(0.0), padding_bottom: Some(6.4), padding_left: Some(0.0), justify: Some("center"), ..Style::NONE } },
  Rule { class: "math-word", when: "", style: Style { row: Some(true), align: Some("center"), ..Style::NONE } },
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
  Rule { class: "code-block", when: "", style: Style { row: Some(false), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "code", when: "", style: Style { font_size: Some(14.4), font: Some("monospace"), ..Style::NONE } },
  Rule { class: "code-top", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "code-name", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.8), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "code-line", when: "", style: Style { row: Some(true), gap: Some(9.6), ..Style::NONE } },
  Rule { class: "line-number", when: "", style: Style { width: Some(35.2), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(14.4), text_align: Some("end"), font: Some("monospace"), ..Style::NONE } },
  Rule { class: "line-prompt", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), font_size: Some(14.4), weight: Some(700.0), font: Some("monospace"), ..Style::NONE } },
  Rule { class: "code-comment", when: "", style: Style { italic: Some(true), color: Some((0x5c6670ff, 0xa4aebaff)), ..Style::NONE } },
  Rule { class: "code-punctuation", when: "", style: Style { color: Some((0x4a5560ff, 0xc8ccd4ff)), ..Style::NONE } },
  Rule { class: "code-keyword", when: "", style: Style { color: Some((0x86378bff, 0xe3a6f0ff)), ..Style::NONE } },
  Rule { class: "code-string", when: "", style: Style { color: Some((0x2c6a2cff, 0xa8dc8fff)), ..Style::NONE } },
  Rule { class: "code-number", when: "", style: Style { color: Some((0x985000ff, 0xf5b77aff)), ..Style::NONE } },
  Rule { class: "code-function", when: "", style: Style { color: Some((0x1d5d9bff, 0x8cc4ffff)), ..Style::NONE } },
  Rule { class: "code-class", when: "", style: Style { color: Some((0x7a5200ff, 0xf0d080ff)), ..Style::NONE } },
  Rule { class: "code-operator", when: "", style: Style { color: Some((0x7a4a2aff, 0xe0c0a0ff)), ..Style::NONE } },
  Rule { class: "code-regex", when: "", style: Style { color: Some((0xa8321fff, 0xff9e8aff)), ..Style::NONE } },
  Rule { class: "code-deleted", when: "", style: Style { background: Some((0xfbe3e1ff, 0x4a2a30ff)), color: Some((0xa3282bff, 0xff9a9aff)), ..Style::NONE } },
  Rule { class: "code-inserted", when: "", style: Style { background: Some((0xe3f2e3ff, 0x24432eff)), color: Some((0x22672eff, 0x9fe0a8ff)), ..Style::NONE } },
  Rule { class: "tree-row", when: "", style: Style { row: Some(true), gap: Some(4.8), align: Some("center"), radius_top_left: Some(4.8), radius_top_right: Some(4.8), radius_bottom_right: Some(4.8), radius_bottom_left: Some(4.8), ..Style::NONE } },
  Rule { class: "tree-row", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "tree-row", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "tree-leaf", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(22.4), ..Style::NONE } },
  Rule { class: "reading", when: "", style: Style { row: Some(false), gap: Some(11.2), ..Style::NONE } },
  Rule { class: "details", when: "", style: Style { row: Some(false), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "details-head", when: "", style: Style { row: Some(true), gap: Some(8.0), padding_top: Some(5.6), padding_right: Some(13.6), padding_bottom: Some(5.6), padding_left: Some(13.6), min_height: Some(44.0), align: Some("center"), weight: Some(700.0), text_align: Some("start"), ..Style::NONE } },
  Rule { class: "details-head", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "details-head", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "details-inside", when: "", style: Style { row: Some(false), gap: Some(11.2), padding_top: Some(3.2), padding_right: Some(13.6), padding_bottom: Some(12.0), padding_left: Some(13.6), ..Style::NONE } },
  Rule { class: "notes", when: "", style: Style { row: Some(false), gap: Some(3.2), padding_top: Some(8.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), color: Some((0x52606fff, 0xa4aebaff)), edge: Some("top"), edge_width: Some(1.0), edge_color: Some((0xcbbd9fff, 0x3d4d61ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "text-note", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x245f49ff, 0x7fd0a2ff)), font_size: Some(12.8), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "text-aside", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(14.72), ..Style::NONE } },
  Rule { class: "text-date", when: "", style: Style { decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "tick", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), font_size: Some(20.0), weight: Some(400.0), font: Some("Wempos Forum Icons"), ..Style::NONE } },
  Rule { class: "tick-fixed", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(20.0), weight: Some(400.0), font: Some("Wempos Forum Icons"), ..Style::NONE } },
  Rule { class: "list", when: "", style: Style { row: Some(false), gap: Some(3.2), padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(12.8), ..Style::NONE } },
  Rule { class: "list-item", when: "", style: Style { row: Some(true), gap: Some(9.6), ..Style::NONE } },
  Rule { class: "quote", when: "", style: Style { row: Some(true), background: Some((0xe7efd9ff, 0x253c30ff)), radius_top_left: Some(0.0), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(0.0), ..Style::NONE } },
  Rule { class: "quote-strip", when: "", style: Style { width: Some(4.0), background: Some((0xcbbd9fff, 0x3d4d61ff)), ..Style::NONE } },
  Rule { class: "quote-text", when: "", style: Style { row: Some(false), padding_top: Some(5.6), padding_right: Some(14.4), padding_bottom: Some(5.6), padding_left: Some(14.4), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "pictures", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "picture-button", when: "", style: Style { min_height: Some(48.0), max_height: Some(352.0), ..Style::NONE } },
  Rule { class: "picture", when: "", style: Style { max_height: Some(352.0), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "replies", when: "", style: Style { row: Some(false), gap: Some(5.6), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "reply", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "reply-name", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "reply-text", when: "", style: Style { grow: Some(1.0), clamp: Some(1.0), ..Style::NONE } },
  Rule { class: "reply-time", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.48), ..Style::NONE } },
  Rule { class: "votes", when: "", style: Style { row: Some(true), gap: Some(4.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "vote-score", when: "", style: Style { width: Some(32.0), weight: Some(700.0), text_align: Some("center"), ..Style::NONE } },
  Rule { class: "emoji-face", when: "", style: Style { font_size: Some(16.8), line_height: Some(1.0), weight: Some(400.0), ..Style::NONE } },
  Rule { class: "emoji-reactions", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(5.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "emoji-reaction", when: "", style: Style { padding_top: Some(4.0), padding_right: Some(9.6), padding_bottom: Some(4.0), padding_left: Some(9.6), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(16.0), radius_top_right: Some(16.0), radius_bottom_right: Some(16.0), radius_bottom_left: Some(16.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "emoji-choice", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "emoji-choice", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "emoji-mine", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x2d573fff, 0xd7ecd9ff)), border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(1.5), dashed: Some(false), ..Style::NONE } },
  Rule { class: "emoji-old", when: "", style: Style { opacity: Some(0.6), ..Style::NONE } },
  Rule { class: "agreed", when: "", style: Style { color: Some((0x334a3aff, 0xc9e4cdff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "poll", when: "", style: Style { row: Some(false), gap: Some(4.8), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "poll-question", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), color: Some((0x2d573fff, 0xd7ecd9ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "poll-foot", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(14.4), ..Style::NONE } },
  Rule { class: "poll-row", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "poll-choice", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(6.4), padding_bottom: Some(0.0), padding_left: Some(6.4), min_height: Some(38.4), radius_top_left: Some(7.2), radius_top_right: Some(7.2), radius_bottom_right: Some(7.2), radius_bottom_left: Some(7.2), ..Style::NONE } },
  Rule { class: "poll-choice", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "poll-choice", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "poll-mark", when: "", style: Style { row: Some(true), width: Some(21.6), height: Some(21.6), align: Some("center"), justify: Some("center"), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0x9a9d82ff, 0x4e5e74ff)), border_width: Some(2.0), radius_top_left: Some(11.2), radius_top_right: Some(11.2), radius_bottom_right: Some(11.2), radius_bottom_left: Some(11.2), dashed: Some(false), ..Style::NONE } },
  Rule { class: "poll-mine", when: "", style: Style { background: Some((0x397357ff, 0x378255ff)), color: Some((0xffffffff, 0xffffffff)), border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(2.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "poll-label", when: "", style: Style { max_width: Some(224.0), ..Style::NONE } },
  Rule { class: "poll-bar", when: "", style: Style { clip: Some(true), height: Some(10.4), grow: Some(1.0), background: Some((0xc8e2e9ff, 0x2a3d52ff)), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "poll-fill", when: "", style: Style { height: Some(10.4), background: Some((0x397357ff, 0x378255ff)), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "poll-share", when: "", style: Style { width: Some(51.2), color: Some((0x52606fff, 0xa4aebaff)), text_align: Some("end"), ..Style::NONE } },
  Rule { class: "history", when: "", style: Style { row: Some(false), gap: Some(8.0), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "history-version", when: "", style: Style { row: Some(false), ..Style::NONE } },
  Rule { class: "new-chip", when: "", style: Style { padding_top: Some(1.0), padding_right: Some(8.0), padding_bottom: Some(1.0), padding_left: Some(8.0), background: Some((0xc65343ff, 0xc45744ff)), color: Some((0xffffffff, 0xffffffff)), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(12.0), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "in-reply-to", when: "", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(8.0), padding_right: Some(12.8), padding_bottom: Some(8.0), padding_left: Some(12.8), align: Some("start"), background: Some((0xfffdf8ff, 0x232f40ff)), color: Some((0x245f49ff, 0x7fd0a2ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), font_size: Some(14.4), line_height: Some(1.45), dashed: Some(false), ..Style::NONE } },
  Rule { class: "in-reply-to", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "two-lines", when: "", style: Style { clamp: Some(2.0), ..Style::NONE } },
  Rule { class: "glance", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(9.6), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(14.4), ..Style::NONE } },
  Rule { class: "jumps", when: "", style: Style { row: Some(false), gap: Some(8.0), align: Some("start"), ..Style::NONE } },
  Rule { class: "entries", when: "", style: Style { row: Some(false), scroll: Some(true), padding_top: Some(8.0), padding_right: Some(8.0), padding_bottom: Some(8.0), padding_left: Some(8.0), max_height: Some(288.0), align: Some("start"), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "entry", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), padding_top: Some(0.0), padding_right: Some(9.6), padding_bottom: Some(0.0), padding_left: Some(9.6), min_height: Some(32.0), align: Some("center"), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "entry-here", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), ..Style::NONE } },
  Rule { class: "news", when: "", style: Style { row: Some(true), gap: Some(9.6), align: Some("center"), color: Some((0xc65343ff, 0xc45744ff)), font_size: Some(13.6), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "news-line", when: "", style: Style { height: Some(2.0), grow: Some(1.0), background: Some((0xc65343ff, 0xc45744ff)), ..Style::NONE } },
  Rule { class: "under", when: "", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(22.4), ..Style::NONE } },
  Rule { class: "under-line", when: "", style: Style { width: Some(3.0), background: Some((0xcbbd9fff, 0x3d4d61ff)), ..Style::NONE } },
  Rule { class: "under-replies", when: "", style: Style { row: Some(false), gap: Some(11.2), grow: Some(1.0), ..Style::NONE } },
  Rule { class: "post-tag", when: "", style: Style { row: Some(true), gap: Some(5.6), padding_top: Some(2.4), padding_right: Some(11.2), padding_bottom: Some(2.4), padding_left: Some(11.2), align: Some("center"), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(13.6), dashed: Some(false), ..Style::NONE } },
  Rule { class: "buttons", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(8.8), align: Some("center"), ..Style::NONE } },
  Rule { class: "heat-low", when: "", style: Style { color: Some((0x7a5200ff, 0xf0c674ff)), ..Style::NONE } },
  Rule { class: "heat-medium", when: "", style: Style { color: Some((0x9a4313ff, 0xf6a26bff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "heat-high", when: "", style: Style { color: Some((0xa11d1dff, 0xff8f86ff)), weight: Some(800.0), ..Style::NONE } },
  Rule { class: "online", when: "", style: Style { row: Some(false), gap: Some(3.2), padding_top: Some(12.0), padding_right: Some(13.6), padding_bottom: Some(12.0), padding_left: Some(13.6), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(12.8), radius_bottom_right: Some(8.0), radius_bottom_left: Some(11.2), shadow_x: Some(3.0), shadow_y: Some(4.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), font_size: Some(13.6), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "online-title", when: "", style: Style { row: Some(true), gap: Some(8.0), align: Some("center"), font_size: Some(15.2), ..Style::NONE } },
  Rule { class: "online-count", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(8.8), padding_bottom: Some(0.0), padding_left: Some(8.8), background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(1.5), radius_top_left: Some(12.8), radius_top_right: Some(12.8), radius_bottom_right: Some(12.8), radius_bottom_left: Some(12.8), font_size: Some(13.6), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "online-note", when: "", style: Style { color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(12.0), ..Style::NONE } },
  Rule { class: "online-group", when: "", style: Style { row: Some(false), ..Style::NONE } },
  Rule { class: "online-names", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(6.4), ..Style::NONE } },
  Rule { class: "online-name", when: "", style: Style { color: Some((0x245f49ff, 0x7fd0a2ff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "online-name", when: "hover", style: Style { decoration: Some("underline"), ..Style::NONE } },
  Rule { class: "footer", when: "", style: Style { row: Some(false), gap: Some(6.4), padding_top: Some(24.0), padding_right: Some(0.0), padding_bottom: Some(24.0), padding_left: Some(0.0), align: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(13.6), ..Style::NONE } },
  Rule { class: "footer-links", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(14.4), justify: Some("center"), ..Style::NONE } },
  Rule { class: "footer-link", when: "", style: Style { row: Some(true), gap: Some(5.6), align: Some("center"), color: Some((0x245f49ff, 0x7fd0a2ff)), ..Style::NONE } },
  Rule { class: "footer-word", when: "", style: Style { decoration: Some("underline"), ..Style::NONE } },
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
  Rule { class: "side-icon", when: "", style: Style { width: Some(25.6), font_size: Some(19.2), text_align: Some("center"), ..Style::NONE } },
  Rule { class: "scrap", when: "", style: Style { row: Some(true), width: Some(25.6), height: Some(25.6), align: Some("center"), justify: Some("center"), color: Some((0x24190aff, 0x24190aff)), border_color: Some((0x24364aff, 0x33240dff)), border_width: Some(1.5), radius_top_left: Some(4.8), radius_top_right: Some(8.0), radius_bottom_right: Some(5.6), radius_bottom_left: Some(8.8), tilt: Some(-4.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "scrap-icon", when: "", style: Style { font_size: Some(16.0), ..Style::NONE } },
  Rule { class: "scrap-green", when: "", style: Style { background: Some((0x7d9b66ff, 0x7d9b66ff)), ..Style::NONE } },
  Rule { class: "scrap-orange", when: "", style: Style { background: Some((0xd48764ff, 0xd48764ff)), tilt: Some(5.0), ..Style::NONE } },
  Rule { class: "scrap-blue", when: "", style: Style { background: Some((0x6d9ba4ff, 0x6d9ba4ff)), ..Style::NONE } },
  Rule { class: "scrap-yellow", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), tilt: Some(3.0), ..Style::NONE } },
  Rule { class: "scrap-red", when: "", style: Style { background: Some((0xe08a7bff, 0xe08a7bff)), tilt: Some(-6.0), ..Style::NONE } },
  Rule { class: "side-online", when: "", style: Style { row: Some(false), padding_top: Some(17.6), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), ..Style::NONE } },
  Rule { class: "side-foot", when: "", style: Style { row: Some(true), gap: Some(8.0), padding_top: Some(11.2), padding_right: Some(16.0), padding_bottom: Some(14.4), padding_left: Some(12.8), align: Some("center"), edge: Some("top"), edge_width: Some(2.0), edge_color: Some((0xcbbd9fff, 0x3d4d61ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "pile", when: "", style: Style { row: Some(false), width: Some(408.0), edge: Some("right"), edge_width: Some(2.0), edge_color: Some((0xcbbd9fff, 0x3d4d61ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "pile-top", when: "", style: Style { row: Some(false), gap: Some(4.8), padding_top: Some(16.0), padding_right: Some(16.0), padding_bottom: Some(9.6), padding_left: Some(16.0), ..Style::NONE } },
  Rule { class: "pile-title", when: "", style: Style { font_size: Some(19.2), weight: Some(700.0), letter_spacing: Some(-0.02), ..Style::NONE } },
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
  Rule { class: "sheet", when: "", style: Style { row: Some(false), padding_top: Some(24.0), padding_right: Some(12.8), padding_bottom: Some(19.2), padding_left: Some(12.8), max_height: Some(544.0), background: Some((0xfffaf0ff, 0x1d2836ff)), radius_top_left: Some(25.6), radius_top_right: Some(19.2), radius_bottom_right: Some(0.0), radius_bottom_left: Some(0.0), floats: Some(true), right: Some(0.0), bottom: Some(0.0), left: Some(0.0), edge: Some("top"), edge_width: Some(2.0), edge_color: Some((0x24364aff, 0xe8e4d8ff)), edge_dashed: Some(false), ..Style::NONE } },
  Rule { class: "sheet-title", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(0.0), padding_bottom: Some(8.0), padding_left: Some(0.0), font_size: Some(19.2), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "sheet-list", when: "", style: Style { row: Some(false), scroll: Some(true), ..Style::NONE } },
  Rule { class: "day", when: "", style: Style { padding_top: Some(8.0), padding_right: Some(0.0), padding_bottom: Some(0.0), padding_left: Some(0.0), color: Some((0x52606fff, 0xa4aebaff)), font_size: Some(15.2), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "notice", when: "", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(8.0), padding_right: Some(11.2), padding_bottom: Some(8.0), padding_left: Some(11.2), min_height: Some(44.0), align: Some("center"), border_color: Some((0x87917eff, 0x87917eff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), text_align: Some("start"), dashed: Some(false), ..Style::NONE } },
  Rule { class: "notice", when: "hover", style: Style { background: Some((0xe9d9a7ff, 0x31404fff)), ..Style::NONE } },
  Rule { class: "notice", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "notice-new", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(1.5), dashed: Some(false), ..Style::NONE } },
  Rule { class: "badge", when: "", style: Style { padding_top: Some(0.0), padding_right: Some(7.2), padding_bottom: Some(0.0), padding_left: Some(7.2), background: Some((0x9c4035ff, 0xa03d2cff)), color: Some((0xffffffff, 0xffffffff)), radius_top_left: Some(9.6), radius_top_right: Some(9.6), radius_bottom_right: Some(9.6), radius_bottom_left: Some(9.6), font_size: Some(12.8), weight: Some(700.0), text_align: Some("center"), ..Style::NONE } },
  Rule { class: "bar-bell", when: "", style: Style { row: Some(true), gap: Some(3.2), align: Some("center"), ..Style::NONE } },
  Rule { class: "member", when: "", style: Style { row: Some(false), gap: Some(14.4), padding_top: Some(27.2), padding_right: Some(23.2), padding_bottom: Some(23.2), padding_left: Some(23.2), background: Some((0xfffaf0ff, 0x1d2836ff)), border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(2.0), radius_top_left: Some(18.4), radius_top_right: Some(12.0), radius_bottom_right: Some(16.0), radius_bottom_left: Some(9.6), shadow_x: Some(5.0), shadow_y: Some(6.0), shadow_color: Some((0xe5d7bcff, 0x0c1219ff)), shadow_blur: Some(0.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "member-narrow", when: "", style: Style { padding_top: Some(23.2), padding_right: Some(16.8), padding_bottom: Some(16.8), padding_left: Some(16.8), ..Style::NONE } },
  Rule { class: "member-banner", when: "", style: Style { padding_top: Some(9.6), padding_right: Some(12.8), padding_bottom: Some(9.6), padding_left: Some(12.8), min_height: Some(5.6), background: Some((0x397357ff, 0x378255ff)), radius_top_left: Some(8.8), radius_top_right: Some(8.8), radius_bottom_right: Some(8.8), radius_bottom_left: Some(8.8), ..Style::NONE } },
  Rule { class: "member-banner-text", when: "", style: Style { color: Some((0xffffffff, 0xffffffff)), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "member-head", when: "", style: Style { row: Some(true), gap: Some(17.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "member-head-narrow", when: "", style: Style { gap: Some(12.8), ..Style::NONE } },
  Rule { class: "member-lines", when: "", style: Style { row: Some(false), gap: Some(5.6), ..Style::NONE } },
  Rule { class: "member-name", when: "", style: Style { font_size: Some(33.6), line_height: Some(1.15), weight: Some(700.0), letter_spacing: Some(-0.035), ..Style::NONE } },
  Rule { class: "member-name-narrow", when: "", style: Style { font_size: Some(24.0), ..Style::NONE } },
  Rule { class: "chip-badge", when: "", style: Style { background: Some((0xe7efd9ff, 0x253c30ff)), color: Some((0x334a3aff, 0xc9e4cdff)), letter_spacing: Some(0.0), ..Style::NONE } },
  Rule { class: "crown-big", when: "", style: Style { width: Some(38.0), height: Some(34.0), top: Some(-17.6), left: Some(21.6), ..Style::NONE } },
  Rule { class: "next-bar", when: "", style: Style { clip: Some(true), width: Some(224.0), height: Some(10.4), background: Some((0xc8e2e9ff, 0x2a3d52ff)), radius_top_left: Some(6.4), radius_top_right: Some(6.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(6.4), ..Style::NONE } },
  Rule { class: "member-row", when: "", style: Style { row: Some(true), gap: Some(9.6), align: Some("center"), ..Style::NONE } },
  Rule { class: "fold", when: "", style: Style { row: Some(true), gap: Some(9.6), min_height: Some(38.4), align: Some("center"), ..Style::NONE } },
  Rule { class: "fold", when: "focus", style: Style { outline_width: Some(3.0), outline_color: Some((0x0758c9ff, 0x8ab6ffff)), ..Style::NONE } },
  Rule { class: "socials", when: "", style: Style { row: Some(true), wrap: Some(true), gap: Some(11.2), ..Style::NONE } },
  Rule { class: "social", when: "", style: Style { row: Some(true), gap: Some(5.6), min_height: Some(32.0), align: Some("center"), ..Style::NONE } },
  Rule { class: "stat", when: "", style: Style { row: Some(false), padding_top: Some(6.4), padding_right: Some(14.4), padding_bottom: Some(6.4), padding_left: Some(14.4), align: Some("center"), border_color: Some((0x87917eff, 0x87917eff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "stat-count", when: "", style: Style { color: Some((0x2d573fff, 0xd7ecd9ff)), font_size: Some(21.6), line_height: Some(1.2), weight: Some(700.0), ..Style::NONE } },
  Rule { class: "wall-note", when: "", style: Style { row: Some(false), gap: Some(8.0), padding_top: Some(10.4), padding_right: Some(13.6), padding_bottom: Some(10.4), padding_left: Some(13.6), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "wall-pinned", when: "", style: Style { border_color: Some((0x397357ff, 0x378255ff)), border_width: Some(2.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "card-window", when: "", style: Style { width: Some(352.0), ..Style::NONE } },
  Rule { class: "swatch", when: "", style: Style { width: Some(30.4), height: Some(30.4), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "swatch-small", when: "", style: Style { width: Some(16.0), height: Some(16.0), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(1.5), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "start", when: "", style: Style { text_align: Some("start"), ..Style::NONE } },
  Rule { class: "setting-row", when: "", style: Style { row: Some(true), gap: Some(9.6), padding_top: Some(8.0), padding_right: Some(11.2), padding_bottom: Some(8.0), padding_left: Some(11.2), align: Some("center"), background: Some((0xfffdf8ff, 0x232f40ff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "setting-picture", when: "", style: Style { width: Some(35.2), height: Some(35.2), radius_top_left: Some(4.8), radius_top_right: Some(4.8), radius_bottom_right: Some(4.8), radius_bottom_left: Some(4.8), ..Style::NONE } },
  Rule { class: "to-scan", when: "", style: Style { width: Some(224.0), height: Some(224.0), background: Some((0xffffffff, 0xffffffff)), border_color: Some((0x24364aff, 0xe8e4d8ff)), border_width: Some(2.0), radius_top_left: Some(8.0), radius_top_right: Some(8.0), radius_bottom_right: Some(8.0), radius_bottom_left: Some(8.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "person-row", when: "", style: Style { row: Some(true), gap: Some(12.8), align: Some("center"), ..Style::NONE } },
  Rule { class: "person-name", when: "", style: Style { weight: Some(700.0), clamp: Some(1.0), text_align: Some("start"), ..Style::NONE } },
  Rule { class: "recent-text", when: "", style: Style { clamp: Some(1.0), text_align: Some("start"), ..Style::NONE } },
  Rule { class: "place", when: "", style: Style { row: Some(true), width: Some(41.6), height: Some(35.2), align: Some("center"), justify: Some("center"), color: Some((0x52606fff, 0xa4aebaff)), border_color: Some((0xcbbd9fff, 0x3d4d61ff)), border_width: Some(1.5), radius_top_left: Some(6.4), radius_top_right: Some(9.6), radius_bottom_right: Some(7.2), radius_bottom_left: Some(10.4), weight: Some(700.0), dashed: Some(false), ..Style::NONE } },
  Rule { class: "place-first", when: "", style: Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), color: Some((0x24190aff, 0x24190aff)), tilt: Some(-4.0), ..Style::NONE } },
  Rule { class: "place-second", when: "", style: Style { background: Some((0x6d9ba4ff, 0x6d9ba4ff)), color: Some((0x24190aff, 0x24190aff)), tilt: Some(3.0), ..Style::NONE } },
  Rule { class: "place-third", when: "", style: Style { background: Some((0xd48764ff, 0xd48764ff)), color: Some((0x24190aff, 0x24190aff)), tilt: Some(-2.0), ..Style::NONE } },
  Rule { class: "score", when: "", style: Style { row: Some(false), align: Some("center"), ..Style::NONE } },
  Rule { class: "post-tag-big", when: "", style: Style { padding_top: Some(4.8), padding_right: Some(16.0), padding_bottom: Some(4.8), padding_left: Some(16.0), min_height: Some(40.0), font_size: Some(16.0), ..Style::NONE } },
  Rule { class: "toy", when: "", style: Style { clip: Some(true), width: Some(360.0), height: Some(300.0), background: Some((0xe7efd9ff, 0x253c30ff)), border_color: Some((0x87917eff, 0x87917eff)), border_width: Some(1.5), radius_top_left: Some(7.2), radius_top_right: Some(10.4), radius_bottom_right: Some(6.4), radius_bottom_left: Some(8.8), dashed: Some(false), ..Style::NONE } },
  Rule { class: "confetti", when: "", style: Style { floats: Some(true), top: Some(0.0), right: Some(0.0), bottom: Some(0.0), left: Some(0.0), ..Style::NONE } },
  Rule { class: "gold", when: "", style: Style { color: Some((0xe8a33dff, 0xe8a33dff)), ..Style::NONE } },
];

pub static STRONG: &[(usize, Style)] = &[
  (0, Style { background: Some((0xffffffff, 0x000000ff)), color: Some((0x000000ff, 0xffffffff)), dot_color: Some((0xffffffff, 0x000000ff)), ..Style::NONE }),
  (7, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (8, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (14, Style { color: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (16, Style { border_color: Some((0x000000ff, 0xffffffff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (18, Style { shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (19, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (20, Style { background: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (21, Style { background: Some((0x0c2618ff, 0x0c2618ff)), ..Style::NONE }),
  (22, Style { color: Some((0x000000ff, 0x000000ff)), ..Style::NONE }),
  (23, Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), ..Style::NONE }),
  (24, Style { background: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (25, Style { background: Some((0xffffffff, 0x000000ff)), color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (26, Style { background: Some((0x6b1a12ff, 0x8f2416ff)), ..Style::NONE }),
  (27, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (28, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (31, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (35, Style { background: Some((0xffffffff, 0x000000ff)), color: Some((0x000000ff, 0xffffffff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (38, Style { color: Some((0x000000ff, 0x000000ff)), border_color: Some((0x000000ff, 0x000000ff)), ..Style::NONE }),
  (41, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), edge_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (42, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (43, Style { color: Some((0x000000ff, 0x000000ff)), ..Style::NONE }),
  (45, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (47, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (48, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (49, Style { background: Some((0xffffffff, 0x000000ff)), edge_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (50, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (51, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (53, Style { background: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (58, Style { background: Some((0xffffffff, 0x000000ff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (62, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (64, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (66, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (67, Style { background: Some((0xffffffff, 0x000000ff)), color: Some((0x6b1a12ff, 0xffc9c0ff)), ..Style::NONE }),
  (68, Style { color: Some((0x000000ff, 0x000000ff)), ..Style::NONE }),
  (69, Style { color: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (72, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (81, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (84, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (88, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (89, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (93, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (94, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (96, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (97, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (98, Style { border_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (99, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (104, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (105, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (107, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (108, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (109, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (110, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (112, Style { color: Some((0x6b1a12ff, 0xffc9c0ff)), ..Style::NONE }),
  (116, Style { color: Some((0x333333ff, 0xd6d6d6ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (118, Style { color: Some((0x333333ff, 0xd6d6d6ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (120, Style { color: Some((0x000000ff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (121, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (122, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (124, Style { color: Some((0x00502fff, 0x8ff0b8ff)), ..Style::NONE }),
  (133, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (135, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (136, Style { background: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (137, Style { color: Some((0x333333ff, 0xd6d6d6ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (138, Style { color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (139, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (141, Style { background: Some((0xffffffff, 0x000000ff)), color: Some((0x6b1a12ff, 0xffc9c0ff)), border_color: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (142, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (143, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (145, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (146, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (147, Style { background: Some((0x000000ff, 0xffffffff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (148, Style { edge_color: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (152, Style { border_color: Some((0x8f2416ff, 0x8f2416ff)), edge_color: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (153, Style { background: Some((0xffffffff, 0x000000ff)), ..Style::NONE }),
  (158, Style { border_color: Some((0x0c2618ff, 0xffffffff)), edge_color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (159, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (161, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (162, Style { background: Some((0xffffffff, 0x000000ff)), ..Style::NONE }),
  (166, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (172, Style { edge_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (173, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (175, Style { color: Some((0x5a4000ff, 0xf3cf67ff)), border_color: Some((0x5a4000ff, 0xf3cf67ff)), ..Style::NONE }),
  (176, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (177, Style { border_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (178, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (179, Style { color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (181, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (184, Style { color: Some((0x5a4000ff, 0xf3cf67ff)), ..Style::NONE }),
  (199, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), ..Style::NONE }),
  (200, Style { color: Some((0x00502fff, 0x8ff0b8ff)), ..Style::NONE }),
  (201, Style { color: Some((0x00502fff, 0x8ff0b8ff)), ..Style::NONE }),
  (202, Style { background: Some((0x000000ff, 0xffffffff)), color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (203, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), ..Style::NONE }),
  (204, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (207, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (209, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (210, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (223, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (224, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (227, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (229, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (230, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (232, Style { color: Some((0x333333ff, 0xd6d6d6ff)), edge_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (233, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x00502fff, 0x8ff0b8ff)), ..Style::NONE }),
  (234, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (236, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (237, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (240, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), ..Style::NONE }),
  (241, Style { background: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (245, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (246, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (248, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (250, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (255, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (256, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (257, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (258, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (260, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (261, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (262, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (266, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (267, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (268, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (269, Style { background: Some((0x1f4d36ff, 0x1f4d36ff)), border_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (271, Style { background: Some((0xe2efd0ff, 0x0a1a2aff)), ..Style::NONE }),
  (272, Style { background: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (273, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (274, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (276, Style { background: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (277, Style { background: Some((0xffffffff, 0x000000ff)), color: Some((0x00502fff, 0x8ff0b8ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (278, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (280, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (282, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (284, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), ..Style::NONE }),
  (285, Style { color: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (286, Style { background: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (288, Style { background: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (290, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (295, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (297, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), border_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (298, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (301, Style { color: Some((0x00502fff, 0x8ff0b8ff)), ..Style::NONE }),
  (303, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (305, Style { color: Some((0x00502fff, 0x8ff0b8ff)), ..Style::NONE }),
  (311, Style { background: Some((0xffffffff, 0x000000ff)), edge_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (314, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (316, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (317, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (318, Style { color: Some((0x000000ff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (319, Style { background: Some((0xf3cf67ff, 0xf3cf67ff)), ..Style::NONE }),
  (321, Style { border_color: Some((0x000000ff, 0x000000ff)), ..Style::NONE }),
  (329, Style { edge_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (330, Style { edge_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (334, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (336, Style { shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (337, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (338, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), border_color: Some((0x000000ff, 0xffffffff)), edge_color: Some((0x8f2416ff, 0x8f2416ff)), ..Style::NONE }),
  (343, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (345, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (349, Style { background: Some((0xffffffff, 0x000000ff)), edge_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (351, Style { color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (352, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (356, Style { background: Some((0xffffffff, 0x000000ff)), edge_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (359, Style { color: Some((0x333333ff, 0xd6d6d6ff)), ..Style::NONE }),
  (360, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (361, Style { background: Some((0xf3cf67ff, 0x0a1a2aff)), ..Style::NONE }),
  (362, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (363, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), border_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (364, Style { background: Some((0x6b1a12ff, 0x8f2416ff)), ..Style::NONE }),
  (366, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x1f4d36ff, 0x1f4d36ff)), shadow_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (368, Style { background: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (375, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (377, Style { background: Some((0xe2efd0ff, 0x0a1a2aff)), ..Style::NONE }),
  (380, Style { outline_color: Some((0x0040b0ff, 0xffd84dff)), ..Style::NONE }),
  (383, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (384, Style { color: Some((0x0c2618ff, 0xffffffff)), ..Style::NONE }),
  (385, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (386, Style { border_color: Some((0x1f4d36ff, 0x1f4d36ff)), ..Style::NONE }),
  (388, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (389, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (391, Style { background: Some((0xffffffff, 0x000000ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (393, Style { border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (397, Style { color: Some((0x333333ff, 0xd6d6d6ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
  (403, Style { background: Some((0xe2efd0ff, 0x0c2618ff)), border_color: Some((0x000000ff, 0xffffffff)), ..Style::NONE }),
];
