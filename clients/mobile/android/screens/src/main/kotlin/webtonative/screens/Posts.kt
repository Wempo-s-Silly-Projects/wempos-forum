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
  return Js.obj("home" to Js.text(""), "list" to Js.text(""), "bell" to Js.text(""), "logout" to Js.text(""), "dots" to Js.text(""), "sun" to Js.text(""), "moon" to Js.text(""), "magnifier" to Js.text(""), "mark" to Js.text(""), "lightbulb" to Js.text(""), "trophy" to Js.text(""), "scroll" to Js.text(""), "tag" to Js.text(""), "thumbUp" to Js.text(""), "thumbDown" to Js.text(""), "eye" to Js.text(""), "chat" to Js.text(""), "open" to Js.text(""), "link" to Js.text(""), "pin" to Js.text(""), "image" to Js.text(""), "lock" to Js.text(""), "languages" to Js.text(""))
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
  return Js.list(Js.obj("icon" to Js.get(ICONS(), Js.text("lightbulb")), "word" to Js.text("nav.suggestions"), "href" to Js.text("/suggestions")), Js.obj("icon" to Js.get(ICONS(), Js.text("trophy")), "word" to Js.text("nav.leaderboard"), "href" to Js.text("/leaderboard")), Js.obj("icon" to Js.get(ICONS(), Js.text("scroll")), "word" to Js.text("nav.rules"), "href" to Js.text("/rules")), Js.obj("icon" to Js.get(ICONS(), Js.text("tag")), "word" to Js.text("nav.tags"), "href" to Js.text("/tags")))
}

private fun FOOTER(): Value {
  return Js.list(Js.obj("word" to Js.text("shell.sourceCode"), "href" to Js.text("https://github.com/Wempo-s-Silly-Projects/wempos-forum")), Js.obj("word" to Js.text("shell.terms"), "href" to Js.text("/terms")), Js.obj("word" to Js.text("shell.privacy"), "href" to Js.text("/privacy")), Js.obj("word" to Js.text("shell.copyright"), "href" to Js.text("/copyright")), Js.obj("word" to Js.text("shell.takeItDown"), "href" to Js.text("/take-it-down")))
}

private fun icon(letter: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to Js.text("icon"), "text" to letter), Js.list())
}

private fun countIcon(letter: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to Js.text("icon in-button"), "text" to letter), Js.list())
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
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("author")), Js.list(place, Js.el(Js.text("div"), Js.obj(), Js.list(avatar(author, Js.text("")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.obj("class" to Js.text("crown"), "src" to CROWN(), "alt" to Js.text("")), Js.list()) }))), Js.el(Js.text("button"), Js.obj("class" to Js.text("name name-link"), "text" to Js.get(author, Js.text("name")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(author, Js.text("href"))))))), Js.list()), Js.map(Js.get(author, Js.text("chips")), fun(given6_: Value, unused1_: Value): Value {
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
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("render.openPost")), "title" to Js.get(words, Js.text("render.openPost")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(icon(Js.get(ICONS(), Js.text("open")))))
}

private fun reaction(letter: Value, label: Value, count: Value, heat: Value): Value {
  val name = (if (Js.same(count, Js.nothing()).truthy()) label else Js.glue(Js.list(label, Js.text(" ("), count, Js.text(")"))))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "disabled" to Js.yes(), "aria-label" to name, "title" to name), Js.list(countIcon(letter), Js.both(Js.different(count, Js.nothing()), { Js.el(Js.text("span"), Js.obj("class" to (if (heat.truthy()) Js.glue(Js.list(Js.text("heat-"), heat)) else Js.text("")), "text" to count), Js.list()) })))
}

private fun buttons(post: Value, toggle: Value, given18_: Value): Value {
  val from19_ = given18_
  val words = Js.get(from19_, Js.text("words"))
  val menu = Js.get(from19_, Js.text("menu"))
  val copied = Js.get(from19_, Js.text("copied"))
  val thread = Js.get(from19_, Js.text("thread"))
  val more = Js.glue(Js.list(Js.text("post-"), Js.get(post, Js.text("id"))))
  val open = Js.same(menu, more)
  val starts = Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.same(Js.get(Js.get(thread, Js.text("post")), Js.text("id")), Js.get(post, Js.text("id"))) })
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(reaction(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes")), Js.get(post, Js.text("likeHeat"))), reaction(Js.get(ICONS(), Js.text("thumbDown")), Js.get(words, Js.text("render.dislike")), Js.get(post, Js.text("dislikes")), Js.nothing()), Js.both(Js.different(Js.get(post, Js.text("views")), Js.nothing()), { Js.el(Js.text("div"), Js.obj("class" to Js.text("button quiet"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("render.views")), Js.text(" ("), Js.get(post, Js.text("views")), Js.text(")"))), "title" to Js.get(words, Js.text("render.views"))), Js.list(countIcon(Js.get(ICONS(), Js.text("eye"))), Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(post, Js.text("viewHeat")).truthy()) Js.glue(Js.list(Js.text("heat-"), Js.get(post, Js.text("viewHeat")))) else Js.text("")), "text" to Js.get(post, Js.text("views"))), Js.list()))) }), Js.both(Js.more(Js.get(post, Js.text("replies")), Js.number(0.0)), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("render.replies")), Js.text(" ("), Js.get(post, Js.text("replies")), Js.text(")"))), "title" to Js.get(words, Js.text("render.replies")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("chat"))), Js.get(post, Js.text("replies")))) }), (if (starts.truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("share.button")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyLink"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list()) else openButton(post, words)), Js.both(toggle, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "text" to toggle, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleReplies"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list()) }), Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("button quiet "), (if (starts.truthy()) Js.text("") else Js.text("icon-button")), Js.text(" "), (if (open.truthy()) Js.text("button-open") else Js.text("")))), "aria-label" to Js.get(words, Js.text("threadActions.more")), "title" to Js.get(words, Js.text("threadActions.more")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(more))))), Js.list((if (starts.truthy()) Js.get(words, Js.text("threadActions.more")) else icon(Js.get(ICONS(), Js.text("dots")))))), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("render.linkCopied"))), Js.list()) }))), Js.both(open, { Js.el(Js.text("div"), Js.obj("class" to Js.text("menu")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyLink"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("link"))), Js.get(words, (if (Js.both(thread, { Js.get(post, Js.text("inReplyTo")) }).truthy()) Js.text("render.copyReplyLink") else Js.text("render.copyLink"))))))) }))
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
  return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("post-"), Js.get(post, Js.text("id")))), "class" to Js.glue(Js.list(Js.text("card "), (if (wide.truthy()) Js.text("") else Js.text("card-narrow")), Js.text(" "), (if (Js.get(post, Js.text("hidden")).truthy()) Js.text("card-hidden") else Js.text("")), Js.text(" "), (if (fresh.truthy()) Js.text("strip-new") else Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))), Js.text(" "), (if (here.truthy()) Js.text("card-here") else Js.text(""))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("top-line") else Js.text("top-line top-line-narrow"))), Js.list(byline(post, words), marks(post, words), Js.both(fresh, { Js.el(Js.text("span"), Js.obj("class" to Js.text("new-chip"), "text" to Js.get(words, Js.text("catchUp.newChip"))), Js.list()) }))), Js.both(Js.get(post, Js.text("notice")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("notice"), "text" to Js.get(post, Js.text("notice"))), Js.list()) }), written(post, words), Js.both(Js.get(post, Js.text("inReplyTo")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("in-reply-to"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("href"))))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("three-lines"), "text" to Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("text"))), Js.list()))) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { pictures(post, words) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("latestReplies")), Js.text("length")), Js.number(0.0)), { replies(post, words) }), Js.both(Js.get(post, Js.text("poll")), { poll(Js.get(post, Js.text("poll"))) }), buttons(post, toggle, state), Js.both(Js.get(post, Js.text("history")), { history(post, words) })))
}

private fun introduction(given23_: Value): Value {
  val from24_ = given23_
  val words = Js.get(from24_, Js.text("words"))
  val wide = Js.get(from24_, Js.text("wide"))
  val lively = Js.get(from24_, Js.text("lively"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (wide.truthy()) Js.text("intro") else Js.text("intro intro-narrow"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("tape")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("tape-end")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("tape-end")), Js.list()))), Js.el(Js.text("h1"), Js.obj("class" to (if (wide.truthy()) Js.text("intro-title") else Js.text("intro-title intro-title-narrow")), "data-enter" to Js.both(lively, { Js.text("type") }), "text" to Js.get(words, Js.text("feed.introTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("intro-text"), "text" to Js.get(words, Js.text("intro.welcome"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("tags")), Js.list(Js.map(Js.list(Js.text("intro.interestOnline"), Js.text("intro.interestThemes"), Js.text("intro.interestFlairs"), Js.text("intro.interestBanners"), Js.text("intro.interestMore")), fun(word: Value, index: Value): Value {
    return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("tag "), Js.fallback(Js.get(TAG_LOOKS(), index), { Js.text("") }))), "text" to Js.get(words, word)), Js.list())
  }))), Js.el(Js.text("span"), Js.obj("class" to Js.text("doodle"), "text" to Js.text(":3")), Js.list())))
}

private fun door(given25_: Value): Value {
  val from26_ = given25_
  val words = Js.get(from26_, Js.text("words"))
  val wide = Js.get(from26_, Js.text("wide"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (wide.truthy()) Js.text("panel") else Js.text("panel panel-narrow"))), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("panel-title"), "text" to Js.get(words, Js.text("auth.doorTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("auth.signInBody"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary panel-button"), "text" to Js.get(words, Js.text("common.signIn")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list())))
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

private fun view(label: Value, picked: Value, id: Value, wide: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("view "), (if (picked.truthy()) Js.text("picked") else Js.text("")), Js.text(" "), (if (wide.truthy()) Js.text("") else Js.text("view-narrow")))), "text" to label, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openView"), "with" to Js.list(id))))), Js.list())
}

private fun views(given31_: Value): Value {
  val from32_ = given31_
  val words = Js.get(from32_, Js.text("words"))
  val newest = Js.get(from32_, Js.text("newest"))
  val wide = Js.get(from32_, Js.text("wide"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("feed.viewLabel"))), Js.list(view(Js.get(words, Js.text("feed.viewActive")), Js.not(newest), Js.text("latest"), wide), view(Js.get(words, Js.text("feed.viewNewest")), newest, Js.text("new"), wide)))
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

private fun glance(given34_: Value): Value {
  val from35_ = given34_
  val words = Js.get(from35_, Js.text("words"))
  val thread = Js.get(from35_, Js.text("thread"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("glance"), "aria-label" to Js.get(words, Js.text("glance.label"))), Js.list(Js.el(Js.text("span"), Js.obj("text" to Js.get(thread, Js.text("people"))), Js.list()), Js.both(Js.get(thread, Js.text("top")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(Js.get(thread, Js.text("top")), Js.text("label")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(Js.get(thread, Js.text("top")), Js.text("id"))))))), Js.list()) })))
}

private fun ways(given36_: Value): Value {
  val from37_ = given36_
  val words = Js.get(from37_, Js.text("words"))
  val thread = Js.get(from37_, Js.text("thread"))
  val from38_ = thread
  val enough = Js.get(from38_, Js.text("enough"))
  val byAuthor = Js.get(from38_, Js.text("byAuthor"))
  val listed = Js.get(from38_, Js.text("listed"))
  val jumping = Js.get(from38_, Js.text("jumping"))
  val entries = Js.get(from38_, Js.text("entries"))
  return Js.list(Js.both(Js.either(Js.either(enough, { byAuthor }), { listed }), { Js.el(Js.text("nav"), Js.obj("class" to Js.text("jumps"), "aria-label" to Js.get(words, Js.text("outline.label"))), Js.list(Js.el(Js.text("button"), Js.obj("class" to (if (jumping.truthy()) Js.text("button quiet small-button button-open") else Js.text("button quiet small-button")), "text" to Js.get(words, Js.text("outline.toggle")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleJumps"), "with" to Js.list())))), Js.list()), Js.both(jumping, { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.both(enough, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(words, Js.text("post.latestReply")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToLatest"), "with" to Js.list())))), Js.list()) }), Js.both(byAuthor, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(words, Js.text("post.nextAuthorReply")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToAuthor"), "with" to Js.list())))), Js.list()) }), Js.both(enough, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "text" to Js.get(words, Js.text("post.firstPost")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(Js.get(thread, Js.text("post")), Js.text("id"))))))), Js.list()) }))) }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("entries")), Js.list(Js.map(entries, fun(given39_: Value, unused1_: Value): Value {
    val from40_ = given39_
    val id = Js.get(from40_, Js.text("id"))
    val name = Js.get(from40_, Js.text("name"))
    val ago = Js.get(from40_, Js.text("ago"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(Js.get(thread, Js.text("at")), id).truthy()) Js.text("entry entry-here") else Js.text("entry")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(id))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-name"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "text" to ago), Js.list())))
  }))) }))) }))
}

private fun filterBox(given41_: Value): Value {
  val from42_ = given41_
  val words = Js.get(from42_, Js.text("words"))
  val thread = Js.get(from42_, Js.text("thread"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter"), "aria-label" to Js.get(words, Js.text("replyFilter.label"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("filter"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("replyFilter.label")), "placeholder" to Js.get(words, Js.text("replyFilter.placeholder")), "value" to Js.get(Js.get(thread, Js.text("filter")), Js.text("text")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("filter")))))), Js.list()), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "text" to Js.get(words, Js.text("replyFilter.clear")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("clearFilter"), "with" to Js.list())))), Js.list()) }))), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(Js.get(thread, Js.text("filter")), Js.text("matches"))), Js.list()) })))
}

private fun answer(one: Value, index: Value, state: Value): Value {
  return Js.list(Js.both(Js.get(one, Js.text("firstNew")), { Js.el(Js.text("div"), Js.obj("id" to Js.text("new"), "class" to Js.text("news")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("news-line")), Js.list()), Js.el(Js.text("span"), Js.obj("text" to Js.get(Js.get(state, Js.text("words")), Js.text("catchUp.divider"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("news-line")), Js.list()))) }), card(Js.get(one, Js.text("card")), Js.obj("index" to index, "toggle" to Js.get(one, Js.text("toggle")), "fresh" to Js.get(one, Js.text("new"))), state), Js.both(Js.get(one, Js.text("under")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("under")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("under-line")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("under-replies")), Js.list(Js.both(Js.get(one, Js.text("waiting")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("common.loading"))), Js.list()) }), Js.both(Js.both(Js.not(Js.get(one, Js.text("waiting"))), { Js.same(Js.get(Js.get(one, Js.text("under")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("render.noReplies"))), Js.list()) }), Js.map(Js.get(one, Js.text("under")), fun(reply: Value, place: Value): Value {
    return card(reply, Js.obj("index" to place, "toggle" to Js.nothing(), "fresh" to Js.no()), state)
  }))))) }))
}

private fun conversation(state: Value): Value {
  val from43_ = state
  val words = Js.get(from43_, Js.text("words"))
  val thread = Js.get(from43_, Js.text("thread"))
  val wide = Js.get(from43_, Js.text("wide"))
  val from44_ = thread
  val slow = Js.get(from44_, Js.text("slow"))
  val locked = Js.get(from44_, Js.text("locked"))
  val any = Js.get(from44_, Js.text("any"))
  val filter = Js.get(from44_, Js.text("filter"))
  val all = Js.get(from44_, Js.text("replies"))
  val news = Js.get(from44_, Js.text("news"))
  val hasOlder = Js.get(from44_, Js.text("hasOlder"))
  val loadingOlder = Js.get(from44_, Js.text("loadingOlder"))
  if (Js.not(any).truthy()) {
    return Js.list(Js.both(locked, { Js.el(Js.text("p"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("post.repliesTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("empty"), "text" to Js.get(words, Js.text("post.noReplies"))), Js.list()))
  }
  return Js.list(glance(state), Js.both(slow, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to slow), Js.list()) }), Js.both(locked, { Js.el(Js.text("p"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("post.repliesTitle"))), Js.list()), Js.both(wide, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("post.keysHint"))), Js.list()) }), ways(state), Js.both(filter, { filterBox(state) }), Js.both(news, { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to news, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToNew"), "with" to Js.list())))), Js.list()))) }), Js.map(all, fun(one: Value, index: Value): Value {
    return answer(one, index, state)
  }), Js.both(hasOlder, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "text" to Js.get(words, (if (loadingOlder.truthy()) Js.text("common.loading") else Js.text("post.loadOlderReplies"))), "disabled" to loadingOlder, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadOlder"), "with" to Js.list())))), Js.list()) }))
}

private fun suggested(given45_: Value): Value {
  val from46_ = given45_
  val words = Js.get(from46_, Js.text("words"))
  val thread = Js.get(from46_, Js.text("thread"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("suggested")), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("panel-title"), "text" to Js.get(words, Js.text("suggestedTopics.title"))), Js.list()), Js.map(Js.get(thread, Js.text("suggested")), fun(given47_: Value, unused1_: Value): Value {
    val from48_ = given47_
    val href = Js.get(from48_, Js.text("href"))
    val text = Js.get(from48_, Js.text("text"))
    val by = Js.get(from48_, Js.text("by"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("suggested-post"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("text-link"), "text" to text), Js.list()), Js.both(by, { Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to by), Js.list()) })))
  })))
}

private fun page(state: Value): Value {
  val from49_ = state
  val words = Js.get(from49_, Js.text("words"))
  val thread = Js.get(from49_, Js.text("thread"))
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("loading")).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.text("empty"), "text" to Js.get(words, Js.text("common.loading"))), Js.list())
  }
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("gone")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(state, Js.text("wide")).truthy()) Js.text("code-404") else Js.text("code-404 code-404-narrow")), "aria-hidden" to Js.text("true"), "text" to Js.text("404")), Js.list()), Js.el(Js.text("h2"), Js.obj("class" to Js.text("page-heading"), "text" to Js.get(words, Js.text("app.notFoundHeading"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("app.notFoundBody"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("home-link"), "text" to Js.get(words, Js.text("app.notFoundHome")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(HOME()))))), Js.list())))
  }
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("failed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(thread, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.retry")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list())))), Js.list())))
  }
  return Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("page-heading"), "text" to Js.get(words, Js.text("post.conversationTitle"))), Js.list()), card(Js.get(thread, Js.text("post")), Js.obj("index" to Js.number(0.0), "toggle" to Js.nothing(), "fresh" to Js.no()), state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("tags.chipsLabel"))), Js.list(Js.map(Js.get(thread, Js.text("tags")), fun(given50_: Value, unused1_: Value): Value {
    val from51_ = given50_
    val label = Js.get(from51_, Js.text("label"))
    val href = Js.get(from51_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("post-tag"), "text" to label, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list())
  }))) }), conversation(state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("suggested")), Js.text("length")), Js.number(0.0)), { suggested(state) }))
}

private fun marked(part: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(part, Js.text("hit")).truthy()) Js.text("hit") else Js.text("")), "text" to Js.get(part, Js.text("text"))), Js.list())
}

private fun nothing(text: Value): Value {
  return Js.el(Js.text("p"), Js.obj("class" to Js.text("empty"), "text" to text), Js.list())
}

private fun choices(given52_: Value): Value {
  val from53_ = given52_
  val label = Js.get(from53_, Js.text("label"))
  val all = Js.get(from53_, Js.text("all"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to label), Js.list(Js.map(all, fun(given54_: Value, unused1_: Value): Value {
    val from55_ = given54_
    val text = Js.get(from55_, Js.text("text"))
    val href = Js.get(from55_, Js.text("href"))
    val picked = Js.get(from55_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("view picked") else Js.text("view")), "text" to text, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list())
  })))
}

private fun findBox(given56_: Value): Value {
  val from57_ = given56_
  val words = Js.get(from57_, Js.text("words"))
  val wanted = Js.get(from57_, Js.text("wanted"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("search grow")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("search"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("shell.searchLabel")), "placeholder" to Js.get(words, Js.text("shell.searchPlaceholder")), "maxlength" to Js.number(100.0), "value" to wanted, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("search")))), "enter" to Js.list(Js.obj("do" to Js.text("search"), "with" to Js.list())))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary icon-button header-icon"), "aria-label" to Js.get(words, Js.text("shell.search")), "title" to Js.get(words, Js.text("shell.search")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("search"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("magnifier")))))))
}

private fun foundReply(given58_: Value, words: Value): Value {
  val from59_ = given58_
  val where = Js.get(from59_, Js.text("where"))
  val parts = Js.get(from59_, Js.text("parts"))
  val href = Js.get(from59_, Js.text("href"))
  return Js.el(Js.text("article"), Js.obj("class" to Js.text("panel")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to where), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "text" to Js.get(words, Js.text("feed.openThread")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list())))
}

private fun foundPerson(given60_: Value): Value {
  val from61_ = given60_
  val parts = Js.get(from61_, Js.text("parts"))
  val href = Js.get(from61_, Js.text("href"))
  val bio = Js.get(from61_, Js.text("bio"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("found")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("found-title"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))))), Js.both(bio, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to bio), Js.list()) })))
}

private fun foundPost(given62_: Value): Value {
  val from63_ = given62_
  val parts = Js.get(from63_, Js.text("parts"))
  val href = Js.get(from63_, Js.text("href"))
  val about = Js.get(from63_, Js.text("line"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("found")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("found-title"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))))), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to about), Js.list())))
}

private fun everyWord(given64_: Value): Value {
  val from65_ = given64_
  val words = Js.get(from65_, Js.text("words"))
  val search = Js.get(from65_, Js.text("search"))
  return Js.list(Js.both(Js.not(Js.get(search, Js.text("asked"))), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("search.fullHint"))), Js.list()) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.same(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(words, Js.text("search.fullEmpty"))) }), Js.both(Js.more(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(Js.map(Js.get(search, Js.text("found")), fun(item0_: Value, item1_: Value): Value {
    return foundPost(item0_)
  }))) }), Js.both(Js.get(search, Js.text("hasMore")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "text" to Js.get(words, (if (Js.get(search, Js.text("loadingMore")).truthy()) Js.text("common.loading") else Js.text("longPost.showMore"))), "disabled" to Js.get(search, Js.text("loadingMore")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadMore"), "with" to Js.list())))), Js.list()) }))
}

private fun quickly(state: Value): Value {
  val from66_ = state
  val words = Js.get(from66_, Js.text("words"))
  val search = Js.get(from66_, Js.text("search"))
  val foundPosts = Js.get(from66_, Js.text("foundPosts"))
  return Js.list(Js.both(Js.get(search, Js.text("replies")), { Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("feed.repliesTitle"))), Js.list()) }), Js.both(Js.get(search, Js.text("replies")), { (if (Js.get(Js.get(search, Js.text("replies")), Js.text("length")).truthy()) Js.map(Js.get(search, Js.text("replies")), fun(one: Value, unused1_: Value): Value {
    return foundReply(one, words)
  }) else nothing(Js.get(words, Js.text("feed.noReplyMatches")))) }), Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("panel-title"), "text" to Js.get(words, Js.text("feed.peopleTitle"))), Js.list()), (if (Js.get(Js.get(search, Js.text("people")), Js.text("length")).truthy()) Js.map(Js.get(search, Js.text("people")), fun(item0_: Value, item1_: Value): Value {
    return foundPerson(item0_)
  }) else Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("feed.noUserMatches"))), Js.list())))), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("feed.postsTitle"))), Js.list()), (if (Js.get(foundPosts, Js.text("length")).truthy()) Js.map(foundPosts, fun(post: Value, index: Value): Value {
    return card(post, Js.obj("index" to index, "toggle" to Js.nothing(), "fresh" to Js.no()), state)
  }) else nothing(Js.get(words, Js.text("render.noPosts")))))
}

private fun results(state: Value): Value {
  val from67_ = state
  val words = Js.get(from67_, Js.text("words"))
  val search = Js.get(from67_, Js.text("search"))
  return Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, (if (Js.get(search, Js.text("full")).truthy()) Js.text("modules.label.search") else Js.text("feed.searchResults")))), Js.list()), Js.both(Js.get(search, Js.text("asked")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(search, Js.text("title"))), Js.list()) }), Js.both(Js.get(search, Js.text("asked")), { Js.map(Js.get(search, Js.text("choices")), fun(item0_: Value, item1_: Value): Value {
    return choices(item0_)
  }) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.get(search, Js.text("full")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("found-title"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(search, Js.text("classic"))))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("text-link"), "text" to Js.get(words, Js.text("search.fullClassic"))), Js.list()))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("loading")), { nothing(Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(search, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.retry")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list())))), Js.list()))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("ready")), { (if (Js.get(search, Js.text("full")).truthy()) everyWord(state) else quickly(state)) }))
}

private fun online(given68_: Value): Value {
  val from69_ = given68_
  val words = Js.get(from69_, Js.text("words"))
  val here = Js.get(from69_, Js.text("online"))
  val wide = Js.get(from69_, Js.text("wide"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (wide.truthy()) Js.text("online online-corner") else Js.text("online"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("online-title")), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("online.heading"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("online-count"), "text" to Js.get(here, Js.text("count"))), Js.list()))), Js.el(Js.text("p"), Js.obj("class" to Js.text("online-note"), "text" to Js.get(words, Js.text("online.note"))), Js.list()), Js.map(Js.get(here, Js.text("groups")), fun(given70_: Value, unused1_: Value): Value {
    val from71_ = given70_
    val heading = Js.get(from71_, Js.text("heading"))
    val names = Js.get(from71_, Js.text("names"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("online-group")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to heading), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("online-names")), Js.list(Js.map(names, fun(name: Value, unused1_: Value): Value {
      return Js.el(Js.text("button"), Js.obj("class" to Js.text("online-name"), "text" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.glue(Js.list(Js.text("/users/"), name))))))), Js.list())
    })))))
  }), Js.both(Js.get(here, Js.text("more")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(here, Js.text("more"))), Js.list()) })))
}

private fun footer(given72_: Value): Value {
  val from73_ = given72_
  val words = Js.get(from73_, Js.text("words"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("footer")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(words, Js.text("shell.footer"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("footer-links")), Js.list(Js.map(FOOTER(), fun(given74_: Value, unused1_: Value): Value {
    val from75_ = given74_
    val word = Js.get(from75_, Js.text("word"))
    val href = Js.get(from75_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("footer-link"), "text" to Js.get(words, word), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list())
  })))))
}

private fun content(state: Value): Value {
  val from76_ = state
  val words = Js.get(from76_, Js.text("words"))
  val board = Js.get(from76_, Js.text("board"))
  if (Js.get(state, Js.text("thread")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(Js.both(Js.get(state, Js.text("trouble")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("trouble"), "text" to Js.get(state, Js.text("trouble"))), Js.list()) }), page(state), footer(state)))
  }
  if (Js.get(state, Js.text("search")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(Js.both(Js.get(state, Js.text("trouble")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("trouble"), "text" to Js.get(state, Js.text("trouble"))), Js.list()) }), results(state), footer(state)))
  }
  val here = Js.find(Js.get(state, Js.text("boards")), fun(given77_: Value, unused1_: Value): Value {
    val from78_ = given77_
    val id = Js.get(from78_, Js.text("id"))
    return Js.same(id, board)
  })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(Js.both(Js.get(state, Js.text("trouble")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("trouble"), "text" to Js.get(state, Js.text("trouble"))), Js.list()) }), (if (here.truthy()) Js.list(tabs(state), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(here, Js.text("label"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(here, Js.text("blurb"))), Js.list()), Js.both(Js.different(board, Js.text("suggestions")), { views(state) })) else Js.el(Js.text("div"), Js.obj("class" to Js.text("opening")), Js.list(introduction(state), door(state), Js.el(Js.text("div"), Js.obj("class" to Js.text("list-top")), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(words, Js.text("feed.recentActivity"))), Js.list()), views(state)))))), posts_(state), Js.both(Js.both(Js.not(Js.get(state, Js.text("wide"))), { Js.get(state, Js.text("online")) }), { online(state) }), footer(state)))
}

private fun entry(letter: Value, label: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.both(letter, { icon(letter) }), label))
}

private fun places(given79_: Value): Value {
  val from80_ = given79_
  val words = Js.get(from80_, Js.text("words"))
  val boards = Js.get(from80_, Js.text("boards"))
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("menu-row")), Js.list(Js.map(PLACES(), fun(given81_: Value, unused1_: Value): Value {
    val from82_ = given81_
    val letter = Js.get(from82_, Js.text("icon"))
    val word = Js.get(from82_, Js.text("word"))
    val href = Js.get(from82_, Js.text("href"))
    return entry(letter, Js.get(words, word), href)
  }))), Js.el(Js.text("p"), Js.obj("class" to Js.text("menu-title"), "text" to Js.get(words, Js.text("nav.boards"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("menu-row")), Js.list(Js.map(boards, fun(given83_: Value, unused1_: Value): Value {
    val from84_ = given83_
    val id = Js.get(from84_, Js.text("id"))
    val label = Js.get(from84_, Js.text("label"))
    return entry(Js.nothing(), label, Js.glue(Js.list(Js.text("/c/"), id)))
  }))))
}

private fun languages(given85_: Value): Value {
  val from86_ = given85_
  val words = Js.get(from86_, Js.text("words"))
  val all = Js.get(from86_, Js.text("languages"))
  val language = Js.get(from86_, Js.text("language"))
  return Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("menu-title"), "text" to Js.get(words, Js.text("language.label"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("menu-row")), Js.list(Js.map(all, fun(given87_: Value, unused1_: Value): Value {
    val from88_ = given87_
    val code = Js.get(from88_, Js.text("code"))
    val name = Js.get(from88_, Js.text("name"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(code, language).truthy()) Js.text("menu-item picked") else Js.text("menu-item")), "text" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("setLanguage"), "with" to Js.list(code))))), Js.list())
  }))))
}

private fun panel(state: Value): Value {
  val from89_ = state
  val menu = Js.get(from89_, Js.text("menu"))
  if (Js.both(Js.both(Js.different(menu, Js.text("browse")), { Js.different(menu, Js.text("language")) }), { Js.different(menu, Js.text("more")) }).truthy()) {
    return Js.nothing()
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("menu-panel")), Js.list(Js.both(Js.different(menu, Js.text("language")), { places(state) }), Js.both(Js.different(menu, Js.text("browse")), { languages(state) })))
}

private fun brand(given90_: Value): Value {
  val from91_ = given90_
  val words = Js.get(from91_, Js.text("words"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("brand"), "aria-label" to Js.get(words, Js.text("shell.brandHome")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(HOME()))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("brand-mark")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("brand-letter"), "text" to Js.get(ICONS(), Js.text("mark"))), Js.list()))), Js.el(Js.text("span"), Js.obj("text" to Js.get(words, Js.text("shell.brand"))), Js.list())))
}

private fun theme(given92_: Value): Value {
  val from93_ = given92_
  val words = Js.get(from93_, Js.text("words"))
  val dark = Js.get(from93_, Js.text("dark"))
  val name = Js.get(words, (if (dark.truthy()) Js.text("theme.switchToLight") else Js.text("theme.switchToDark")))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary icon-button header-icon"), "aria-label" to name, "title" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchTheme"), "with" to Js.list())))), Js.list(icon((if (dark.truthy()) Js.get(ICONS(), Js.text("moon")) else Js.get(ICONS(), Js.text("sun"))))))
}

private fun header(state: Value): Value {
  val from94_ = state
  val words = Js.get(from94_, Js.text("words"))
  val wide = Js.get(from94_, Js.text("wide"))
  return Js.el(Js.text("header"), Js.obj("class" to Js.text("header")), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("header-row") else Js.text("header-row header-row-narrow"))), Js.list(Js.both(Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("search")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "text" to Js.get(words, Js.text("common.back")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("back"), "with" to Js.list())))), Js.list()) }), brand(state), (if (wide.truthy()) findBox(state) else Js.el(Js.text("div"), Js.obj("class" to Js.text("grow")), Js.list())), theme(state), Js.both(wide, { Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("nav.browse")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("browse")))))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.signIn")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "title" to Js.get(words, Js.text("language.label")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("language")))))), Js.list(icon(Js.get(ICONS(), Js.text("languages"))), Js.get(Js.find(Js.get(state, Js.text("languages")), fun(given95_: Value, unused1_: Value): Value {
    val from96_ = given95_
    val code = Js.get(from96_, Js.text("code"))
    return Js.same(code, Js.get(state, Js.text("language")))
  }), Js.text("name"))))) }))), Js.both(Js.not(wide), { Js.el(Js.text("div"), Js.obj("class" to Js.text("header-search")), Js.list(findBox(state))) })))
}

private fun barItem(letter: Value, label: Value, picked: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-item bar-picked") else Js.text("bar-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to letter), Js.list()), label))
}

private fun bar(given97_: Value): Value {
  val from98_ = given97_
  val words = Js.get(from98_, Js.text("words"))
  val board = Js.get(from98_, Js.text("board"))
  val thread = Js.get(from98_, Js.text("thread"))
  val search = Js.get(from98_, Js.text("search"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("bar"), "aria-label" to Js.get(words, Js.text("shell.mobileNav"))), Js.list(barItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("shell.home")), Js.both(Js.both(Js.same(board, Js.nothing()), { Js.not(thread) }), { Js.not(search) }), HOME()), barItem(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.no(), Js.text("/mine")), barItem(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("shell.alertsShort")), Js.no(), Js.text("/notifications")), barItem(Js.get(ICONS(), Js.text("logout")), Js.get(words, Js.text("shell.signIn")), Js.no(), SIGN_IN()), Js.el(Js.text("button"), Js.obj("class" to Js.text("bar-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("more")))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("bar-mark")), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to Js.get(ICONS(), Js.text("dots"))), Js.list()), Js.get(words, Js.text("nav.more"))))))
}

private fun warning(given99_: Value): Value {
  val from100_ = given99_
  val words = Js.get(from100_, Js.text("words"))
  val leaving = Js.get(from100_, Js.text("leaving"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to Js.get(words, Js.text("safety.linkWarningTitle"))), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("panel-title"), "text" to Js.get(words, Js.text("safety.linkWarningTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("text" to Js.get(words, Js.text("safety.linkWarningBody"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("code bold"), "text" to leaving), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "text" to Js.get(words, Js.text("safety.linkWarningBack")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button danger"), "text" to Js.get(words, Js.text("safety.linkWarningContinue")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goOn"), "with" to Js.list())))), Js.list())))))))
}

private fun lightbox(given101_: Value): Value {
  val from102_ = given101_
  val words = Js.get(from102_, Js.text("words"))
  val picture = Js.get(from102_, Js.text("picture"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("cover-picture"), "src" to picture, "alt" to Js.get(words, Js.text("shell.lightbox")), "data-fit" to Js.text("whole")), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list())))
}

private fun SHORTCUTS(): Value {
  return Js.list(Js.text("ux.keysHome"), Js.text("ux.keysSearch"), Js.text("ux.keysHelp"), Js.text("shortcuts.posts"), Js.text("shortcuts.close"))
}

private fun shortcuts(given103_: Value): Value {
  val from104_ = given103_
  val words = Js.get(from104_, Js.text("words"))
  val keysOn = Js.get(from104_, Js.text("keysOn"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to Js.get(words, Js.text("shortcuts.title"))), Js.list(Js.el(Js.text("h2"), Js.obj("class" to Js.text("panel-title"), "text" to Js.get(words, Js.text("shortcuts.title"))), Js.list()), Js.map(SHORTCUTS(), fun(key: Value, unused1_: Value): Value {
    return Js.el(Js.text("p"), Js.obj("text" to Js.get(words, key)), Js.list())
  }), Js.el(Js.text("button"), Js.obj("class" to Js.text("check"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchKeys"), "with" to Js.list())))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (keysOn.truthy()) Js.text("check-box check-on") else Js.text("check-box"))), Js.list(Js.both(keysOn, { Js.el(Js.text("span"), Js.obj("text" to Js.text("✓")), Js.list()) }))), Js.get(words, Js.text("ux.keysToggle")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "text" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list())))))
}

fun posts(state: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("screen"), "dir" to (if (Js.get(state, Js.text("rightToLeft")).truthy()) Js.text("rtl") else Js.text("ltr"))), Js.list(header(state), Js.both(Js.get(state, Js.text("announcement")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("announcement"), "text" to Js.get(state, Js.text("announcement"))), Js.list()) }), Js.both(Js.get(state, Js.text("wide")), { panel(state) }), Js.el(Js.text("main"), Js.obj("class" to (if (Js.get(state, Js.text("wide")).truthy()) Js.text("page") else Js.text("page page-narrow"))), Js.list(content(state))), Js.both(Js.both(Js.get(state, Js.text("wide")), { Js.get(state, Js.text("online")) }), { online(state) }), Js.both(Js.not(Js.get(state, Js.text("wide"))), { panel(state) }), Js.both(Js.not(Js.get(state, Js.text("wide"))), { bar(state) }), Js.both(Js.get(state, Js.text("leaving")), { warning(state) }), Js.both(Js.get(state, Js.text("help")), { shortcuts(state) }), Js.both(Js.get(state, Js.text("picture")), { lightbox(state) })))
}

val STYLES = listOf<Rule>(
  Rule("screen", "", Style(row = false, grow = 1f, background = 0xf7efdcffL to 0x131b27ffL, color = 0x24364affL to 0xe8e4d8ffL, fontSize = 16f, lineHeight = 1.6f, dotGap = 12f, dotSize = 1.2f, dotColor = 0xcfbf9cffL to 0x26344affL)),
  Rule("page", "", Style(row = false, scroll = true, paddingTop = 42.4f, paddingRight = 16f, paddingBottom = 64f, paddingLeft = 16f, grow = 1f)),
  Rule("page-narrow", "", Style(paddingTop = 23.2f, paddingRight = 10f, paddingBottom = 40f, paddingLeft = 10f)),
  Rule("column", "", Style(row = false, centered = true, gap = 16f, maxWidth = 780f)),
  Rule("grow", "", Style(grow = 1f)),
  Rule("icon", "", Style(fontSize = 18f, lineHeight = 1.1f, weight = 400f, font = "Wempos Forum Icons")),
  Rule("muted", "", Style(color = 0x52606fffL to 0xa4aebaffL)),
  Rule("small", "", Style(fontSize = 13.6f)),
  Rule("bold", "", Style(weight = 700f)),
  Rule("center", "", Style(textAlign = "center")),
  Rule("heading", "", Style(fontSize = 24f, weight = 700f)),
  Rule("page-heading", "", Style(fontSize = 37.6f, lineHeight = 1.2f, weight = 700f, letterSpacing = -0.035f)),
  Rule("code-404", "", Style(color = 0xc65343ffL to 0xc45744ffL, fontSize = 120f, lineHeight = 1f, weight = 700f, letterSpacing = 0.04f)),
  Rule("code-404-narrow", "", Style(fontSize = 75.2f)),
  Rule("home-link", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f, decoration = "underline")),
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
  Rule("header-icon", "", Style(minHeight = 44f)),
  Rule("button-open", "", Style(borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, dashed = false)),
  Rule("small-button", "", Style(fontSize = 14.4f)),
  Rule("header", "", Style(row = false, background = 0xfffaf0ffL to 0x1d2836ffL, edge = "bottom", edgeWidth = 3f, edgeColor = 0xa79a7affL to 0xa79a7affL, edgeDashed = true)),
  Rule("header-row", "", Style(row = true, gap = 12.8f, paddingTop = 16f, paddingRight = 16f, paddingBottom = 16f, paddingLeft = 16f, align = "center")),
  Rule("header-row-narrow", "", Style(paddingTop = 8f, paddingRight = 10f, paddingBottom = 10.4f, paddingLeft = 10f)),
  Rule("header-search", "", Style(paddingTop = 0f, paddingRight = 10f, paddingBottom = 8f, paddingLeft = 10f)),
  Rule("search", "", Style(row = true, gap = 8f, align = "center")),
  Rule("box", "", Style(row = false, paddingTop = 6.4f, paddingRight = 12.8f, paddingBottom = 6.4f, paddingLeft = 12.8f, minHeight = 44.8f, justify = "center", background = 0xfffdf8ffL to 0x232f40ffL, color = 0x24364affL to 0xe8e4d8ffL, borderColor = 0x9a9d82ffL to 0x4e5e74ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 7.2f, radiusBottomRight = 7.2f, radiusBottomLeft = 7.2f, lineHeight = 1.4f, dashed = false)),
  Rule("filter", "", Style(row = false, gap = 5.6f)),
  Rule("brand", "", Style(row = true, gap = 9.6f, align = "center", fontSize = 17.92f, weight = 700f)),
  Rule("brand-mark", "", Style(row = true, width = 34.4f, height = 34.4f, align = "center", justify = "center", background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, borderColor = 0x24364affL to 0x33240dffL, borderWidth = 2f, radiusTopLeft = 15.2f, radiusTopRight = 19.2f, radiusBottomRight = 17.6f, radiusBottomLeft = 16.8f, tilt = -5f, dashed = false)),
  Rule("brand-letter", "", Style(fontSize = 19.2f, lineHeight = 1f, weight = 400f, font = "Wempos Forum Icons")),
  Rule("announcement", "", Style(paddingTop = 8f, paddingRight = 20f, paddingBottom = 8f, paddingLeft = 20f, background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, weight = 700f, textAlign = "center")),
  Rule("menu-panel", "", Style(row = false, scroll = true, gap = 6.4f, paddingTop = 12f, paddingRight = 16f, paddingBottom = 12f, paddingLeft = 16f, maxHeight = 384f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, dashed = false)),
  Rule("menu-row", "", Style(row = true, wrap = true, gap = 4.8f)),
  Rule("menu-title", "", Style(paddingTop = 4.8f, paddingRight = 12f, paddingBottom = 0f, paddingLeft = 12f, color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f, weight = 700f)),
  Rule("menu", "", Style(row = false, paddingTop = 4.8f, paddingRight = 4.8f, paddingBottom = 4.8f, paddingLeft = 4.8f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 9.6f, radiusTopRight = 9.6f, radiusBottomRight = 9.6f, radiusBottomLeft = 9.6f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f, dashed = false)),
  Rule("menu-item", "", Style(row = true, gap = 8.8f, paddingTop = 0f, paddingRight = 12f, paddingBottom = 0f, paddingLeft = 12f, minHeight = 40f, align = "center", color = 0x334a3affL to 0xc9e4cdffL, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, weight = 700f)),
  Rule("menu-item", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("bar", "", Style(row = true, background = 0xfffaf0ffL to 0x1d2836ffL, edge = "top", edgeWidth = 2f, edgeColor = 0x24364affL to 0xe8e4d8ffL, edgeDashed = false)),
  Rule("bar-item", "", Style(row = false, gap = 4f, paddingTop = 0f, paddingRight = 0f, paddingBottom = 6.4f, paddingLeft = 0f, minHeight = 57.6f, grow = 1f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 11.52f, lineHeight = 1.3f, weight = 700f)),
  Rule("bar-picked", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL)),
  Rule("bar-mark", "", Style(width = 30.4f, height = 3.2f)),
  Rule("bar-mark-picked", "", Style(background = 0x397357ffL to 0x378255ffL)),
  Rule("bar-icon", "", Style(fontSize = 24f)),
  Rule("opening", "", Style(row = false, gap = 25.6f)),
  Rule("list-top", "", Style(row = false, gap = 19.2f)),
  Rule("intro", "", Style(row = false, gap = 16f, paddingTop = 27.2f, paddingRight = 27.2f, paddingBottom = 27.2f, paddingLeft = 27.2f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0x687f5fffL to 0x687f5fffL, borderWidth = 2f, radiusTopLeft = 18.4f, radiusTopRight = 12f, radiusBottomRight = 16f, radiusBottomLeft = 9.6f, shadowX = 5f, shadowY = 6f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, tilt = -0.25f, shadowBlur = 0f, dashed = false, ruleGap = 31.68f, ruleWidth = 0.64f, ruleColor = 0x5b7c5b1fL to 0x5b7c5b1fL)),
  Rule("intro-narrow", "", Style(paddingTop = 18.4f, paddingRight = 18.4f, paddingBottom = 18.4f, paddingLeft = 18.4f, tilt = -0.15f)),
  Rule("tape", "", Style(row = true, width = 88f, height = 21.6f, justify = "between", background = 0xf3cf67b8L to 0xf3cf67b8L, floats = true, top = -12.8f, left = 22.4f, tilt = -3f)),
  Rule("tape-end", "", Style(width = 1f, background = 0xd3a954ffL to 0xd3a954ffL)),
  Rule("intro-title", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 44f, lineHeight = 1.15f, weight = 700f, letterSpacing = -0.045f)),
  Rule("intro-title-narrow", "", Style(fontSize = 32f)),
  Rule("intro-text", "", Style(color = 0x334a3affL to 0xc9e4cdffL, fontSize = 17.28f, lineHeight = 1.85f)),
  Rule("tags", "", Style(row = true, wrap = true, gap = 8.8f, paddingTop = 0f, paddingRight = 48f, paddingBottom = 0f, paddingLeft = 0f)),
  Rule("tag", "", Style(paddingTop = 4f, paddingRight = 11.2f, paddingBottom = 4f, paddingLeft = 11.2f, background = 0xe7efd9ffL to 0x253c30ffL, color = 0x2d573fffL to 0xd7ecd9ffL, borderColor = 0x667c61ffL to 0x667c61ffL, borderWidth = 1f, radiusTopLeft = 7.2f, radiusTopRight = 12f, radiusBottomRight = 6.4f, radiusBottomLeft = 11.2f, fontSize = 14.4f, weight = 700f, dashed = false)),
  Rule("tag-red", "", Style(background = 0xf5d5c5ffL to 0x41201fffL, color = 0x842f27ffL to 0xf4b0a4ffL, borderColor = 0x9d5749ffL to 0x9d5749ffL, borderWidth = 1f, tilt = 1.4f, dashed = false)),
  Rule("tag-yellow", "", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, tilt = -1f)),
  Rule("doodle", "", Style(color = 0xc65343ffL to 0xc45744ffL, fontSize = 23.2f, weight = 700f, floats = true, right = 19.2f, bottom = 16f, tilt = 8f)),
  Rule("panel", "", Style(row = false, gap = 18.4f, paddingTop = 23.2f, paddingRight = 23.2f, paddingBottom = 23.2f, paddingLeft = 23.2f, align = "start", background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f, dashed = false)),
  Rule("panel-narrow", "", Style(gap = 16f, paddingTop = 16.8f, paddingRight = 16.8f, paddingBottom = 16.8f, paddingLeft = 16.8f)),
  Rule("panel-title", "", Style(fontSize = 24f, weight = 700f, letterSpacing = -0.025f)),
  Rule("panel-button", "", Style(minHeight = 44f)),
  Rule("tabs", "", Style(row = true, wrap = true, gap = 6.4f)),
  Rule("tab", "", Style(paddingTop = 7.2f, paddingRight = 16f, paddingBottom = 7.2f, paddingLeft = 16f, color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, weight = 700f, dashed = false)),
  Rule("views", "", Style(row = true, wrap = true, gap = 5.6f)),
  Rule("view", "", Style(row = true, paddingTop = 4f, paddingRight = 12.8f, paddingBottom = 4f, paddingLeft = 12.8f, align = "center", color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 19.2f, radiusTopRight = 19.2f, radiusBottomRight = 19.2f, radiusBottomLeft = 19.2f, fontSize = 14.4f, weight = 700f, dashed = false)),
  Rule("view-narrow", "", Style(minHeight = 46.4f)),
  Rule("picked", "", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x33240dffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, dashed = false)),
  Rule("hit", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, color = 0x24364affL to 0xe8e4d8ffL, weight = 700f)),
  Rule("found", "", Style(row = false, align = "start")),
  Rule("found-title", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f)),
  Rule("check", "", Style(row = true, gap = 9.6f, align = "center")),
  Rule("check-box", "", Style(row = true, width = 24f, height = 24f, align = "center", justify = "center", background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 4.8f, radiusTopRight = 4.8f, radiusBottomRight = 4.8f, radiusBottomLeft = 4.8f, lineHeight = 1f, dashed = false)),
  Rule("check-on", "", Style(background = 0x397357ffL to 0x378255ffL, color = 0xffffffffL to 0xffffffffL)),
  Rule("empty", "", Style(row = false, gap = 16f, paddingTop = 48f, paddingRight = 16f, paddingBottom = 48f, paddingLeft = 16f, align = "center", color = 0x52606fffL to 0xa4aebaffL, textAlign = "center")),
  Rule("trouble", "", Style(paddingTop = 9.6f, paddingRight = 14.4f, paddingBottom = 9.6f, paddingLeft = 14.4f, background = 0xf5d5c5ffL to 0x41201fffL, color = 0x842f27ffL to 0xf4b0a4ffL, radiusTopLeft = 8.8f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 8.8f)),
  Rule("older", "", Style(centered = true, maxWidth = 320f)),
  Rule("end", "", Style(row = true, wrap = true, gap = 16f, paddingTop = 8f, paddingRight = 0f, paddingBottom = 8f, paddingLeft = 0f, align = "center", justify = "center", color = 0x52606fffL to 0xa4aebaffL)),
  Rule("card", "", Style(row = false, gap = 16f, paddingTop = 21.6f, paddingRight = 21.6f, paddingBottom = 21.6f, paddingLeft = 21.6f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f, dashed = false, edge = "left", edgeWidth = 6f, edgeColor = 0x7d9b66ffL to 0x7d9b66ffL, edgeDashed = false)),
  Rule("card-hidden", "", Style(background = 0xe5d7bcffL to 0x0c1219ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, dashed = true)),
  Rule("strip-new", "", Style(edge = "left", edgeWidth = 6f, edgeColor = 0xc65343ffL to 0xc45744ffL, edgeDashed = false)),
  Rule("strip-green", "", Style(edge = "left", edgeWidth = 6f, edgeColor = 0x7d9b66ffL to 0x7d9b66ffL, edgeDashed = false)),
  Rule("strip-orange", "", Style(edge = "left", edgeWidth = 6f, edgeColor = 0xd48764ffL to 0xd48764ffL, edgeDashed = false)),
  Rule("strip-blue", "", Style(edge = "left", edgeWidth = 6f, edgeColor = 0x6d9ba4ffL to 0x6d9ba4ffL, edgeDashed = false)),
  Rule("card-here", "", Style(borderColor = 0xc65343ffL to 0xc45744ffL, borderWidth = 2f, dashed = false, edge = "left", edgeWidth = 6f, edgeColor = 0xc65343ffL to 0xc45744ffL, edgeDashed = false)),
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
  Rule("pinned", "", Style(color = 0xe9d9a7ffL to 0xd8b74affL)),
  Rule("notice", "", Style(paddingTop = 5.6f, paddingRight = 9.6f, paddingBottom = 5.6f, paddingLeft = 9.6f, background = 0xf5d5c5ffL to 0x41201fffL, color = 0x842f27ffL to 0xf4b0a4ffL, radiusTopLeft = 4.8f, radiusTopRight = 4.8f, radiusBottomRight = 4.8f, radiusBottomLeft = 4.8f, fontSize = 14.72f)),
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
  Rule("code-block", "", Style(paddingTop = 9.6f, paddingRight = 12f, paddingBottom = 9.6f, paddingLeft = 12f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f, dashed = false)),
  Rule("code", "", Style(fontSize = 14.4f, font = "monospace")),
  Rule("list", "", Style(row = false, gap = 3.2f, paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 12.8f)),
  Rule("list-item", "", Style(row = true, gap = 9.6f)),
  Rule("quote", "", Style(row = true, background = 0xe7efd9ffL to 0x253c30ffL, radiusTopLeft = 0f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 0f)),
  Rule("quote-strip", "", Style(width = 4f, background = 0xcbbd9fffL to 0x3d4d61ffL)),
  Rule("quote-text", "", Style(row = false, paddingTop = 5.6f, paddingRight = 14.4f, paddingBottom = 5.6f, paddingLeft = 14.4f, grow = 1f)),
  Rule("pictures", "", Style(row = true, wrap = true, gap = 8f, align = "start")),
  Rule("picture-button", "", Style(minHeight = 48f, maxHeight = 352f)),
  Rule("picture", "", Style(maxHeight = 352f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, dashed = false)),
  Rule("waiting", "", Style(row = true, gap = 6.4f, paddingTop = 5.6f, paddingRight = 11.2f, paddingBottom = 5.6f, paddingLeft = 11.2f, align = "center", borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, fontSize = 13.6f, dashed = false)),
  Rule("replies", "", Style(row = false, gap = 4.8f, paddingTop = 8.8f, paddingRight = 12f, paddingBottom = 8.8f, paddingLeft = 12f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 8.8f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("replies-title", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12.48f)),
  Rule("reply", "", Style(row = true, gap = 8f, align = "center", fontSize = 14.4f)),
  Rule("reply-name", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, weight = 700f)),
  Rule("reply-text", "", Style(grow = 1f, clamp = 1f)),
  Rule("reply-time", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12.48f)),
  Rule("poll", "", Style(row = false, gap = 4.8f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("poll-question", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, weight = 700f)),
  Rule("poll-row", "", Style(row = true, gap = 8f, align = "center")),
  Rule("poll-label", "", Style(maxWidth = 224f)),
  Rule("poll-bar", "", Style(clip = true, height = 10.4f, grow = 1f, background = 0xc8e2e9ffL to 0x2a3d52ffL, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("poll-fill", "", Style(height = 10.4f, background = 0x397357ffL to 0x378255ffL, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("poll-share", "", Style(width = 51.2f, color = 0x52606fffL to 0xa4aebaffL, textAlign = "end")),
  Rule("history", "", Style(row = false, gap = 8f, paddingTop = 12f, paddingRight = 12f, paddingBottom = 12f, paddingLeft = 12f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 8.8f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("history-version", "", Style(row = false)),
  Rule("new-chip", "", Style(paddingTop = 1f, paddingRight = 8f, paddingBottom = 1f, paddingLeft = 8f, background = 0xc65343ffL to 0xc45744ffL, color = 0xffffffffL to 0xffffffffL, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 12f, weight = 700f)),
  Rule("in-reply-to", "", Style(row = false, color = 0x245f49ffL to 0x7fd0a2ffL, fontSize = 14.4f, decoration = "underline")),
  Rule("three-lines", "", Style(clamp = 3f)),
  Rule("glance", "", Style(row = true, wrap = true, gap = 9.6f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 14.4f)),
  Rule("jumps", "", Style(row = false, gap = 8f, align = "start")),
  Rule("entries", "", Style(row = false, scroll = true, maxHeight = 288f, align = "start")),
  Rule("entry", "", Style(row = true, wrap = true, gap = 6.4f, paddingTop = 0f, paddingRight = 9.6f, paddingBottom = 0f, paddingLeft = 9.6f, minHeight = 32f, align = "center", radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("entry-here", "", Style(background = 0xe7efd9ffL to 0x253c30ffL)),
  Rule("news", "", Style(row = true, gap = 9.6f, align = "center", color = 0xc65343ffL to 0xc45744ffL, fontSize = 13.6f, weight = 700f)),
  Rule("news-line", "", Style(height = 2f, grow = 1f, background = 0xc65343ffL to 0xc45744ffL)),
  Rule("under", "", Style(row = true, gap = 9.6f, paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 22.4f)),
  Rule("under-line", "", Style(width = 3f, background = 0xcbbd9fffL to 0x3d4d61ffL)),
  Rule("under-replies", "", Style(row = false, gap = 11.2f, grow = 1f)),
  Rule("post-tag", "", Style(paddingTop = 2.4f, paddingRight = 9.6f, paddingBottom = 2.4f, paddingLeft = 9.6f, background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 13.6f, dashed = false)),
  Rule("suggested", "", Style(row = false, gap = 6.4f, paddingTop = 24f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 0f, align = "start")),
  Rule("suggested-post", "", Style(row = true, wrap = true, gap = 8f, align = "center")),
  Rule("buttons", "", Style(row = true, wrap = true, gap = 8.8f, align = "center")),
  Rule("heat-low", "", Style(color = 0x7a5200ffL to 0xf0c674ffL)),
  Rule("heat-medium", "", Style(color = 0x9a4313ffL to 0xf6a26bffL, weight = 700f)),
  Rule("heat-high", "", Style(color = 0xa11d1dffL to 0xff8f86ffL, weight = 800f)),
  Rule("online", "", Style(row = false, gap = 3.2f, paddingTop = 9.6f, paddingRight = 12f, paddingBottom = 9.6f, paddingLeft = 12f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, shadowX = 0f, shadowY = 6f, shadowColor = 0x00000033L to 0x00000033L, fontSize = 13.6f, shadowBlur = 18f, dashed = false)),
  Rule("online-corner", "", Style(width = 220f, floats = true, bottom = 16f, left = 16f)),
  Rule("online-title", "", Style(row = true, gap = 6.4f, align = "center", fontSize = 14.4f)),
  Rule("online-count", "", Style(color = 0x28583fffL to 0x2d6543ffL, fontSize = 12.8f, weight = 700f)),
  Rule("online-note", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12f)),
  Rule("online-group", "", Style(row = false)),
  Rule("online-names", "", Style(row = true, wrap = true, gap = 6.4f)),
  Rule("online-name", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f)),
  Rule("online-name", "hover", Style(decoration = "underline")),
  Rule("footer", "", Style(row = false, gap = 6.4f, paddingTop = 24f, paddingRight = 0f, paddingBottom = 24f, paddingLeft = 0f, align = "center", color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f)),
  Rule("footer-links", "", Style(row = true, wrap = true, gap = 14.4f, justify = "center")),
  Rule("footer-link", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, decoration = "underline")),
  Rule("cover", "", Style(row = false, gap = 16f, paddingTop = 24f, paddingRight = 24f, paddingBottom = 24f, paddingLeft = 24f, align = "center", justify = "center", background = 0x0c1219e6L to 0x0c1219e6L, floats = true, top = 0f, right = 0f, bottom = 0f, left = 0f)),
  Rule("warning", "", Style(maxWidth = 544f)),
  Rule("cover-picture", "", Style(grow = 1f)),
)
