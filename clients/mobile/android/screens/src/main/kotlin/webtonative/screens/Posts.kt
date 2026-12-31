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
@file:Suppress("ALL")

package webtonative.screens.posts

import webtonative.Js
import webtonative.Rule
import webtonative.Style
import webtonative.Value

private fun ICONS(): Value {
  return Js.obj("home" to Js.text(""), "list" to Js.text(""), "bell" to Js.text(""), "logout" to Js.text(""), "dots" to Js.text(""), "sun" to Js.text(""), "moon" to Js.text(""), "magnifier" to Js.text(""), "mark" to Js.text(""), "lightbulb" to Js.text(""), "trophy" to Js.text(""), "scroll" to Js.text(""), "tag" to Js.text(""), "thumbUp" to Js.text(""), "thumbDown" to Js.text(""), "eye" to Js.text(""), "chat" to Js.text(""), "open" to Js.text(""), "link" to Js.text(""), "pin" to Js.text(""), "image" to Js.text(""), "lock" to Js.text(""), "languages" to Js.text(""), "poll" to Js.text(""), "person" to Js.text(""), "back" to Js.text(""), "forward" to Js.text(""), "cross" to Js.text(""), "flag" to Js.text(""), "reply" to Js.text(""), "quote" to Js.text(""), "shield" to Js.text(""), "share" to Js.text(""), "signIn" to Js.text(""), "refresh" to Js.text(""), "up" to Js.text(""), "down" to Js.text(""), "history" to Js.text(""), "arrowUp" to Js.text(""), "arrowDown" to Js.text(""), "compass" to Js.text(""), "personRound" to Js.text(""), "award" to Js.text(""), "check" to Js.text(""), "activity" to Js.text(""), "clock" to Js.text(""), "calendar" to Js.text(""), "sort" to Js.text(""), "chats" to Js.text(""), "people" to Js.text(""), "newspaper" to Js.text(""), "hourglass" to Js.text(""), "warning" to Js.text(""), "inbox" to Js.text(""), "loader" to Js.text(""), "puzzle" to Js.text(""), "palette" to Js.text(""), "question" to Js.text(""), "megaphone" to Js.text(""), "hash" to Js.text(""), "code" to Js.text(""), "page" to Js.text(""), "scale" to Js.text(""), "globe" to Js.text(""), "sparkles" to Js.text(""), "keyboard" to Js.text(""), "funnel" to Js.text(""))
}

private fun TAG_ICONS(): Value {
  return Js.list(Js.get(ICONS(), Js.text("globe")), Js.get(ICONS(), Js.text("palette")), Js.get(ICONS(), Js.text("tag")), Js.get(ICONS(), Js.text("image")), Js.get(ICONS(), Js.text("sparkles")))
}

private fun TAG_LOOKS(): Value {
  return Js.list(Js.text(""), Js.text("tag-red"), Js.text("tag-yellow"))
}

private fun STRIPS(): Value {
  return Js.list(Js.text("strip-green"), Js.text("strip-orange"), Js.text("strip-blue"))
}

private fun CROWN(): Value {
  return Js.text("art:crown")
}

private fun HOME(): Value {
  return Js.text("/")
}

private fun SIGN_IN(): Value {
  return Js.text("/signin")
}

private fun PLACES(): Value {
  return Js.list(Js.obj("icon" to Js.get(ICONS(), Js.text("trophy")), "word" to Js.text("nav.leaderboard"), "href" to Js.text("/leaderboard"), "needs" to Js.text("leaderboard")), Js.obj("icon" to Js.get(ICONS(), Js.text("scroll")), "word" to Js.text("nav.rules"), "href" to Js.text("/rules"), "needs" to Js.text("rules")), Js.obj("icon" to Js.get(ICONS(), Js.text("tag")), "word" to Js.text("nav.tags"), "href" to Js.text("/tags"), "needs" to Js.text("tags")))
}

private fun BOARD_ICONS(): Value {
  return Js.obj("general" to Js.get(ICONS(), Js.text("chat")), "game-dev" to Js.get(ICONS(), Js.text("puzzle")), "showcase" to Js.get(ICONS(), Js.text("palette")), "help" to Js.get(ICONS(), Js.text("question")), "suggestions" to Js.get(ICONS(), Js.text("lightbulb")), "updates" to Js.get(ICONS(), Js.text("megaphone")), "polls" to Js.get(ICONS(), Js.text("poll")))
}

private fun boardIcon(id: Value): Value {
  return Js.fallback(Js.get(BOARD_ICONS(), id), { Js.get(ICONS(), Js.text("hash")) })
}

private fun SCRAPS(): Value {
  return Js.list(Js.text("scrap-green"), Js.text("scrap-orange"), Js.text("scrap-blue"), Js.text("scrap-yellow"), Js.text("scrap-red"))
}

private fun FOOTER(): Value {
  return Js.list(Js.obj("icon" to Js.get(ICONS(), Js.text("code")), "word" to Js.text("shell.sourceCode"), "href" to Js.text("https://github.com/Wempo-s-Silly-Projects/wempos-forum")), Js.obj("icon" to Js.get(ICONS(), Js.text("page")), "word" to Js.text("shell.terms"), "href" to Js.text("/terms")), Js.obj("icon" to Js.get(ICONS(), Js.text("shield")), "word" to Js.text("shell.privacy"), "href" to Js.text("/privacy")), Js.obj("icon" to Js.get(ICONS(), Js.text("scale")), "word" to Js.text("shell.copyright"), "href" to Js.text("/copyright")), Js.obj("icon" to Js.get(ICONS(), Js.text("flag")), "word" to Js.text("shell.takeItDown"), "href" to Js.text("/take-it-down")))
}

private fun icon(letter: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to Js.text("icon"), "text" to letter), Js.list())
}

private fun places(given1_: Value): Value {
  val from2_ = given1_
  val can = Js.get(from2_, Js.text("can"))
  return Js.filter(PLACES(), fun(given3_: Value, unused1_: Value): Value {
    val from4_ = given3_
    val needs = Js.get(from4_, Js.text("needs"))
    return Js.get(can, needs)
  })
}

private fun countIcon(letter: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to Js.text("icon in-button"), "text" to letter), Js.list())
}

private fun heading(letter: Value, text: Value, look: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("heading-row")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon heading-icon"), "text" to letter), Js.list()), Js.el(Js.text("h2"), Js.obj("class" to look, "text" to text), Js.list())))
}

private fun inRow(title: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("grow")), Js.list(title))
}

private fun note(letter: Value, text: Value, look: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.glue(Js.list(Js.text("note "), look))), Js.list(icon(letter), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to text), Js.list())))
}

private fun nothing(letter: Value, text: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to letter), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to text), Js.list())))
}

private fun piece(post: Value, part: Value): Value {
  if (Js.get(part, Js.text("href")).truthy()) {
    return Js.el(Js.text("span"), Js.obj("class" to (if (Js.same(Js.get(part, Js.text("type")), Js.text("link")).truthy()) Js.text("text-link") else Js.text("text-mention")), "text" to Js.get(part, Js.text("text")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(part, Js.text("href"))))))), Js.list())
  }
  if (Js.both(Js.same(Js.get(part, Js.text("type")), Js.text("spoiler")), { Js.not(Js.get(part, Js.text("open"))) }).truthy()) {
    return Js.el(Js.text("span"), Js.obj("class" to Js.text("spoiler"), "text" to Js.get(part, Js.text("text")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("showSpoiler"), "with" to Js.list(Js.get(post, Js.text("id")), Js.get(part, Js.text("spoiler"))))))), Js.list())
  }
  return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("text-"), Js.get(part, Js.text("type")))), "text" to Js.get(part, Js.text("text"))), Js.list())
}

private fun line(post: Value, parts: Value, look: Value): Value {
  return Js.el(Js.text("p"), Js.obj("class" to Js.glue(Js.list(Js.text("words "), look))), Js.list(Js.map(parts, fun(part: Value, unused1_: Value): Value {
    return piece(post, part)
  })))
}

private fun block(post: Value, given5_: Value): Value {
  val from6_ = given5_
  val kind = Js.get(from6_, Js.text("kind"))
  val level = Js.get(from6_, Js.text("level"))
  val text = Js.get(from6_, Js.text("text"))
  val lines = Js.get(from6_, Js.text("lines"))
  if (Js.same(kind, Js.text("code")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("code-block")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words code")), Js.list(text))))
  }
  if (Js.same(kind, Js.text("heading")).truthy()) {
    return Js.el(Js.text("h3"), Js.obj("class" to Js.glue(Js.list(Js.text("words heading-"), (if (Js.more(level, Js.number(2.0)).truthy()) Js.number(3.0) else level)))), Js.list(Js.map(Js.get(lines, Js.number(0.0)), fun(part: Value, unused1_: Value): Value {
      return piece(post, part)
    })))
  }
  if (Js.same(kind, Js.text("list")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("list")), Js.list(Js.map(lines, fun(parts: Value, unused1_: Value): Value {
      return Js.el(Js.text("div"), Js.obj("class" to Js.text("list-item")), Js.list(Js.el(Js.text("span"), Js.obj("text" to Js.text("•")), Js.list()), line(post, parts, Js.text("grow"))))
    })))
  }
  if (Js.same(kind, Js.text("quote")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("quote")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("quote-strip")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("quote-text")), Js.list(Js.map(lines, fun(parts: Value, unused1_: Value): Value {
      return line(post, parts, Js.text(""))
    })))))
  }
  return line(post, Js.get(lines, Js.number(0.0)), Js.text("body"))
}

private fun written(post: Value, words: Value): Value {
  val blocks = Js.map(Js.get(post, Js.text("blocks")), fun(one: Value, unused1_: Value): Value {
    return block(post, one)
  })
  if (Js.not(Js.get(post, Js.text("long"))).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("written")), Js.list(blocks))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("written")), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (Js.get(post, Js.text("unfolded")).truthy()) Js.text("written") else Js.text("written folded"))), Js.list(blocks)), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleFold"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon((if (Js.get(post, Js.text("unfolded")).truthy()) Js.get(ICONS(), Js.text("up")) else Js.get(ICONS(), Js.text("down")))), Js.get(words, (if (Js.get(post, Js.text("unfolded")).truthy()) Js.text("longPost.showLess") else Js.text("longPost.showMore")))))))
}

private fun avatar(given7_: Value, look: Value): Value {
  val from8_ = given7_
  val picture = Js.get(from8_, Js.text("picture"))
  val drawing = Js.get(from8_, Js.text("drawing"))
  val about = Js.get(from8_, Js.text("about"))
  if (picture.truthy()) {
    return Js.el(Js.text("img"), Js.obj("class" to Js.glue(Js.list(Js.text("avatar "), look)), "src" to picture, "alt" to about), Js.list())
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.glue(Js.list(Js.text("avatar avatar-drawn "), look)), "aria-label" to about), Js.list(Js.map(Js.get(drawing, Js.text("rows")), fun(row: Value, unused1_: Value): Value {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("avatar-row")), Js.list(Js.map(row, fun(filled: Value, unused1_: Value): Value {
      return Js.el(Js.text("div"), Js.obj("class" to Js.text("avatar-square"), "style" to (if (filled.truthy()) Js.obj("background" to Js.get(drawing, Js.text("color"))) else Js.nothing())), Js.list())
    })))
  })))
}

private fun byline(post: Value, words: Value): Value {
  val from9_ = post
  val author = Js.get(from9_, Js.text("author"))
  val rank = Js.get(from9_, Js.text("rank"))
  val place = Js.both(rank, { Js.el(Js.text("span"), Js.obj("class" to Js.text("rank"), "text" to Js.glue(Js.list(Js.text("#"), rank))), Js.list()) })
  if (Js.not(author).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("author")), Js.list(place, Js.el(Js.text("span"), Js.obj("class" to Js.text("name"), "text" to Js.get(words, Js.text("render.removedAccount"))), Js.list())))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("author")), Js.list(place, Js.el(Js.text("div"), Js.obj(), Js.list(avatar(author, Js.text("")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.obj("class" to Js.text("crown"), "src" to CROWN(), "alt" to Js.text("")), Js.list()) }))), Js.el(Js.text("button"), Js.obj("class" to Js.text("name name-link"), "text" to Js.get(author, Js.text("name")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(author, Js.text("href"))))))), Js.list()), Js.map(Js.get(author, Js.text("chips")), fun(given10_: Value, unused1_: Value): Value {
    val from11_ = given10_
    val kind = Js.get(from11_, Js.text("kind"))
    val text = Js.get(from11_, Js.text("text"))
    val title = Js.get(from11_, Js.text("title"))
    return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("chip chip-"), kind)), "title" to title, "text" to (if (Js.same(kind, Js.text("flair")).truthy()) text else Js.upper(text))), Js.list())
  })))
}

private fun marks(post: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("marks")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "title" to Js.get(post, Js.text("full")), "text" to Js.get(post, Js.text("ago"))), Js.list()), Js.both(Js.get(post, Js.text("edited")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("time time-link"), "text" to Js.glue(Js.list(Js.get(words, Js.text("render.edited")), Js.text(" "), Js.get(words, Js.text("render.history")))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleHistory"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list()) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon pinned"), "text" to Js.get(ICONS(), Js.text("pin")), "aria-label" to Js.get(words, Js.text("render.pinned")), "title" to Js.get(words, Js.text("render.pinned"))), Js.list()) }), Js.both(Js.get(post, Js.text("featured")), { (if (Js.get(Js.get(post, Js.text("featured")), Js.text("href")).truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("chip featured"), "text" to Js.get(Js.get(post, Js.text("featured")), Js.text("host")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(Js.get(post, Js.text("featured")), Js.text("href"))))))), Js.list()) else Js.el(Js.text("span"), Js.obj("class" to Js.text("chip featured"), "title" to Js.get(words, Js.text("render.newMemberTitle")), "text" to Js.get(Js.get(post, Js.text("featured")), Js.text("host"))), Js.list())) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon muted"), "text" to Js.get(ICONS(), Js.text("lock")), "aria-label" to Js.get(words, Js.text("threadLock.note")), "title" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("chip decided-"), Js.get(post, Js.text("decided")))), "text" to Js.get(words, (if (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy()) Js.text("render.resolved") else Js.text("render.declined")))), Js.list()) })))
}

private fun pictures(post: Value, words: Value): Value {
  val all = Js.get(post, Js.text("pictures"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("pictures")), Js.list(Js.map(all, fun(given12_: Value, index: Value): Value {
    val from13_ = given12_
    val src = Js.get(from13_, Js.text("src"))
    val awaiting = Js.get(from13_, Js.text("awaiting"))
    return Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("picture-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openPicture"), "with" to Js.list(src)))), "aria-label" to (if (Js.more(Js.get(all, Js.text("length")), Js.number(1.0)).truthy()) Js.join(Js.split(Js.join(Js.split(Js.get(words, Js.text("render.viewFullImageOf")), Js.text("{index}")), Js.add(index, Js.number(1.0))), Js.text("{total}")), Js.get(all, Js.text("length"))) else Js.get(words, Js.text("render.viewFullImage")))), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("picture"), "src" to src, "alt" to Js.text("")), Js.list()))), Js.both(awaiting, { note(Js.get(ICONS(), Js.text("image")), Js.get(words, Js.text("render.imageAwaitingReview")), Js.text("")) }))
  })))
}

private fun reply(post: Value, given14_: Value): Value {
  val from15_ = given14_
  val name = Js.get(from15_, Js.text("name"))
  val picture = Js.get(from15_, Js.text("picture"))
  val text = Js.get(from15_, Js.text("text"))
  val ago = Js.get(from15_, Js.text("ago"))
  val full = Js.get(from15_, Js.text("full"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("reply"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(Js.both(picture, { Js.el(Js.text("img"), Js.obj("class" to Js.text("avatar avatar-small"), "src" to picture, "alt" to Js.text("")), Js.list()) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-name"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-text"), "text" to text), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-time"), "title" to full, "text" to ago), Js.list())))
}

private fun replies(post: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("replies")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("chats"))), Js.get(words, Js.text("render.repliesCaption")))), Js.map(Js.get(post, Js.text("latestReplies")), fun(one: Value, unused1_: Value): Value {
    return reply(post, one)
  })))
}

private fun poll(given16_: Value): Value {
  val from17_ = given16_
  val question = Js.get(from17_, Js.text("question"))
  val options = Js.get(from17_, Js.text("options"))
  val total = Js.get(from17_, Js.text("total"))
  val when_ = Js.get(from17_, Js.text("note"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-question")), Js.list(icon(Js.get(ICONS(), Js.text("poll"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to question), Js.list()))), Js.map(options, fun(given18_: Value, unused1_: Value): Value {
    val from19_ = given18_
    val label = Js.get(from19_, Js.text("label"))
    val count = Js.get(from19_, Js.text("count"))
    val share = Js.get(from19_, Js.text("share"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-row")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("poll-label"), "text" to label), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-bar")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-fill"), "style" to Js.obj("width" to share)), Js.list()))), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted"), "text" to count), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("poll-share"), "text" to share), Js.list())))
  }), Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-foot")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("people"))), total)), Js.both(when_, { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("clock"))), when_)) })))))
}

private fun history(post: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("history")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, Js.text("render.earlierVersions")))), Js.both(Js.same(Js.get(Js.get(post, Js.text("history")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("render.noEarlierVersions"))), Js.list()) }), Js.map(Js.get(post, Js.text("history")), fun(given20_: Value, unused1_: Value): Value {
    val from21_ = given20_
    val ago = Js.get(from21_, Js.text("ago"))
    val full = Js.get(from21_, Js.text("full"))
    val text = Js.get(from21_, Js.text("text"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("history-version")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "title" to full, "text" to ago), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(text))))
  })))
}

private fun openButton(post: Value, words: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "title" to Js.get(words, Js.text("render.openPost")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("feed.openThread"))))
}

private fun reaction(letter: Value, label: Value, count: Value, heat: Value): Value {
  val name = (if (Js.same(count, Js.nothing()).truthy()) label else Js.glue(Js.list(label, Js.text(" ("), count, Js.text(")"))))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "disabled" to Js.yes(), "aria-label" to name, "title" to name), Js.list(countIcon(letter), Js.both(Js.different(count, Js.nothing()), { Js.el(Js.text("span"), Js.obj("class" to (if (heat.truthy()) Js.glue(Js.list(Js.text("heat-"), heat)) else Js.text("")), "text" to count), Js.list()) })))
}

private fun buttons(post: Value, given22_: Value, given24_: Value): Value {
  val from23_ = given22_
  val toggle = Js.get(from23_, Js.text("toggle"))
  val opened = Js.get(from23_, Js.text("opened"))
  val from25_ = given24_
  val words = Js.get(from25_, Js.text("words"))
  val room = Js.get(from25_, Js.text("room"))
  val copied = Js.get(from25_, Js.text("copied"))
  val thread = Js.get(from25_, Js.text("thread"))
  val starts = Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.same(Js.get(Js.get(thread, Js.text("post")), Js.text("id")), Js.get(post, Js.text("id"))) })
  val opens = Js.both(Js.not(starts), { Js.either(Js.different(room, Js.text("phone")), { thread }) })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(reaction(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes")), Js.get(post, Js.text("likeHeat"))), reaction(Js.get(ICONS(), Js.text("thumbDown")), Js.get(words, Js.text("render.dislike")), Js.get(post, Js.text("dislikes")), Js.nothing()), Js.both(Js.different(Js.get(post, Js.text("views")), Js.nothing()), { Js.el(Js.text("div"), Js.obj("class" to Js.text("button quiet"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("render.views")), Js.text(" ("), Js.get(post, Js.text("views")), Js.text(")"))), "title" to Js.get(words, Js.text("render.views"))), Js.list(countIcon(Js.get(ICONS(), Js.text("eye"))), Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(post, Js.text("viewHeat")).truthy()) Js.glue(Js.list(Js.text("heat-"), Js.get(post, Js.text("viewHeat")))) else Js.text("")), "text" to Js.get(post, Js.text("views"))), Js.list()))) }), Js.both(Js.more(Js.get(post, Js.text("replies")), Js.number(0.0)), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("render.replies")), Js.text(" ("), Js.get(post, Js.text("replies")), Js.text(")"))), "title" to Js.get(words, Js.text("render.replies")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("chat"))), Js.get(post, Js.text("replies")))) }), Js.both(starts, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyLink"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("share"))), Js.get(words, Js.text("share.button")))) }), Js.both(opens, { openButton(post, words) }), Js.both(toggle, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleReplies"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon((if (opened.truthy()) Js.get(ICONS(), Js.text("up")) else Js.get(ICONS(), Js.text("down")))), toggle)) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("threadActions.more")), "title" to Js.get(words, Js.text("threadActions.more")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("dots"))))), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("render.linkCopied")))) })))
}

private fun card(post: Value, about: Value, state: Value): Value {
  val from26_ = about
  val index = Js.get(from26_, Js.text("index"))
  val fresh = Js.get(from26_, Js.text("fresh"))
  val from27_ = state
  val words = Js.get(from27_, Js.text("words"))
  val wide = Js.get(from27_, Js.text("wide"))
  val thread = Js.get(from27_, Js.text("thread"))
  val here = Js.both(thread, { Js.same(Js.get(thread, Js.text("at")), Js.get(post, Js.text("id"))) })
  val look = Js.glue(Js.list(Js.text("card "), (if (wide.truthy()) Js.text("") else Js.text("card-narrow")), Js.text(" "), (if (Js.get(post, Js.text("hidden")).truthy()) Js.text("card-hidden") else Js.text("")), Js.text(" "), (if (fresh.truthy()) Js.text("strip-new") else Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))), Js.text(" "), (if (here.truthy()) Js.text("card-here") else Js.text(""))))
  val inside = Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("top-line") else Js.text("top-line top-line-narrow"))), Js.list(byline(post, words), marks(post, words), Js.both(fresh, { Js.el(Js.text("span"), Js.obj("class" to Js.text("new-chip"), "text" to Js.get(words, Js.text("catchUp.newChip"))), Js.list()) }))), Js.both(Js.get(post, Js.text("notice")), { note(Js.get(ICONS(), Js.text("hourglass")), Js.get(post, Js.text("notice")), Js.text("note-red")) }), written(post, words), Js.both(Js.get(post, Js.text("inReplyTo")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("in-reply-to"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("href"))))))), Js.list(icon(Js.get(ICONS(), Js.text("reply"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("two-lines grow"), "text" to Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("text"))), Js.list()))) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { pictures(post, words) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("latestReplies")), Js.text("length")), Js.number(0.0)), { replies(post, words) }), Js.both(Js.get(post, Js.text("poll")), { poll(Js.get(post, Js.text("poll"))) }), buttons(post, about, state), Js.both(Js.get(post, Js.text("history")), { history(post, words) }))
  if (Js.either(wide, { thread }).truthy()) {
    return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("post-"), Js.get(post, Js.text("id")))), "class" to look, "on" to Js.obj("contextmenu" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(inside))
  }
  return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("post-"), Js.get(post, Js.text("id")))), "class" to Js.glue(Js.list(look, Js.text(" card-tap"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))), "contextmenu" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(inside))
}

private fun slipCount(letter: Value, label: Value, count: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-count"), "aria-label" to Js.glue(Js.list(label, Js.text(" ("), count, Js.text(")")))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to letter), Js.list()), Js.el(Js.text("span"), Js.obj("text" to count), Js.list())))
}

private fun slip(post: Value, index: Value, given28_: Value): Value {
  val from29_ = given28_
  val words = Js.get(from29_, Js.text("words"))
  val thread = Js.get(from29_, Js.text("thread"))
  val copied = Js.get(from29_, Js.text("copied"))
  val from30_ = post
  val author = Js.get(from30_, Js.text("author"))
  val open = Js.both(thread, { Js.same(Js.get(thread, Js.text("id")), Js.get(post, Js.text("id"))) })
  return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("slip-"), Js.get(post, Js.text("id")))), "class" to Js.glue(Js.list(Js.text("slip "), (if (Js.get(post, Js.text("hidden")).truthy()) Js.text("card-hidden") else Js.text("")), Js.text(" "), (if (open.truthy()) Js.text("slip-open") else Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pick"), "with" to Js.list(Js.get(post, Js.text("id"))))), "contextmenu" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("slip-top")), Js.list(Js.both(author, { Js.el(Js.text("div"), Js.obj(), Js.list(avatar(author, Js.text("avatar-slip")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.obj("class" to Js.text("crown crown-slip"), "src" to CROWN(), "alt" to Js.text("")), Js.list()) }))) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-name"), "text" to (if (author.truthy()) Js.get(author, Js.text("name")) else Js.get(words, Js.text("render.removedAccount")))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-time"), "title" to Js.get(post, Js.text("full")), "text" to Js.get(post, Js.text("ago"))), Js.list()))), Js.el(Js.text("p"), Js.obj("class" to Js.text("slip-text"), "text" to Js.get(post, Js.text("gist"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("slip-marks")), Js.list(Js.both(Js.get(post, Js.text("rank")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("rank"), "text" to Js.glue(Js.list(Js.text("#"), Js.get(post, Js.text("rank"))))), Js.list()) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon pinned"), "text" to Js.get(ICONS(), Js.text("pin")), "aria-label" to Js.get(words, Js.text("render.pinned"))), Js.list()) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to Js.get(ICONS(), Js.text("lock")), "aria-label" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to Js.get(ICONS(), Js.text("image"))), Js.list()) }), Js.both(Js.get(post, Js.text("poll")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to Js.get(ICONS(), Js.text("poll"))), Js.list()) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("chip decided-"), Js.get(post, Js.text("decided")))), "text" to Js.get(words, (if (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy()) Js.text("render.resolved") else Js.text("render.declined")))), Js.list()) }), Js.both(Js.different(Js.get(post, Js.text("likes")), Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes"))) }), slipCount(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("render.replies")), Js.get(post, Js.text("replies"))), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("render.linkCopied")))) })))))
}

private fun inList(post: Value, index: Value, state: Value): Value {
  return (if (Js.same(Js.get(state, Js.text("room")), Js.text("three")).truthy()) slip(post, index, state) else card(post, Js.obj("index" to index, "toggle" to Js.nothing(), "fresh" to Js.no()), state))
}

private fun tape(): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("tape")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("tape-end")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("tape-end")), Js.list())))
}

private fun introduction(given31_: Value): Value {
  val from32_ = given31_
  val words = Js.get(from32_, Js.text("words"))
  val wide = Js.get(from32_, Js.text("wide"))
  val lively = Js.get(from32_, Js.text("lively"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (wide.truthy()) Js.text("intro") else Js.text("intro intro-narrow"))), Js.list(tape(), Js.el(Js.text("h1"), Js.obj("class" to (if (wide.truthy()) Js.text("intro-title") else Js.text("intro-title intro-title-narrow")), "data-enter" to Js.both(lively, { Js.text("type") }), "text" to Js.get(words, Js.text("feed.introTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("intro-text"), "text" to Js.get(words, Js.text("intro.welcome"))), Js.list()), Js.both(wide, { Js.el(Js.text("div"), Js.obj("class" to Js.text("tags")), Js.list(Js.map(Js.list(Js.text("intro.interestOnline"), Js.text("intro.interestThemes"), Js.text("intro.interestFlairs"), Js.text("intro.interestBanners"), Js.text("intro.interestMore")), fun(word: Value, index: Value): Value {
    return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("tag "), Js.fallback(Js.get(TAG_LOOKS(), index), { Js.text("") })))), Js.list(countIcon(Js.get(TAG_ICONS(), index)), Js.get(words, word)))
  }))) }), Js.both(Js.not(wide), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary panel-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn")))) }), Js.el(Js.text("span"), Js.obj("class" to (if (wide.truthy()) Js.text("doodle doodle-wide") else Js.text("doodle doodle-narrow")), "text" to Js.text(":3")), Js.list())))
}

private fun door(given33_: Value): Value {
  val from34_ = given33_
  val words = Js.get(from34_, Js.text("words"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(heading(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("auth.doorTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("auth.signInBody"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary panel-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn"))))))
}

private fun view(letter: Value, label: Value, picked: Value, id: Value, wide: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("view "), (if (picked.truthy()) Js.text("picked") else Js.text("")), Js.text(" "), (if (wide.truthy()) Js.text("") else Js.text("view-narrow")))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openView"), "with" to Js.list(id))))), Js.list(countIcon(letter), label))
}

private fun views(given35_: Value): Value {
  val from36_ = given35_
  val words = Js.get(from36_, Js.text("words"))
  val newest = Js.get(from36_, Js.text("newest"))
  val wide = Js.get(from36_, Js.text("wide"))
  val can = Js.get(from36_, Js.text("can"))
  return Js.both(Js.get(can, Js.text("sort")), { Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("feed.viewLabel"))), Js.list(view(Js.get(ICONS(), Js.text("activity")), Js.get(words, Js.text("feed.viewActive")), Js.not(newest), Js.text("latest"), wide), view(Js.get(ICONS(), Js.text("clock")), Js.get(words, Js.text("feed.viewNewest")), newest, Js.text("new"), wide))) })
}

private fun posts_(state: Value): Value {
  val from37_ = state
  val words = Js.get(from37_, Js.text("words"))
  val status = Js.get(from37_, Js.text("status"))
  val message = Js.get(from37_, Js.text("message"))
  val posts = Js.get(from37_, Js.text("posts"))
  val board = Js.get(from37_, Js.text("board"))
  val hasMore = Js.get(from37_, Js.text("hasMore"))
  val loadingMore = Js.get(from37_, Js.text("loadingMore"))
  val ended = Js.get(from37_, Js.text("ended"))
  if (Js.same(status, Js.text("loading")).truthy()) {
    return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
  }
  if (Js.same(status, Js.text("failed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to message), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("list")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))))))
  }
  if (Js.not(Js.get(posts, Js.text("length"))).truthy()) {
    return nothing(Js.get(ICONS(), Js.text("inbox")), Js.get(state, Js.text("empty")))
  }
  val older = Js.get(words, (if (Js.same(board, Js.text("suggestions")).truthy()) Js.text("feed.loadOlderSuggestions") else Js.text("feed.loadOlderPosts")))
  return Js.list(Js.map(posts, fun(post: Value, index: Value): Value {
    return inList(post, index, state)
  }), Js.both(hasMore, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "disabled" to loadingMore, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadMore"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), (if (loadingMore.truthy()) Js.get(words, Js.text("common.loading")) else older))) }), Js.both(ended, { Js.el(Js.text("div"), Js.obj("class" to Js.text("end")), Js.list(Js.el(Js.text("p"), Js.obj("text" to Js.get(words, Js.text("feed.endOfFeed"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toTop"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("arrowUp"))), Js.get(words, Js.text("feed.backToTop")))))) }))
}

private fun glance(given38_: Value): Value {
  val from39_ = given38_
  val words = Js.get(from39_, Js.text("words"))
  val thread = Js.get(from39_, Js.text("thread"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("glance"), "aria-label" to Js.get(words, Js.text("glance.label"))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("people"))), Js.get(thread, Js.text("people")))), Js.both(Js.get(thread, Js.text("top")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(Js.get(thread, Js.text("top")), Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("award"))), Js.get(Js.get(thread, Js.text("top")), Js.text("label")))) })))
}

private fun ways(given40_: Value): Value {
  val from41_ = given40_
  val words = Js.get(from41_, Js.text("words"))
  val thread = Js.get(from41_, Js.text("thread"))
  val from42_ = thread
  val enough = Js.get(from42_, Js.text("enough"))
  val byAuthor = Js.get(from42_, Js.text("byAuthor"))
  val listed = Js.get(from42_, Js.text("listed"))
  val jumping = Js.get(from42_, Js.text("jumping"))
  val entries = Js.get(from42_, Js.text("entries"))
  return Js.list(Js.both(Js.either(Js.either(enough, { byAuthor }), { listed }), { Js.el(Js.text("nav"), Js.obj("class" to Js.text("jumps"), "aria-label" to Js.get(words, Js.text("outline.label"))), Js.list(Js.el(Js.text("button"), Js.obj("class" to (if (jumping.truthy()) Js.text("button quiet small-button button-open") else Js.text("button quiet small-button")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleJumps"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("compass"))), Js.get(words, Js.text("outline.toggle")))), Js.both(jumping, { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.both(enough, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToLatest"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("arrowDown"))), Js.get(words, Js.text("post.latestReply")))) }), Js.both(byAuthor, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToAuthor"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("personRound"))), Js.get(words, Js.text("post.nextAuthorReply")))) }), Js.both(enough, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(Js.get(thread, Js.text("post")), Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("arrowUp"))), Js.get(words, Js.text("post.firstPost")))) }))) }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("entries")), Js.list(Js.map(entries, fun(given43_: Value, unused1_: Value): Value {
    val from44_ = given43_
    val id = Js.get(from44_, Js.text("id"))
    val name = Js.get(from44_, Js.text("name"))
    val ago = Js.get(from44_, Js.text("ago"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(Js.get(thread, Js.text("at")), id).truthy()) Js.text("entry entry-here") else Js.text("entry")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(id))))), Js.list(countIcon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-name"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "text" to ago), Js.list())))
  }))) }))) }))
}

private fun filterBox(given45_: Value): Value {
  val from46_ = given45_
  val words = Js.get(from46_, Js.text("words"))
  val thread = Js.get(from46_, Js.text("thread"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter"), "aria-label" to Js.get(words, Js.text("replyFilter.label"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("filter"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("replyFilter.label")), "placeholder" to Js.get(words, Js.text("replyFilter.placeholder")), "value" to Js.get(Js.get(thread, Js.text("filter")), Js.text("text")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("filter")))))), Js.list()), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("clearFilter"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("replyFilter.clear")))) }))), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(Js.get(thread, Js.text("filter")), Js.text("matches"))), Js.list()) })))
}

private fun answer(one: Value, index: Value, state: Value): Value {
  return Js.list(Js.both(Js.get(one, Js.text("firstNew")), { Js.el(Js.text("div"), Js.obj("id" to Js.text("new"), "class" to Js.text("news")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("news-line")), Js.list()), Js.el(Js.text("span"), Js.obj("text" to Js.get(Js.get(state, Js.text("words")), Js.text("catchUp.divider"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("news-line")), Js.list()))) }), card(Js.get(one, Js.text("card")), Js.obj("index" to index, "toggle" to Js.get(one, Js.text("toggle")), "opened" to Js.different(Js.get(one, Js.text("under")), Js.nothing()), "fresh" to Js.get(one, Js.text("new"))), state), Js.both(Js.get(one, Js.text("under")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("under")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("under-line")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("under-replies")), Js.list(Js.both(Js.get(one, Js.text("waiting")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("common.loading"))), Js.list()) }), Js.both(Js.both(Js.not(Js.get(one, Js.text("waiting"))), { Js.same(Js.get(Js.get(one, Js.text("under")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("render.noReplies"))), Js.list()) }), Js.map(Js.get(one, Js.text("under")), fun(reply: Value, place: Value): Value {
    return card(reply, Js.obj("index" to place, "toggle" to Js.nothing(), "fresh" to Js.no()), state)
  }))))) }))
}

private fun conversation(state: Value): Value {
  val from47_ = state
  val words = Js.get(from47_, Js.text("words"))
  val thread = Js.get(from47_, Js.text("thread"))
  val wide = Js.get(from47_, Js.text("wide"))
  val from48_ = thread
  val slow = Js.get(from48_, Js.text("slow"))
  val locked = Js.get(from48_, Js.text("locked"))
  val any = Js.get(from48_, Js.text("any"))
  val filter = Js.get(from48_, Js.text("filter"))
  val all = Js.get(from48_, Js.text("replies"))
  val news = Js.get(from48_, Js.text("news"))
  val hasOlder = Js.get(from48_, Js.text("hasOlder"))
  val loadingOlder = Js.get(from48_, Js.text("loadingOlder"))
  if (Js.not(any).truthy()) {
    return Js.list(Js.both(locked, { note(Js.get(ICONS(), Js.text("lock")), Js.get(words, Js.text("threadLock.note")), Js.text("")) }), heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.repliesTitle")), Js.text("heading")), nothing(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.noReplies"))))
  }
  return Js.list(glance(state), Js.both(slow, { note(Js.get(ICONS(), Js.text("hourglass")), slow, Js.text("")) }), Js.both(locked, { note(Js.get(ICONS(), Js.text("lock")), Js.get(words, Js.text("threadLock.note")), Js.text("")) }), heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.repliesTitle")), Js.text("heading")), Js.both(wide, { note(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("post.keysHint")), Js.text("")) }), ways(state), Js.both(filter, { filterBox(state) }), Js.both(news, { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToNew"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("arrowDown"))), news)))) }), Js.map(all, fun(one: Value, index: Value): Value {
    return answer(one, index, state)
  }), Js.both(hasOlder, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "disabled" to loadingOlder, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadOlder"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, (if (loadingOlder.truthy()) Js.text("common.loading") else Js.text("post.loadOlderReplies"))))) }))
}

private fun suggested(given49_: Value): Value {
  val from50_ = given49_
  val words = Js.get(from50_, Js.text("words"))
  val thread = Js.get(from50_, Js.text("thread"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("suggestedTopics.title")), Js.text("panel-title")), Js.map(Js.get(thread, Js.text("suggested")), fun(given51_: Value, unused1_: Value): Value {
    val from52_ = given51_
    val href = Js.get(from52_, Js.text("href"))
    val text = Js.get(from52_, Js.text("text"))
    val by = Js.get(from52_, Js.text("by"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("found"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(icon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("found-title"), "text" to text), Js.list()), Js.both(by, { Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to by), Js.list()) })))))
  })))
}

private fun pageTop(given53_: Value): Value {
  val from54_ = given53_
  val words = Js.get(from54_, Js.text("words"))
  val room = Js.get(from54_, Js.text("room"))
  val deep = Js.get(from54_, Js.text("deep"))
  val rightToLeft = Js.get(from54_, Js.text("rightToLeft"))
  if (Js.same(room, Js.text("phone")).truthy()) {
    return Js.nothing()
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("page-top")), Js.list(Js.both(Js.either(deep, { Js.same(room, Js.text("two")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("common.back")), "title" to Js.get(words, Js.text("common.back")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("back"), "with" to Js.list())))), Js.list(icon((if (rightToLeft.truthy()) Js.get(ICONS(), Js.text("forward")) else Js.get(ICONS(), Js.text("back")))))) }), inRow(heading(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("post.conversationTitle")), Js.text("page-heading"))), Js.both(Js.same(room, Js.text("three")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("common.close")), "title" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("closePosts"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("cross"))))) })))
}

private fun page(state: Value): Value {
  val from55_ = state
  val words = Js.get(from55_, Js.text("words"))
  val thread = Js.get(from55_, Js.text("thread"))
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("loading")).truthy()) {
    return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
  }
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("gone")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(state, Js.text("wide")).truthy()) Js.text("code-404") else Js.text("code-404 code-404-narrow")), "aria-hidden" to Js.text("true"), "text" to Js.text("404")), Js.list()), Js.el(Js.text("h2"), Js.obj("class" to Js.text("page-heading"), "text" to Js.get(words, Js.text("app.notFoundHeading"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("app.notFoundBody"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(HOME()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("home"))), Js.get(words, Js.text("app.notFoundHome"))))))))
  }
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("failed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(thread, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("post")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))))))
  }
  return Js.list(pageTop(state), card(Js.get(thread, Js.text("post")), Js.obj("index" to Js.number(0.0), "toggle" to Js.nothing(), "fresh" to Js.no()), state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("tags.chipsLabel"))), Js.list(Js.map(Js.get(thread, Js.text("tags")), fun(given56_: Value, unused1_: Value): Value {
    val from57_ = given56_
    val label = Js.get(from57_, Js.text("label"))
    val href = Js.get(from57_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("post-tag"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(ICONS(), Js.text("tag"))), label))
  }))) }), conversation(state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("suggested")), Js.text("length")), Js.number(0.0)), { suggested(state) }))
}

private fun marked(part: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(part, Js.text("hit")).truthy()) Js.text("hit") else Js.text("")), "text" to Js.get(part, Js.text("text"))), Js.list())
}

private fun choices(given58_: Value): Value {
  val from59_ = given58_
  val kind = Js.get(from59_, Js.text("kind"))
  val label = Js.get(from59_, Js.text("label"))
  val all = Js.get(from59_, Js.text("all"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to label), Js.list(icon((if (Js.same(kind, Js.text("since")).truthy()) Js.get(ICONS(), Js.text("calendar")) else Js.get(ICONS(), Js.text("sort")))), Js.map(all, fun(given60_: Value, unused1_: Value): Value {
    val from61_ = given60_
    val text = Js.get(from61_, Js.text("text"))
    val href = Js.get(from61_, Js.text("href"))
    val picked = Js.get(from61_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("view picked") else Js.text("view")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.both(picked, { countIcon(Js.get(ICONS(), Js.text("check"))) }), text))
  })))
}

private fun findBox(given62_: Value): Value {
  val from63_ = given62_
  val words = Js.get(from63_, Js.text("words"))
  val wanted = Js.get(from63_, Js.text("wanted"))
  val wide = Js.get(from63_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("search"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("shell.searchLabel")), "placeholder" to Js.get(words, Js.text("shell.searchPlaceholder")), "maxlength" to Js.number(100.0), "value" to wanted, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("search")))), "enter" to Js.list(Js.obj("do" to Js.text("search"), "with" to Js.list())))), Js.list()), Js.both(Js.not(wide), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary icon-button box-button"), "aria-label" to Js.get(words, Js.text("shell.search")), "title" to Js.get(words, Js.text("shell.search")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("search"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("magnifier"))))) })))
}

private fun found(letter: Value, title: Value, about: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("found")), Js.list(icon(letter), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(title, about))))
}

private fun foundReply(given64_: Value, words: Value): Value {
  val from65_ = given64_
  val where = Js.get(from65_, Js.text("where"))
  val parts = Js.get(from65_, Js.text("parts"))
  val href = Js.get(from65_, Js.text("href"))
  return Js.el(Js.text("article"), Js.obj("class" to Js.text("panel")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("reply"))), where)), Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("feed.openThread"))))))
}

private fun foundPerson(given66_: Value): Value {
  val from67_ = given66_
  val parts = Js.get(from67_, Js.text("parts"))
  val href = Js.get(from67_, Js.text("href"))
  val bio = Js.get(from67_, Js.text("bio"))
  return found(Js.get(ICONS(), Js.text("person")), Js.el(Js.text("button"), Js.obj("class" to Js.text("found-title"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))))), Js.both(bio, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to bio), Js.list()) }))
}

private fun foundPost(given68_: Value): Value {
  val from69_ = given68_
  val parts = Js.get(from69_, Js.text("parts"))
  val href = Js.get(from69_, Js.text("href"))
  val about = Js.get(from69_, Js.text("line"))
  return found(Js.get(ICONS(), Js.text("newspaper")), Js.el(Js.text("button"), Js.obj("class" to Js.text("found-title"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))))), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to about), Js.list()))
}

private fun everyWord(given70_: Value): Value {
  val from71_ = given70_
  val words = Js.get(from71_, Js.text("words"))
  val search = Js.get(from71_, Js.text("search"))
  return Js.list(Js.both(Js.not(Js.get(search, Js.text("asked"))), { note(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("search.fullHint")), Js.text("")) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.same(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, Js.text("search.fullEmpty"))) }), Js.both(Js.more(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(Js.map(Js.get(search, Js.text("found")), fun(item0_: Value, item1_: Value): Value {
    return foundPost(item0_)
  }))) }), Js.both(Js.get(search, Js.text("hasMore")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "disabled" to Js.get(search, Js.text("loadingMore")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadMore"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, (if (Js.get(search, Js.text("loadingMore")).truthy()) Js.text("common.loading") else Js.text("longPost.showMore"))))) }))
}

private fun quickly(state: Value): Value {
  val from72_ = state
  val words = Js.get(from72_, Js.text("words"))
  val search = Js.get(from72_, Js.text("search"))
  val foundPosts = Js.get(from72_, Js.text("foundPosts"))
  return Js.list(Js.both(Js.get(search, Js.text("replies")), { heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("feed.repliesTitle")), Js.text("heading")) }), Js.both(Js.get(search, Js.text("replies")), { (if (Js.get(Js.get(search, Js.text("replies")), Js.text("length")).truthy()) Js.map(Js.get(search, Js.text("replies")), fun(one: Value, unused1_: Value): Value {
    return foundReply(one, words)
  }) else nothing(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("feed.noReplyMatches")))) }), Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(heading(Js.get(ICONS(), Js.text("people")), Js.get(words, Js.text("feed.peopleTitle")), Js.text("panel-title")), (if (Js.get(Js.get(search, Js.text("people")), Js.text("length")).truthy()) Js.map(Js.get(search, Js.text("people")), fun(item0_: Value, item1_: Value): Value {
    return foundPerson(item0_)
  }) else Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("feed.noUserMatches"))), Js.list())))), heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("feed.postsTitle")), Js.text("heading")), (if (Js.get(foundPosts, Js.text("length")).truthy()) Js.map(foundPosts, fun(post: Value, index: Value): Value {
    return inList(post, index, state)
  }) else nothing(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("render.noPosts")))))
}

private fun results(state: Value): Value {
  val from73_ = state
  val words = Js.get(from73_, Js.text("words"))
  val search = Js.get(from73_, Js.text("search"))
  return Js.list(Js.both(Js.get(state, Js.text("wide")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("page-top")), Js.list(inRow(heading(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, (if (Js.get(search, Js.text("full")).truthy()) Js.text("modules.label.search") else Js.text("feed.searchResults"))), Js.text("heading"))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("common.close")), "title" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("closeSearch"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("cross"))))))) }), Js.both(Js.get(search, Js.text("asked")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(search, Js.text("title"))), Js.list()) }), Js.both(Js.get(search, Js.text("asked")), { Js.map(Js.get(search, Js.text("choices")), fun(item0_: Value, item1_: Value): Value {
    return choices(item0_)
  }) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.get(search, Js.text("full")) }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(search, Js.text("classic"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("magnifier"))), Js.get(words, Js.text("search.fullClassic")))))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(search, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("list")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry")))))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("ready")), { (if (Js.get(search, Js.text("full")).truthy()) everyWord(state) else Js.both(Js.get(search, Js.text("asked")), { quickly(state) })) }))
}

private fun online(given74_: Value): Value {
  val from75_ = given74_
  val words = Js.get(from75_, Js.text("words"))
  val here = Js.get(from75_, Js.text("online"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("online")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("online-title")), Js.list(icon(Js.get(ICONS(), Js.text("people"))), Js.el(Js.text("h2"), Js.obj("class" to Js.text("bold grow"), "text" to Js.get(words, Js.text("online.heading"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("online-count"), "text" to Js.get(here, Js.text("count"))), Js.list()))), Js.el(Js.text("p"), Js.obj("class" to Js.text("online-note"), "text" to Js.get(words, Js.text("online.note"))), Js.list()), Js.map(Js.get(here, Js.text("groups")), fun(given76_: Value, unused1_: Value): Value {
    val from77_ = given76_
    val heading = Js.get(from77_, Js.text("heading"))
    val names = Js.get(from77_, Js.text("names"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("online-group")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to heading), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("online-names")), Js.list(Js.map(names, fun(name: Value, unused1_: Value): Value {
      return Js.el(Js.text("button"), Js.obj("class" to Js.text("online-name"), "text" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.glue(Js.list(Js.text("/users/"), name))))))), Js.list())
    })))))
  }), Js.both(Js.get(here, Js.text("more")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(here, Js.text("more"))), Js.list()) })))
}

private fun footer(given78_: Value): Value {
  val from79_ = given78_
  val words = Js.get(from79_, Js.text("words"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("footer")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(words, Js.text("shell.footer"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("footer-links")), Js.list(Js.map(FOOTER(), fun(given80_: Value, unused1_: Value): Value {
    val from81_ = given80_
    val letter = Js.get(from81_, Js.text("icon"))
    val word = Js.get(from81_, Js.text("word"))
    val href = Js.get(from81_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("footer-link"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(letter), Js.el(Js.text("span"), Js.obj("class" to Js.text("footer-word"), "text" to Js.get(words, word)), Js.list())))
  })))))
}

private fun boardOf(given82_: Value): Value {
  val from83_ = given82_
  val boards = Js.get(from83_, Js.text("boards"))
  val board = Js.get(from83_, Js.text("board"))
  return Js.find(boards, fun(given84_: Value, unused1_: Value): Value {
    val from85_ = given84_
    val id = Js.get(from85_, Js.text("id"))
    return Js.same(id, board)
  })
}

private fun trouble(state: Value): Value {
  return Js.both(Js.get(state, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(state, Js.text("trouble")), Js.text("note-red")) })
}

private fun content(state: Value): Value {
  val from86_ = state
  val words = Js.get(from86_, Js.text("words"))
  val board = Js.get(from86_, Js.text("board"))
  val wide = Js.get(from86_, Js.text("wide"))
  if (Js.get(state, Js.text("thread")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(trouble(state), page(state), footer(state)))
  }
  if (Js.get(state, Js.text("search")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(trouble(state), Js.both(Js.not(wide), { findBox(state) }), results(state), footer(state)))
  }
  val here = boardOf(state)
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(trouble(state), (if (here.truthy()) note(boardIcon(Js.get(here, Js.text("id"))), Js.get(here, Js.text("blurb")), Js.text("")) else Js.el(Js.text("div"), Js.obj("class" to Js.text("opening")), Js.list(introduction(state), Js.both(wide, { door(state) })))), Js.el(Js.text("div"), Js.obj("class" to Js.text("list-top")), Js.list(inRow(heading((if (here.truthy()) boardIcon(Js.get(here, Js.text("id"))) else Js.get(ICONS(), Js.text("activity"))), (if (here.truthy()) Js.get(here, Js.text("label")) else Js.get(words, Js.text("feed.recentActivity"))), (if (wide.truthy()) Js.text("heading") else Js.text("pile-title")))), Js.both(Js.different(board, Js.text("suggestions")), { views(state) }))), posts_(state), footer(state)))
}

private fun sideItem(letter: Value, label: Value, picked: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("side-item side-picked") else Js.text("side-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon side-icon"), "text" to letter), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to label), Js.list())))
}

private fun scrap(id: Value, index: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.glue(Js.list(Js.text("scrap "), Js.get(SCRAPS(), Js.remainder(index, Js.get(SCRAPS(), Js.text("length"))))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon scrap-icon"), "text" to boardIcon(id)), Js.list())))
}

private fun sideBoard(given87_: Value, index: Value, picked: Value): Value {
  val from88_ = given87_
  val id = Js.get(from88_, Js.text("id"))
  val label = Js.get(from88_, Js.text("label"))
  val blurb = Js.get(from88_, Js.text("blurb"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("side-item side-picked") else Js.text("side-item")), "title" to blurb, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openBoard"), "with" to Js.list(id))))), Js.list(scrap(id, index), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to label), Js.list())))
}

private fun brand(given89_: Value): Value {
  val from90_ = given89_
  val words = Js.get(from90_, Js.text("words"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("brand"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("shell.brand")), Js.text(", "), Js.get(words, Js.text("forums.title")))), "title" to Js.get(words, Js.text("forums.title")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("showForums"), "with" to Js.list())))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("brand-mark")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("brand-letter"), "text" to Js.get(ICONS(), Js.text("mark"))), Js.list()))), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to Js.get(words, Js.text("shell.brand"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon muted"), "text" to Js.get(ICONS(), Js.text("down"))), Js.list())))
}

private fun theme(given91_: Value): Value {
  val from92_ = given91_
  val words = Js.get(from92_, Js.text("words"))
  val dark = Js.get(from92_, Js.text("dark"))
  val name = Js.get(words, (if (dark.truthy()) Js.text("theme.switchToLight") else Js.text("theme.switchToDark")))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary icon-button"), "aria-label" to name, "title" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchTheme"), "with" to Js.list())))), Js.list(icon((if (dark.truthy()) Js.get(ICONS(), Js.text("moon")) else Js.get(ICONS(), Js.text("sun"))))))
}

private fun sidebar(state: Value): Value {
  val from93_ = state
  val words = Js.get(from93_, Js.text("words"))
  val boards = Js.get(from93_, Js.text("boards"))
  val board = Js.get(from93_, Js.text("board"))
  val search = Js.get(from93_, Js.text("search"))
  val thread = Js.get(from93_, Js.text("thread"))
  val room = Js.get(from93_, Js.text("room"))
  val can = Js.get(from93_, Js.text("can"))
  val inFront = Js.both(Js.not(search), { Js.either(Js.same(room, Js.text("three")), { Js.not(thread) }) })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("side")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("side-top")), Js.list(brand(state), findBox(state))), Js.el(Js.text("nav"), Js.obj("class" to Js.text("side-list"), "aria-label" to Js.get(words, Js.text("nav.browse"))), Js.list(sideItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("feed.recentActivity")), Js.both(inFront, { Js.same(board, Js.nothing()) }), HOME()), Js.both(Js.get(can, Js.text("mine")), { sideItem(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.no(), Js.text("/mine")) }), Js.both(Js.get(can, Js.text("alerts")), { sideItem(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("shell.alertsShort")), Js.no(), Js.text("/notifications")) }), Js.both(Js.more(Js.get(boards, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.obj("class" to Js.text("side-title"), "text" to Js.get(words, Js.text("nav.boards"))), Js.list()) }), Js.map(boards, fun(one: Value, index: Value): Value {
    return sideBoard(one, index, Js.both(inFront, { Js.same(board, Js.get(one, Js.text("id"))) }))
  }), Js.both(Js.more(Js.get(places(state), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.obj("class" to Js.text("side-title"), "text" to Js.get(words, Js.text("nav.browse"))), Js.list()) }), Js.map(places(state), fun(given94_: Value, unused1_: Value): Value {
    val from95_ = given94_
    val letter = Js.get(from95_, Js.text("icon"))
    val word = Js.get(from95_, Js.text("word"))
    val href = Js.get(from95_, Js.text("href"))
    return sideItem(letter, Js.get(words, word), Js.no(), href)
  }), Js.both(Js.get(state, Js.text("online")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("side-online")), Js.list(online(state))) }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("side-foot")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary grow"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn")))), theme(state), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("language.label")), "title" to Js.get(words, Js.text("language.label")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("language")))))), Js.list(icon(Js.get(ICONS(), Js.text("languages")))))))))
}

private fun pile(state: Value): Value {
  val from96_ = state
  val words = Js.get(from96_, Js.text("words"))
  val board = Js.get(from96_, Js.text("board"))
  val search = Js.get(from96_, Js.text("search"))
  val here = boardOf(state)
  if (search.truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("pile")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-list"), "data-place" to Js.get(state, Js.text("listPlace"))), Js.list(results(state)))))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("pile")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-top")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("list-top")), Js.list(inRow(heading((if (here.truthy()) boardIcon(Js.get(here, Js.text("id"))) else Js.get(ICONS(), Js.text("activity"))), (if (here.truthy()) Js.get(here, Js.text("label")) else Js.get(words, Js.text("feed.recentActivity"))), Js.text("pile-title"))), Js.both(Js.different(board, Js.text("suggestions")), { views(state) }))), Js.both(here, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(here, Js.text("blurb"))), Js.list()) }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-list"), "data-place" to Js.get(state, Js.text("listPlace"))), Js.list(posts_(state)))))
}

private fun desk(state: Value): Value {
  val from97_ = state
  val thread = Js.get(from97_, Js.text("thread"))
  val room = Js.get(from97_, Js.text("room"))
  if (Js.same(room, Js.text("two")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("desk")), Js.list(sidebar(state), Js.el(Js.text("main"), Js.obj("class" to Js.text("page"), "data-place" to (if (thread.truthy()) Js.get(state, Js.text("pagePlace")) else Js.get(state, Js.text("listPlace")))), Js.list(content(state)))))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("desk")), Js.list(sidebar(state), pile(state), Js.el(Js.text("main"), Js.obj("class" to Js.text("page"), "data-place" to (if (thread.truthy()) Js.get(state, Js.text("pagePlace")) else Js.text("welcome"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(trouble(state), (if (thread.truthy()) page(state) else Js.el(Js.text("div"), Js.obj("class" to Js.text("opening")), Js.list(introduction(state), door(state)))), footer(state)))))))
}

private fun phoneTop(state: Value): Value {
  val from98_ = state
  val words = Js.get(from98_, Js.text("words"))
  val thread = Js.get(from98_, Js.text("thread"))
  val search = Js.get(from98_, Js.text("search"))
  val rightToLeft = Js.get(from98_, Js.text("rightToLeft"))
  if (Js.both(Js.not(thread), { Js.not(search) }).truthy()) {
    return Js.el(Js.text("header"), Js.obj("class" to Js.text("phone-top")), Js.list(brand(state), Js.el(Js.text("div"), Js.obj("class" to Js.text("grow")), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("top-button"), "aria-label" to Js.get(words, Js.text("shell.search")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("startSearch"), "with" to Js.list())))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon top-icon"), "text" to Js.get(ICONS(), Js.text("magnifier"))), Js.list())))))
  }
  return Js.el(Js.text("header"), Js.obj("class" to Js.text("phone-top")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("top-button"), "aria-label" to Js.get(words, Js.text("common.back")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("back"), "with" to Js.list())))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon top-icon"), "text" to (if (rightToLeft.truthy()) Js.get(ICONS(), Js.text("forward")) else Js.get(ICONS(), Js.text("back")))), Js.list()))), Js.el(Js.text("h2"), Js.obj("class" to Js.text("phone-title grow"), "text" to Js.get(words, (if (thread.truthy()) Js.text("post.conversationTitle") else Js.text("shell.search")))), Js.list()), Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("top-button"), "aria-label" to Js.get(words, Js.text("threadActions.more")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(Js.get(thread, Js.text("post")), Js.text("id"))))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon top-icon"), "text" to Js.get(ICONS(), Js.text("dots"))), Js.list()))) })))
}

private fun chip(letter: Value, label: Value, picked: Value, id: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("tab picked") else Js.text("tab")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openBoard"), "with" to Js.list(id))))), Js.list(countIcon(letter), label))
}

private fun strip(given99_: Value): Value {
  val from100_ = given99_
  val words = Js.get(from100_, Js.text("words"))
  val boards = Js.get(from100_, Js.text("boards"))
  val board = Js.get(from100_, Js.text("board"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("strip"), "data-place" to Js.text("boards"), "aria-label" to Js.get(words, Js.text("nav.boards"))), Js.list(chip(Js.get(ICONS(), Js.text("activity")), Js.get(words, Js.text("feed.recentActivity")), Js.same(board, Js.nothing()), Js.nothing()), Js.map(boards, fun(given101_: Value, unused1_: Value): Value {
    val from102_ = given101_
    val id = Js.get(from102_, Js.text("id"))
    val label = Js.get(from102_, Js.text("label"))
    return chip(boardIcon(id), label, Js.same(id, board), id)
  })))
}

private fun barItem(letter: Value, label: Value, picked: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-item bar-picked") else Js.text("bar-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to letter), Js.list()), label))
}

private fun bar(given103_: Value): Value {
  val from104_ = given103_
  val words = Js.get(from104_, Js.text("words"))
  val board = Js.get(from104_, Js.text("board"))
  val thread = Js.get(from104_, Js.text("thread"))
  val search = Js.get(from104_, Js.text("search"))
  val menu = Js.get(from104_, Js.text("menu"))
  val can = Js.get(from104_, Js.text("can"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("bar"), "aria-label" to Js.get(words, Js.text("shell.mobileNav"))), Js.list(barItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("shell.home")), Js.both(Js.both(Js.same(board, Js.nothing()), { Js.not(thread) }), { Js.not(search) }), HOME()), Js.el(Js.text("button"), Js.obj("class" to (if (search.truthy()) Js.text("bar-item bar-picked") else Js.text("bar-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("startSearch"), "with" to Js.list())))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (search.truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to Js.get(ICONS(), Js.text("magnifier"))), Js.list()), Js.get(words, Js.text("shell.search")))), Js.both(Js.get(can, Js.text("alerts")), { barItem(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("shell.alertsShort")), Js.no(), Js.text("/notifications")) }), barItem(Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("shell.signIn")), Js.no(), SIGN_IN()), Js.el(Js.text("button"), Js.obj("class" to Js.text("bar-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("more")))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (Js.same(menu, Js.text("more")).truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to Js.get(ICONS(), Js.text("dots"))), Js.list()), Js.get(words, Js.text("nav.more"))))))
}

private fun phone(state: Value): Value {
  return Js.list(phoneTop(state), Js.both(Js.both(Js.both(Js.not(Js.get(state, Js.text("thread"))), { Js.not(Js.get(state, Js.text("search"))) }), { Js.more(Js.get(Js.get(state, Js.text("boards")), Js.text("length")), Js.number(0.0)) }), { strip(state) }), Js.el(Js.text("main"), Js.obj("class" to Js.text("page page-narrow"), "data-place" to (if (Js.get(state, Js.text("thread")).truthy()) Js.get(state, Js.text("pagePlace")) else Js.get(state, Js.text("listPlace")))), Js.list(content(state))), bar(state))
}

private fun menuLink(letter: Value, label: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(icon(letter), label))
}

private fun heldItems(given105_: Value): Value {
  val from106_ = given105_
  val words = Js.get(from106_, Js.text("words"))
  val held = Js.get(from106_, Js.text("held"))
  val room = Js.get(from106_, Js.text("room"))
  return Js.list(Js.both(Js.not(Js.get(held, Js.text("open"))), { (if (Js.both(Js.same(room, Js.text("three")), { Js.not(Js.get(held, Js.text("reply"))) }).truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pick"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("render.openPost")))) else menuLink(Js.get(ICONS(), Js.text("open")), Js.get(words, Js.text("render.openPost")), Js.get(held, Js.text("href")))) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyLink"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("link"))), Js.get(words, (if (Js.get(held, Js.text("reply")).truthy()) Js.text("render.copyReplyLink") else Js.text("render.copyLink"))))), Js.both(Js.get(held, Js.text("profile")), { menuLink(Js.get(ICONS(), Js.text("person")), Js.glue(Js.list(Js.get(words, Js.text("userCard.viewProfile")), Js.text(" ("), Js.get(held, Js.text("name")), Js.text(")"))), Js.get(held, Js.text("profile"))) }))
}

private fun languages(given107_: Value): Value {
  val from108_ = given107_
  val all = Js.get(from108_, Js.text("languages"))
  val language = Js.get(from108_, Js.text("language"))
  return Js.map(all, fun(given109_: Value, unused1_: Value): Value {
    val from110_ = given109_
    val code = Js.get(from110_, Js.text("code"))
    val name = Js.get(from110_, Js.text("name"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(code, language).truthy()) Js.text("menu-item picked") else Js.text("menu-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("setLanguage"), "with" to Js.list(code))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon side-icon"), "text" to (if (Js.same(code, language).truthy()) Js.get(ICONS(), Js.text("check")) else Js.text(""))), Js.list()), name))
  })
}

private fun more(state: Value): Value {
  val from111_ = state
  val words = Js.get(from111_, Js.text("words"))
  val dark = Js.get(from111_, Js.text("dark"))
  val can = Js.get(from111_, Js.text("can"))
  return Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("showForums"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("globe"))), Js.get(words, Js.text("forums.title")))), Js.both(Js.get(can, Js.text("mine")), { menuLink(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.text("/mine")) }), Js.map(places(state), fun(given112_: Value, unused1_: Value): Value {
    val from113_ = given112_
    val letter = Js.get(from113_, Js.text("icon"))
    val word = Js.get(from113_, Js.text("word"))
    val href = Js.get(from113_, Js.text("href"))
    return menuLink(letter, Js.get(words, word), href)
  }), Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchTheme"), "with" to Js.list())))), Js.list(icon((if (dark.truthy()) Js.get(ICONS(), Js.text("moon")) else Js.get(ICONS(), Js.text("sun")))), Js.get(words, (if (dark.truthy()) Js.text("theme.switchToLight") else Js.text("theme.switchToDark"))))), Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("language")))))), Js.list(icon(Js.get(ICONS(), Js.text("languages"))), Js.get(words, Js.text("language.label")))), Js.both(Js.get(state, Js.text("online")), { online(state) }))
}

private fun sheet(title: Value, items: Value): Value {
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("dim"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())))), Js.list()), Js.el(Js.text("section"), Js.obj("class" to Js.text("sheet"), "aria-label" to title, "data-enter" to Js.text("rise")), Js.list(tape(), Js.el(Js.text("p"), Js.obj("class" to Js.text("sheet-title"), "text" to title), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("sheet-list")), Js.list(items)))))
}

private fun menus(state: Value): Value {
  val from114_ = state
  val words = Js.get(from114_, Js.text("words"))
  val menu = Js.get(from114_, Js.text("menu"))
  val held = Js.get(from114_, Js.text("held"))
  val wide = Js.get(from114_, Js.text("wide"))
  if (Js.not(wide).truthy()) {
    if (held.truthy()) {
      return sheet(Js.fallback(Js.get(held, Js.text("name")), { Js.get(words, Js.text("threadActions.more")) }), heldItems(state))
    }
    if (Js.same(menu, Js.text("more")).truthy()) {
      return sheet(Js.get(words, Js.text("nav.more")), more(state))
    }
    return Js.both(Js.same(menu, Js.text("language")), { sheet(Js.get(words, Js.text("language.label")), languages(state)) })
  }
  if (held.truthy()) {
    return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("veil"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())), "contextmenu" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("menu"), "data-at" to Js.text("mouse")), Js.list(heldItems(state))))
  }
  return Js.both(Js.same(menu, Js.text("language")), { Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("veil"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())), "contextmenu" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("menu menu-side"), "aria-label" to Js.get(words, Js.text("language.label"))), Js.list(languages(state)))) })
}

private fun warning(given115_: Value): Value {
  val from116_ = given115_
  val words = Js.get(from116_, Js.text("words"))
  val leaving = Js.get(from116_, Js.text("leaving"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to Js.get(words, Js.text("safety.linkWarningTitle"))), Js.list(heading(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("safety.linkWarningTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.obj("text" to Js.get(words, Js.text("safety.linkWarningBody"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("code-block")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("code bold"), "text" to leaving), Js.list()))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("back"))), Js.get(words, Js.text("safety.linkWarningBack")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button danger"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goOn"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("warning"))), Js.get(words, Js.text("safety.linkWarningContinue"))))))))))
}

private fun lightbox(given117_: Value): Value {
  val from118_ = given117_
  val words = Js.get(from118_, Js.text("words"))
  val picture = Js.get(from118_, Js.text("picture"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("cover-picture"), "src" to picture, "alt" to Js.get(words, Js.text("shell.lightbox")), "data-fit" to Js.text("whole")), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))))))
}

private fun MORE_KEYS(): Value {
  return Js.list(Js.obj("keys" to Js.list(Js.text("Ctrl / ⌘"), Js.text("1 – 8")), "word" to Js.text("nav.boards")), Js.obj("keys" to Js.list(Js.text("↑"), Js.text("↓")), "word" to Js.text("feed.postsTitle")), Js.obj("keys" to Js.list(Js.text("Ctrl / ⌘"), Js.text("F")), "word" to Js.text("shell.search")), Js.obj("keys" to Js.list(Js.text("F5")), "word" to Js.text("app.reload")), Js.obj("keys" to Js.list(Js.text("Alt"), Js.text("←")), "word" to Js.text("common.back")), Js.obj("keys" to Js.list(Js.text("Ctrl / ⌘"), Js.text("W")), "word" to Js.text("common.close")))
}

private fun shortcuts(given119_: Value): Value {
  val from120_ = given119_
  val words = Js.get(from120_, Js.text("words"))
  val help = Js.get(from120_, Js.text("help"))
  val keysOn = Js.get(from120_, Js.text("keysOn"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to Js.get(words, Js.text("shortcuts.title"))), Js.list(heading(Js.get(ICONS(), Js.text("keyboard")), Js.get(words, Js.text("shortcuts.title")), Js.text("panel-title")), Js.map(help, fun(given121_: Value, unused1_: Value): Value {
    val from122_ = given121_
    val key = Js.get(from122_, Js.text("key"))
    val text = Js.get(from122_, Js.text("text"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.both(key, { Js.el(Js.text("span"), Js.obj("class" to Js.text("key"), "text" to key), Js.list()) }), Js.el(Js.text("span"), Js.obj("text" to text), Js.list())))
  }), Js.map(MORE_KEYS(), fun(given123_: Value, unused1_: Value): Value {
    val from124_ = given123_
    val keys = Js.get(from124_, Js.text("keys"))
    val word = Js.get(from124_, Js.text("word"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(keys, fun(key: Value, unused1_: Value): Value {
      return Js.el(Js.text("span"), Js.obj("class" to Js.text("key"), "text" to key), Js.list())
    }), Js.el(Js.text("span"), Js.obj("text" to Js.get(words, word)), Js.list())))
  }), Js.el(Js.text("button"), Js.obj("class" to Js.text("check"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchKeys"), "with" to Js.list())))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (keysOn.truthy()) Js.text("check-box check-on") else Js.text("check-box"))), Js.list(Js.both(keysOn, { icon(Js.get(ICONS(), Js.text("check"))) }))), Js.get(words, Js.text("ux.keysToggle")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))))))))
}

private fun forum(given125_: Value, words: Value): Value {
  val from126_ = given125_
  val origin = Js.get(from126_, Js.text("origin"))
  val name = Js.get(from126_, Js.text("name"))
  val about = Js.get(from126_, Js.text("about"))
  val open = Js.get(from126_, Js.text("open"))
  val removable = Js.get(from126_, Js.text("removable"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("forum-row")), Js.list(Js.el(Js.text("button"), Js.obj("class" to (if (open.truthy()) Js.text("menu-item picked grow") else Js.text("menu-item grow")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openForum"), "with" to Js.list(origin))))), Js.list(icon((if (open.truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("globe")))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to name), Js.list()), Js.both(about, { Js.el(Js.text("span"), Js.obj("class" to Js.text("forum-about"), "text" to about), Js.list()) }))))), Js.both(removable, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("removeForum"), "with" to Js.list(origin))))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("forums.remove")))) })))
}

private fun forumList(given127_: Value): Value {
  val from128_ = given127_
  val words = Js.get(from128_, Js.text("words"))
  val forums = Js.get(from128_, Js.text("forums"))
  val wide = Js.get(from128_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.map(Js.get(forums, Js.text("all")), fun(one: Value, unused1_: Value): Value {
    return forum(one, words)
  }), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("forums.about"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("address"), "type" to Js.text("text"), "aria-label" to Js.get(words, Js.text("forums.address")), "placeholder" to Js.get(words, Js.text("forums.address")), "maxlength" to Js.number(200.0), "value" to Js.get(forums, Js.text("address")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("address")))), "enter" to Js.list(Js.obj("do" to Js.text("addForum"), "with" to Js.list())))), Js.list()))), Js.both(Js.get(forums, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(forums, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.get(forums, Js.text("checking")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("addForum"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(forums, Js.text("checking")).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("globe")))), Js.get(words, (if (Js.get(forums, Js.text("checking")).truthy()) Js.text("common.loading") else Js.text("forums.add"))))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))))))))
}

private fun forumsOnTop(state: Value): Value {
  val title = Js.get(Js.get(state, Js.text("words")), Js.text("forums.title"))
  if (Js.not(Js.get(state, Js.text("wide"))).truthy()) {
    return sheet(title, forumList(state))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to title), Js.list(heading(Js.get(ICONS(), Js.text("globe")), title, Js.text("panel-title")), forumList(state)))))
}

fun posts(state: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("screen"), "dir" to (if (Js.get(state, Js.text("rightToLeft")).truthy()) Js.text("rtl") else Js.text("ltr"))), Js.list(Js.both(Js.get(state, Js.text("announcement")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("announcement"), "text" to Js.get(state, Js.text("announcement"))), Js.list()) }), (if (Js.get(state, Js.text("wide")).truthy()) desk(state) else phone(state)), menus(state), Js.both(Js.get(state, Js.text("leaving")), { warning(state) }), Js.both(Js.get(state, Js.text("forums")), { forumsOnTop(state) }), Js.both(Js.get(state, Js.text("help")), { shortcuts(state) }), Js.both(Js.get(state, Js.text("picture")), { lightbox(state) })))
}

val STYLES = listOf<Rule>(
  Rule("screen", "", Style(row = false, grow = 1f, background = 0xf7efdcffL to 0x131b27ffL, color = 0x24364affL to 0xe8e4d8ffL, fontSize = 16f, lineHeight = 1.6f, dotGap = 12f, dotSize = 1.2f, dotColor = 0xcfbf9cffL to 0x26344affL)),
  Rule("page", "", Style(row = false, scroll = true, paddingTop = 25.6f, paddingRight = 20f, paddingBottom = 48f, paddingLeft = 20f, grow = 1f)),
  Rule("page-narrow", "", Style(paddingTop = 23.2f, paddingRight = 10f, paddingBottom = 40f, paddingLeft = 10f)),
  Rule("column", "", Style(row = false, centered = true, gap = 16f, maxWidth = 780f)),
  Rule("grow", "", Style(grow = 1f)),
  Rule("icon", "", Style(fontSize = 18f, lineHeight = 1.1f, weight = 400f, font = "Wempos Forum Icons")),
  Rule("heading-row", "", Style(row = true, gap = 8.8f, align = "center")),
  Rule("heading-icon", "", Style(color = 0x397357ffL to 0x378255ffL, fontSize = 23.2f)),
  Rule("muted", "", Style(color = 0x52606fffL to 0xa4aebaffL)),
  Rule("small", "", Style(fontSize = 13.6f)),
  Rule("bold", "", Style(weight = 700f)),
  Rule("center", "", Style(textAlign = "center")),
  Rule("heading", "", Style(fontSize = 24f, weight = 700f)),
  Rule("page-heading", "", Style(fontSize = 37.6f, lineHeight = 1.2f, weight = 700f, letterSpacing = -0.035f)),
  Rule("code-404", "", Style(color = 0xc65343ffL to 0xc45744ffL, fontSize = 120f, lineHeight = 1f, weight = 700f, letterSpacing = 0.04f)),
  Rule("code-404-narrow", "", Style(fontSize = 75.2f)),
  Rule("button", "", Style(row = true, gap = 5.6f, paddingTop = 6.4f, paddingRight = 14.4f, paddingBottom = 6.4f, paddingLeft = 14.4f, minHeight = 44f, align = "center", justify = "center", borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, lineHeight = 1.2f, weight = 700f, shadowBlur = 0f, dashed = false)),
  Rule("button", "hover", Style(tilt = -0.3f, lift = -1f)),
  Rule("button", "active", Style(shadowX = 1f, shadowY = 2f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f)),
  Rule("button", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("primary", "", Style(background = 0x397357ffL to 0x378255ffL, color = 0xffffffffL to 0xffffffffL)),
  Rule("primary", "hover", Style(background = 0x28583fffL to 0x2d6543ffL)),
  Rule("secondary", "", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL)),
  Rule("secondary", "hover", Style(background = 0xe9d9a7ffL to 0xd8b74affL)),
  Rule("danger", "", Style(background = 0xc65343ffL to 0xc45744ffL, color = 0xffffffffL to 0xffffffffL)),
  Rule("quiet", "", Style(minHeight = 38.4f, background = 0xfffdf8ffL to 0x232f40ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x87917effL to 0x87917effL, borderWidth = 2f, dashed = false)),
  Rule("danger", "hover", Style(background = 0x9c4035ffL to 0xa03d2cffL)),
  Rule("quiet", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("icon-button", "", Style(paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 0f, width = 40f, minHeight = 40f)),
  Rule("button-open", "", Style(borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, dashed = false)),
  Rule("small-button", "", Style(fontSize = 14.4f)),
  Rule("search", "", Style(row = true, gap = 8f, align = "center")),
  Rule("box-button", "", Style(width = 44.8f, minHeight = 44.8f)),
  Rule("box", "", Style(row = false, paddingTop = 6.4f, paddingRight = 12.8f, paddingBottom = 6.4f, paddingLeft = 12.8f, minHeight = 44.8f, justify = "center", background = 0xfffdf8ffL to 0x232f40ffL, color = 0x24364affL to 0xe8e4d8ffL, borderColor = 0x9a9d82ffL to 0x4e5e74ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 7.2f, radiusBottomRight = 7.2f, radiusBottomLeft = 7.2f, lineHeight = 1.4f, dashed = false)),
  Rule("filter", "", Style(row = false, gap = 5.6f)),
  Rule("brand", "", Style(row = true, gap = 9.6f, align = "center", fontSize = 17.92f, weight = 700f)),
  Rule("brand-mark", "", Style(row = true, width = 34.4f, height = 34.4f, align = "center", justify = "center", background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, borderColor = 0x24364affL to 0x33240dffL, borderWidth = 2f, radiusTopLeft = 15.2f, radiusTopRight = 19.2f, radiusBottomRight = 17.6f, radiusBottomLeft = 16.8f, tilt = -5f, dashed = false)),
  Rule("brand-letter", "", Style(fontSize = 19.2f, lineHeight = 1f, weight = 400f, font = "Wempos Forum Icons")),
  Rule("announcement", "", Style(paddingTop = 8f, paddingRight = 20f, paddingBottom = 8f, paddingLeft = 20f, background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, weight = 700f, textAlign = "center")),
  Rule("veil", "", Style(floats = true, top = 0f, right = 0f, bottom = 0f, left = 0f)),
  Rule("menu", "", Style(row = false, paddingTop = 5.6f, paddingRight = 5.6f, paddingBottom = 5.6f, paddingLeft = 5.6f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 12.8f, radiusBottomRight = 8f, radiusBottomLeft = 11.2f, shadowX = 3f, shadowY = 4f, shadowColor = 0x00000033L to 0x00000033L, shadowBlur = 0f, dashed = false)),
  Rule("menu-side", "", Style(scroll = true, width = 240f, maxHeight = 384f, floats = true, bottom = 73.6f, left = 12.8f)),
  Rule("menu-item", "", Style(row = true, gap = 8.8f, paddingTop = 0f, paddingRight = 12f, paddingBottom = 0f, paddingLeft = 12f, minHeight = 40f, align = "center", color = 0x334a3affL to 0xc9e4cdffL, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, weight = 700f)),
  Rule("menu-item", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("bar", "", Style(row = true, background = 0xfffaf0ffL to 0x1d2836ffL, edge = "top", edgeWidth = 2f, edgeColor = 0x24364affL to 0xe8e4d8ffL, edgeDashed = false)),
  Rule("bar-item", "", Style(row = false, gap = 4f, paddingTop = 0f, paddingRight = 0f, paddingBottom = 6.4f, paddingLeft = 0f, minHeight = 57.6f, grow = 1f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 11.52f, lineHeight = 1.3f, weight = 700f)),
  Rule("bar-picked", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL)),
  Rule("bar-mark", "", Style(width = 30.4f, height = 3.2f)),
  Rule("bar-mark-picked", "", Style(background = 0x397357ffL to 0x378255ffL)),
  Rule("bar-icon", "", Style(fontSize = 24f)),
  Rule("opening", "", Style(row = false, gap = 25.6f)),
  Rule("list-top", "", Style(row = true, wrap = true, gap = 9.6f, align = "center")),
  Rule("intro", "", Style(row = false, gap = 16f, paddingTop = 27.2f, paddingRight = 27.2f, paddingBottom = 27.2f, paddingLeft = 27.2f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0x687f5fffL to 0x687f5fffL, borderWidth = 2f, radiusTopLeft = 18.4f, radiusTopRight = 12f, radiusBottomRight = 16f, radiusBottomLeft = 9.6f, shadowX = 5f, shadowY = 6f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, tilt = -0.25f, shadowBlur = 0f, dashed = false, ruleGap = 31.68f, ruleWidth = 0.64f, ruleColor = 0x5b7c5b1fL to 0x5b7c5b1fL)),
  Rule("intro-narrow", "", Style(paddingTop = 18.4f, paddingRight = 18.4f, paddingBottom = 18.4f, paddingLeft = 18.4f, tilt = -0.15f)),
  Rule("tape", "", Style(row = true, width = 88f, height = 21.6f, justify = "between", background = 0xf3cf67b8L to 0xf3cf67b8L, floats = true, top = -12.8f, left = 22.4f, tilt = -3f)),
  Rule("tape-end", "", Style(width = 1f, background = 0xd3a954ffL to 0xd3a954ffL)),
  Rule("intro-title", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 44f, lineHeight = 1.15f, weight = 700f, letterSpacing = -0.045f)),
  Rule("intro-title-narrow", "", Style(fontSize = 32f)),
  Rule("intro-text", "", Style(color = 0x334a3affL to 0xc9e4cdffL, fontSize = 17.28f, lineHeight = 1.85f)),
  Rule("tags", "", Style(row = true, wrap = true, gap = 8.8f, paddingTop = 0f, paddingRight = 48f, paddingBottom = 0f, paddingLeft = 0f)),
  Rule("tag", "", Style(row = true, gap = 6.4f, paddingTop = 4f, paddingRight = 11.2f, paddingBottom = 4f, paddingLeft = 11.2f, align = "center", background = 0xe7efd9ffL to 0x253c30ffL, color = 0x2d573fffL to 0xd7ecd9ffL, borderColor = 0x667c61ffL to 0x667c61ffL, borderWidth = 1f, radiusTopLeft = 7.2f, radiusTopRight = 12f, radiusBottomRight = 6.4f, radiusBottomLeft = 11.2f, fontSize = 14.4f, weight = 700f, dashed = false)),
  Rule("tag-red", "", Style(background = 0xf5d5c5ffL to 0x41201fffL, color = 0x842f27ffL to 0xf4b0a4ffL, borderColor = 0x9d5749ffL to 0x9d5749ffL, borderWidth = 1f, tilt = 1.4f, dashed = false)),
  Rule("tag-yellow", "", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, tilt = -1f)),
  Rule("doodle", "", Style(color = 0xc65343ffL to 0xc45744ffL, fontSize = 23.2f, weight = 700f, floats = true, tilt = 8f)),
  Rule("doodle-wide", "", Style(right = 19.2f, bottom = 16f)),
  Rule("doodle-narrow", "", Style(top = 11.2f, right = 16f)),
  Rule("panel", "", Style(row = false, gap = 18.4f, paddingTop = 23.2f, paddingRight = 23.2f, paddingBottom = 23.2f, paddingLeft = 23.2f, align = "start", background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f, dashed = false)),
  Rule("panel-narrow", "", Style(gap = 16f, paddingTop = 16.8f, paddingRight = 16.8f, paddingBottom = 16.8f, paddingLeft = 16.8f)),
  Rule("panel-title", "", Style(fontSize = 24f, weight = 700f, letterSpacing = -0.025f)),
  Rule("panel-button", "", Style(minHeight = 44f)),
  Rule("tab", "", Style(row = true, gap = 6.4f, paddingTop = 7.2f, paddingRight = 14.4f, paddingBottom = 7.2f, paddingLeft = 14.4f, align = "center", color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, weight = 700f, dashed = false)),
  Rule("views", "", Style(row = true, wrap = true, gap = 6.4f, align = "center")),
  Rule("view", "", Style(row = true, gap = 5.6f, paddingTop = 4f, paddingRight = 11.2f, paddingBottom = 4f, paddingLeft = 11.2f, align = "center", color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 19.2f, radiusTopRight = 19.2f, radiusBottomRight = 19.2f, radiusBottomLeft = 19.2f, fontSize = 14.4f, weight = 700f, dashed = false)),
  Rule("view-narrow", "", Style(minHeight = 46.4f)),
  Rule("picked", "", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, dashed = false)),
  Rule("hit", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, color = 0x24364affL to 0xe8e4d8ffL, weight = 700f)),
  Rule("found", "", Style(row = true, gap = 9.6f, align = "start", color = 0x52606fffL to 0xa4aebaffL)),
  Rule("found-text", "", Style(row = false, align = "start")),
  Rule("found-title", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f)),
  Rule("forums", "", Style(row = false, gap = 16f)),
  Rule("forums-wide", "", Style(width = 480f)),
  Rule("forum-row", "", Style(row = true, gap = 8f, align = "center")),
  Rule("forum-about", "", Style(fontSize = 13.6f, weight = 400f)),
  Rule("key", "", Style(paddingTop = 0f, paddingRight = 8f, paddingBottom = 0f, paddingLeft = 8f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 5.6f, radiusTopRight = 5.6f, radiusBottomRight = 5.6f, radiusBottomLeft = 5.6f, shadowX = 1f, shadowY = 2f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, fontSize = 13.6f, weight = 700f, shadowBlur = 0f, dashed = false)),
  Rule("check", "", Style(row = true, gap = 9.6f, align = "center")),
  Rule("check-box", "", Style(row = true, width = 24f, height = 24f, align = "center", justify = "center", background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 4.8f, radiusTopRight = 4.8f, radiusBottomRight = 4.8f, radiusBottomLeft = 4.8f, lineHeight = 1f, dashed = false)),
  Rule("check-on", "", Style(background = 0x397357ffL to 0x378255ffL, color = 0xffffffffL to 0xffffffffL)),
  Rule("empty", "", Style(row = false, gap = 12.8f, paddingTop = 32f, paddingRight = 16f, paddingBottom = 32f, paddingLeft = 16f, align = "center", color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xa79a7affL to 0xa79a7affL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, textAlign = "center", dashed = true)),
  Rule("empty-icon", "", Style(color = 0x397357ffL to 0x378255ffL, fontSize = 32f)),
  Rule("note", "", Style(row = true, gap = 9.6f, paddingTop = 8f, paddingRight = 12.8f, paddingBottom = 8f, paddingLeft = 12.8f, align = "start", background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x87917effL to 0x87917effL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, fontSize = 14.72f, lineHeight = 1.45f, dashed = false)),
  Rule("note-red", "", Style(background = 0xf5d5c5ffL to 0x41201fffL, color = 0x842f27ffL to 0xf4b0a4ffL, borderColor = 0xc65343ffL to 0xc45744ffL, borderWidth = 1.5f, dashed = false)),
  Rule("said", "", Style(row = true, gap = 5.6f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 14.4f)),
  Rule("box-title", "", Style(row = true, gap = 6.4f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f, weight = 700f)),
  Rule("older", "", Style(centered = true, maxWidth = 320f)),
  Rule("end", "", Style(row = true, wrap = true, gap = 16f, paddingTop = 8f, paddingRight = 0f, paddingBottom = 8f, paddingLeft = 0f, align = "center", justify = "center", color = 0x52606fffL to 0xa4aebaffL)),
  Rule("card", "", Style(row = false, gap = 16f, paddingTop = 21.6f, paddingRight = 21.6f, paddingBottom = 21.6f, paddingLeft = 21.6f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f, dashed = false, edge = "left", edgeWidth = 6f, edgeColor = 0x7d9b66ffL to 0x7d9b66ffL, edgeDashed = false)),
  Rule("card-hidden", "", Style(background = 0xe5d7bcffL to 0x0c1219ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, dashed = true)),
  Rule("strip-new", "", Style(edge = "left", edgeWidth = 6f, edgeColor = 0xc65343ffL to 0xc45744ffL, edgeDashed = false)),
  Rule("strip-green", "", Style(edge = "left", edgeWidth = 6f, edgeColor = 0x7d9b66ffL to 0x7d9b66ffL, edgeDashed = false)),
  Rule("strip-orange", "", Style(edge = "left", edgeWidth = 6f, edgeColor = 0xd48764ffL to 0xd48764ffL, edgeDashed = false)),
  Rule("strip-blue", "", Style(edge = "left", edgeWidth = 6f, edgeColor = 0x6d9ba4ffL to 0x6d9ba4ffL, edgeDashed = false)),
  Rule("card-here", "", Style(borderColor = 0xc65343ffL to 0xc45744ffL, borderWidth = 2f, dashed = false, edge = "left", edgeWidth = 6f, edgeColor = 0xc65343ffL to 0xc45744ffL, edgeDashed = false)),
  Rule("card-tap", "active", Style(background = 0xfffdf8ffL to 0x232f40ffL)),
  Rule("card-narrow", "", Style(paddingTop = 16.8f, paddingRight = 16.8f, paddingBottom = 16.8f, paddingLeft = 16.8f)),
  Rule("top-line", "", Style(row = true, gap = 16f, align = "center")),
  Rule("top-line-narrow", "", Style(row = false, gap = 3.2f, align = "stretch")),
  Rule("author", "", Style(row = true, wrap = true, gap = 9.6f, grow = 1f, align = "center")),
  Rule("marks", "", Style(row = true, wrap = true, gap = 9.6f, align = "center")),
  Rule("rank", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f, weight = 800f)),
  Rule("avatar", "", Style(clip = true, width = 40f, height = 40f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x738467ffL to 0x738467ffL, borderWidth = 2f, radiusTopLeft = 20f, radiusTopRight = 20f, radiusBottomRight = 20f, radiusBottomLeft = 20f, dashed = false)),
  Rule("avatar-drawn", "", Style(row = false, paddingTop = 6.75f, paddingRight = 6.75f, paddingBottom = 6.75f, paddingLeft = 6.75f)),
  Rule("avatar-row", "", Style(row = true)),
  Rule("avatar-square", "", Style(width = 4.5f, height = 4.5f)),
  Rule("avatar-small", "", Style(width = 24f, height = 24f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 12f, radiusTopRight = 12f, radiusBottomRight = 12f, radiusBottomLeft = 12f, dashed = false)),
  Rule("crown", "", Style(width = 23.4f, height = 20.9f, floats = true, top = -12f, left = 8.32f)),
  Rule("name", "", Style(weight = 700f)),
  Rule("name-link", "", Style(lineHeight = 1.3f, edge = "bottom", edgeWidth = 2f, edgeColor = 0x397357ffL to 0x378255ffL, edgeDashed = false)),
  Rule("chip", "", Style(paddingTop = 0.8f, paddingRight = 7.2f, paddingBottom = 0.8f, paddingLeft = 7.2f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 11.52f, weight = 700f, letterSpacing = 0.04f, dashed = false)),
  Rule("chip-owner", "", Style(color = 0x8d690fffL to 0x8d690fffL, borderColor = 0x8d690fffL to 0x8d690fffL, borderWidth = 1f, dashed = false)),
  Rule("chip-admin", "", Style(color = 0x334a3affL to 0xc9e4cdffL)),
  Rule("chip-flair", "", Style(borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 1f, letterSpacing = 0f, dashed = false)),
  Rule("featured", "", Style(maxWidth = 256f, color = 0x52606fffL to 0xa4aebaffL, weight = 400f, clamp = 1f)),
  Rule("decided-resolved", "", Style(color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x334a3affL to 0xc9e4cdffL, borderWidth = 1f, dashed = false)),
  Rule("decided-declined", "", Style(color = 0xb3261effL to 0xb3261effL, borderColor = 0xb3261effL to 0xb3261effL, borderWidth = 1f, dashed = false)),
  Rule("time", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.12f)),
  Rule("time-link", "", Style(decoration = "underline")),
  Rule("in-button", "", Style(fontSize = 16f)),
  Rule("pinned", "", Style(color = 0x8d690fffL to 0xd8b74affL)),
  Rule("written", "", Style(row = false, gap = 11.2f)),
  Rule("folded", "", Style(clip = true, maxHeight = 288f)),
  Rule("words", "", Style(flow = true)),
  Rule("body", "", Style(lineHeight = 1.75f)),
  Rule("heading-1", "", Style(fontSize = 21.6f, weight = 700f)),
  Rule("heading-2", "", Style(fontSize = 18.4f, weight = 700f)),
  Rule("heading-3", "", Style(weight = 700f)),
  Rule("text-strong", "", Style(weight = 700f)),
  Rule("text-em", "", Style(italic = true)),
  Rule("text-del", "", Style(decoration = "through")),
  Rule("text-code", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, font = "monospace")),
  Rule("text-link", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, decoration = "underline")),
  Rule("text-mention", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f)),
  Rule("spoiler", "", Style(background = 0x24364affL to 0xe8e4d8ffL, color = 0x24364affL to 0xe8e4d8ffL)),
  Rule("text-spoiler", "", Style(background = 0xe7efd9ffL to 0x253c30ffL)),
  Rule("code-block", "", Style(paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("code", "", Style(fontSize = 14.4f, font = "monospace")),
  Rule("list", "", Style(row = false, gap = 3.2f, paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 12.8f)),
  Rule("list-item", "", Style(row = true, gap = 9.6f)),
  Rule("quote", "", Style(row = true, background = 0xe7efd9ffL to 0x253c30ffL, radiusTopLeft = 0f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 0f)),
  Rule("quote-strip", "", Style(width = 4f, background = 0xcbbd9fffL to 0x3d4d61ffL)),
  Rule("quote-text", "", Style(row = false, paddingTop = 5.6f, paddingRight = 14.4f, paddingBottom = 5.6f, paddingLeft = 14.4f, grow = 1f)),
  Rule("pictures", "", Style(row = true, wrap = true, gap = 8f, align = "start")),
  Rule("picture-button", "", Style(minHeight = 48f, maxHeight = 352f)),
  Rule("picture", "", Style(maxHeight = 352f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, dashed = false)),
  Rule("replies", "", Style(row = false, gap = 5.6f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("reply", "", Style(row = true, gap = 8f, align = "center", fontSize = 14.4f)),
  Rule("reply-name", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, weight = 700f)),
  Rule("reply-text", "", Style(grow = 1f, clamp = 1f)),
  Rule("reply-time", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12.48f)),
  Rule("poll", "", Style(row = false, gap = 4.8f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("poll-question", "", Style(row = true, gap = 8f, align = "center", color = 0x2d573fffL to 0xd7ecd9ffL, weight = 700f)),
  Rule("poll-foot", "", Style(row = true, wrap = true, gap = 14.4f)),
  Rule("poll-row", "", Style(row = true, gap = 8f, align = "center")),
  Rule("poll-label", "", Style(maxWidth = 224f)),
  Rule("poll-bar", "", Style(clip = true, height = 10.4f, grow = 1f, background = 0xc8e2e9ffL to 0x2a3d52ffL, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("poll-fill", "", Style(height = 10.4f, background = 0x397357ffL to 0x378255ffL, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("poll-share", "", Style(width = 51.2f, color = 0x52606fffL to 0xa4aebaffL, textAlign = "end")),
  Rule("history", "", Style(row = false, gap = 8f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("history-version", "", Style(row = false)),
  Rule("new-chip", "", Style(paddingTop = 1f, paddingRight = 8f, paddingBottom = 1f, paddingLeft = 8f, background = 0xc65343ffL to 0xc45744ffL, color = 0xffffffffL to 0xffffffffL, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 12f, weight = 700f)),
  Rule("in-reply-to", "", Style(row = true, gap = 9.6f, paddingTop = 8f, paddingRight = 12.8f, paddingBottom = 8f, paddingLeft = 12.8f, align = "start", background = 0xfffdf8ffL to 0x232f40ffL, color = 0x245f49ffL to 0x7fd0a2ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, fontSize = 14.4f, lineHeight = 1.45f, dashed = false)),
  Rule("in-reply-to", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("two-lines", "", Style(clamp = 2f)),
  Rule("glance", "", Style(row = true, wrap = true, gap = 9.6f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 14.4f)),
  Rule("jumps", "", Style(row = false, gap = 8f, align = "start")),
  Rule("entries", "", Style(row = false, scroll = true, paddingTop = 8f, paddingRight = 8f, paddingBottom = 8f, paddingLeft = 8f, maxHeight = 288f, align = "start", background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("entry", "", Style(row = true, wrap = true, gap = 6.4f, paddingTop = 0f, paddingRight = 9.6f, paddingBottom = 0f, paddingLeft = 9.6f, minHeight = 32f, align = "center", radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("entry-here", "", Style(background = 0xe7efd9ffL to 0x253c30ffL)),
  Rule("news", "", Style(row = true, gap = 9.6f, align = "center", color = 0xc65343ffL to 0xc45744ffL, fontSize = 13.6f, weight = 700f)),
  Rule("news-line", "", Style(height = 2f, grow = 1f, background = 0xc65343ffL to 0xc45744ffL)),
  Rule("under", "", Style(row = true, gap = 9.6f, paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 22.4f)),
  Rule("under-line", "", Style(width = 3f, background = 0xcbbd9fffL to 0x3d4d61ffL)),
  Rule("under-replies", "", Style(row = false, gap = 11.2f, grow = 1f)),
  Rule("post-tag", "", Style(row = true, gap = 5.6f, paddingTop = 2.4f, paddingRight = 11.2f, paddingBottom = 2.4f, paddingLeft = 11.2f, align = "center", background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 13.6f, dashed = false)),
  Rule("buttons", "", Style(row = true, wrap = true, gap = 8.8f, align = "center")),
  Rule("heat-low", "", Style(color = 0x7a5200ffL to 0xf0c674ffL)),
  Rule("heat-medium", "", Style(color = 0x9a4313ffL to 0xf6a26bffL, weight = 700f)),
  Rule("heat-high", "", Style(color = 0xa11d1dffL to 0xff8f86ffL, weight = 800f)),
  Rule("online", "", Style(row = false, gap = 3.2f, paddingTop = 12f, paddingRight = 13.6f, paddingBottom = 12f, paddingLeft = 13.6f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 12.8f, radiusBottomRight = 8f, radiusBottomLeft = 11.2f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, fontSize = 13.6f, shadowBlur = 0f, dashed = false)),
  Rule("online-title", "", Style(row = true, gap = 8f, align = "center", fontSize = 15.2f)),
  Rule("online-count", "", Style(paddingTop = 0f, paddingRight = 8.8f, paddingBottom = 0f, paddingLeft = 8.8f, background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 1.5f, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 13.6f, weight = 700f, dashed = false)),
  Rule("online-note", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12f)),
  Rule("online-group", "", Style(row = false)),
  Rule("online-names", "", Style(row = true, wrap = true, gap = 6.4f)),
  Rule("online-name", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f)),
  Rule("online-name", "hover", Style(decoration = "underline")),
  Rule("footer", "", Style(row = false, gap = 6.4f, paddingTop = 24f, paddingRight = 0f, paddingBottom = 24f, paddingLeft = 0f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f)),
  Rule("footer-links", "", Style(row = true, wrap = true, gap = 14.4f, justify = "center")),
  Rule("footer-link", "", Style(row = true, gap = 5.6f, align = "center", color = 0x245f49ffL to 0x7fd0a2ffL)),
  Rule("footer-word", "", Style(decoration = "underline")),
  Rule("cover", "", Style(row = false, gap = 16f, paddingTop = 24f, paddingRight = 24f, paddingBottom = 24f, paddingLeft = 24f, align = "center", justify = "center", background = 0x0c1219e6L to 0x0c1219e6L, floats = true, top = 0f, right = 0f, bottom = 0f, left = 0f)),
  Rule("warning", "", Style(scroll = true, maxWidth = 544f)),
  Rule("cover-picture", "", Style(grow = 1f)),
  Rule("desk", "", Style(row = true, minHeight = 0f, grow = 1f)),
  Rule("side", "", Style(row = false, width = 256f, background = 0xfffaf0ffL to 0x1d2836ffL, edge = "right", edgeWidth = 3f, edgeColor = 0xa79a7affL to 0xa79a7affL, edgeDashed = true)),
  Rule("side-top", "", Style(row = false, gap = 14.4f, paddingTop = 16f, paddingRight = 16f, paddingBottom = 12.8f, paddingLeft = 14.4f)),
  Rule("side-list", "", Style(row = false, scroll = true, gap = 2.4f, paddingTop = 3.2f, paddingRight = 14.4f, paddingBottom = 16f, paddingLeft = 12.8f, grow = 1f)),
  Rule("side-title", "", Style(paddingTop = 14.4f, paddingRight = 9.6f, paddingBottom = 3.2f, paddingLeft = 9.6f, color = 0x52606fffL to 0xa4aebaffL, fontSize = 12.8f, weight = 700f)),
  Rule("side-item", "", Style(row = true, gap = 9.6f, paddingTop = 1.6f, paddingRight = 9.6f, paddingBottom = 1.6f, paddingLeft = 9.6f, minHeight = 36f, align = "center", borderColor = 0x00000000L to 0x00000000L, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, lineHeight = 1.3f, weight = 700f, dashed = false)),
  Rule("side-item", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("side-item", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("side-picked", "", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, shadowX = 2f, shadowY = 3f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, tilt = -0.6f, shadowBlur = 0f, dashed = false)),
  Rule("side-picked", "hover", Style(background = 0xe9d9a7ffL to 0xd8b74affL)),
  Rule("side-icon", "", Style(width = 25.6f, fontSize = 19.2f, textAlign = "center")),
  Rule("scrap", "", Style(row = true, width = 25.6f, height = 25.6f, align = "center", justify = "center", color = 0x24190affL to 0x24190affL, borderColor = 0x24364affL to 0x33240dffL, borderWidth = 1.5f, radiusTopLeft = 4.8f, radiusTopRight = 8f, radiusBottomRight = 5.6f, radiusBottomLeft = 8.8f, tilt = -4f, dashed = false)),
  Rule("scrap-icon", "", Style(fontSize = 16f)),
  Rule("scrap-green", "", Style(background = 0x7d9b66ffL to 0x7d9b66ffL)),
  Rule("scrap-orange", "", Style(background = 0xd48764ffL to 0xd48764ffL, tilt = 5f)),
  Rule("scrap-blue", "", Style(background = 0x6d9ba4ffL to 0x6d9ba4ffL)),
  Rule("scrap-yellow", "", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, tilt = 3f)),
  Rule("scrap-red", "", Style(background = 0xe08a7bffL to 0xe08a7bffL, tilt = -6f)),
  Rule("side-online", "", Style(row = false, paddingTop = 17.6f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 0f)),
  Rule("side-foot", "", Style(row = true, gap = 8f, paddingTop = 11.2f, paddingRight = 16f, paddingBottom = 14.4f, paddingLeft = 12.8f, align = "center", edge = "top", edgeWidth = 2f, edgeColor = 0xcbbd9fffL to 0x3d4d61ffL, edgeDashed = false)),
  Rule("pile", "", Style(row = false, width = 408f, edge = "right", edgeWidth = 2f, edgeColor = 0xcbbd9fffL to 0x3d4d61ffL, edgeDashed = false)),
  Rule("pile-top", "", Style(row = false, gap = 4.8f, paddingTop = 16f, paddingRight = 16f, paddingBottom = 9.6f, paddingLeft = 16f)),
  Rule("pile-title", "", Style(fontSize = 20.8f, weight = 700f, letterSpacing = -0.02f)),
  Rule("pile-list", "", Style(row = false, scroll = true, gap = 11.2f, paddingTop = 8f, paddingRight = 16f, paddingBottom = 32f, paddingLeft = 16f, grow = 1f)),
  Rule("slip", "", Style(row = false, gap = 3.2f, paddingTop = 9.6f, paddingRight = 12f, paddingBottom = 9.6f, paddingLeft = 12f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 12.8f, radiusBottomRight = 8f, radiusBottomLeft = 11.2f, shadowX = 2f, shadowY = 3f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f, dashed = false)),
  Rule("slip", "hover", Style(tilt = -0.3f, lift = -1f)),
  Rule("slip", "active", Style(shadowX = 1f, shadowY = 1f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f)),
  Rule("slip", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("slip-open", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, dashed = false, edge = "left", edgeWidth = 6f, edgeColor = 0xc65343ffL to 0xc45744ffL, edgeDashed = false)),
  Rule("slip-top", "", Style(row = true, gap = 8f, align = "center")),
  Rule("avatar-slip", "", Style(width = 30.4f, height = 30.4f, radiusTopLeft = 15.2f, radiusTopRight = 15.2f, radiusBottomRight = 15.2f, radiusBottomLeft = 15.2f)),
  Rule("crown-slip", "", Style(width = 18.7f, height = 16.7f, top = -9.6f, left = 5.6f)),
  Rule("slip-name", "", Style(grow = 1f, weight = 700f, clamp = 1f)),
  Rule("slip-time", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12.48f)),
  Rule("slip-text", "", Style(lineHeight = 1.45f, clamp = 2f)),
  Rule("slip-marks", "", Style(row = true, wrap = true, gap = 11.2f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.12f)),
  Rule("slip-icon", "", Style(fontSize = 15.2f)),
  Rule("slip-count", "", Style(row = true, gap = 4f, align = "center")),
  Rule("page-top", "", Style(row = true, gap = 12.8f, align = "center")),
  Rule("phone-top", "", Style(row = true, gap = 4.8f, paddingTop = 5.6f, paddingRight = 8f, paddingBottom = 5.6f, paddingLeft = 8f, minHeight = 56f, align = "center", background = 0xfffaf0ffL to 0x1d2836ffL, edge = "bottom", edgeWidth = 3f, edgeColor = 0xa79a7affL to 0xa79a7affL, edgeDashed = true)),
  Rule("phone-title", "", Style(fontSize = 20f, weight = 700f, letterSpacing = -0.02f)),
  Rule("top-button", "", Style(row = true, width = 46.4f, height = 46.4f, align = "center", justify = "center", color = 0x24364affL to 0xe8e4d8ffL, radiusTopLeft = 23.2f, radiusTopRight = 23.2f, radiusBottomRight = 23.2f, radiusBottomLeft = 23.2f)),
  Rule("top-button", "active", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("top-icon", "", Style(fontSize = 24f)),
  Rule("strip", "", Style(row = true, gap = 7.2f, paddingTop = 9.6f, paddingRight = 10f, paddingBottom = 8f, paddingLeft = 10f, swipe = true)),
  Rule("dim", "", Style(background = 0x0c1219a6L to 0x0c1219a6L, floats = true, top = 0f, right = 0f, bottom = 0f, left = 0f)),
  Rule("sheet", "", Style(row = false, paddingTop = 24f, paddingRight = 12.8f, paddingBottom = 19.2f, paddingLeft = 12.8f, maxHeight = 544f, background = 0xfffaf0ffL to 0x1d2836ffL, radiusTopLeft = 25.6f, radiusTopRight = 19.2f, radiusBottomRight = 0f, radiusBottomLeft = 0f, floats = true, right = 0f, bottom = 0f, left = 0f, edge = "top", edgeWidth = 2f, edgeColor = 0x24364affL to 0xe8e4d8ffL, edgeDashed = false)),
  Rule("sheet-title", "", Style(paddingTop = 0f, paddingRight = 12f, paddingBottom = 8f, paddingLeft = 12f, fontSize = 19.2f, weight = 700f)),
  Rule("sheet-list", "", Style(row = false, scroll = true)),
)
