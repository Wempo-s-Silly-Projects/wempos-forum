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

private fun BOARDS(): Value {
  return Js.list(Js.obj("id" to Js.nothing(), "label" to Js.text("everything")), Js.obj("id" to Js.text("general"), "label" to Js.text("general chatter")), Js.obj("id" to Js.text("game-dev"), "label" to Js.text("game dev stuff")), Js.obj("id" to Js.text("showcase"), "label" to Js.text("show & tell")), Js.obj("id" to Js.text("help"), "label" to Js.text("help & bugs")), Js.obj("id" to Js.text("suggestions"), "label" to Js.text("ideas & suggestions")), Js.obj("id" to Js.text("updates"), "label" to Js.text("forum news")), Js.obj("id" to Js.text("polls"), "label" to Js.text("polls")))
}

private fun LONG_POST(): Value {
  return Js.number(220.0)
}

private fun HOUR(): Value {
  return Js.number(60.0)
}

private fun DAY(): Value {
  return Js.multiply(Js.number(24.0), HOUR())
}

private fun WEEK(): Value {
  return Js.multiply(Js.number(7.0), DAY())
}

private fun shortAge(minutes: Value): Value {
  if (Js.less(minutes, Js.number(1.0)).truthy()) {
    return Js.text("now")
  }
  if (Js.less(minutes, HOUR()).truthy()) {
    return Js.glue(Js.list(Js.round(minutes), Js.text("m ago")))
  }
  if (Js.less(minutes, DAY()).truthy()) {
    return Js.glue(Js.list(Js.round(Js.divide(minutes, HOUR())), Js.text("h ago")))
  }
  if (Js.less(minutes, WEEK()).truthy()) {
    return Js.glue(Js.list(Js.round(Js.divide(minutes, DAY())), Js.text("d ago")))
  }
  return Js.glue(Js.list(Js.round(Js.divide(minutes, WEEK())), Js.text("w ago")))
}

private fun count(number: Value, one: Value, many: Value): Value {
  return Js.glue(Js.list(number, Js.text(" "), (if (Js.same(number, Js.number(1.0)).truthy()) one else many)))
}

private fun boardLabel(id: Value): Value {
  return Js.fallback(Js.get(Js.find(BOARDS(), fun(board: Value, unused1_: Value): Value {
    return Js.same(Js.get(board, Js.text("id")), id)
  }), Js.text("label")), { id })
}

private fun readable(body: Value): Value {
  val parts = Js.split(body, Js.text("||"))
  return Js.trim(Js.join(Js.map(parts, fun(part: Value, index: Value): Value {
    return (if (Js.both(Js.same(Js.remainder(index, Js.number(2.0)), Js.number(1.0)), { Js.less(index, Js.subtract(Js.get(parts, Js.text("length")), Js.number(1.0))) }).truthy()) Js.text("[spoiler]") else part)
  }), Js.text("")))
}

private fun boardChip(board: Value, current: Value): Value {
  val picked = Js.same(Js.get(board, Js.text("id")), current)
  return Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("chip "), (if (picked.truthy()) Js.text("chip-picked") else Js.text("")))), "text" to Js.get(board, Js.text("label")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openBoard"), "with" to Js.list(Js.get(board, Js.text("id"))))))), Js.list())
}

private fun byline(post: Value): Value {
  val name = Js.fallback(Js.get(Js.get(post, Js.text("author")), Js.text("username")), { Js.text("someone who left") })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("byline")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("avatar")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("avatar-letter"), "text" to Js.upper(Js.slice(name, Js.number(0.0), Js.number(1.0)))), Js.list()))), Js.el(Js.text("div"), Js.obj("class" to Js.text("who")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("name"), "text" to name), Js.list()), Js.both(Js.get(Js.get(post, Js.text("author")), Js.text("flair")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("quiet small"), "text" to Js.get(Js.get(post, Js.text("author")), Js.text("flair"))), Js.list()) }))), Js.el(Js.text("span"), Js.obj("class" to Js.text("quiet small"), "text" to Js.glue(Js.list(shortAge(Js.get(post, Js.text("minutesAgo"))), (if (Js.get(post, Js.text("editedAt")).truthy()) Js.text(", edited") else Js.text(""))))), Js.list())))
}

private fun postCard(post: Value, openPost: Value): Value {
  val open = Js.same(Js.get(post, Js.text("id")), openPost)
  val text = readable(Js.get(post, Js.text("body")))
  val long = Js.either(Js.more(Js.get(text, Js.text("length")), LONG_POST()), { Js.more(Js.get(Js.split(text, Js.text("\u000a")), Js.text("length")), Js.number(4.0)) })
  return Js.el(Js.text("article"), Js.obj("class" to Js.text("card")), Js.list(byline(post), Js.el(Js.text("p"), Js.obj("class" to (if (Js.either(open, { Js.not(long) }).truthy()) Js.text("body") else Js.text("body folded")), "text" to text), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("facts")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("tag"), "text" to boardLabel(Js.get(post, Js.text("board")))), Js.list()), Js.both(Js.get(post, Js.text("pinnedAt")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("tag pinned"), "text" to Js.text("pinned")), Js.list()) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("tag"), "text" to Js.text("locked")), Js.list()) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("quiet small"), "text" to count(Js.fallback(Js.get(post, Js.text("replyCount")), { Js.number(0.0) }), Js.text("reply"), Js.text("replies"))), Js.list()), Js.both(Js.more(Js.get(post, Js.text("likeCount")), Js.number(0.0)), { Js.el(Js.text("span"), Js.obj("class" to Js.text("quiet small"), "text" to count(Js.get(post, Js.text("likeCount")), Js.text("like"), Js.text("likes"))), Js.list()) }), Js.both(long, { Js.el(Js.text("button"), Js.obj("class" to Js.text("link"), "text" to (if (open.truthy()) Js.text("show less") else Js.text("read it all")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("togglePost"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list()) })))))
}

private fun list(state: Value): Value {
  if (Js.same(Js.get(state, Js.text("status")), Js.text("loading")).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.text("note quiet"), "text" to Js.text("getting the posts...")), Js.list())
  }
  if (Js.same(Js.get(state, Js.text("status")), Js.text("failed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("note")), Js.list(Js.el(Js.text("p"), Js.obj("text" to Js.glue(Js.list(Js.text("couldn't get the posts: "), Js.get(state, Js.text("message"))))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button"), "text" to Js.text("try again"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list())))), Js.list())))
  }
  if (Js.not(Js.get(Js.get(state, Js.text("posts")), Js.text("length"))).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.text("note quiet"), "text" to Js.text("no posts here yet. start the conversation!")), Js.list())
  }
  return Js.list(Js.map(Js.get(state, Js.text("posts")), fun(post: Value, unused1_: Value): Value {
    return postCard(post, Js.get(state, Js.text("openPost")))
  }), Js.both(Js.get(state, Js.text("hasMore")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button"), "text" to (if (Js.get(state, Js.text("loadingMore")).truthy()) Js.text("getting more...") else Js.text("show more posts")), "disabled" to Js.get(state, Js.text("loadingMore")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadMore"), "with" to Js.list())))), Js.list()) }))
}

fun posts(state: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("screen")), Js.list(Js.el(Js.text("header"), Js.obj("class" to Js.text("top")), Js.list(Js.el(Js.text("h1"), Js.obj("class" to Js.text("title"), "text" to Js.text("Wempo's Forum")), Js.list()), Js.el(Js.text("nav"), Js.obj("class" to Js.text("chips")), Js.list(Js.map(BOARDS(), fun(board: Value, unused1_: Value): Value {
    return boardChip(board, Js.fallback(Js.get(state, Js.text("board")), { Js.nothing() }))
  }))))), Js.el(Js.text("main"), Js.obj("class" to Js.text("page")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(list(state)))))))
}

val STYLES = listOf<Rule>(
  Rule("screen", Style(row = false, grow = 1f, background = 0xf7efdcffL to 0x131b27ffL, color = 0x24364affL to 0xe8e4d8ffL, fontSize = 16f)),
  Rule("top", Style(row = false, gap = 10f, paddingTop = 14f, paddingRight = 16f, paddingBottom = 14f, paddingLeft = 16f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f)),
  Rule("title", Style(fontSize = 24f, weight = 700f)),
  Rule("chips", Style(row = true, wrap = true, gap = 8f)),
  Rule("chip", Style(paddingTop = 5f, paddingRight = 12f, paddingBottom = 5f, paddingLeft = 12f, background = 0xf7efdcffL to 0x131b27ffL, color = 0x24364affL to 0xe8e4d8ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radius = 16f, fontSize = 14f)),
  Rule("chip-picked", Style(background = 0x397357ffL to 0x378255ffL, color = 0xffffffffL to 0xffffffffL, borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 1f)),
  Rule("page", Style(row = false, scroll = true, paddingTop = 16f, paddingRight = 16f, paddingBottom = 16f, paddingLeft = 16f, grow = 1f)),
  Rule("column", Style(row = false, centered = true, gap = 12f, maxWidth = 720f)),
  Rule("note", Style(row = false, gap = 12f, paddingTop = 48f, paddingRight = 16f, paddingBottom = 48f, paddingLeft = 16f, align = "center", textAlign = "center")),
  Rule("card", Style(row = false, gap = 10f, paddingTop = 14f, paddingRight = 16f, paddingBottom = 14f, paddingLeft = 16f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radius = 12f)),
  Rule("byline", Style(row = true, gap = 10f, align = "center")),
  Rule("avatar", Style(row = true, width = 38f, height = 38f, align = "center", justify = "center", background = 0x397357ffL to 0x378255ffL, radius = 19f)),
  Rule("avatar-letter", Style(color = 0xffffffffL to 0xffffffffL, weight = 700f)),
  Rule("who", Style(row = false, grow = 1f)),
  Rule("name", Style(weight = 700f)),
  Rule("quiet", Style(color = 0x52606fffL to 0xa4aebaffL)),
  Rule("small", Style(fontSize = 13f)),
  Rule("folded", Style(clamp = 4f)),
  Rule("facts", Style(row = true, wrap = true, gap = 10f, align = "center")),
  Rule("tag", Style(paddingTop = 2f, paddingRight = 9f, paddingBottom = 2f, paddingLeft = 9f, background = 0xf7efdcffL to 0x131b27ffL, color = 0x52606fffL to 0xa4aebaffL, radius = 9f, fontSize = 13f)),
  Rule("pinned", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24364affL to 0x24364affL)),
  Rule("link", Style(paddingTop = 2f, paddingRight = 0f, paddingBottom = 2f, paddingLeft = 0f, color = 0x245f49ffL to 0x7fd0a2ffL, fontSize = 14f, weight = 700f)),
  Rule("button", Style(paddingTop = 9f, paddingRight = 16f, paddingBottom = 9f, paddingLeft = 16f, background = 0x397357ffL to 0x378255ffL, color = 0xffffffffL to 0xffffffffL, radius = 10f, weight = 700f, textAlign = "center")),
)
