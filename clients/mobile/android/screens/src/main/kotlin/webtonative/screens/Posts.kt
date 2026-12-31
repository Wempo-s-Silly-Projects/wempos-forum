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
@file:Suppress("ALL")

package webtonative.screens.posts

import webtonative.Js
import webtonative.Rule
import webtonative.Style
import webtonative.Value

private fun ICONS(): Value {
  return Js.obj("home" to Js.text(""), "list" to Js.text(""), "bell" to Js.text(""), "logout" to Js.text(""), "dots" to Js.text(""), "sun" to Js.text(""), "moon" to Js.text(""), "lightbulb" to Js.text(""), "trophy" to Js.text(""), "scroll" to Js.text(""), "tag" to Js.text(""), "thumbUp" to Js.text(""), "thumbDown" to Js.text(""), "eye" to Js.text(""), "chat" to Js.text(""), "open" to Js.text(""), "link" to Js.text(""), "pin" to Js.text(""), "image" to Js.text(""), "lock" to Js.text(""), "languages" to Js.text(""), "crown" to Js.text(""))
}

private fun TAG_LOOKS(): Value {
  return Js.list(Js.text(""), Js.text("tag-red"), Js.text("tag-yellow"))
}

private fun STRIPS(): Value {
  return Js.list(Js.text("strip-green"), Js.text("strip-orange"), Js.text("strip-blue"))
}

private fun HOME(): Value {
  return Js.text("/")
}

private fun SIGN_IN(): Value {
  return Js.text("/signin")
}

private fun PLACES(): Value {
  return Js.list(Js.obj("icon" to Js.get(ICONS(), Js.text("lightbulb")), "word" to Js.text("nav.suggestions"), "href" to Js.text("/suggestions")), Js.obj("icon" to Js.get(ICONS(), Js.text("trophy")), "word" to Js.text("nav.leaderboard"), "href" to Js.text("/leaderboard")), Js.obj("icon" to Js.get(ICONS(), Js.text("scroll")), "word" to Js.text("nav.rules"), "href" to Js.text("/rules")), Js.obj("icon" to Js.get(ICONS(), Js.text("tag")), "word" to Js.text("nav.tags"), "href" to Js.text("/tags")))
}

private fun FOOTER(): Value {
  return Js.list(Js.obj("word" to Js.text("shell.sourceCode"), "href" to Js.text("https://github.com/Wempo-s-Silly-Projects/wempos-forum")), Js.obj("word" to Js.text("shell.terms"), "href" to Js.text("/terms")), Js.obj("word" to Js.text("shell.privacy"), "href" to Js.text("/privacy")), Js.obj("word" to Js.text("shell.copyright"), "href" to Js.text("/copyright")), Js.obj("word" to Js.text("shell.takeItDown"), "href" to Js.text("/take-it-down")))
}

private fun icon(letter: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to Js.text("icon"), "text" to letter), Js.list())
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

private fun block(post: Value, given1_: Value): Value {
  val from2_ = given1_
  val kind = Js.get(from2_, Js.text("kind"))
  val level = Js.get(from2_, Js.text("level"))
  val text = Js.get(from2_, Js.text("text"))
  val lines = Js.get(from2_, Js.text("lines"))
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
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("written")), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (Js.get(post, Js.text("unfolded")).truthy()) Js.text("written") else Js.text("written folded"))), Js.list(blocks)), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(words, (if (Js.get(post, Js.text("unfolded")).truthy()) Js.text("longPost.showLess") else Js.text("longPost.showMore"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleFold"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list())))
}

private fun avatar(given3_: Value, look: Value): Value {
  val from4_ = given3_
  val picture = Js.get(from4_, Js.text("picture"))
  val drawing = Js.get(from4_, Js.text("drawing"))
  val about = Js.get(from4_, Js.text("about"))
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
  val from5_ = post
  val author = Js.get(from5_, Js.text("author"))
  val rank = Js.get(from5_, Js.text("rank"))
  val place = Js.both(rank, { Js.el(Js.text("span"), Js.obj("class" to Js.text("rank"), "text" to Js.glue(Js.list(Js.text("#"), rank))), Js.list()) })
  if (Js.not(author).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("author")), Js.list(place, Js.el(Js.text("span"), Js.obj("class" to Js.text("name"), "text" to Js.get(words, Js.text("render.removedAccount"))), Js.list())))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("author")), Js.list(place, Js.el(Js.text("div"), Js.obj(), Js.list(avatar(author, Js.text("")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon crown"), "text" to Js.get(ICONS(), Js.text("crown"))), Js.list()) }))), Js.el(Js.text("button"), Js.obj("class" to Js.text("name name-link"), "text" to Js.get(author, Js.text("name")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(author, Js.text("href"))))))), Js.list()), Js.map(Js.get(author, Js.text("chips")), fun(given6_: Value, unused1_: Value): Value {
    val from7_ = given6_
    val kind = Js.get(from7_, Js.text("kind"))
    val text = Js.get(from7_, Js.text("text"))
    val title = Js.get(from7_, Js.text("title"))
    return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("chip chip-"), kind)), "title" to title, "text" to (if (Js.same(kind, Js.text("flair")).truthy()) text else Js.upper(text))), Js.list())
  })))
}

private fun marks(post: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("marks")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "title" to Js.get(post, Js.text("full")), "text" to Js.get(post, Js.text("ago"))), Js.list()), Js.both(Js.get(post, Js.text("edited")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("time time-link"), "text" to Js.glue(Js.list(Js.get(words, Js.text("render.edited")), Js.text(" "), Js.get(words, Js.text("render.history")))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleHistory"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list()) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon pinned"), "text" to Js.get(ICONS(), Js.text("pin")), "aria-label" to Js.get(words, Js.text("render.pinned")), "title" to Js.get(words, Js.text("render.pinned"))), Js.list()) }), Js.both(Js.get(post, Js.text("featured")), { (if (Js.get(Js.get(post, Js.text("featured")), Js.text("href")).truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("chip featured"), "text" to Js.get(Js.get(post, Js.text("featured")), Js.text("host")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(Js.get(post, Js.text("featured")), Js.text("href"))))))), Js.list()) else Js.el(Js.text("span"), Js.obj("class" to Js.text("chip featured"), "title" to Js.get(words, Js.text("render.newMemberTitle")), "text" to Js.get(Js.get(post, Js.text("featured")), Js.text("host"))), Js.list())) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon muted"), "text" to Js.get(ICONS(), Js.text("lock")), "aria-label" to Js.get(words, Js.text("threadLock.note")), "title" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("chip decided-"), Js.get(post, Js.text("decided")))), "text" to Js.get(words, (if (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy()) Js.text("render.resolved") else Js.text("render.declined")))), Js.list()) })))
}

private fun pictures(post: Value, words: Value): Value {
  val all = Js.get(post, Js.text("pictures"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("pictures")), Js.list(Js.map(all, fun(given8_: Value, index: Value): Value {
    val from9_ = given8_
    val src = Js.get(from9_, Js.text("src"))
    val awaiting = Js.get(from9_, Js.text("awaiting"))
    return Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("picture-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openPicture"), "with" to Js.list(src)))), "aria-label" to (if (Js.more(Js.get(all, Js.text("length")), Js.number(1.0)).truthy()) Js.join(Js.split(Js.join(Js.split(Js.get(words, Js.text("render.viewFullImageOf")), Js.text("{index}")), Js.add(index, Js.number(1.0))), Js.text("{total}")), Js.get(all, Js.text("length"))) else Js.get(words, Js.text("render.viewFullImage")))), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("picture"), "src" to src, "alt" to Js.text("")), Js.list()))), Js.both(awaiting, { Js.el(Js.text("p"), Js.obj("class" to Js.text("waiting")), Js.list(icon(Js.get(ICONS(), Js.text("image"))), Js.get(words, Js.text("render.imageAwaitingReview")))) }))
  })))
}

private fun reply(post: Value, given10_: Value): Value {
  val from11_ = given10_
  val name = Js.get(from11_, Js.text("name"))
  val picture = Js.get(from11_, Js.text("picture"))
  val text = Js.get(from11_, Js.text("text"))
  val ago = Js.get(from11_, Js.text("ago"))
  val full = Js.get(from11_, Js.text("full"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("reply"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(Js.both(picture, { Js.el(Js.text("img"), Js.obj("class" to Js.text("avatar avatar-small"), "src" to picture, "alt" to Js.text("")), Js.list()) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-name"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-text"), "text" to text), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-time"), "title" to full, "text" to ago), Js.list())))
}

private fun replies(post: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("replies")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("replies-title"), "text" to Js.upper(Js.get(words, Js.text("render.repliesCaption")))), Js.list()), Js.map(Js.get(post, Js.text("latestReplies")), fun(one: Value, unused1_: Value): Value {
    return reply(post, one)
  })))
}

private fun poll(given12_: Value): Value {
  val from13_ = given12_
  val question = Js.get(from13_, Js.text("question"))
  val options = Js.get(from13_, Js.text("options"))
  val total = Js.get(from13_, Js.text("total"))
  val note = Js.get(from13_, Js.text("note"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("poll-question"), "text" to question), Js.list()), Js.map(options, fun(given14_: Value, unused1_: Value): Value {
    val from15_ = given14_
    val label = Js.get(from15_, Js.text("label"))
    val count = Js.get(from15_, Js.text("count"))
    val share = Js.get(from15_, Js.text("share"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-row")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("poll-label"), "text" to label), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-bar")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-fill"), "style" to Js.obj("width" to share)), Js.list()))), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted"), "text" to count), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("poll-share"), "text" to share), Js.list())))
  }), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to total), Js.list()), Js.both(note, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to note), Js.list()) })))
}

private fun history(post: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("history")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("render.earlierVersions"))), Js.list()), Js.both(Js.same(Js.get(Js.get(post, Js.text("history")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("render.noEarlierVersions"))), Js.list()) }), Js.map(Js.get(post, Js.text("history")), fun(given16_: Value, unused1_: Value): Value {
    val from17_ = given16_
    val ago = Js.get(from17_, Js.text("ago"))
    val full = Js.get(from17_, Js.text("full"))
    val text = Js.get(from17_, Js.text("text"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("history-version")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "title" to full, "text" to ago), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(text))))
  })))
}

private fun openButton(post: Value, words: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "aria-label" to Js.get(words, Js.text("render.openPost")), "title" to Js.get(words, Js.text("render.openPost")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(icon(Js.get(ICONS(), Js.text("open")))))
}

private fun reaction(letter: Value, label: Value, count: Value, heat: Value): Value {
  val name = (if (Js.same(count, Js.nothing()).truthy()) label else Js.glue(Js.list(label, Js.text(" ("), count, Js.text(")"))))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "disabled" to Js.yes(), "aria-label" to name, "title" to name), Js.list(icon(letter), Js.both(Js.different(count, Js.nothing()), { Js.el(Js.text("span"), Js.obj("class" to (if (heat.truthy()) Js.glue(Js.list(Js.text("heat-"), heat)) else Js.text("")), "text" to count), Js.list()) })))
}

private fun buttons(post: Value, toggle: Value, given18_: Value): Value {
  val from19_ = given18_
  val words = Js.get(from19_, Js.text("words"))
  val menu = Js.get(from19_, Js.text("menu"))
  val copied = Js.get(from19_, Js.text("copied"))
  val thread = Js.get(from19_, Js.text("thread"))
  val more = Js.glue(Js.list(Js.text("post-"), Js.get(post, Js.text("id"))))
  val open = Js.same(menu, more)
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(reaction(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes")), Js.get(post, Js.text("likeHeat"))), reaction(Js.get(ICONS(), Js.text("thumbDown")), Js.get(words, Js.text("render.dislike")), Js.get(post, Js.text("dislikes")), Js.nothing()), Js.both(Js.different(Js.get(post, Js.text("views")), Js.nothing()), { Js.el(Js.text("div"), Js.obj("class" to Js.text("button quiet"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("render.views")), Js.text(" ("), Js.get(post, Js.text("views")), Js.text(")"))), "title" to Js.get(words, Js.text("render.views"))), Js.list(icon(Js.get(ICONS(), Js.text("eye"))), Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(post, Js.text("viewHeat")).truthy()) Js.glue(Js.list(Js.text("heat-"), Js.get(post, Js.text("viewHeat")))) else Js.text("")), "text" to Js.get(post, Js.text("views"))), Js.list()))) }), Js.both(Js.more(Js.get(post, Js.text("replies")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("reply-count"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("render.replies")), Js.text(" ("), Js.get(post, Js.text("replies")), Js.text(")"))), "title" to Js.get(words, Js.text("render.replies"))), Js.list(icon(Js.get(ICONS(), Js.text("chat"))), Js.get(post, Js.text("replies")))) }), Js.both(Js.not(Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.same(Js.get(Js.get(thread, Js.text("post")), Js.text("id")), Js.get(post, Js.text("id"))) })), { openButton(post, words) }), Js.both(toggle, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "text" to toggle, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleReplies"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list()) }), Js.el(Js.text("button"), Js.obj("class" to (if (open.truthy()) Js.text("button quiet button-open") else Js.text("button quiet")), "aria-label" to Js.get(words, Js.text("threadActions.more")), "title" to Js.get(words, Js.text("threadActions.more")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(more))))), Js.list(icon(Js.get(ICONS(), Js.text("dots"))))), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("render.linkCopied"))), Js.list()) }))), Js.both(open, { Js.el(Js.text("div"), Js.obj("class" to Js.text("menu")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyLink"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("link"))), Js.get(words, (if (Js.both(thread, { Js.get(post, Js.text("inReplyTo")) }).truthy()) Js.text("render.copyReplyLink") else Js.text("render.copyLink"))))))) }))
}

private fun card(post: Value, given20_: Value, state: Value): Value {
  val from21_ = given20_
  val index = Js.get(from21_, Js.text("index"))
  val toggle = Js.get(from21_, Js.text("toggle"))
  val fresh = Js.get(from21_, Js.text("fresh"))
  val from22_ = state
  val words = Js.get(from22_, Js.text("words"))
  val wide = Js.get(from22_, Js.text("wide"))
  val thread = Js.get(from22_, Js.text("thread"))
  val here = Js.both(thread, { Js.same(Js.get(thread, Js.text("at")), Js.get(post, Js.text("id"))) })
  return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("post-"), Js.get(post, Js.text("id")))), "class" to Js.glue(Js.list(Js.text("card "), (if (Js.get(post, Js.text("hidden")).truthy()) Js.text("card-hidden") else Js.text("")), Js.text(" "), (if (here.truthy()) Js.text("card-here") else Js.text(""))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.glue(Js.list(Js.text("strip "), (if (fresh.truthy()) Js.text("strip-new") else Js.get(STRIPS(), Js.remainder(index, Js.number(3.0))))))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("card-inside") else Js.text("card-inside card-narrow"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("top-line") else Js.text("top-line top-line-narrow"))), Js.list(byline(post, words), marks(post, words), Js.both(fresh, { Js.el(Js.text("span"), Js.obj("class" to Js.text("new-chip"), "text" to Js.get(words, Js.text("catchUp.newChip"))), Js.list()) }))), Js.both(Js.get(post, Js.text("notice")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("notice"), "text" to Js.get(post, Js.text("notice"))), Js.list()) }), written(post, words), Js.both(Js.get(post, Js.text("inReplyTo")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("in-reply-to"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("href"))))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("one-line"), "text" to Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("text"))), Js.list()))) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { pictures(post, words) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("latestReplies")), Js.text("length")), Js.number(0.0)), { replies(post, words) }), Js.both(Js.get(post, Js.text("poll")), { poll(Js.get(post, Js.text("poll"))) }), buttons(post, toggle, state), Js.both(Js.get(post, Js.text("history")), { history(post, words) })))))
}

private fun introduction(given23_: Value): Value {
  val from24_ = given23_
  val words = Js.get(from24_, Js.text("words"))
  val wide = Js.get(from24_, Js.text("wide"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (wide.truthy()) Js.text("intro") else Js.text("intro intro-narrow"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("tape")), Js.list()), Js.el(Js.text("h1"), Js.obj("class" to (if (wide.truthy()) Js.text("intro-title") else Js.text("intro-title intro-title-narrow")), "text" to Js.get(words, Js.text("feed.introTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("intro-text"), "text" to Js.get(words, Js.text("intro.welcome"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("tags")), Js.list(Js.map(Js.list(Js.text("intro.interestOnline"), Js.text("intro.interestThemes"), Js.text("intro.interestFlairs"), Js.text("intro.interestBanners"), Js.text("intro.interestMore")), fun(word: Value, index: Value): Value {
    return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("tag "), Js.fallback(Js.get(TAG_LOOKS(), index), { Js.text("") }))), "text" to Js.get(words, word)), Js.list())
  }))), Js.el(Js.text("span"), Js.obj("class" to Js.text("doodle"), "text" to Js.text(":3")), Js.list())))
}

private fun door(given25_: Value): Value {
  val from26_ = given25_
  val words = Js.get(from26_, Js.text("words"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("panel-title"), "text" to Js.get(words, Js.text("auth.doorTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("auth.signInBody"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary panel-button"), "text" to Js.get(words, Js.text("common.signIn")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list())))
}

private fun tab(label: Value, title: Value, picked: Value, id: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("tab picked") else Js.text("tab")), "title" to title, "text" to label, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openBoard"), "with" to Js.list(id))))), Js.list())
}

private fun tabs(given27_: Value): Value {
  val from28_ = given27_
  val words = Js.get(from28_, Js.text("words"))
  val boards = Js.get(from28_, Js.text("boards"))
  val board = Js.get(from28_, Js.text("board"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("tabs")), Js.list(tab(Js.get(words, Js.text("feed.recentActivity")), Js.nothing(), Js.no(), Js.nothing()), Js.map(boards, fun(given29_: Value, unused1_: Value): Value {
    val from30_ = given29_
    val id = Js.get(from30_, Js.text("id"))
    val label = Js.get(from30_, Js.text("label"))
    val blurb = Js.get(from30_, Js.text("blurb"))
    return tab(label, blurb, Js.same(id, board), id)
  })))
}

private fun view(label: Value, picked: Value, id: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("view picked") else Js.text("view")), "text" to label, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openView"), "with" to Js.list(id))))), Js.list())
}

private fun views(given31_: Value): Value {
  val from32_ = given31_
  val words = Js.get(from32_, Js.text("words"))
  val newest = Js.get(from32_, Js.text("newest"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("feed.viewLabel"))), Js.list(view(Js.get(words, Js.text("feed.viewActive")), Js.not(newest), Js.text("latest")), view(Js.get(words, Js.text("feed.viewNewest")), newest, Js.text("new"))))
}

private fun posts_(state: Value): Value {
  val from33_ = state
  val words = Js.get(from33_, Js.text("words"))
  val status = Js.get(from33_, Js.text("status"))
  val message = Js.get(from33_, Js.text("message"))
  val posts = Js.get(from33_, Js.text("posts"))
  val board = Js.get(from33_, Js.text("board"))
  val hasMore = Js.get(from33_, Js.text("hasMore"))
  val loadingMore = Js.get(from33_, Js.text("loadingMore"))
  val ended = Js.get(from33_, Js.text("ended"))
  if (Js.same(status, Js.text("loading")).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.text("empty"), "text" to Js.get(words, Js.text("common.loading"))), Js.list())
  }
  if (Js.same(status, Js.text("failed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to message), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.retry")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list())))), Js.list())))
  }
  if (Js.not(Js.get(posts, Js.text("length"))).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.text("empty"), "text" to Js.get(state, Js.text("empty"))), Js.list())
  }
  val older = Js.get(words, (if (Js.same(board, Js.text("suggestions")).truthy()) Js.text("feed.loadOlderSuggestions") else Js.text("feed.loadOlderPosts")))
  return Js.list(Js.map(posts, fun(post: Value, index: Value): Value {
    return card(post, Js.obj("index" to index, "toggle" to Js.nothing(), "fresh" to Js.no()), state)
  }), Js.both(hasMore, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "text" to (if (loadingMore.truthy()) Js.get(words, Js.text("common.loading")) else older), "disabled" to loadingMore, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadMore"), "with" to Js.list())))), Js.list()) }), Js.both(ended, { Js.el(Js.text("div"), Js.obj("class" to Js.text("end")), Js.list(Js.el(Js.text("p"), Js.obj("text" to Js.get(words, Js.text("feed.endOfFeed"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "text" to Js.get(words, Js.text("feed.backToTop")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toTop"), "with" to Js.list())))), Js.list()))) }))
}

private fun ways(given34_: Value): Value {
  val from35_ = given34_
  val words = Js.get(from35_, Js.text("words"))
  val thread = Js.get(from35_, Js.text("thread"))
  val from36_ = thread
  val people = Js.get(from36_, Js.text("people"))
  val top = Js.get(from36_, Js.text("top"))
  val enough = Js.get(from36_, Js.text("enough"))
  val byAuthor = Js.get(from36_, Js.text("byAuthor"))
  val listed = Js.get(from36_, Js.text("listed"))
  val jumping = Js.get(from36_, Js.text("jumping"))
  val entries = Js.get(from36_, Js.text("entries"))
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("glance"), "aria-label" to Js.get(words, Js.text("glance.label"))), Js.list(Js.el(Js.text("span"), Js.obj("text" to people), Js.list()), Js.both(top, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(top, Js.text("label")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(top, Js.text("id"))))))), Js.list()) }))), Js.both(Js.either(Js.either(enough, { byAuthor }), { listed }), { Js.el(Js.text("nav"), Js.obj("class" to Js.text("jumps"), "aria-label" to Js.get(words, Js.text("outline.label"))), Js.list(Js.el(Js.text("button"), Js.obj("class" to (if (jumping.truthy()) Js.text("button quiet small-button button-open") else Js.text("button quiet small-button")), "text" to Js.get(words, Js.text("outline.toggle")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleJumps"), "with" to Js.list())))), Js.list()), Js.both(jumping, { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.both(enough, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(words, Js.text("post.latestReply")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToLatest"), "with" to Js.list())))), Js.list()) }), Js.both(byAuthor, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(words, Js.text("post.nextAuthorReply")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToAuthor"), "with" to Js.list())))), Js.list()) }), Js.both(enough, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(words, Js.text("post.firstPost")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(Js.get(thread, Js.text("post")), Js.text("id"))))))), Js.list()) }))) }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("entries")), Js.list(Js.map(entries, fun(given37_: Value, unused1_: Value): Value {
    val from38_ = given37_
    val id = Js.get(from38_, Js.text("id"))
    val name = Js.get(from38_, Js.text("name"))
    val ago = Js.get(from38_, Js.text("ago"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(Js.get(thread, Js.text("at")), id).truthy()) Js.text("entry entry-here") else Js.text("entry")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(id))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-name"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "text" to ago), Js.list())))
  }))) }))) }))
}

private fun answer(one: Value, index: Value, state: Value): Value {
  return Js.list(Js.both(Js.get(one, Js.text("firstNew")), { Js.el(Js.text("div"), Js.obj("id" to Js.text("new"), "class" to Js.text("news")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("news-line")), Js.list()), Js.el(Js.text("span"), Js.obj("text" to Js.get(Js.get(state, Js.text("words")), Js.text("catchUp.divider"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("news-line")), Js.list()))) }), card(Js.get(one, Js.text("card")), Js.obj("index" to index, "toggle" to Js.get(one, Js.text("toggle")), "fresh" to Js.get(one, Js.text("new"))), state), Js.both(Js.get(one, Js.text("under")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("under")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("under-line")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("under-replies")), Js.list(Js.both(Js.get(one, Js.text("waiting")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("common.loading"))), Js.list()) }), Js.both(Js.both(Js.not(Js.get(one, Js.text("waiting"))), { Js.same(Js.get(Js.get(one, Js.text("under")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("render.noReplies"))), Js.list()) }), Js.map(Js.get(one, Js.text("under")), fun(reply: Value, place: Value): Value {
    return card(reply, Js.obj("index" to place, "toggle" to Js.nothing(), "fresh" to Js.no()), state)
  }))))) }))
}

private fun conversation(state: Value): Value {
  val from39_ = state
  val words = Js.get(from39_, Js.text("words"))
  val thread = Js.get(from39_, Js.text("thread"))
  val wide = Js.get(from39_, Js.text("wide"))
  val from40_ = thread
  val slow = Js.get(from40_, Js.text("slow"))
  val locked = Js.get(from40_, Js.text("locked"))
  val all = Js.get(from40_, Js.text("replies"))
  val news = Js.get(from40_, Js.text("news"))
  val hasOlder = Js.get(from40_, Js.text("hasOlder"))
  val loadingOlder = Js.get(from40_, Js.text("loadingOlder"))
  if (Js.not(Js.get(all, Js.text("length"))).truthy()) {
    return Js.list(Js.both(locked, { Js.el(Js.text("p"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("post.repliesTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("empty"), "text" to Js.get(words, Js.text("post.noReplies"))), Js.list()))
  }
  return Js.list(Js.both(slow, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to slow), Js.list()) }), Js.both(locked, { Js.el(Js.text("p"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("post.repliesTitle"))), Js.list()), Js.both(wide, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("post.keysHint"))), Js.list()) }), ways(state), Js.both(news, { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to news, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToNew"), "with" to Js.list())))), Js.list()))) }), Js.map(all, fun(one: Value, index: Value): Value {
    return answer(one, index, state)
  }), Js.both(hasOlder, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "text" to Js.get(words, (if (loadingOlder.truthy()) Js.text("common.loading") else Js.text("post.loadOlderReplies"))), "disabled" to loadingOlder, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadOlder"), "with" to Js.list())))), Js.list()) }))
}

private fun suggested(given41_: Value): Value {
  val from42_ = given41_
  val words = Js.get(from42_, Js.text("words"))
  val thread = Js.get(from42_, Js.text("thread"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("suggested")), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("panel-title"), "text" to Js.get(words, Js.text("suggestedTopics.title"))), Js.list()), Js.map(Js.get(thread, Js.text("suggested")), fun(given43_: Value, unused1_: Value): Value {
    val from44_ = given43_
    val href = Js.get(from44_, Js.text("href"))
    val text = Js.get(from44_, Js.text("text"))
    val by = Js.get(from44_, Js.text("by"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("suggested-post"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("text-link"), "text" to text), Js.list()), Js.both(by, { Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to by), Js.list()) })))
  })))
}

private fun page(state: Value): Value {
  val from45_ = state
  val words = Js.get(from45_, Js.text("words"))
  val thread = Js.get(from45_, Js.text("thread"))
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("loading")).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.text("empty"), "text" to Js.get(words, Js.text("common.loading"))), Js.list())
  }
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("gone")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading center"), "text" to Js.get(words, Js.text("app.notFoundHeading"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(words, Js.text("app.notFoundBody"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("app.notFoundHome")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(HOME()))))), Js.list())))
  }
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("failed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(thread, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.retry")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list())))), Js.list())))
  }
  return Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("post.conversationTitle"))), Js.list()), card(Js.get(thread, Js.text("post")), Js.obj("index" to Js.number(0.0), "toggle" to Js.nothing(), "fresh" to Js.no()), state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("tags.chipsLabel"))), Js.list(Js.map(Js.get(thread, Js.text("tags")), fun(given46_: Value, unused1_: Value): Value {
    val from47_ = given46_
    val label = Js.get(from47_, Js.text("label"))
    val href = Js.get(from47_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("post-tag"), "text" to label, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list())
  }))) }), conversation(state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("suggested")), Js.text("length")), Js.number(0.0)), { suggested(state) }))
}

private fun online(given48_: Value): Value {
  val from49_ = given48_
  val words = Js.get(from49_, Js.text("words"))
  val here = Js.get(from49_, Js.text("online"))
  val wide = Js.get(from49_, Js.text("wide"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (wide.truthy()) Js.text("online online-corner") else Js.text("online"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("online-title")), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("online.heading"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("online-count"), "text" to Js.get(here, Js.text("count"))), Js.list()))), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("online.note"))), Js.list()), Js.map(Js.get(here, Js.text("groups")), fun(given50_: Value, unused1_: Value): Value {
    val from51_ = given50_
    val heading = Js.get(from51_, Js.text("heading"))
    val names = Js.get(from51_, Js.text("names"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("online-group")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to heading), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("online-names")), Js.list(Js.map(names, fun(name: Value, unused1_: Value): Value {
      return Js.el(Js.text("button"), Js.obj("class" to Js.text("online-name"), "text" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.glue(Js.list(Js.text("/users/"), name))))))), Js.list())
    })))))
  }), Js.both(Js.get(here, Js.text("more")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(here, Js.text("more"))), Js.list()) })))
}

private fun footer(given52_: Value): Value {
  val from53_ = given52_
  val words = Js.get(from53_, Js.text("words"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("footer")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(words, Js.text("shell.footer"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("footer-links")), Js.list(Js.map(FOOTER(), fun(given54_: Value, unused1_: Value): Value {
    val from55_ = given54_
    val word = Js.get(from55_, Js.text("word"))
    val href = Js.get(from55_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("footer-link"), "text" to Js.get(words, word), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list())
  })))))
}

private fun content(state: Value): Value {
  val from56_ = state
  val words = Js.get(from56_, Js.text("words"))
  val board = Js.get(from56_, Js.text("board"))
  if (Js.get(state, Js.text("thread")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(Js.both(Js.get(state, Js.text("trouble")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("trouble"), "text" to Js.get(state, Js.text("trouble"))), Js.list()) }), page(state), footer(state)))
  }
  val here = Js.find(Js.get(state, Js.text("boards")), fun(given57_: Value, unused1_: Value): Value {
    val from58_ = given57_
    val id = Js.get(from58_, Js.text("id"))
    return Js.same(id, board)
  })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(Js.both(Js.get(state, Js.text("trouble")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("trouble"), "text" to Js.get(state, Js.text("trouble"))), Js.list()) }), (if (here.truthy()) Js.list(tabs(state), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(here, Js.text("label"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(here, Js.text("blurb"))), Js.list()), Js.both(Js.different(board, Js.text("suggestions")), { views(state) })) else Js.list(introduction(state), door(state), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("feed.recentActivity"))), Js.list()), views(state))), posts_(state), Js.both(Js.both(Js.not(Js.get(state, Js.text("wide"))), { Js.get(state, Js.text("online")) }), { online(state) }), footer(state)))
}

private fun entry(letter: Value, label: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.both(letter, { icon(letter) }), label))
}

private fun places(given59_: Value): Value {
  val from60_ = given59_
  val words = Js.get(from60_, Js.text("words"))
  val boards = Js.get(from60_, Js.text("boards"))
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("menu-row")), Js.list(Js.map(PLACES(), fun(given61_: Value, unused1_: Value): Value {
    val from62_ = given61_
    val letter = Js.get(from62_, Js.text("icon"))
    val word = Js.get(from62_, Js.text("word"))
    val href = Js.get(from62_, Js.text("href"))
    return entry(letter, Js.get(words, word), href)
  }))), Js.el(Js.text("p"), Js.obj("class" to Js.text("menu-title"), "text" to Js.get(words, Js.text("nav.boards"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("menu-row")), Js.list(Js.map(boards, fun(given63_: Value, unused1_: Value): Value {
    val from64_ = given63_
    val id = Js.get(from64_, Js.text("id"))
    val label = Js.get(from64_, Js.text("label"))
    return entry(Js.nothing(), label, Js.glue(Js.list(Js.text("/c/"), id)))
  }))))
}

private fun languages(given65_: Value): Value {
  val from66_ = given65_
  val words = Js.get(from66_, Js.text("words"))
  val all = Js.get(from66_, Js.text("languages"))
  val language = Js.get(from66_, Js.text("language"))
  return Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("menu-title"), "text" to Js.get(words, Js.text("language.label"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("menu-row")), Js.list(Js.map(all, fun(given67_: Value, unused1_: Value): Value {
    val from68_ = given67_
    val code = Js.get(from68_, Js.text("code"))
    val name = Js.get(from68_, Js.text("name"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(code, language).truthy()) Js.text("menu-item picked") else Js.text("menu-item")), "text" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("setLanguage"), "with" to Js.list(code))))), Js.list())
  }))))
}

private fun panel(state: Value): Value {
  val from69_ = state
  val menu = Js.get(from69_, Js.text("menu"))
  if (Js.both(Js.both(Js.different(menu, Js.text("browse")), { Js.different(menu, Js.text("language")) }), { Js.different(menu, Js.text("more")) }).truthy()) {
    return Js.nothing()
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("menu-panel")), Js.list(Js.both(Js.different(menu, Js.text("language")), { places(state) }), Js.both(Js.different(menu, Js.text("browse")), { languages(state) })))
}

private fun brand(given70_: Value): Value {
  val from71_ = given70_
  val words = Js.get(from71_, Js.text("words"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("brand"), "aria-label" to Js.get(words, Js.text("shell.brandHome")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(HOME()))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("brand-mark")), Js.list(Js.el(Js.text("span"), Js.obj("text" to Js.text("W")), Js.list()))), Js.el(Js.text("span"), Js.obj("text" to Js.get(words, Js.text("shell.brand"))), Js.list())))
}

private fun theme(given72_: Value): Value {
  val from73_ = given72_
  val words = Js.get(from73_, Js.text("words"))
  val dark = Js.get(from73_, Js.text("dark"))
  val name = Js.get(words, (if (dark.truthy()) Js.text("theme.switchToLight") else Js.text("theme.switchToDark")))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "aria-label" to name, "title" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchTheme"), "with" to Js.list())))), Js.list(icon((if (dark.truthy()) Js.get(ICONS(), Js.text("moon")) else Js.get(ICONS(), Js.text("sun"))))))
}

private fun header(state: Value): Value {
  val from74_ = state
  val words = Js.get(from74_, Js.text("words"))
  val wide = Js.get(from74_, Js.text("wide"))
  return Js.el(Js.text("header"), Js.obj("class" to Js.text("header")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("header-row")), Js.list(Js.both(Js.get(state, Js.text("thread")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "text" to Js.get(words, Js.text("common.back")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("back"), "with" to Js.list())))), Js.list()) }), brand(state), Js.el(Js.text("div"), Js.obj("class" to Js.text("grow")), Js.list()), theme(state), Js.both(wide, { Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("nav.browse")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("browse")))))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.signIn")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "title" to Js.get(words, Js.text("language.label")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("language")))))), Js.list(icon(Js.get(ICONS(), Js.text("languages"))), Js.get(Js.find(Js.get(state, Js.text("languages")), fun(given75_: Value, unused1_: Value): Value {
    val from76_ = given75_
    val code = Js.get(from76_, Js.text("code"))
    return Js.same(code, Js.get(state, Js.text("language")))
  }), Js.text("name"))))) }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("header-line")), Js.list())))
}

private fun barItem(letter: Value, label: Value, picked: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-item bar-picked") else Js.text("bar-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to letter), Js.list()), label))
}

private fun bar(given77_: Value): Value {
  val from78_ = given77_
  val words = Js.get(from78_, Js.text("words"))
  val board = Js.get(from78_, Js.text("board"))
  val thread = Js.get(from78_, Js.text("thread"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("bar"), "aria-label" to Js.get(words, Js.text("shell.mobileNav"))), Js.list(barItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("shell.home")), Js.both(Js.same(board, Js.nothing()), { Js.not(thread) }), HOME()), barItem(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.no(), Js.text("/mine")), barItem(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("shell.alertsShort")), Js.no(), Js.text("/notifications")), barItem(Js.get(ICONS(), Js.text("logout")), Js.get(words, Js.text("shell.signIn")), Js.no(), SIGN_IN()), Js.el(Js.text("button"), Js.obj("class" to Js.text("bar-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("more")))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to Js.get(ICONS(), Js.text("dots"))), Js.list()), Js.get(words, Js.text("nav.more"))))))
}

private fun warning(given79_: Value): Value {
  val from80_ = given79_
  val words = Js.get(from80_, Js.text("words"))
  val leaving = Js.get(from80_, Js.text("leaving"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to Js.get(words, Js.text("safety.linkWarningTitle"))), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("panel-title"), "text" to Js.get(words, Js.text("safety.linkWarningTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("text" to Js.get(words, Js.text("safety.linkWarningBody"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("code bold"), "text" to leaving), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "text" to Js.get(words, Js.text("safety.linkWarningBack")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button danger"), "text" to Js.get(words, Js.text("safety.linkWarningContinue")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goOn"), "with" to Js.list())))), Js.list())))))))
}

private fun lightbox(given81_: Value): Value {
  val from82_ = given81_
  val words = Js.get(from82_, Js.text("words"))
  val picture = Js.get(from82_, Js.text("picture"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("cover-picture"), "src" to picture, "alt" to Js.get(words, Js.text("shell.lightbox")), "data-fit" to Js.text("whole")), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list())))
}

fun posts(state: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("screen"), "dir" to (if (Js.get(state, Js.text("rightToLeft")).truthy()) Js.text("rtl") else Js.text("ltr"))), Js.list(header(state), Js.both(Js.get(state, Js.text("announcement")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("announcement"), "text" to Js.get(state, Js.text("announcement"))), Js.list()) }), Js.both(Js.get(state, Js.text("wide")), { panel(state) }), Js.el(Js.text("main"), Js.obj("class" to (if (Js.get(state, Js.text("wide")).truthy()) Js.text("page") else Js.text("page page-narrow"))), Js.list(content(state))), Js.both(Js.both(Js.get(state, Js.text("wide")), { Js.get(state, Js.text("online")) }), { online(state) }), Js.both(Js.not(Js.get(state, Js.text("wide"))), { panel(state) }), Js.both(Js.not(Js.get(state, Js.text("wide"))), { bar(state) }), Js.both(Js.get(state, Js.text("leaving")), { warning(state) }), Js.both(Js.get(state, Js.text("picture")), { lightbox(state) })))
}

val STYLES = listOf<Rule>(
  Rule("screen", Style(row = false, grow = 1f, background = 0xf7efdcffL to 0x131b27ffL, color = 0x24364affL to 0xe8e4d8ffL, fontSize = 16f, lineHeight = 1.5f)),
  Rule("page", Style(row = false, scroll = true, paddingTop = 32f, paddingRight = 16f, paddingBottom = 32f, paddingLeft = 16f, grow = 1f)),
  Rule("page-narrow", Style(paddingTop = 24f, paddingRight = 10.4f, paddingBottom = 24f, paddingLeft = 10.4f)),
  Rule("column", Style(row = false, centered = true, gap = 16f, maxWidth = 780f)),
  Rule("grow", Style(grow = 1f)),
  Rule("icon", Style(fontSize = 18f, lineHeight = 1.1f, weight = 400f, font = "Wempos Forum Icons")),
  Rule("muted", Style(color = 0x52606fffL to 0xa4aebaffL)),
  Rule("small", Style(fontSize = 13.6f)),
  Rule("bold", Style(weight = 700f)),
  Rule("center", Style(textAlign = "center")),
  Rule("heading", Style(paddingTop = 9.6f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 0f, fontSize = 25.6f, weight = 700f)),
  Rule("button", Style(row = true, gap = 5.6f, paddingTop = 6.4f, paddingRight = 14.4f, paddingBottom = 6.4f, paddingLeft = 14.4f, minHeight = 44f, align = "center", justify = "center", borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, lineHeight = 1.2f, weight = 700f)),
  Rule("primary", Style(background = 0x397357ffL to 0x378255ffL, color = 0xffffffffL to 0xffffffffL)),
  Rule("secondary", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x24364affL)),
  Rule("danger", Style(background = 0xb84f42ffL to 0xb84f42ffL, color = 0xffffffffL to 0xffffffffL)),
  Rule("quiet", Style(minHeight = 38.4f, background = 0xfffdf8ffL to 0x232f40ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x87917effL to 0x87917effL, borderWidth = 2f)),
  Rule("button-open", Style(borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f)),
  Rule("small-button", Style(fontSize = 14.4f)),
  Rule("header", Style(row = false, background = 0xfffaf0ffL to 0x1d2836ffL)),
  Rule("header-row", Style(row = true, gap = 12.8f, paddingTop = 14.4f, paddingRight = 20f, paddingBottom = 14.4f, paddingLeft = 20f, align = "center")),
  Rule("header-line", Style(height = 3f, background = 0xa79a7affL to 0xa79a7affL)),
  Rule("brand", Style(row = true, gap = 9.6f, align = "center", fontSize = 17.92f, weight = 700f)),
  Rule("brand-mark", Style(row = true, width = 34.4f, height = 34.4f, align = "center", justify = "center", background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x24364affL, borderColor = 0x24364affL to 0x24364affL, borderWidth = 2f, radiusTopLeft = 16f, radiusTopRight = 19.2f, radiusBottomRight = 17.6f, radiusBottomLeft = 16.8f, fontSize = 20f, lineHeight = 1f)),
  Rule("announcement", Style(paddingTop = 8f, paddingRight = 20f, paddingBottom = 8f, paddingLeft = 20f, background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x24364affL, weight = 700f, textAlign = "center")),
  Rule("menu-panel", Style(row = false, scroll = true, gap = 6.4f, paddingTop = 12f, paddingRight = 16f, paddingBottom = 12f, paddingLeft = 16f, maxHeight = 384f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f)),
  Rule("menu-row", Style(row = true, wrap = true, gap = 4.8f)),
  Rule("menu-title", Style(paddingTop = 4.8f, paddingRight = 12f, paddingBottom = 0f, paddingLeft = 12f, color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f, weight = 700f)),
  Rule("menu", Style(row = false, paddingTop = 4.8f, paddingRight = 4.8f, paddingBottom = 4.8f, paddingLeft = 4.8f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 9.6f, radiusTopRight = 9.6f, radiusBottomRight = 9.6f, radiusBottomLeft = 9.6f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL)),
  Rule("menu-item", Style(row = true, gap = 8.8f, paddingTop = 0f, paddingRight = 12f, paddingBottom = 0f, paddingLeft = 12f, minHeight = 40f, align = "center", color = 0x334a3affL to 0xc9e4cdffL, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, weight = 700f)),
  Rule("bar", Style(row = true, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f)),
  Rule("bar-item", Style(row = false, paddingTop = 4.8f, paddingRight = 0f, paddingBottom = 4.8f, paddingLeft = 0f, minHeight = 54.4f, grow = 1f, align = "center", justify = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 11.52f, lineHeight = 1.3f, weight = 700f)),
  Rule("bar-picked", Style(color = 0x2d573fffL to 0xd7ecd9ffL)),
  Rule("bar-icon", Style(fontSize = 24f)),
  Rule("intro", Style(row = false, gap = 14.4f, paddingTop = 27.2f, paddingRight = 27.2f, paddingBottom = 27.2f, paddingLeft = 27.2f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0x687f5fffL to 0x687f5fffL, borderWidth = 2f, radiusTopLeft = 18.4f, radiusTopRight = 12f, radiusBottomRight = 16f, radiusBottomLeft = 9.6f, shadowX = 5f, shadowY = 6f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL)),
  Rule("intro-narrow", Style(paddingTop = 20.8f, paddingRight = 18.4f, paddingBottom = 20.8f, paddingLeft = 18.4f)),
  Rule("tape", Style(width = 88f, height = 21.6f, background = 0xf3cf67b8L to 0xf3cf67b8L, floats = true, top = -12.8f, left = 22.4f)),
  Rule("intro-title", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 44f, lineHeight = 1.15f, weight = 700f)),
  Rule("intro-title-narrow", Style(fontSize = 32f)),
  Rule("intro-text", Style(color = 0x334a3affL to 0xc9e4cdffL, fontSize = 17.28f, lineHeight = 1.85f)),
  Rule("tags", Style(row = true, wrap = true, gap = 8.8f, paddingTop = 0f, paddingRight = 56f, paddingBottom = 0f, paddingLeft = 0f)),
  Rule("tag", Style(paddingTop = 4f, paddingRight = 11.2f, paddingBottom = 4f, paddingLeft = 11.2f, background = 0xe7efd9ffL to 0x253c30ffL, color = 0x2d573fffL to 0xd7ecd9ffL, borderColor = 0x667c61ffL to 0x667c61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 12f, radiusBottomRight = 6.4f, radiusBottomLeft = 11.2f, fontSize = 14.4f, weight = 700f)),
  Rule("tag-red", Style(background = 0xf5d5c5ffL to 0xf5d5c5ffL, color = 0x842f27ffL to 0x842f27ffL, borderColor = 0x9d5749ffL to 0x9d5749ffL, borderWidth = 1.5f)),
  Rule("tag-yellow", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x24364affL)),
  Rule("doodle", Style(color = 0xb84f42ffL to 0xb84f42ffL, fontSize = 23.2f, weight = 700f, floats = true, right = 19.2f, bottom = 16f)),
  Rule("panel", Style(row = false, gap = 14.4f, paddingTop = 23.2f, paddingRight = 23.2f, paddingBottom = 23.2f, paddingLeft = 23.2f, align = "start", background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL)),
  Rule("panel-title", Style(fontSize = 24f, weight = 700f)),
  Rule("panel-button", Style(minHeight = 44f)),
  Rule("tabs", Style(row = true, wrap = true, gap = 6.4f)),
  Rule("tab", Style(paddingTop = 7.2f, paddingRight = 16f, paddingBottom = 7.2f, paddingLeft = 16f, color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, weight = 700f)),
  Rule("views", Style(row = true, wrap = true, gap = 5.6f)),
  Rule("view", Style(paddingTop = 4f, paddingRight = 12.8f, paddingBottom = 4f, paddingLeft = 12.8f, color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 19.2f, radiusTopRight = 19.2f, radiusBottomRight = 19.2f, radiusBottomLeft = 19.2f, fontSize = 14.4f, weight = 700f)),
  Rule("picked", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x24364affL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f)),
  Rule("empty", Style(row = false, gap = 16f, paddingTop = 48f, paddingRight = 16f, paddingBottom = 48f, paddingLeft = 16f, align = "center", color = 0x52606fffL to 0xa4aebaffL, textAlign = "center")),
  Rule("trouble", Style(paddingTop = 9.6f, paddingRight = 14.4f, paddingBottom = 9.6f, paddingLeft = 14.4f, background = 0xf5d5c5ffL to 0xf5d5c5ffL, color = 0x842f27ffL to 0x842f27ffL, radiusTopLeft = 8.8f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 8.8f)),
  Rule("older", Style(centered = true, maxWidth = 320f)),
  Rule("end", Style(row = true, wrap = true, gap = 16f, paddingTop = 8f, paddingRight = 0f, paddingBottom = 8f, paddingLeft = 0f, align = "center", justify = "center", color = 0x52606fffL to 0xa4aebaffL)),
  Rule("card", Style(row = true, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL)),
  Rule("card-hidden", Style(background = 0xe5d7bcffL to 0x0c1219ffL)),
  Rule("strip", Style(width = 5f, radiusTopLeft = 8f, radiusTopRight = 0f, radiusBottomRight = 0f, radiusBottomLeft = 12f)),
  Rule("card-here", Style(borderColor = 0xb84f42ffL to 0xb84f42ffL, borderWidth = 2f)),
  Rule("strip-new", Style(background = 0xb84f42ffL to 0xb84f42ffL)),
  Rule("strip-green", Style(background = 0x7d9b66ffL to 0x7d9b66ffL)),
  Rule("strip-orange", Style(background = 0xd48764ffL to 0xd48764ffL)),
  Rule("strip-blue", Style(background = 0x6d9ba4ffL to 0x6d9ba4ffL)),
  Rule("card-inside", Style(row = false, gap = 11.2f, paddingTop = 20f, paddingRight = 21.6f, paddingBottom = 20f, paddingLeft = 21.6f, grow = 1f)),
  Rule("card-narrow", Style(paddingTop = 14.4f, paddingRight = 16f, paddingBottom = 14.4f, paddingLeft = 16f)),
  Rule("top-line", Style(row = true, gap = 16f, align = "center")),
  Rule("top-line-narrow", Style(row = false, gap = 3.2f, align = "stretch")),
  Rule("author", Style(row = true, wrap = true, gap = 9.6f, grow = 1f, align = "center")),
  Rule("marks", Style(row = true, wrap = true, gap = 9.6f, align = "center")),
  Rule("rank", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f, weight = 800f)),
  Rule("avatar", Style(clip = true, width = 40f, height = 40f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x738467ffL to 0x738467ffL, borderWidth = 2f, radiusTopLeft = 20f, radiusTopRight = 20f, radiusBottomRight = 20f, radiusBottomLeft = 20f)),
  Rule("avatar-drawn", Style(row = false, paddingTop = 6.75f, paddingRight = 6.75f, paddingBottom = 6.75f, paddingLeft = 6.75f)),
  Rule("avatar-row", Style(row = true)),
  Rule("avatar-square", Style(width = 4.5f, height = 4.5f)),
  Rule("avatar-small", Style(width = 24f, height = 24f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 12f, radiusTopRight = 12f, radiusBottomRight = 12f, radiusBottomLeft = 12f)),
  Rule("crown", Style(color = 0xe0a526ffL to 0xe0a526ffL, fontSize = 20f, floats = true, top = -13.6f, left = 9.6f)),
  Rule("name", Style(weight = 700f)),
  Rule("name-link", Style(decoration = "underline")),
  Rule("chip", Style(paddingTop = 0.8f, paddingRight = 7.2f, paddingBottom = 0.8f, paddingLeft = 7.2f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 11.52f, weight = 700f)),
  Rule("chip-owner", Style(color = 0x8d690fffL to 0x8d690fffL, borderColor = 0x8d690fffL to 0x8d690fffL, borderWidth = 1f)),
  Rule("chip-admin", Style(color = 0x334a3affL to 0xc9e4cdffL)),
  Rule("chip-flair", Style(borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 1f)),
  Rule("featured", Style(maxWidth = 256f, color = 0x52606fffL to 0xa4aebaffL, weight = 400f, clamp = 1f)),
  Rule("decided-resolved", Style(color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x334a3affL to 0xc9e4cdffL, borderWidth = 1f)),
  Rule("decided-declined", Style(color = 0xb3261effL to 0xb3261effL, borderColor = 0xb3261effL to 0xb3261effL, borderWidth = 1f)),
  Rule("time", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.12f)),
  Rule("time-link", Style(decoration = "underline")),
  Rule("pinned", Style(color = 0xe9d9a7ffL to 0xe9d9a7ffL)),
  Rule("notice", Style(paddingTop = 5.6f, paddingRight = 9.6f, paddingBottom = 5.6f, paddingLeft = 9.6f, background = 0xf5d5c5ffL to 0xf5d5c5ffL, color = 0x842f27ffL to 0x842f27ffL, radiusTopLeft = 4.8f, radiusTopRight = 4.8f, radiusBottomRight = 4.8f, radiusBottomLeft = 4.8f, fontSize = 14.72f)),
  Rule("written", Style(row = false, gap = 11.2f)),
  Rule("folded", Style(clip = true, maxHeight = 288f)),
  Rule("words", Style(flow = true)),
  Rule("body", Style(lineHeight = 1.75f)),
  Rule("heading-1", Style(fontSize = 21.6f, weight = 700f)),
  Rule("heading-2", Style(fontSize = 18.4f, weight = 700f)),
  Rule("heading-3", Style(weight = 700f)),
  Rule("text-strong", Style(weight = 700f)),
  Rule("text-em", Style(italic = true)),
  Rule("text-del", Style(decoration = "through")),
  Rule("text-code", Style(background = 0xe7efd9ffL to 0x253c30ffL, font = "monospace")),
  Rule("text-link", Style(color = 0x245f49ffL to 0x7fd0a2ffL, decoration = "underline")),
  Rule("text-mention", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f)),
  Rule("spoiler", Style(background = 0x24364affL to 0xe8e4d8ffL, color = 0x24364affL to 0xe8e4d8ffL)),
  Rule("text-spoiler", Style(background = 0xe7efd9ffL to 0x253c30ffL)),
  Rule("code-block", Style(paddingTop = 9.6f, paddingRight = 12f, paddingBottom = 9.6f, paddingLeft = 12f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("code", Style(fontSize = 14.4f, font = "monospace")),
  Rule("list", Style(row = false, gap = 3.2f, paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 12.8f)),
  Rule("list-item", Style(row = true, gap = 9.6f)),
  Rule("quote", Style(row = true, background = 0xe7efd9ffL to 0x253c30ffL, radiusTopLeft = 0f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 0f)),
  Rule("quote-strip", Style(width = 4f, background = 0xcbbd9fffL to 0x3d4d61ffL)),
  Rule("quote-text", Style(row = false, paddingTop = 5.6f, paddingRight = 14.4f, paddingBottom = 5.6f, paddingLeft = 14.4f, grow = 1f)),
  Rule("pictures", Style(row = true, wrap = true, gap = 8f, align = "start")),
  Rule("picture-button", Style(minHeight = 48f, maxHeight = 352f)),
  Rule("picture", Style(maxHeight = 352f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f)),
  Rule("waiting", Style(row = true, gap = 6.4f, paddingTop = 5.6f, paddingRight = 11.2f, paddingBottom = 5.6f, paddingLeft = 11.2f, align = "center", borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, fontSize = 13.6f)),
  Rule("replies", Style(row = false, gap = 4.8f, paddingTop = 8.8f, paddingRight = 12f, paddingBottom = 8.8f, paddingLeft = 12f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 8.8f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 8.8f)),
  Rule("replies-title", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12.48f)),
  Rule("reply", Style(row = true, gap = 8f, align = "center", fontSize = 14.4f)),
  Rule("reply-name", Style(color = 0x2d573fffL to 0xd7ecd9ffL, weight = 700f)),
  Rule("reply-text", Style(grow = 1f, clamp = 1f)),
  Rule("reply-time", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12.48f)),
  Rule("poll", Style(row = false, gap = 4.8f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f)),
  Rule("poll-question", Style(color = 0x2d573fffL to 0xd7ecd9ffL, weight = 700f)),
  Rule("poll-row", Style(row = true, gap = 8f, align = "center")),
  Rule("poll-label", Style(maxWidth = 224f)),
  Rule("poll-bar", Style(clip = true, height = 10.4f, grow = 1f, background = 0xc8e2e9ffL to 0x2a3d52ffL, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("poll-fill", Style(height = 10.4f, background = 0x397357ffL to 0x378255ffL, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("poll-share", Style(width = 51.2f, color = 0x52606fffL to 0xa4aebaffL, textAlign = "end")),
  Rule("history", Style(row = false, gap = 8f, paddingTop = 12f, paddingRight = 12f, paddingBottom = 12f, paddingLeft = 12f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 8.8f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 8.8f)),
  Rule("history-version", Style(row = false)),
  Rule("new-chip", Style(paddingTop = 1f, paddingRight = 8f, paddingBottom = 1f, paddingLeft = 8f, background = 0xb84f42ffL to 0xb84f42ffL, color = 0xffffffffL to 0xffffffffL, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 12f, weight = 700f)),
  Rule("in-reply-to", Style(row = false, color = 0x245f49ffL to 0x7fd0a2ffL, fontSize = 14.4f, decoration = "underline")),
  Rule("one-line", Style(clamp = 1f)),
  Rule("glance", Style(row = true, wrap = true, gap = 9.6f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 14.4f)),
  Rule("jumps", Style(row = false, gap = 8f, align = "start")),
  Rule("entries", Style(row = false, scroll = true, maxHeight = 288f, align = "start")),
  Rule("entry", Style(row = true, wrap = true, gap = 6.4f, paddingTop = 0f, paddingRight = 9.6f, paddingBottom = 0f, paddingLeft = 9.6f, minHeight = 32f, align = "center", radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("entry-here", Style(background = 0xe7efd9ffL to 0x253c30ffL)),
  Rule("news", Style(row = true, gap = 9.6f, align = "center", color = 0xb84f42ffL to 0xb84f42ffL, fontSize = 13.6f, weight = 700f)),
  Rule("news-line", Style(height = 2f, grow = 1f, background = 0xb84f42ffL to 0xb84f42ffL)),
  Rule("under", Style(row = true, gap = 9.6f, paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 22.4f)),
  Rule("under-line", Style(width = 3f, background = 0xcbbd9fffL to 0x3d4d61ffL)),
  Rule("under-replies", Style(row = false, gap = 11.2f, grow = 1f)),
  Rule("post-tag", Style(paddingTop = 2.4f, paddingRight = 9.6f, paddingBottom = 2.4f, paddingLeft = 9.6f, background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 13.6f)),
  Rule("suggested", Style(row = false, gap = 6.4f, paddingTop = 24f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 0f, align = "start")),
  Rule("suggested-post", Style(row = true, wrap = true, gap = 8f, align = "center")),
  Rule("buttons", Style(row = true, wrap = true, gap = 8.8f, align = "center")),
  Rule("reply-count", Style(row = true, gap = 5.6f, paddingTop = 0f, paddingRight = 6.4f, paddingBottom = 0f, paddingLeft = 6.4f, align = "center", color = 0x52606fffL to 0xa4aebaffL, weight = 700f)),
  Rule("heat-low", Style(color = 0x7a5200ffL to 0xf0c674ffL)),
  Rule("heat-medium", Style(color = 0x9a4313ffL to 0xf6a26bffL, weight = 700f)),
  Rule("heat-high", Style(color = 0xa11d1dffL to 0xff8f86ffL, weight = 800f)),
  Rule("online", Style(row = false, gap = 3.2f, paddingTop = 9.6f, paddingRight = 12f, paddingBottom = 9.6f, paddingLeft = 12f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, fontSize = 13.6f)),
  Rule("online-corner", Style(width = 220f, floats = true, bottom = 16f, left = 16f)),
  Rule("online-title", Style(row = true, gap = 6.4f, align = "center", fontSize = 14.4f)),
  Rule("online-count", Style(color = 0x397357ffL to 0x378255ffL, weight = 800f)),
  Rule("online-group", Style(row = false)),
  Rule("online-names", Style(row = true, wrap = true, gap = 6.4f)),
  Rule("online-name", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f)),
  Rule("footer", Style(row = false, gap = 6.4f, paddingTop = 24f, paddingRight = 0f, paddingBottom = 24f, paddingLeft = 0f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f)),
  Rule("footer-links", Style(row = true, wrap = true, gap = 14.4f, justify = "center")),
  Rule("footer-link", Style(color = 0x245f49ffL to 0x7fd0a2ffL, decoration = "underline")),
  Rule("cover", Style(row = false, gap = 16f, paddingTop = 24f, paddingRight = 24f, paddingBottom = 24f, paddingLeft = 24f, align = "center", justify = "center", background = 0x0c1219e6L to 0x0c1219e6L, floats = true, top = 0f, right = 0f, bottom = 0f, left = 0f)),
  Rule("warning", Style(maxWidth = 544f)),
  Rule("cover-picture", Style(grow = 1f)),
)
