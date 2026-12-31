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

package wempiler.screens.posts

import wempiler.Js
import wempiler.Rule
import wempiler.Style
import wempiler.Value

private fun ICONS(): Value {
  return Js.obj("home" to Js.text(""), "list" to Js.text(""), "bell" to Js.text(""), "logout" to Js.text(""), "dots" to Js.text(""), "sun" to Js.text(""), "moon" to Js.text(""), "magnifier" to Js.text(""), "mark" to Js.text(""), "lightbulb" to Js.text(""), "trophy" to Js.text(""), "scroll" to Js.text(""), "tag" to Js.text(""), "thumbUp" to Js.text(""), "thumbDown" to Js.text(""), "eye" to Js.text(""), "chat" to Js.text(""), "open" to Js.text(""), "link" to Js.text(""), "pin" to Js.text(""), "image" to Js.text(""), "lock" to Js.text(""), "languages" to Js.text(""), "poll" to Js.text(""), "person" to Js.text(""), "back" to Js.text(""), "forward" to Js.text(""), "cross" to Js.text(""), "flag" to Js.text(""), "reply" to Js.text(""), "quote" to Js.text(""), "shield" to Js.text(""), "share" to Js.text(""), "signIn" to Js.text(""), "refresh" to Js.text(""), "up" to Js.text(""), "down" to Js.text(""), "history" to Js.text(""), "arrowUp" to Js.text(""), "arrowDown" to Js.text(""), "compass" to Js.text(""), "personRound" to Js.text(""), "award" to Js.text(""), "check" to Js.text(""), "activity" to Js.text(""), "clock" to Js.text(""), "calendar" to Js.text(""), "sort" to Js.text(""), "chats" to Js.text(""), "people" to Js.text(""), "newspaper" to Js.text(""), "hourglass" to Js.text(""), "warning" to Js.text(""), "inbox" to Js.text(""), "loader" to Js.text(""), "puzzle" to Js.text(""), "palette" to Js.text(""), "question" to Js.text(""), "megaphone" to Js.text(""), "hash" to Js.text(""), "code" to Js.text(""), "page" to Js.text(""), "scale" to Js.text(""), "globe" to Js.text(""), "sparkles" to Js.text(""), "keyboard" to Js.text(""), "funnel" to Js.text(""), "pen" to Js.text(""), "key" to Js.text(""), "newPerson" to Js.text(""), "undo" to Js.text(""), "trash" to Js.text(""), "bookmark" to Js.text(""), "bookmarks" to Js.text(""), "quietBell" to Js.text(""), "mute" to Js.text(""), "readAll" to Js.text(""), "ban" to Js.text(""), "unpin" to Js.text(""), "followed" to Js.text(""), "chart" to Js.text(""), "bold" to Js.text(""), "italic" to Js.text(""), "strike" to Js.text(""), "textQuote" to Js.text(""), "title" to Js.text(""), "codeBlock" to Js.text(""), "eyeOff" to Js.text(""), "paperclip" to Js.text(""), "images" to Js.text(""), "upload" to Js.text(""), "quoting" to Js.text(""), "copy" to Js.text(""), "smile" to Js.text(""), "marker" to Js.text(""), "clipboard" to Js.text(""), "capitals" to Js.text(""), "unlock" to Js.text(""), "folder" to Js.text(""), "plus" to Js.text(""), "rising" to Js.text(""), "answer" to Js.text(""), "box" to Js.text(""), "boxDone" to Js.text(""), "tree" to Js.text(""), "rss" to Js.text(""), "sliders" to Js.text(""), "gavel" to Js.text(""), "unfollow" to Js.text(""), "terminal" to Js.text(""), "smartphone" to Js.text(""), "database" to Js.text(""), "save" to Js.text(""), "fingerprint" to Js.text(""), "send" to Js.text(""), "download" to Js.text(""), "play" to Js.text(""), "film" to Js.text(""), "music" to Js.text(""))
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

private fun BELL(): Value {
  return Js.text("/notifications")
}

private fun SAVED(): Value {
  return Js.text("/bookmarks")
}

private fun PLACES(): Value {
  return Js.list(Js.obj("icon" to Js.get(ICONS(), Js.text("rising")), "word" to Js.text("app.pageTop"), "href" to Js.text("/top"), "needs" to Js.text("top"), "kind" to Js.text("top")), Js.obj("icon" to Js.get(ICONS(), Js.text("trophy")), "word" to Js.text("nav.leaderboard"), "href" to Js.text("/leaderboard"), "needs" to Js.text("leaderboard"), "kind" to Js.text("leaders")), Js.obj("icon" to Js.get(ICONS(), Js.text("people")), "word" to Js.text("app.pageUsers"), "href" to Js.text("/users"), "needs" to Js.text("members"), "kind" to Js.text("members")), Js.obj("icon" to Js.get(ICONS(), Js.text("scroll")), "word" to Js.text("nav.rules"), "href" to Js.text("/rules"), "needs" to Js.text("rules"), "kind" to Js.text("rules")), Js.obj("icon" to Js.get(ICONS(), Js.text("tag")), "word" to Js.text("nav.tags"), "href" to Js.text("/tags"), "needs" to Js.text("tags"), "kind" to Js.text("tags")), Js.obj("icon" to Js.get(ICONS(), Js.text("funnel")), "word" to Js.text("app.pageFilter"), "href" to Js.text("/filter"), "needs" to Js.text("filter"), "kind" to Js.text("filter")))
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

private fun FOOTER_ICONS(): Value {
  return Js.obj("source" to Js.get(ICONS(), Js.text("code")), "terms" to Js.get(ICONS(), Js.text("page")), "privacy" to Js.get(ICONS(), Js.text("shield")), "faq" to Js.get(ICONS(), Js.text("question")), "copyright" to Js.get(ICONS(), Js.text("scale")), "takeDown" to Js.get(ICONS(), Js.text("flag")))
}

private fun FOOTER_WORDS(): Value {
  return Js.obj("source" to Js.text("shell.sourceCode"), "terms" to Js.text("shell.terms"), "privacy" to Js.text("shell.privacy"), "faq" to Js.text("shell.faq"), "copyright" to Js.text("shell.copyright"), "takeDown" to Js.text("shell.takeItDown"))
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

private fun LIST_ICONS(): Value {
  return Js.obj("tags" to Js.get(ICONS(), Js.text("tag")), "tag" to Js.get(ICONS(), Js.text("tag")), "leaders" to Js.get(ICONS(), Js.text("trophy")), "top" to Js.get(ICONS(), Js.text("rising")), "filter" to Js.get(ICONS(), Js.text("funnel")), "members" to Js.get(ICONS(), Js.text("people")), "rules" to Js.get(ICONS(), Js.text("scroll")), "about" to Js.get(ICONS(), Js.text("question")), "legal" to Js.get(ICONS(), Js.text("scale")), "published" to Js.get(ICONS(), Js.text("newspaper")))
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
  if (Js.same(Js.get(part, Js.text("type")), Js.text("note")).truthy()) {
    return Js.el(Js.text("span"), Js.obj("class" to Js.text("text-note"), "text" to Js.glue(Js.list(Js.text(" "), Js.get(part, Js.text("text")), Js.text(" "))), "title" to Js.get(part, Js.text("title")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pressIn"), "with" to Js.list(Js.get(post, Js.text("id")), Js.get(part, Js.text("name"))))))), Js.list())
  }
  if (Js.same(Js.get(part, Js.text("type")), Js.text("check")).truthy()) {
    val mark = (if (Js.get(part, Js.text("done")).truthy()) Js.get(ICONS(), Js.text("boxDone")) else Js.get(ICONS(), Js.text("box")))
    if (Js.either(Js.not(Js.get(post, Js.text("ticks"))), { Js.get(part, Js.text("fixed")) }).truthy()) {
      return Js.el(Js.text("span"), Js.obj("class" to Js.text("tick-fixed"), "text" to mark, "title" to Js.get(part, Js.text("title"))), Js.list())
    }
    return Js.el(Js.text("span"), Js.obj("class" to Js.text("tick"), "text" to mark, "title" to Js.get(part, Js.text("title")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("tickBox"), "with" to Js.list(Js.get(post, Js.text("id")), Js.get(part, Js.text("box")), Js.not(Js.get(part, Js.text("done")))))))), Js.list())
  }
  return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("text-"), Js.get(part, Js.text("type")))), "text" to Js.get(part, Js.text("text")), "title" to Js.get(part, Js.text("title"))), Js.list())
}

private fun drawnMath(given5_: Value): Value {
  val from6_ = given5_
  val text = Js.get(from6_, Js.text("text"))
  val picture = Js.get(from6_, Js.text("picture"))
  val width = Js.get(from6_, Js.text("width"))
  val height = Js.get(from6_, Js.text("height"))
  return Js.el(Js.text("img"), Js.obj("style" to Js.obj("width" to width, "height" to height), "src" to picture, "alt" to text, "data-fit" to Js.text("whole")), Js.list())
}

private fun word(post: Value, parts: Value, look: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("math-word")), Js.list(Js.map(parts, fun(part: Value, unused1_: Value): Value {
    return (if (Js.get(part, Js.text("picture")).truthy()) drawnMath(part) else Js.el(Js.text("p"), Js.obj("class" to Js.glue(Js.list(Js.text("words "), look))), Js.list(piece(post, part))))
  })))
}

private fun mathRow(post: Value, given7_: Value, look: Value): Value {
  val from8_ = given7_
  val own = Js.get(from8_, Js.text("own"))
  val words = Js.get(from8_, Js.text("words"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (own.truthy()) Js.text("math-own") else Js.text("math-row"))), Js.list(Js.map(words, fun(parts: Value, unused1_: Value): Value {
    return word(post, parts, look)
  })))
}

private fun line(post: Value, parts: Value, look: Value, rows: Value): Value {
  if (rows.truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("math-lines")), Js.list(Js.map(rows, fun(row: Value, unused1_: Value): Value {
      return mathRow(post, row, look)
    })))
  }
  return Js.el(Js.text("p"), Js.obj("class" to Js.glue(Js.list(Js.text("words "), look))), Js.list(Js.map(parts, fun(part: Value, unused1_: Value): Value {
    return piece(post, part)
  })))
}

private fun behind(preview: Value, words: Value): Value {
  val from9_ = preview
  val href = Js.get(from9_, Js.text("href"))
  val status = Js.get(from9_, Js.text("status"))
  val found = Js.get(from9_, Js.text("found"))
  if (Js.same(status, Js.text("failed")).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("safety.previewUnavailable"))), Js.list())
  }
  if (Js.different(status, Js.text("ready")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "disabled" to Js.same(status, Js.text("asked")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("showPreview"), "with" to Js.list(href))))), Js.list(countIcon((if (Js.same(status, Js.text("asked")).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("eye")))), Js.get(words, (if (Js.same(status, Js.text("asked")).truthy()) Js.text("common.loading") else Js.text("safety.previewShow")))))))
  }
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("behind"), "aria-label" to Js.get(words, Js.text("safety.previewLabel")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("link"))), Js.get(found, Js.text("site")))), Js.both(Js.get(found, Js.text("title")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("found-title"), "text" to Js.get(found, Js.text("title"))), Js.list()) }), Js.both(Js.get(found, Js.text("about")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("small"), "text" to Js.get(found, Js.text("about"))), Js.list()) })))
}

private fun player(given10_: Value, words: Value): Value {
  val from11_ = given10_
  val plays = Js.get(from11_, Js.text("plays"))
  val href = Js.get(from11_, Js.text("href"))
  val text = Js.get(from11_, Js.text("text"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("player")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon((if (Js.same(plays, Js.text("audio")).truthy()) Js.get(ICONS(), Js.text("music")) else (if (Js.same(plays, Js.text("model")).truthy()) Js.get(ICONS(), Js.text("puzzle")) else Js.get(ICONS(), Js.text("film"))))), Js.el(Js.text("p"), Js.obj("class" to Js.text("words grow"), "text" to text), Js.list()))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon((if (Js.same(plays, Js.text("youtube")).truthy()) Js.get(ICONS(), Js.text("open")) else Js.get(ICONS(), Js.text("play")))), Js.get(words, (if (Js.same(plays, Js.text("youtube")).truthy()) Js.text("embed.youtubeOpen") else (if (Js.same(plays, Js.text("model")).truthy()) Js.text("embed.modelLoad") else Js.text("embed.player.play"))))))))))
}

private fun coloured(given12_: Value): Value {
  val from13_ = given12_
  val look = Js.get(from13_, Js.text("look"))
  val text = Js.get(from13_, Js.text("text"))
  return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("code-"), Js.either(look, { Js.text("plain") }))), "text" to text), Js.list())
}

private fun codeLine(given14_: Value): Value {
  val from15_ = given14_
  val number = Js.get(from15_, Js.text("number"))
  val parts = Js.get(from15_, Js.text("parts"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("code-line")), Js.list(Js.both(number, { Js.el(Js.text("span"), Js.obj("class" to (if (Js.either(Js.same(number, Js.text("\$")), { Js.same(number, Js.text(" ")) }).truthy()) Js.text("line-prompt") else Js.text("line-number")), "text" to number), Js.list()) }), Js.el(Js.text("p"), Js.obj("class" to Js.text("words code grow")), Js.list((if (Js.get(parts, Js.text("length")).truthy()) Js.map(parts, fun(part: Value, unused1_: Value): Value {
    return coloured(part)
  }) else Js.text(" "))))))
}

private fun treeRow(post: Value, given16_: Value): Value {
  val from17_ = given16_
  val key = Js.get(from17_, Js.text("key"))
  val look = Js.get(from17_, Js.text("look"))
  val text = Js.get(from17_, Js.text("text"))
  val space = Js.get(from17_, Js.text("space"))
  val name = Js.get(from17_, Js.text("name"))
  val open = Js.get(from17_, Js.text("open"))
  val said = Js.list(Js.both(key, { Js.el(Js.text("span"), Js.obj("class" to Js.text("code-keyword"), "text" to Js.glue(Js.list(key, Js.text(": ")))), Js.list()) }), Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("code-"), look)), "text" to text), Js.list()))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("code-line")), Js.list(Js.el(Js.text("div"), Js.obj("style" to Js.obj("width" to space)), Js.list()), (if (name.truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("tree-row"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pressIn"), "with" to Js.list(Js.get(post, Js.text("id")), name))))), Js.list(countIcon((if (open.truthy()) Js.get(ICONS(), Js.text("up")) else Js.get(ICONS(), Js.text("down")))), Js.el(Js.text("p"), Js.obj("class" to Js.text("code")), Js.list(said)))) else Js.el(Js.text("p"), Js.obj("class" to Js.text("words code tree-leaf grow")), Js.list(said)))))
}

private fun codeBlock(post: Value, given18_: Value, words: Value): Value {
  val from19_ = given18_
  val info = Js.get(from19_, Js.text("info"))
  val text = Js.get(from19_, Js.text("text"))
  val lines = Js.get(from19_, Js.text("lines"))
  val tree = Js.get(from19_, Js.text("tree"))
  val copied = Js.get(from19_, Js.text("copied"))
  val showsTree = Js.both(tree, { Js.get(tree, Js.text("open")) })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("code-block")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("code-top")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("code-name grow"), "text" to info), Js.list()), Js.both(tree, { Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("button quiet small-button "), (if (showsTree.truthy()) Js.text("chosen") else Js.text("")))), "aria-pressed" to (if (showsTree.truthy()) Js.text("true") else Js.text("false")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pressIn"), "with" to Js.list(Js.get(post, Js.text("id")), Js.get(tree, Js.text("name"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("tree"))), Js.get(words, Js.text("render.jsonTree")))) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyCode"), "with" to Js.list(text))))), Js.list(countIcon((if (copied.truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("copy")))), Js.get(words, (if (copied.truthy()) Js.text("render.codeCopied") else Js.text("render.copyCode"))))))), (if (showsTree.truthy()) Js.map(Js.get(tree, Js.text("rows")), fun(row: Value, unused1_: Value): Value {
    return treeRow(post, row)
  }) else (if (lines.truthy()) Js.map(lines, fun(one: Value, unused1_: Value): Value {
    return codeLine(one)
  }) else Js.el(Js.text("p"), Js.obj("class" to Js.text("words code")), Js.list(text))))))
}

private fun details(post: Value, given20_: Value, words: Value): Value {
  val from21_ = given20_
  val name = Js.get(from21_, Js.text("name"))
  val text = Js.get(from21_, Js.text("text"))
  val open = Js.get(from21_, Js.text("open"))
  val blocks = Js.get(from21_, Js.text("blocks"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("details")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("details-head"), "aria-expanded" to (if (open.truthy()) Js.text("true") else Js.text("false")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pressIn"), "with" to Js.list(Js.get(post, Js.text("id")), name))))), Js.list(countIcon((if (open.truthy()) Js.get(ICONS(), Js.text("up")) else Js.get(ICONS(), Js.text("down")))), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to text), Js.list()))), Js.both(open, { Js.el(Js.text("div"), Js.obj("class" to Js.text("details-inside")), Js.list(Js.map(blocks, fun(one: Value, unused1_: Value): Value {
    return block(post, one, words)
  }))) })))
}

private fun block(post: Value, one: Value, words: Value): Value {
  val from22_ = one
  val kind = Js.get(from22_, Js.text("kind"))
  val level = Js.get(from22_, Js.text("level"))
  val lines = Js.get(from22_, Js.text("lines"))
  val rows = Js.either(Js.get(one, Js.text("rows")), { Js.list() })
  if (Js.same(kind, Js.text("code")).truthy()) {
    return codeBlock(post, one, words)
  }
  if (Js.same(kind, Js.text("details")).truthy()) {
    return details(post, one, words)
  }
  if (Js.same(kind, Js.text("player")).truthy()) {
    return player(one, words)
  }
  if (Js.same(kind, Js.text("heading")).truthy()) {
    val look = Js.glue(Js.list(Js.text("heading-"), (if (Js.more(level, Js.number(2.0)).truthy()) Js.number(3.0) else level)))
    if (Js.get(rows, Js.text("length")).truthy()) {
      return line(post, Js.get(lines, Js.number(0.0)), look, Js.get(rows, Js.number(0.0)))
    }
    return Js.el(Js.text("h3"), Js.obj("class" to Js.glue(Js.list(Js.text("words "), look))), Js.list(Js.map(Js.get(lines, Js.number(0.0)), fun(part: Value, unused1_: Value): Value {
      return piece(post, part)
    })))
  }
  if (Js.same(kind, Js.text("list")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("list")), Js.list(Js.map(lines, fun(parts: Value, index: Value): Value {
      return Js.el(Js.text("div"), Js.obj("class" to Js.text("list-item")), Js.list(Js.el(Js.text("span"), Js.obj("text" to Js.text("•")), Js.list()), line(post, parts, Js.text("grow"), Js.get(rows, index))))
    })))
  }
  if (Js.same(kind, Js.text("notes")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("notes"), "aria-label" to Js.get(one, Js.text("label"))), Js.list(Js.map(lines, fun(parts: Value, index: Value): Value {
      return Js.el(Js.text("div"), Js.obj("class" to Js.text("list-item")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("small"), "text" to Js.glue(Js.list(Js.add(index, Js.number(1.0)), Js.text(".")))), Js.list()), line(post, parts, Js.text("small grow"), Js.nothing())))
    })))
  }
  if (Js.same(kind, Js.text("quote")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("quote")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("quote-strip")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("quote-text")), Js.list(Js.map(lines, fun(parts: Value, index: Value): Value {
      return line(post, parts, Js.text(""), Js.get(rows, index))
    })))))
  }
  return line(post, Js.get(lines, Js.number(0.0)), Js.text("body"), Js.get(rows, Js.number(0.0)))
}

private fun translation(post: Value, given23_: Value, words: Value): Value {
  val from24_ = given23_
  val said = Js.get(from24_, Js.text("said"))
  val on = Js.get(from24_, Js.text("on"))
  val original = Js.get(from24_, Js.text("original"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("translation")), Js.list(countIcon(Js.get(ICONS(), Js.text("languages"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("small"), "text" to said), Js.list()), Js.both(on, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "aria-pressed" to original, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchOriginal"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon((if (original.truthy()) Js.get(ICONS(), Js.text("languages")) else Js.get(ICONS(), Js.text("eye")))), Js.get(words, (if (original.truthy()) Js.text("render.showTranslation") else Js.text("render.showOriginal"))))) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("turnTranslation"), "with" to Js.list(Js.not(on)))))), Js.list(countIcon((if (on.truthy()) Js.get(ICONS(), Js.text("cross")) else Js.get(ICONS(), Js.text("languages")))), Js.get(words, (if (on.truthy()) Js.text("autoTranslate.turnOff") else Js.text("autoTranslate.turnOn")))))))
}

private fun written(post: Value, words: Value): Value {
  val blocks = Js.map(Js.get(post, Js.text("blocks")), fun(one: Value, unused1_: Value): Value {
    return Js.list(block(post, one, words), Js.both(Js.get(one, Js.text("preview")), { behind(Js.get(one, Js.text("preview")), words) }))
  })
  val line = Js.both(Js.get(post, Js.text("translation")), { translation(post, Js.get(post, Js.text("translation")), words) })
  if (Js.not(Js.get(post, Js.text("long"))).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("written")), Js.list(blocks, line))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("written")), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (Js.get(post, Js.text("unfolded")).truthy()) Js.text("written") else Js.text("written folded"))), Js.list(blocks)), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleFold"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon((if (Js.get(post, Js.text("unfolded")).truthy()) Js.get(ICONS(), Js.text("up")) else Js.get(ICONS(), Js.text("down")))), Js.get(words, (if (Js.get(post, Js.text("unfolded")).truthy()) Js.text("longPost.showLess") else Js.text("longPost.showMore"))))), line))
}

private fun avatar(given25_: Value, look: Value): Value {
  val from26_ = given25_
  val picture = Js.get(from26_, Js.text("picture"))
  val drawing = Js.get(from26_, Js.text("drawing"))
  val about = Js.get(from26_, Js.text("about"))
  if (picture.truthy()) {
    return Js.el(Js.text("img"), Js.obj("class" to Js.glue(Js.list(Js.text("avatar "), look)), "src" to picture, "alt" to about), Js.list())
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.glue(Js.list(Js.text("avatar avatar-drawn "), (if (Js.same(look, Js.text("avatar-big")).truthy()) Js.text("avatar-big avatar-drawn-big") else look))), "aria-label" to about), Js.list(Js.map(Js.get(drawing, Js.text("rows")), fun(row: Value, unused1_: Value): Value {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("avatar-row")), Js.list(Js.map(row, fun(filled: Value, unused1_: Value): Value {
      return Js.el(Js.text("div"), Js.obj("class" to (if (Js.same(look, Js.text("avatar-big")).truthy()) Js.text("avatar-square avatar-square-big") else Js.text("avatar-square")), "style" to (if (filled.truthy()) Js.obj("background" to Js.get(drawing, Js.text("color"))) else Js.nothing())), Js.list())
    })))
  })))
}

private fun chipsOf(all: Value): Value {
  return Js.map(all, fun(given27_: Value, unused1_: Value): Value {
    val from28_ = given27_
    val kind = Js.get(from28_, Js.text("kind"))
    val text = Js.get(from28_, Js.text("text"))
    val title = Js.get(from28_, Js.text("title"))
    return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("chip chip-"), kind)), "title" to title, "text" to (if (Js.either(Js.same(kind, Js.text("flair")), { Js.same(kind, Js.text("badge")) }).truthy()) text else Js.upper(text))), Js.list())
  })
}

private fun byline(post: Value, words: Value): Value {
  val from29_ = post
  val author = Js.get(from29_, Js.text("author"))
  val rank = Js.get(from29_, Js.text("rank"))
  val place = Js.both(rank, { Js.el(Js.text("span"), Js.obj("class" to Js.text("rank"), "text" to Js.glue(Js.list(Js.text("#"), rank))), Js.list()) })
  if (Js.not(author).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("author")), Js.list(place, Js.el(Js.text("span"), Js.obj("class" to Js.text("name"), "text" to Js.get(words, Js.text("render.removedAccount"))), Js.list())))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("author")), Js.list(place, Js.el(Js.text("div"), Js.obj(), Js.list(avatar(author, Js.text("")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.obj("class" to Js.text("crown"), "src" to CROWN(), "alt" to Js.text("")), Js.list()) }))), Js.el(Js.text("button"), Js.obj("class" to Js.text("name name-link"), "text" to Js.get(author, Js.text("name")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openMember"), "with" to Js.list(Js.get(author, Js.text("name"))))))), Js.list()), chipsOf(Js.get(author, Js.text("chips")))))
}

private fun marks(post: Value, words: Value, fresh: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("marks")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "title" to Js.get(post, Js.text("full")), "text" to Js.get(post, Js.text("ago"))), Js.list()), Js.both(Js.get(post, Js.text("edited")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("time time-link"), "text" to Js.glue(Js.list(Js.get(words, Js.text("render.edited")), Js.text(" "), Js.get(words, Js.text("render.history")))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleHistory"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list()) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon pinned"), "text" to Js.get(ICONS(), Js.text("pin")), "aria-label" to Js.get(words, Js.text("render.pinned")), "title" to Js.get(words, Js.text("render.pinned"))), Js.list()) }), Js.both(Js.get(post, Js.text("featured")), { (if (Js.get(Js.get(post, Js.text("featured")), Js.text("href")).truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("chip featured"), "text" to Js.get(Js.get(post, Js.text("featured")), Js.text("host")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(Js.get(post, Js.text("featured")), Js.text("href"))))))), Js.list()) else Js.el(Js.text("span"), Js.obj("class" to Js.text("chip featured"), "title" to Js.get(words, Js.text("render.newMemberTitle")), "text" to Js.get(Js.get(post, Js.text("featured")), Js.text("host"))), Js.list())) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon muted"), "text" to Js.get(ICONS(), Js.text("lock")), "aria-label" to Js.get(words, Js.text("threadLock.note")), "title" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("chip decided-"), Js.get(post, Js.text("decided")))), "text" to Js.get(words, (if (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy()) Js.text("render.resolved") else Js.text("render.declined")))), Js.list()) }), Js.both(Js.get(post, Js.text("solved")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("chip decided-resolved"), "text" to Js.get(words, Js.text("solved.badge"))), Js.list()) }), Js.both(Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("answer")) }), { Js.el(Js.text("span"), Js.obj("class" to Js.text("chip answer-chip"), "text" to Js.get(words, Js.text("solved.answer"))), Js.list()) }), Js.both(Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("wiki")) }), { Js.el(Js.text("span"), Js.obj("class" to Js.text("chip"), "text" to Js.get(words, Js.text("wiki.badge"))), Js.list()) }), Js.both(fresh, { Js.el(Js.text("span"), Js.obj("class" to Js.text("new-chip"), "text" to Js.get(words, Js.text("catchUp.newChip"))), Js.list()) })))
}

private fun pictures(post: Value, words: Value): Value {
  val all = Js.get(post, Js.text("pictures"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("pictures")), Js.list(Js.map(all, fun(given30_: Value, index: Value): Value {
    val from31_ = given30_
    val src = Js.get(from31_, Js.text("src"))
    val awaiting = Js.get(from31_, Js.text("awaiting"))
    return Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("picture-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openPicture"), "with" to Js.list(src)))), "aria-label" to (if (Js.more(Js.get(all, Js.text("length")), Js.number(1.0)).truthy()) Js.join(Js.split(Js.join(Js.split(Js.get(words, Js.text("render.viewFullImageOf")), Js.text("{index}")), Js.add(index, Js.number(1.0))), Js.text("{total}")), Js.get(all, Js.text("length"))) else Js.get(words, Js.text("render.viewFullImage")))), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("picture"), "src" to src, "alt" to Js.text(""), "data-gif" to Js.get(words, Js.text("chat.gifAlt"))), Js.list()))), Js.both(awaiting, { note(Js.get(ICONS(), Js.text("image")), Js.get(words, Js.text("render.imageAwaitingReview")), Js.text("")) }))
  })))
}

private fun reply(post: Value, given32_: Value): Value {
  val from33_ = given32_
  val name = Js.get(from33_, Js.text("name"))
  val picture = Js.get(from33_, Js.text("picture"))
  val text = Js.get(from33_, Js.text("text"))
  val ago = Js.get(from33_, Js.text("ago"))
  val full = Js.get(from33_, Js.text("full"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("reply"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(Js.both(picture, { Js.el(Js.text("img"), Js.obj("class" to Js.text("avatar avatar-small"), "src" to picture, "alt" to Js.text("")), Js.list()) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-name"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-text"), "text" to text), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-time"), "title" to full, "text" to ago), Js.list())))
}

private fun replies(post: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("replies")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("chats"))), Js.get(words, Js.text("render.repliesCaption")))), Js.map(Js.get(post, Js.text("latestReplies")), fun(one: Value, unused1_: Value): Value {
    return reply(post, one)
  })))
}

private fun pollRow(post: Value, given34_: Value, given36_: Value): Value {
  val from35_ = given34_
  val id = Js.get(from35_, Js.text("id"))
  val label = Js.get(from35_, Js.text("label"))
  val count = Js.get(from35_, Js.text("count"))
  val share = Js.get(from35_, Js.text("share"))
  val mine = Js.get(from35_, Js.text("mine"))
  val vote = Js.get(from35_, Js.text("vote"))
  val from37_ = given36_
  val words = Js.get(from37_, Js.text("words"))
  val me = Js.get(from37_, Js.text("me"))
  val inside = Js.list(Js.both(me, { Js.el(Js.text("div"), Js.obj("class" to (if (mine.truthy()) Js.text("poll-mark poll-mine") else Js.text("poll-mark"))), Js.list(Js.both(mine, { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to Js.get(ICONS(), Js.text("check"))), Js.list()) }))) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("poll-label"), "text" to label), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-bar")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-fill"), "style" to Js.obj("width" to share)), Js.list()))), Js.both(mine, { Js.el(Js.text("span"), Js.obj("class" to Js.text("chip"), "text" to Js.get(words, Js.text("polls.yourVote"))), Js.list()) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted"), "text" to count), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("poll-share"), "text" to share), Js.list()))
  if (Js.either(Js.not(me), { Js.not(Js.get(Js.get(post, Js.text("poll")), Js.text("open"))) }).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-row")), Js.list(inside))
  }
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("poll-row poll-choice"), "aria-label" to vote, "aria-pressed" to mine, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("vote"), "with" to Js.list(Js.get(post, Js.text("id")), id))))), Js.list(inside))
}

private fun poll(post: Value, state: Value): Value {
  val from38_ = state
  val words = Js.get(from38_, Js.text("words"))
  val can = Js.get(from38_, Js.text("can"))
  val from39_ = Js.get(post, Js.text("poll"))
  val question = Js.get(from39_, Js.text("question"))
  val options = Js.get(from39_, Js.text("options"))
  val total = Js.get(from39_, Js.text("total"))
  val when_ = Js.get(from39_, Js.text("note"))
  val voted = Js.get(from39_, Js.text("voted"))
  val open = Js.get(from39_, Js.text("open"))
  val runs = Js.get(from39_, Js.text("runs"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-question")), Js.list(icon(Js.get(ICONS(), Js.text("poll"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to question), Js.list()))), Js.map(options, fun(option: Value, unused1_: Value): Value {
    return pollRow(post, option, state)
  }), Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-foot")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("people"))), total)), Js.both(when_, { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("clock"))), when_)) }))), Js.both(voted, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("polls.changeHint"))), Js.list()) }), Js.both(Js.both(voted, { Js.get(can, Js.text("unvote")) }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("vote"), "with" to Js.list(Js.get(post, Js.text("id")), Js.nothing()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("undo"))), Js.get(words, Js.text("polls.unvote")))))) }), Js.both(runs, { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("runPoll"), "with" to Js.list(Js.get(post, Js.text("id")), open))))), Js.list(countIcon((if (open.truthy()) Js.get(ICONS(), Js.text("lock")) else Js.get(ICONS(), Js.text("unlock")))), Js.get(words, (if (open.truthy()) Js.text("polls.close") else Js.text("polls.reopen"))))), Js.both(open, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openPollTime"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("clock"))), Js.get(words, Js.text("polls.deadlineLabel")))) }))) })))
}

private fun history(post: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("history")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, Js.text("render.earlierVersions")))), Js.both(Js.same(Js.get(Js.get(post, Js.text("history")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("render.noEarlierVersions"))), Js.list()) }), Js.map(Js.get(post, Js.text("history")), fun(given40_: Value, unused1_: Value): Value {
    val from41_ = given40_
    val ago = Js.get(from41_, Js.text("ago"))
    val full = Js.get(from41_, Js.text("full"))
    val text = Js.get(from41_, Js.text("text"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("history-version")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "title" to full, "text" to ago), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(text))))
  })))
}

private fun openButton(post: Value, words: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "title" to Js.get(words, Js.text("render.openPost")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("feed.openThread"))))
}

private fun reaction(post: Value, value: Value, label: Value, count: Value, heat: Value, face: Value): Value {
  val name = (if (Js.same(count, Js.nothing()).truthy()) label else Js.glue(Js.list(label, Js.text(" ("), count, Js.text(")"))))
  val chosen = Js.same(Js.get(post, Js.text("opinion")), value)
  return Js.el(Js.text("button"), Js.obj("class" to (if (chosen.truthy()) Js.text("button quiet count-button chosen") else Js.text("button quiet count-button")), "aria-pressed" to chosen, "aria-label" to name, "title" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("react"), "with" to Js.list(Js.get(post, Js.text("id")), value))))), Js.list((if (face.truthy()) Js.el(Js.text("span"), Js.obj("class" to Js.text("emoji-face"), "text" to face), Js.list()) else countIcon((if (Js.same(value, Js.text("like")).truthy()) Js.get(ICONS(), Js.text("thumbUp")) else Js.get(ICONS(), Js.text("thumbDown"))))), Js.both(Js.different(count, Js.nothing()), { Js.el(Js.text("span"), Js.obj("class" to (if (heat.truthy()) Js.glue(Js.list(Js.text("heat-"), heat)) else Js.text("")), "text" to count), Js.list()) })))
}

private fun voteButton(post: Value, up: Value, chosen: Value, given42_: Value): Value {
  val from43_ = given42_
  val words = Js.get(from43_, Js.text("words"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (chosen.truthy()) Js.text("button quiet icon-button chosen") else Js.text("button quiet icon-button")), "disabled" to Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("busy")), "aria-pressed" to chosen, "aria-label" to Js.get(words, (if (up.truthy()) Js.text("postVotes.up") else Js.text("postVotes.down"))), "title" to Js.get(words, (if (up.truthy()) Js.text("postVotes.up") else Js.text("postVotes.down"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("voteOn"), "with" to Js.list(Js.get(post, Js.text("id")), up))))), Js.list(icon((if (up.truthy()) Js.get(ICONS(), Js.text("arrowUp")) else Js.get(ICONS(), Js.text("arrowDown"))))))
}

private fun votes(post: Value, state: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("votes")), Js.list(Js.both(Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("can")), { voteButton(post, Js.yes(), Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("up")), state) }), Js.both(Js.different(Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("score")), Js.nothing()), { Js.el(Js.text("span"), Js.obj("class" to Js.text("vote-score"), "aria-label" to Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("label")), "title" to Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("label")), "text" to Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("score"))), Js.list()) }), Js.both(Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("can")), { voteButton(post, Js.no(), Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("down")), state) })))
}

private fun emoji(post: Value, given44_: Value, me: Value): Value {
  val from45_ = given44_
  val face = Js.get(from45_, Js.text("emoji"))
  val count = Js.get(from45_, Js.text("count"))
  val mine = Js.get(from45_, Js.text("mine"))
  val frozen = Js.get(from45_, Js.text("frozen"))
  val label = Js.get(from45_, Js.text("label"))
  return (if (Js.either(frozen, { Js.not(me) }).truthy()) Js.el(Js.text("span"), Js.obj("class" to (if (frozen.truthy()) Js.text("emoji-reaction emoji-old") else Js.text("emoji-reaction")), "aria-label" to label, "title" to label, "text" to (if (Js.same(count, Js.nothing()).truthy()) face else Js.glue(Js.list(face, Js.text(" "), count)))), Js.list()) else Js.el(Js.text("button"), Js.obj("class" to (if (mine.truthy()) Js.text("emoji-reaction emoji-choice emoji-mine") else Js.text("emoji-reaction emoji-choice")), "aria-pressed" to mine, "aria-label" to label, "title" to label, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reactWith"), "with" to Js.list(Js.get(post, Js.text("id")), face)))), "text" to (if (Js.same(count, Js.nothing()).truthy()) face else Js.glue(Js.list(face, Js.text(" "), count)))), Js.list()))
}

private fun policy(post: Value, given46_: Value, words: Value): Value {
  val from47_ = given46_
  val version = Js.get(from47_, Js.text("version"))
  val count = Js.get(from47_, Js.text("count"))
  val accepted = Js.get(from47_, Js.text("accepted"))
  val accepts = Js.get(from47_, Js.text("accepts"))
  val manages = Js.get(from47_, Js.text("manages"))
  val names = Js.get(from47_, Js.text("names"))
  val busy = Js.get(from47_, Js.text("busy"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-question")), Js.list(icon(Js.get(ICONS(), Js.text("scroll"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to Js.get(words, Js.text("policy.title"))), Js.list()))), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.glue(Js.list(version, Js.text(" · "), count))), Js.list()), (if (accepted.truthy()) Js.el(Js.text("p"), Js.obj("class" to Js.text("agreed"), "text" to Js.get(words, Js.text("policy.accepted"))), Js.list()) else (if (accepts.truthy()) Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to busy, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("changePolicy"), "with" to Js.list(Js.text("accept"), Js.get(post, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("policy.accept")))))) else Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("policy.signIn"))), Js.list()))), Js.both(manages, { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "disabled" to busy, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("changePolicy"), "with" to Js.list(Js.text("bump"), Js.get(post, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("megaphone"))), Js.get(words, Js.text("policy.bump")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "disabled" to busy, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("changePolicy"), "with" to Js.list(Js.text("stop"), Js.get(post, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("policy.stop")))))) }), Js.both(names, { Js.el(Js.text("p"), Js.obj("class" to Js.text("small"), "text" to Js.glue(Js.list(Js.get(words, Js.text("policy.members")), Js.text(": "), (if (Js.get(names, Js.text("length")).truthy()) Js.join(names, Js.text(", ")) else Js.get(words, Js.text("policy.noMembers")))))), Js.list()) })))
}

private fun besides(post: Value, given48_: Value): Value {
  val from49_ = given48_
  val words = Js.get(from49_, Js.text("words"))
  val me = Js.get(from49_, Js.text("me"))
  return Js.list(Js.both(Js.more(Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("reactions")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("emoji-reactions"), "aria-label" to Js.get(words, Js.text("emojiReactions.label"))), Js.list(Js.map(Js.get(Js.get(post, Js.text("more")), Js.text("reactions")), fun(one: Value, unused1_: Value): Value {
    return emoji(post, one, me)
  }))) }), Js.both(Js.get(Js.get(post, Js.text("more")), Js.text("reminder")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("clock"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to Js.get(Js.get(post, Js.text("more")), Js.text("reminder"))), Js.list()))) }), Js.both(Js.get(Js.get(post, Js.text("more")), Js.text("slug")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(Js.get(post, Js.text("more")), Js.text("slug"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("page"))), Js.get(words, Js.text("publishedPage.link")))))) }), Js.both(Js.get(Js.get(post, Js.text("more")), Js.text("policy")), { policy(post, Js.get(Js.get(post, Js.text("more")), Js.text("policy")), words) }))
}

private fun buttons(post: Value, given50_: Value, state: Value): Value {
  val from51_ = given50_
  val toggle = Js.get(from51_, Js.text("toggle"))
  val opened = Js.get(from51_, Js.text("opened"))
  val answers = Js.get(from51_, Js.text("answers"))
  val from52_ = state
  val words = Js.get(from52_, Js.text("words"))
  val room = Js.get(from52_, Js.text("room"))
  val copied = Js.get(from52_, Js.text("copied"))
  val thread = Js.get(from52_, Js.text("thread"))
  val starts = Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.same(Js.get(Js.get(thread, Js.text("post")), Js.text("id")), Js.get(post, Js.text("id"))) })
  val opens = Js.both(Js.not(starts), { Js.either(Js.different(room, Js.text("phone")), { thread }) })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.both(Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("votes")) }), { votes(post, state) }), reaction(post, Js.text("like"), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes")), Js.get(post, Js.text("likeHeat")), (if (Js.get(post, Js.text("more")).truthy()) Js.get(Js.get(post, Js.text("more")), Js.text("face")) else Js.nothing())), reaction(post, Js.text("dislike"), Js.get(words, Js.text("render.dislike")), Js.get(post, Js.text("dislikes")), Js.nothing(), Js.nothing()), Js.both(Js.different(Js.get(post, Js.text("views")), Js.nothing()), { Js.el(Js.text("div"), Js.obj("class" to Js.text("button quiet count-button"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("render.views")), Js.text(" ("), Js.get(post, Js.text("views")), Js.text(")"))), "title" to Js.get(words, Js.text("render.views"))), Js.list(countIcon(Js.get(ICONS(), Js.text("eye"))), Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(post, Js.text("viewHeat")).truthy()) Js.glue(Js.list(Js.text("heat-"), Js.get(post, Js.text("viewHeat")))) else Js.text("")), "text" to Js.get(post, Js.text("views"))), Js.list()))) }), Js.both(Js.more(Js.get(post, Js.text("replies")), Js.number(0.0)), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet count-button"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("render.replies")), Js.text(" ("), Js.get(post, Js.text("replies")), Js.text(")"))), "title" to Js.get(words, Js.text("render.replies")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("chat"))), Js.get(post, Js.text("replies")))) }), Js.both(Js.both(starts, { Js.get(thread, Js.text("share")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("share"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("share"))), Js.get(words, Js.text("share.button")))) }), Js.both(opens, { openButton(post, words) }), Js.both(answers, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("answer"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("reply"))), Js.get(words, Js.text("common.reply")))) }), Js.both(toggle, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleReplies"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon((if (opened.truthy()) Js.get(ICONS(), Js.text("up")) else Js.get(ICONS(), Js.text("down")))), toggle)) }), Js.both(Js.both(Js.get(post, Js.text("more")), { Js.different(Js.get(Js.get(post, Js.text("more")), Js.text("see")), Js.nothing()) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(Js.get(post, Js.text("more")), Js.text("see"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("answer"))), Js.get(words, Js.text("solved.jump")))) }), Js.both(Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("marks")) }), { Js.el(Js.text("button"), Js.obj("class" to (if (Js.get(Js.get(post, Js.text("more")), Js.text("answer")).truthy()) Js.text("button secondary") else Js.text("button quiet")), "disabled" to Js.get(Js.get(post, Js.text("more")), Js.text("marking")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("markAnswer"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon((if (Js.get(Js.get(post, Js.text("more")), Js.text("answer")).truthy()) Js.get(ICONS(), Js.text("undo")) else Js.get(ICONS(), Js.text("answer")))), Js.get(words, (if (Js.get(Js.get(post, Js.text("more")), Js.text("answer")).truthy()) Js.text("solved.unmark") else Js.text("solved.mark"))))) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("threadActions.more")), "title" to Js.get(words, Js.text("threadActions.more")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("dots"))))), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("render.linkCopied")))) })))
}

private fun card(post: Value, about: Value, state: Value): Value {
  val from53_ = about
  val index = Js.get(from53_, Js.text("index"))
  val fresh = Js.get(from53_, Js.text("fresh"))
  val from54_ = state
  val words = Js.get(from54_, Js.text("words"))
  val wide = Js.get(from54_, Js.text("wide"))
  val thread = Js.get(from54_, Js.text("thread"))
  val here = Js.both(thread, { Js.same(Js.get(thread, Js.text("at")), Js.get(post, Js.text("id"))) })
  val look = Js.glue(Js.list(Js.text("card "), (if (wide.truthy()) Js.text("") else Js.text("card-narrow")), Js.text(" "), (if (Js.get(post, Js.text("hidden")).truthy()) Js.text("card-hidden") else Js.text("")), Js.text(" "), (if (fresh.truthy()) Js.text("strip-new") else Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))), Js.text(" "), (if (here.truthy()) Js.text("card-here") else (if (Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("answer")) }).truthy()) Js.text("card-answer") else Js.text("")))))
  val inside = Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("top-line") else Js.text("top-line top-line-narrow"))), Js.list(byline(post, words), marks(post, words, fresh))), Js.both(Js.get(post, Js.text("notice")), { note(Js.get(ICONS(), Js.text("hourglass")), Js.get(post, Js.text("notice")), Js.text("note-red")) }), written(post, words), Js.both(Js.get(post, Js.text("inReplyTo")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("in-reply-to"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("href"))))))), Js.list(icon(Js.get(ICONS(), Js.text("reply"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("two-lines grow"), "text" to Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("text"))), Js.list()))) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { pictures(post, words) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("latestReplies")), Js.text("length")), Js.number(0.0)), { replies(post, words) }), Js.both(Js.get(post, Js.text("poll")), { poll(post, state) }), buttons(post, about, state), Js.both(Js.get(post, Js.text("more")), { besides(post, state) }), Js.both(Js.get(post, Js.text("history")), { history(post, words) }))
  if (Js.either(wide, { thread }).truthy()) {
    return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("post-"), Js.get(post, Js.text("id")))), "class" to look, "on" to Js.obj("contextmenu" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(inside))
  }
  return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("post-"), Js.get(post, Js.text("id")))), "class" to Js.glue(Js.list(look, Js.text(" card-tap"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))), "contextmenu" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(inside))
}

private fun slipCount(letter: Value, label: Value, count: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-count"), "aria-label" to Js.glue(Js.list(label, Js.text(" ("), count, Js.text(")")))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to letter), Js.list()), Js.el(Js.text("span"), Js.obj("text" to count), Js.list())))
}

private fun slip(post: Value, index: Value, given55_: Value): Value {
  val from56_ = given55_
  val words = Js.get(from56_, Js.text("words"))
  val thread = Js.get(from56_, Js.text("thread"))
  val copied = Js.get(from56_, Js.text("copied"))
  val from57_ = post
  val author = Js.get(from57_, Js.text("author"))
  val open = Js.both(thread, { Js.same(Js.get(thread, Js.text("id")), Js.get(post, Js.text("id"))) })
  return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("slip-"), Js.get(post, Js.text("id")))), "class" to Js.glue(Js.list(Js.text("slip "), (if (Js.get(post, Js.text("hidden")).truthy()) Js.text("card-hidden") else Js.text("")), Js.text(" "), (if (open.truthy()) Js.text("slip-open") else Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pick"), "with" to Js.list(Js.get(post, Js.text("id"))))), "contextmenu" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("slip-top")), Js.list(Js.both(author, { Js.el(Js.text("div"), Js.obj(), Js.list(avatar(author, Js.text("avatar-slip")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.obj("class" to Js.text("crown crown-slip"), "src" to CROWN(), "alt" to Js.text("")), Js.list()) }))) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-name"), "text" to (if (author.truthy()) Js.get(author, Js.text("name")) else Js.get(words, Js.text("render.removedAccount")))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-time"), "title" to Js.get(post, Js.text("full")), "text" to Js.get(post, Js.text("ago"))), Js.list()))), Js.el(Js.text("p"), Js.obj("class" to Js.text("slip-text"), "text" to Js.get(post, Js.text("gist"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("slip-marks")), Js.list(Js.both(Js.get(post, Js.text("rank")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("rank"), "text" to Js.glue(Js.list(Js.text("#"), Js.get(post, Js.text("rank"))))), Js.list()) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon pinned"), "text" to Js.get(ICONS(), Js.text("pin")), "aria-label" to Js.get(words, Js.text("render.pinned"))), Js.list()) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to Js.get(ICONS(), Js.text("lock")), "aria-label" to Js.get(words, Js.text("threadLock.note"))), Js.list()) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to Js.get(ICONS(), Js.text("image"))), Js.list()) }), Js.both(Js.get(post, Js.text("poll")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to Js.get(ICONS(), Js.text("poll"))), Js.list()) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("chip decided-"), Js.get(post, Js.text("decided")))), "text" to Js.get(words, (if (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy()) Js.text("render.resolved") else Js.text("render.declined")))), Js.list()) }), Js.both(Js.get(post, Js.text("solved")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("chip decided-resolved"), "text" to Js.get(words, Js.text("solved.badge"))), Js.list()) }), Js.both(Js.different(Js.get(post, Js.text("likes")), Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes"))) }), Js.both(Js.different(Js.get(post, Js.text("replies")), Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("render.replies")), Js.get(post, Js.text("replies"))) }), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("render.linkCopied")))) })))))
}

private fun inList(post: Value, index: Value, state: Value): Value {
  return (if (Js.same(Js.get(state, Js.text("room")), Js.text("three")).truthy()) slip(post, index, state) else card(post, Js.obj("index" to index, "toggle" to Js.nothing(), "opened" to Js.no(), "answers" to Js.no(), "fresh" to Js.no()), state))
}

private fun tape(): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("tape")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("tape-end")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("tape-end")), Js.list())))
}

private fun introduction(given58_: Value): Value {
  val from59_ = given58_
  val words = Js.get(from59_, Js.text("words"))
  val wide = Js.get(from59_, Js.text("wide"))
  val lively = Js.get(from59_, Js.text("lively"))
  val me = Js.get(from59_, Js.text("me"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (wide.truthy()) Js.text("intro") else Js.text("intro intro-narrow"))), Js.list(tape(), Js.el(Js.text("h1"), Js.obj("class" to (if (wide.truthy()) Js.text("intro-title") else Js.text("intro-title intro-title-narrow")), "data-enter" to Js.both(lively, { Js.text("type") }), "text" to Js.get(words, Js.text("feed.introTitle"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("intro-text"), "text" to Js.get(words, Js.text("intro.welcome"))), Js.list()), Js.both(wide, { Js.el(Js.text("div"), Js.obj("class" to Js.text("tags")), Js.list(Js.map(Js.list(Js.text("intro.interestOnline"), Js.text("intro.interestThemes"), Js.text("intro.interestFlairs"), Js.text("intro.interestBanners"), Js.text("intro.interestMore")), fun(word: Value, index: Value): Value {
    return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("tag "), Js.fallback(Js.get(TAG_LOOKS(), index), { Js.text("") })))), Js.list(countIcon(Js.get(TAG_ICONS(), index)), Js.get(words, word)))
  }))) }), Js.both(Js.both(Js.not(wide), { Js.not(me) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary panel-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn")))) }), Js.el(Js.text("span"), Js.obj("class" to (if (wide.truthy()) Js.text("doodle doodle-wide") else Js.text("doodle doodle-narrow")), "text" to Js.text(":3")), Js.list())))
}

private fun greeting(given60_: Value): Value {
  val from61_ = given60_
  val words = Js.get(from61_, Js.text("words"))
  val card = Js.get(from61_, Js.text("greeting"))
  val touch = Js.get(from61_, Js.text("touch"))
  return Js.both(card, { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide"), "aria-label" to Js.get(card, Js.text("title"))), Js.list(heading(Js.get(ICONS(), Js.text("sparkles")), Js.get(card, Js.text("title")), Js.text("panel-title")), Js.map(Js.get(card, Js.text("texts")), fun(text: Value, unused1_: Value): Value {
    return Js.el(Js.text("p"), Js.obj("text" to text), Js.list())
  }), Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.map(Js.get(card, Js.text("links")), fun(given62_: Value, unused1_: Value): Value {
    val from63_ = given62_
    val name = Js.get(from63_, Js.text("icon"))
    val href = Js.get(from63_, Js.text("href"))
    val outside = Js.get(from63_, Js.text("outside"))
    val text = Js.get(from63_, Js.text("text"))
    return (if (outside.truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openOutside"), "with" to Js.list(outside))))), Js.list(icon(Js.get(ICONS(), name)), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow start"), "text" to text), Js.list()), icon(Js.get(ICONS(), Js.text("open"))))) else Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(icon(Js.get(ICONS(), name)), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow start"), "text" to text), Js.list()))))
  }))), Js.map(Js.get(card, Js.text("tips")), fun(given64_: Value, unused1_: Value): Value {
    val from65_ = given64_
    val text = Js.get(from65_, Js.text("text"))
    val keyboard = Js.get(from65_, Js.text("keyboard"))
    return Js.both(Js.not(Js.both(keyboard, { touch })), { Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(icon((if (keyboard.truthy()) Js.get(ICONS(), Js.text("keyboard")) else Js.get(ICONS(), Js.text("lightbulb")))), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to text), Js.list()))) })
  }), Js.both(Js.get(card, Js.text("after")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(card, Js.text("after"))), Js.list()) }), Js.both(Js.get(card, Js.text("hint")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(card, Js.text("hint"))), Js.list()) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.both(Js.get(card, Js.text("tour")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("startTour"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("compass"))), Js.get(words, Js.text("newcomer.tourStart")))) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("hideCard"), "with" to Js.list(Js.get(card, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(card, Js.text("hide")))))))) })
}

private fun hello(given66_: Value): Value {
  val from67_ = given66_
  val words = Js.get(from67_, Js.text("words"))
  val text = Js.get(from67_, Js.text("hello"))
  return Js.both(text, { Js.el(Js.text("section"), Js.obj("class" to Js.text("note hello"), "aria-label" to Js.get(words, Js.text("welcome.label"))), Js.list(icon(Js.get(ICONS(), Js.text("sparkles"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to text), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("hideHello"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("banner.dismiss")))))) })
}

private fun door(given68_: Value): Value {
  val from69_ = given68_
  val words = Js.get(from69_, Js.text("words"))
  val me = Js.get(from69_, Js.text("me"))
  return Js.both(Js.not(me), { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(heading(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("auth.doorTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("auth.signInBody"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary panel-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn")))))) })
}

private fun view(letter: Value, label: Value, picked: Value, id: Value, wide: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("view "), (if (picked.truthy()) Js.text("picked") else Js.text("")), Js.text(" "), (if (wide.truthy()) Js.text("") else Js.text("view-narrow")))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openView"), "with" to Js.list(id))))), Js.list(countIcon(letter), label))
}

private fun views(given70_: Value): Value {
  val from71_ = given70_
  val words = Js.get(from71_, Js.text("words"))
  val chips = Js.get(from71_, Js.text("chips"))
  val wide = Js.get(from71_, Js.text("wide"))
  val can = Js.get(from71_, Js.text("can"))
  return Js.both(Js.get(can, Js.text("sort")), { Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("feed.viewLabel"))), Js.list(Js.map(chips, fun(chip: Value, unused1_: Value): Value {
    return view(Js.get(ICONS(), Js.get(chip, Js.text("icon"))), Js.get(chip, Js.text("label")), Js.get(chip, Js.text("picked")), Js.get(chip, Js.text("id")), wide)
  }))) })
}

private fun savedCopies(given72_: Value): Value {
  val from73_ = given72_
  val words = Js.get(from73_, Js.text("words"))
  val copies = Js.get(from73_, Js.text("copies"))
  return Js.both(copies, { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("offline.savedListTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to (if (Js.get(copies, Js.text("length")).truthy()) Js.get(words, Js.text("offline.savedListIntro")) else Js.get(words, Js.text("offline.savedListEmpty")))), Js.list()), Js.map(copies, fun(given74_: Value, unused1_: Value): Value {
    val from75_ = given74_
    val href = Js.get(from75_, Js.text("href"))
    val text = Js.get(from75_, Js.text("text"))
    val ago = Js.get(from75_, Js.text("ago"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("found"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(icon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("found-title"), "text" to text), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to ago), Js.list())))))
  }))) })
}

private fun posts_(state: Value): Value {
  val from76_ = state
  val words = Js.get(from76_, Js.text("words"))
  val status = Js.get(from76_, Js.text("status"))
  val message = Js.get(from76_, Js.text("message"))
  val posts = Js.get(from76_, Js.text("posts"))
  val board = Js.get(from76_, Js.text("board"))
  val hasMore = Js.get(from76_, Js.text("hasMore"))
  val loadingMore = Js.get(from76_, Js.text("loadingMore"))
  val ended = Js.get(from76_, Js.text("ended"))
  if (Js.same(status, Js.text("loading")).truthy()) {
    return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
  }
  if (Js.same(status, Js.text("failed")).truthy()) {
    return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to message), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("list")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry")))))), savedCopies(state))
  }
  if (Js.both(Js.not(Js.get(posts, Js.text("length"))), { Js.not(Js.both(hasMore, { Js.get(state, Js.text("savedList")) })) }).truthy()) {
    return nothing(Js.get(ICONS(), Js.text("inbox")), Js.get(state, Js.text("empty")))
  }
  val older = Js.get(words, (if (Js.get(state, Js.text("saved")).truthy()) Js.text("feed.loadOlderSaved") else (if (Js.same(board, Js.text("suggestions")).truthy()) Js.text("feed.loadOlderSuggestions") else Js.text("feed.loadOlderPosts"))))
  return Js.list(Js.both(Js.not(Js.get(posts, Js.text("length"))), { nothing(Js.get(ICONS(), Js.text("magnifier")), Js.get(state, Js.text("empty"))) }), Js.map(posts, fun(post: Value, index: Value): Value {
    return inList(post, index, state)
  }), Js.both(hasMore, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "disabled" to loadingMore, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadMore"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), (if (loadingMore.truthy()) Js.get(words, Js.text("common.loading")) else older))) }), Js.both(ended, { Js.el(Js.text("div"), Js.obj("class" to Js.text("end")), Js.list(Js.el(Js.text("p"), Js.obj("text" to Js.get(words, Js.text("feed.endOfFeed"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toTop"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("arrowUp"))), Js.get(words, Js.text("feed.backToTop")))))) }))
}

private fun glance(given77_: Value): Value {
  val from78_ = given77_
  val words = Js.get(from78_, Js.text("words"))
  val thread = Js.get(from78_, Js.text("thread"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("glance"), "aria-label" to Js.get(words, Js.text("glance.label"))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("people"))), Js.get(thread, Js.text("people")))), Js.both(Js.get(thread, Js.text("top")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(Js.get(thread, Js.text("top")), Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("award"))), Js.get(Js.get(thread, Js.text("top")), Js.text("label")))) })))
}

private fun ways(given79_: Value): Value {
  val from80_ = given79_
  val words = Js.get(from80_, Js.text("words"))
  val thread = Js.get(from80_, Js.text("thread"))
  val from81_ = thread
  val enough = Js.get(from81_, Js.text("enough"))
  val byAuthor = Js.get(from81_, Js.text("byAuthor"))
  val listed = Js.get(from81_, Js.text("listed"))
  val jumping = Js.get(from81_, Js.text("jumping"))
  val entries = Js.get(from81_, Js.text("entries"))
  return Js.list(Js.both(Js.either(Js.either(enough, { byAuthor }), { listed }), { Js.el(Js.text("nav"), Js.obj("class" to Js.text("jumps"), "aria-label" to Js.get(words, Js.text("outline.label"))), Js.list(Js.el(Js.text("button"), Js.obj("class" to (if (jumping.truthy()) Js.text("button quiet small-button button-open") else Js.text("button quiet small-button")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleJumps"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("compass"))), Js.get(words, Js.text("outline.toggle")))), Js.both(jumping, { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.both(enough, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToLatest"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("arrowDown"))), Js.get(words, Js.text("post.latestReply")))) }), Js.both(byAuthor, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToAuthor"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("personRound"))), Js.get(words, Js.text("post.nextAuthorReply")))) }), Js.both(enough, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(Js.get(Js.get(thread, Js.text("post")), Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("arrowUp"))), Js.get(words, Js.text("post.firstPost")))) }))) }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("entries")), Js.list(Js.map(entries, fun(given82_: Value, unused1_: Value): Value {
    val from83_ = given82_
    val id = Js.get(from83_, Js.text("id"))
    val name = Js.get(from83_, Js.text("name"))
    val ago = Js.get(from83_, Js.text("ago"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(Js.get(thread, Js.text("at")), id).truthy()) Js.text("entry entry-here") else Js.text("entry")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpTo"), "with" to Js.list(id))))), Js.list(countIcon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-name"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "text" to ago), Js.list())))
  }))) }))) }))
}

private fun filterBox(given84_: Value): Value {
  val from85_ = given84_
  val words = Js.get(from85_, Js.text("words"))
  val thread = Js.get(from85_, Js.text("thread"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter"), "aria-label" to Js.get(words, Js.text("replyFilter.label"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("filter"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("replyFilter.label")), "placeholder" to Js.get(words, Js.text("replyFilter.placeholder")), "value" to Js.get(Js.get(thread, Js.text("filter")), Js.text("text")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("filter")))))), Js.list()), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("clearFilter"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("replyFilter.clear")))) }))), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(Js.get(thread, Js.text("filter")), Js.text("matches"))), Js.list()) })))
}

private fun answer(one: Value, index: Value, state: Value): Value {
  return Js.list(Js.both(Js.get(one, Js.text("firstNew")), { Js.el(Js.text("div"), Js.obj("id" to Js.text("new"), "class" to Js.text("news")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("news-line")), Js.list()), Js.el(Js.text("span"), Js.obj("text" to Js.get(Js.get(state, Js.text("words")), Js.text("catchUp.divider"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("news-line")), Js.list()))) }), card(Js.get(one, Js.text("card")), Js.obj("index" to index, "toggle" to Js.get(one, Js.text("toggle")), "opened" to Js.different(Js.get(one, Js.text("under")), Js.nothing()), "answers" to Js.get(one, Js.text("answers")), "fresh" to Js.get(one, Js.text("new"))), state), Js.both(Js.get(one, Js.text("under")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("under")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("under-line")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("under-replies")), Js.list(Js.both(Js.get(one, Js.text("waiting")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("common.loading"))), Js.list()) }), Js.both(Js.both(Js.not(Js.get(one, Js.text("waiting"))), { Js.same(Js.get(Js.get(one, Js.text("under")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("render.noReplies"))), Js.list()) }), Js.map(Js.get(one, Js.text("under")), fun(reply: Value, place: Value): Value {
    return card(reply, Js.obj("index" to place, "toggle" to Js.nothing(), "opened" to Js.no(), "answers" to Js.no(), "fresh" to Js.no()), state)
  }))))) }))
}

private fun conversation(state: Value): Value {
  val from86_ = state
  val words = Js.get(from86_, Js.text("words"))
  val thread = Js.get(from86_, Js.text("thread"))
  val wide = Js.get(from86_, Js.text("wide"))
  val from87_ = thread
  val slow = Js.get(from87_, Js.text("slow"))
  val locked = Js.get(from87_, Js.text("locked"))
  val any = Js.get(from87_, Js.text("any"))
  val filter = Js.get(from87_, Js.text("filter"))
  val all = Js.get(from87_, Js.text("replies"))
  val news = Js.get(from87_, Js.text("news"))
  val hasOlder = Js.get(from87_, Js.text("hasOlder"))
  val loadingOlder = Js.get(from87_, Js.text("loadingOlder"))
  if (Js.not(any).truthy()) {
    return Js.list(Js.both(locked, { note(Js.get(ICONS(), Js.text("lock")), Js.get(words, Js.text("threadLock.note")), Js.text("")) }), heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.repliesTitle")), Js.text("heading")), nothing(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.noReplies"))))
  }
  return Js.list(glance(state), Js.both(slow, { note(Js.get(ICONS(), Js.text("hourglass")), slow, Js.text("")) }), Js.both(locked, { note(Js.get(ICONS(), Js.text("lock")), Js.get(words, Js.text("threadLock.note")), Js.text("")) }), heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.repliesTitle")), Js.text("heading")), Js.both(Js.both(wide, { Js.not(Js.get(state, Js.text("touch"))) }), { note(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("post.keysHint")), Js.text("")) }), ways(state), Js.both(filter, { filterBox(state) }), Js.both(news, { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("jumpToNew"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("arrowDown"))), news)))) }), Js.both(Js.different(Js.get(thread, Js.text("byVotes")), Js.nothing()), { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "aria-pressed" to Js.get(thread, Js.text("byVotes")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("sortByVotes"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("sort"))), Js.get(words, (if (Js.get(thread, Js.text("byVotes")).truthy()) Js.text("postVotes.sortOldest") else Js.text("postVotes.sortByVotes"))))))) }), Js.map(all, fun(one: Value, index: Value): Value {
    return answer(one, index, state)
  }), Js.both(hasOlder, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "disabled" to loadingOlder, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadOlder"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, (if (loadingOlder.truthy()) Js.text("common.loading") else Js.text("post.loadOlderReplies"))))) }))
}

private fun FORMATS(): Value {
  return Js.list(Js.obj("kind" to Js.text("bold"), "icon" to Js.get(ICONS(), Js.text("bold")), "word" to Js.text("format.bold"), "typed" to Js.text("**…**")), Js.obj("kind" to Js.text("italic"), "icon" to Js.get(ICONS(), Js.text("italic")), "word" to Js.text("format.italic"), "typed" to Js.text("*…*")), Js.obj("kind" to Js.text("strike"), "icon" to Js.get(ICONS(), Js.text("strike")), "word" to Js.text("format.strike"), "typed" to Js.text("~~…~~")), Js.obj("kind" to Js.text("code"), "icon" to Js.get(ICONS(), Js.text("code")), "word" to Js.text("format.code"), "typed" to Js.text("`…`")), Js.obj("kind" to Js.text("spoiler"), "icon" to Js.get(ICONS(), Js.text("eyeOff")), "word" to Js.text("format.spoiler"), "typed" to Js.text("||…||")), Js.obj("kind" to Js.text("link"), "icon" to Js.get(ICONS(), Js.text("link")), "word" to Js.text("format.link"), "typed" to Js.text("[…](https://…)")), Js.obj("kind" to Js.text("quote"), "icon" to Js.get(ICONS(), Js.text("textQuote")), "word" to Js.text("format.quote"), "typed" to Js.text("> …")), Js.obj("kind" to Js.text("list"), "icon" to Js.get(ICONS(), Js.text("list")), "word" to Js.text("format.list"), "typed" to Js.text("- …")), Js.obj("kind" to Js.text("heading"), "icon" to Js.get(ICONS(), Js.text("title")), "word" to Js.text("format.heading"), "typed" to Js.text("# …")), Js.obj("kind" to Js.text("codeBlock"), "icon" to Js.get(ICONS(), Js.text("codeBlock")), "word" to Js.text("format.codeBlock"), "typed" to Js.text("```")))
}

private fun formatHelp(words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("format-help")), Js.list(Js.map(FORMATS(), fun(one: Value, unused1_: Value): Value {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("format-line")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("format-typed"), "text" to Js.get(one, Js.text("typed"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("small grow"), "text" to Js.get(words, Js.get(one, Js.text("word")))), Js.list())))
  }), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("format.note"))), Js.list())))
}

private fun toolbar(given88_: Value, given90_: Value): Value {
  val from89_ = given88_
  val name = Js.get(from89_, Js.text("name"))
  val emoji = Js.get(from89_, Js.text("emoji"))
  val saved = Js.get(from89_, Js.text("saved"))
  val from91_ = given90_
  val words = Js.get(from91_, Js.text("words"))
  val touch = Js.get(from91_, Js.text("touch"))
  val helping = Js.get(from91_, Js.text("formatHelp"))
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (touch.truthy()) Js.text("tools-touch") else Js.text("tools")), "data-place" to (if (touch.truthy()) Js.glue(Js.list(Js.text("tools-"), name)) else Js.nothing()), "role" to Js.text("toolbar"), "aria-label" to Js.get(words, Js.text("composer.toolbarLabel"))), Js.list(Js.map(FORMATS(), fun(one: Value, unused1_: Value): Value {
    return Js.el(Js.text("button"), Js.obj("class" to (if (touch.truthy()) Js.text("button quiet tool tool-touch") else Js.text("button quiet tool")), "aria-label" to Js.get(words, Js.get(one, Js.text("word"))), "title" to Js.get(words, Js.get(one, Js.text("word"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("format"), "with" to Js.list(name, Js.get(one, Js.text("kind"))))))), Js.list(icon(Js.get(one, Js.text("icon")))))
  }), Js.both(emoji, { Js.el(Js.text("button"), Js.obj("class" to (if (touch.truthy()) Js.text("button quiet tool tool-touch") else Js.text("button quiet tool")), "aria-label" to Js.get(words, Js.text("emojiPicker.open")), "title" to Js.get(words, Js.text("emojiPicker.open")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openEmoji"), "with" to Js.list(name))))), Js.list(icon(Js.get(ICONS(), Js.text("smile"))))) }), Js.both(saved, { Js.el(Js.text("button"), Js.obj("class" to (if (touch.truthy()) Js.text("button quiet tool tool-touch") else Js.text("button quiet tool")), "aria-label" to Js.get(words, Js.text("modules.label.cannedReplies")), "title" to Js.get(words, Js.text("cannedReplies.tooltip")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openSaved"), "with" to Js.list(name))))), Js.list(icon(Js.get(ICONS(), Js.text("clipboard"))))) }), Js.el(Js.text("button"), Js.obj("class" to (if (touch.truthy()) Js.text("button quiet tool-words tool-words-touch") else Js.text("button quiet tool-words")), "aria-expanded" to helping, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("formatHelp"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("question"))), Js.get(words, Js.text("format.summary")))))), Js.both(helping, { formatHelp(words) }))
}

private fun nameList(name: Value, names: Value, given92_: Value): Value {
  val from93_ = given92_
  val words = Js.get(from93_, Js.text("words"))
  val touch = Js.get(from93_, Js.text("touch"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("names"), "role" to Js.text("listbox"), "aria-label" to Js.get(words, Js.text("mentions.listLabel"))), Js.list(Js.map(names, fun(one: Value, unused1_: Value): Value {
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.both(Js.get(one, Js.text("here")), { Js.not(touch) }).truthy()) Js.text("menu-item picked") else Js.text("menu-item")), "role" to Js.text("option"), "aria-selected" to Js.get(one, Js.text("here")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("mention"), "with" to Js.list(name, Js.get(one, Js.text("name"))))))), Js.list(icon(Js.get(ICONS(), Js.text("person"))), Js.get(one, Js.text("name"))))
  })))
}

private fun DEADLINES(): Value {
  return Js.list(Js.obj("seconds" to Js.number(0.0), "word" to Js.text("polls.deadlineNone")), Js.obj("seconds" to Js.number(3600.0), "word" to Js.text("polls.deadlineHour")), Js.obj("seconds" to Js.number(86400.0), "word" to Js.text("polls.deadlineDay")), Js.obj("seconds" to Js.number(604800.0), "word" to Js.text("polls.deadlineWeek")), Js.obj("seconds" to Js.number(2592000.0), "word" to Js.text("polls.deadlineMonth")))
}

private fun EMOJI_GROUPS(): Value {
  return Js.obj("recent" to Js.text("emojiPicker.group.recent"), "results" to Js.text("emojiPicker.group.results"), "smileys" to Js.text("emojiPicker.group.smileys"), "people" to Js.text("emojiPicker.group.people"), "animals" to Js.text("emojiPicker.group.animals"), "food" to Js.text("emojiPicker.group.food"), "travel" to Js.text("emojiPicker.group.travel"), "activities" to Js.text("emojiPicker.group.activities"), "objects" to Js.text("emojiPicker.group.objects"), "symbols" to Js.text("emojiPicker.group.symbols"), "flags" to Js.text("emojiPicker.group.flags"))
}

private fun POLL_OPTIONS(): Value {
  return Js.list(Js.text("shell.pollOption1"), Js.text("shell.pollOption2"), Js.text("shell.pollOption3"), Js.text("shell.pollOption4"))
}

private fun pollPreview(given94_: Value): Value {
  val from95_ = given94_
  val question = Js.get(from95_, Js.text("question"))
  val options = Js.get(from95_, Js.text("options"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-question")), Js.list(icon(Js.get(ICONS(), Js.text("poll"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to question), Js.list()))), Js.map(options, fun(option: Value, unused1_: Value): Value {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-row")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-mark")), Js.list()), Js.el(Js.text("span"), Js.obj("text" to option), Js.list())))
  })))
}

private fun thumb(src: Value, label: Value, remove: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("thumb")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("thumb-button"), "aria-label" to label, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openPicture"), "with" to Js.list(src))))), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("thumb-picture"), "src" to src, "alt" to label), Js.list()))), remove))
}

private fun thumbs(name: Value, attached: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("thumbs")), Js.list(Js.map(Js.get(attached, Js.text("pictures")), fun(one: Value, index: Value): Value {
    return thumb(Js.get(one, Js.text("src")), Js.get(one, Js.text("name")), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "title" to Js.get(words, Js.text("gifs.removeImage")), "aria-label" to Js.get(words, Js.text("gifs.removeImage")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("dropPicture"), "with" to Js.list(name, index))))), Js.list(countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("common.remove")))))
  }), Js.map(Js.get(attached, Js.text("gifs")), fun(one: Value, unused1_: Value): Value {
    return thumb(Js.get(one, Js.text("src")), Js.get(words, Js.text("gifs.selectedImage")), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "title" to Js.get(words, Js.text("gifs.removeImage")), "aria-label" to Js.get(words, Js.text("gifs.removeImage")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("dropGif"), "with" to Js.list(name, Js.get(one, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("common.remove")))))
  })))
}

private fun extras(name: Value, attached: Value, words: Value): Value {
  return Js.list(Js.both(Js.either(Js.more(Js.get(Js.get(attached, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { Js.more(Js.get(Js.get(attached, Js.text("gifs")), Js.text("length")), Js.number(0.0)) }), { thumbs(name, attached, words) }), Js.both(Js.get(attached, Js.text("poll")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(pollPreview(Js.get(attached, Js.text("poll"))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("composer.pollAttached"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("dropPoll"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("common.remove")))))))) }), Js.both(Js.get(attached, Js.text("preparing")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("loader"))), Js.get(words, Js.text("common.loading")))) }), Js.both(Js.get(attached, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(attached, Js.text("trouble")), Js.text("note-red")) }), Js.both(Js.get(attached, Js.text("said")), { note(Js.get(ICONS(), Js.text("check")), Js.get(attached, Js.text("said")), Js.text("")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "disabled" to Js.not(Js.get(attached, Js.text("free"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pickPictures"), "with" to Js.list(name))))), Js.list(countIcon(Js.get(ICONS(), Js.text("paperclip"))), Js.get(words, Js.text("composer.attachImagesLabel")))), Js.both(Js.get(attached, Js.text("gallery")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "disabled" to Js.not(Js.get(attached, Js.text("free"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openGallery"), "with" to Js.list(name))))), Js.list(countIcon(Js.get(ICONS(), Js.text("images"))), Js.get(words, Js.text("composer.gallery")))) }), Js.both(Js.both(Js.get(attached, Js.text("polls")), { Js.not(Js.get(attached, Js.text("poll"))) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openPoll"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("poll"))), Js.get(words, Js.text("composer.pollLabel")))) }))), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(attached, Js.text("note"))), Js.list()))
}

private fun aside(letter: Value, text: Value, look: Value, button: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.glue(Js.list(Js.text("note "), look))), Js.list(icon(letter), Js.el(Js.text("div"), Js.obj("class" to Js.text("aside grow")), Js.list(Js.el(Js.text("p"), Js.obj("text" to text), Js.list()), button))))
}

private fun capsNote(name: Value, caps: Value, words: Value): Value {
  return (if (Js.same(caps, Js.text("loud")).truthy()) aside(Js.get(ICONS(), Js.text("capitals")), Js.get(words, Js.text("capsGuard.notice")), Js.text(""), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("lowerCaps"), "with" to Js.list(name))))), Js.list(countIcon(Js.get(ICONS(), Js.text("capitals"))), Js.get(words, Js.text("capsGuard.fix"))))) else aside(Js.get(ICONS(), Js.text("check")), Js.get(words, Js.text("capsGuard.lowered")), Js.text(""), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("undoCaps"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("undo"))), Js.get(words, Js.text("capsGuard.undo"))))))
}

private fun hintNote(given96_: Value, words: Value): Value {
  val from97_ = given96_
  val post = Js.get(from97_, Js.text("post"))
  val text = Js.get(from97_, Js.text("text"))
  val urgent = Js.get(from97_, Js.text("urgent"))
  return aside((if (urgent.truthy()) Js.get(ICONS(), Js.text("warning")) else Js.get(ICONS(), Js.text("lightbulb"))), text, (if (urgent.truthy()) Js.text("note-red") else Js.text("")), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("dismissHint"), "with" to Js.list(post))))), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("composerMessages.dismiss")))))
}

private fun writeBox(given98_: Value, label: Value, state: Value): Value {
  val from99_ = given98_
  val name = Js.get(from99_, Js.text("name"))
  val text = Js.get(from99_, Js.text("text"))
  val count = Js.get(from99_, Js.text("count"))
  val full = Js.get(from99_, Js.text("full"))
  val why = Js.get(from99_, Js.text("trouble"))
  val report = Js.get(from99_, Js.text("report"))
  val plain = Js.get(from99_, Js.text("plain"))
  val attached = Js.get(from99_, Js.text("attached"))
  val names = Js.get(from99_, Js.text("names"))
  val caps = Js.get(from99_, Js.text("caps"))
  val hint = Js.get(from99_, Js.text("hint"))
  val template = Js.get(from99_, Js.text("template"))
  val emoji = Js.get(from99_, Js.text("emoji"))
  val saved = Js.get(from99_, Js.text("saved"))
  val restored = Js.get(from99_, Js.text("restored"))
  return Js.list(Js.both(hint, { hintNote(hint, Js.get(state, Js.text("words"))) }), Js.both(Js.both(Js.not(report), { Js.not(plain) }), { toolbar(Js.obj("name" to name, "emoji" to emoji, "saved" to saved), state) }), Js.el(Js.text("textarea"), Js.obj("class" to Js.text("box write-box"), "name" to name, "aria-label" to label, "placeholder" to label, "data-paste" to (if (Js.either(report, { plain }).truthy()) Js.text("") else Js.text("page")), "value" to text, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(name))), "enter" to Js.list(Js.obj("do" to Js.text("send"), "with" to Js.list(name))))), Js.list()), Js.both(Js.more(Js.get(names, Js.text("length")), Js.number(0.0)), { nameList(name, names, state) }), Js.both(restored, { Js.el(Js.text("div"), Js.obj("class" to Js.text("answering")), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small grow"), "text" to restored), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("tossDraft"), "with" to Js.list(name))))), Js.list(countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(Js.get(state, Js.text("words")), Js.text("drafts.discard")))))) }), Js.el(Js.text("p"), Js.obj("class" to (if (full.truthy()) Js.text("small too-long") else Js.text("muted small")), "text" to count), Js.list()), Js.both(caps, { capsNote(name, caps, Js.get(state, Js.text("words"))) }), Js.both(template, { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("startOver"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("undo"))), Js.get(Js.get(state, Js.text("words")), Js.text("boardTemplates.reset")))))) }), Js.both(attached, { extras(name, attached, Js.get(state, Js.text("words"))) }), Js.both(Js.both(Js.get(state, Js.text("wide")), { Js.not(Js.get(state, Js.text("touch"))) }), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("composer.sendShortcut"))), Js.list()) }), Js.both(why, { note(Js.get(ICONS(), Js.text("warning")), why, Js.text("note-red")) }))
}

private fun sendButton(given100_: Value, letter: Value, label: Value, words: Value): Value {
  val from101_ = given100_
  val name = Js.get(from101_, Js.text("name"))
  val empty = Js.get(from101_, Js.text("empty"))
  val full = Js.get(from101_, Js.text("full"))
  val busy = Js.get(from101_, Js.text("busy"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.either(Js.either(empty, { full }), { busy }), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("send"), "with" to Js.list(name))))), Js.list(countIcon((if (busy.truthy()) Js.get(ICONS(), Js.text("loader")) else letter)), (if (busy.truthy()) Js.get(words, Js.text("common.loading")) else label)))
}

private fun writingAbout(state: Value): Value {
  val from102_ = state
  val words = Js.get(from102_, Js.text("words"))
  val about = Js.get(from102_, Js.text("about"))
  val wide = Js.get(from102_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.both(Js.get(about, Js.text("report")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("shell.reportIntro"))), Js.list()) }), writeBox(about, Js.get(words, (if (Js.get(about, Js.text("report")).truthy()) Js.text("shell.reportReason") else Js.text("render.editPostLabel"))), state), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(sendButton(about, (if (Js.get(about, Js.text("report")).truthy()) Js.get(ICONS(), Js.text("flag")) else Js.get(ICONS(), Js.text("check"))), Js.get(words, (if (Js.get(about, Js.text("report")).truthy()) Js.text("shell.reportSend") else Js.text("common.save"))), words), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.cancel")))))), Js.both(Js.get(about, Js.text("report")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openOutside"), "with" to Js.list(Js.get(about, Js.text("removal"))))))), Js.list(icon(Js.get(ICONS(), Js.text("shield"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("small grow"), "text" to Js.get(words, Js.text("shell.reportTakeItDown"))), Js.list()))) }), Js.both(Js.both(Js.get(about, Js.text("report")), { Js.get(about, Js.text("illegal")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openOutside"), "with" to Js.list(Js.get(about, Js.text("illegal"))))))), Js.list(icon(Js.get(ICONS(), Js.text("scale"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("small grow"), "text" to Js.get(words, Js.text("dsaReports.reason"))), Js.list()))) })))
}

private fun ASKING(): Value {
  return Js.obj("undo" to Js.get(ICONS(), Js.text("undo")), "block" to Js.get(ICONS(), Js.text("ban")), "delete" to Js.get(ICONS(), Js.text("trash")))
}

private fun question(given103_: Value): Value {
  val from104_ = given103_
  val words = Js.get(from104_, Js.text("words"))
  val asking = Js.get(from104_, Js.text("asking"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to Js.get(asking, Js.text("title"))), Js.list(heading(Js.get(ICONS(), Js.text("warning")), Js.get(asking, Js.text("title")), Js.text("panel-title")), Js.both(Js.get(asking, Js.text("body")), { Js.el(Js.text("p"), Js.obj("text" to Js.get(asking, Js.text("body"))), Js.list()) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button danger"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("yes"), "with" to Js.list())))), Js.list(countIcon(Js.get(ASKING(), Js.get(asking, Js.text("kind")))), Js.get(asking, Js.text("yes")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.cancel"))))))))))
}

private fun questions(given105_: Value): Value {
  val from106_ = given105_
  val words = Js.get(from106_, Js.text("words"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("forums")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("facts.title"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("facts.lede"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openOutside"), "with" to Js.list(HOME()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("account.answerThere"))))))))
}

private fun replyBox(state: Value): Value {
  val from107_ = state
  val words = Js.get(from107_, Js.text("words"))
  val thread = Js.get(from107_, Js.text("thread"))
  val asked = Js.get(from107_, Js.text("asked"))
  val from108_ = thread
  val write = Js.get(from108_, Js.text("write"))
  return Js.el(Js.text("section"), Js.obj("id" to Js.text("write"), "class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("reply")), Js.get(words, Js.text("common.reply")), Js.text("panel-title")), Js.both(asked, { questions(state) }), Js.both(Js.both(Js.not(asked), { Js.get(write, Js.text("to")) }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("answering")), Js.list(countIcon(Js.get(ICONS(), Js.text("reply"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("reply-name grow"), "text" to Js.get(write, Js.text("to"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("answer"), "with" to Js.list(Js.get(thread, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.cancel")))))) }), Js.both(Js.not(asked), { writeBox(write, Js.get(words, (if (Js.get(write, Js.text("to")).truthy()) Js.text("post.miniReplyPlaceholder") else Js.text("post.replyPlaceholder"))), state) }), Js.both(Js.get(write, Js.text("said")), { note(Js.get(ICONS(), Js.text("hourglass")), Js.get(write, Js.text("said")), Js.text("")) }), Js.both(Js.not(asked), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(sendButton(write, Js.get(ICONS(), Js.text("reply")), Js.get(words, Js.text("common.reply")), words))) })))
}

private fun suggested(given109_: Value): Value {
  val from110_ = given109_
  val words = Js.get(from110_, Js.text("words"))
  val thread = Js.get(from110_, Js.text("thread"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("suggestedTopics.title")), Js.text("panel-title")), Js.map(Js.get(thread, Js.text("suggested")), fun(given111_: Value, unused1_: Value): Value {
    val from112_ = given111_
    val href = Js.get(from112_, Js.text("href"))
    val text = Js.get(from112_, Js.text("text"))
    val by = Js.get(from112_, Js.text("by"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("found"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(icon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("found-title"), "text" to text), Js.list()), Js.both(by, { Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to by), Js.list()) })))))
  })))
}

private fun waitingReplies(given113_: Value): Value {
  val from114_ = given113_
  val words = Js.get(from114_, Js.text("words"))
  val thread = Js.get(from114_, Js.text("thread"))
  return Js.map(Js.get(thread, Js.text("waiting")), fun(one: Value, unused1_: Value): Value {
    return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide"), "aria-label" to Js.get(words, Js.text("offline.yourReply"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("marks")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("offline.yourReply"))), Js.list()), Js.both(Js.not(Js.get(one, Js.text("failed"))), { Js.el(Js.text("span"), Js.obj("class" to Js.text("chip waiting-chip")), Js.list(countIcon((if (Js.get(one, Js.text("going")).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("hourglass")))), Js.get(one, Js.text("note")))) }))), Js.both(Js.get(one, Js.text("failed")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("warning"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to Js.get(one, Js.text("note"))), Js.list()))) }), Js.el(Js.text("p"), Js.obj("class" to Js.text("words"), "text" to Js.get(one, Js.text("text"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "disabled" to Js.get(one, Js.text("going")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("dropWaiting"), "with" to Js.list(Js.get(one, Js.text("key"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("offline.discard"))))))))
  })
}

private fun pageTop(given115_: Value, letter: Value, title: Value): Value {
  val from116_ = given115_
  val words = Js.get(from116_, Js.text("words"))
  val room = Js.get(from116_, Js.text("room"))
  val deep = Js.get(from116_, Js.text("deep"))
  val rightToLeft = Js.get(from116_, Js.text("rightToLeft"))
  if (Js.same(room, Js.text("phone")).truthy()) {
    return Js.nothing()
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("page-top")), Js.list(Js.both(Js.either(deep, { Js.same(room, Js.text("two")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("common.back")), "title" to Js.get(words, Js.text("common.back")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("back"), "with" to Js.list())))), Js.list(icon((if (rightToLeft.truthy()) Js.get(ICONS(), Js.text("forward")) else Js.get(ICONS(), Js.text("back")))))) }), inRow(heading(letter, title, Js.text("page-heading"))), Js.both(Js.same(room, Js.text("three")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("common.close")), "title" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("closePosts"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("cross"))))) })))
}

private fun page(state: Value): Value {
  val from117_ = state
  val words = Js.get(from117_, Js.text("words"))
  val thread = Js.get(from117_, Js.text("thread"))
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("loading")).truthy()) {
    return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
  }
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("gone")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(state, Js.text("wide")).truthy()) Js.text("code-404") else Js.text("code-404 code-404-narrow")), "aria-hidden" to Js.text("true"), "text" to Js.text("404")), Js.list()), Js.el(Js.text("h2"), Js.obj("class" to Js.text("page-heading"), "text" to Js.get(words, Js.text("app.notFoundHeading"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("app.notFoundBody"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(HOME()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("home"))), Js.get(words, Js.text("app.notFoundHome"))))))))
  }
  if (Js.same(Js.get(thread, Js.text("status")), Js.text("failed")).truthy()) {
    return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to (if (Js.get(state, Js.text("copies")).truthy()) Js.get(words, Js.text("offline.notSaved")) else Js.get(thread, Js.text("message")))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("post")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry")))))), Js.both(Js.different(Js.get(state, Js.text("room")), Js.text("three")), { savedCopies(state) }))
  }
  return Js.list(pageTop(state, Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("post.conversationTitle"))), Js.both(Js.get(thread, Js.text("copy")), { aside(Js.get(ICONS(), Js.text("history")), Js.get(thread, Js.text("copy")), Js.text(""), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("post")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))))) }), card(Js.get(thread, Js.text("post")), Js.obj("index" to Js.number(0.0), "toggle" to Js.nothing(), "opened" to Js.no(), "answers" to Js.no(), "fresh" to Js.no()), state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("tags.chipsLabel"))), Js.list(Js.map(Js.get(thread, Js.text("tags")), fun(given118_: Value, unused1_: Value): Value {
    val from119_ = given118_
    val label = Js.get(from119_, Js.text("label"))
    val href = Js.get(from119_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("post-tag"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(ICONS(), Js.text("tag"))), label))
  }))) }), conversation(state), waitingReplies(state), Js.both(Js.get(thread, Js.text("write")), { replyBox(state) }), Js.both(Js.more(Js.get(Js.get(thread, Js.text("suggested")), Js.text("length")), Js.number(0.0)), { suggested(state) }))
}

private fun postRow(post: Value, words: Value, pin: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("member-row")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("found grow"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(post, Js.text("href"))))))), Js.list(icon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("found-title two-lines"), "text" to Js.get(post, Js.text("text"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("marks")), Js.list(Js.both(Js.different(Js.get(post, Js.text("likes")), Js.nothing()), { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("thumbUp"))), Js.get(post, Js.text("likes")))) }), Js.both(Js.get(post, Js.text("day")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "text" to Js.get(post, Js.text("day"))), Js.list()) }))))))), Js.both(pin, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pinPost"), "with" to Js.list(Js.get(post, Js.text("id"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("pin"))), Js.get(words, Js.text("profile.pinThread")))) })))
}

private fun memberButtons(given120_: Value): Value {
  val from121_ = given120_
  val words = Js.get(from121_, Js.text("words"))
  val profile = Js.get(from121_, Js.text("profile"))
  return Js.list(Js.both(Js.get(profile, Js.text("follow")), { Js.el(Js.text("button"), Js.obj("class" to (if (Js.get(Js.get(profile, Js.text("follow")), Js.text("on")).truthy()) Js.text("button quiet chosen") else Js.text("button primary")), "disabled" to Js.get(Js.get(profile, Js.text("follow")), Js.text("busy")), "aria-pressed" to Js.get(Js.get(profile, Js.text("follow")), Js.text("on")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("followMember"), "with" to Js.list(Js.not(Js.get(Js.get(profile, Js.text("follow")), Js.text("on")))))))), Js.list(countIcon((if (Js.get(Js.get(profile, Js.text("follow")), Js.text("busy")).truthy()) Js.get(ICONS(), Js.text("loader")) else (if (Js.get(Js.get(profile, Js.text("follow")), Js.text("on")).truthy()) Js.get(ICONS(), Js.text("followed")) else Js.get(ICONS(), Js.text("newPerson"))))), Js.get(words, (if (Js.get(Js.get(profile, Js.text("follow")), Js.text("on")).truthy()) Js.text("follow.following") else Js.text("follow.follow"))))) }), Js.both(Js.get(profile, Js.text("blocks")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("blockMember"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("ban"))), Js.get(words, Js.text("common.block")))) }), Js.both(Js.get(profile, Js.text("reports")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reportMember"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("flag"))), Js.get(words, Js.text("profile.reportProfile")))) }), Js.both(Js.get(profile, Js.text("own")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openOutside"), "with" to Js.list(Js.text("/?settings")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("profileEditor.title")))) }))
}

private fun memberTop(state: Value): Value {
  val from122_ = state
  val words = Js.get(from122_, Js.text("words"))
  val profile = Js.get(from122_, Js.text("profile"))
  val wide = Js.get(from122_, Js.text("wide"))
  val from123_ = profile
  val member = Js.get(from123_, Js.text("member"))
  val banner = Js.get(from123_, Js.text("banner"))
  val mood = Js.get(from123_, Js.text("mood"))
  val next = Js.get(from123_, Js.text("next"))
  val accent = Js.get(from123_, Js.text("accent"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (wide.truthy()) Js.text("member") else Js.text("member member-narrow")), "style" to (if (accent.truthy()) Js.obj("borderColor" to accent) else Js.nothing())), Js.list(tape(), Js.both(banner, { Js.el(Js.text("div"), Js.obj("class" to Js.text("member-banner"), "style" to (if (Js.get(banner, Js.text("color")).truthy()) Js.obj("background" to Js.get(banner, Js.text("color"))) else Js.nothing())), Js.list(Js.both(Js.get(banner, Js.text("text")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("member-banner-text"), "text" to Js.get(banner, Js.text("text"))), Js.list()) }))) }), Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("member-head") else Js.text("member-head member-head-narrow"))), Js.list(Js.el(Js.text("div"), Js.obj(), Js.list(avatar(member, Js.text("avatar-big")), Js.both(Js.get(member, Js.text("crowned")), { Js.el(Js.text("img"), Js.obj("class" to Js.text("crown crown-big"), "src" to CROWN(), "alt" to Js.text("")), Js.list()) }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("member-lines grow")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("marks")), Js.list(Js.el(Js.text("h1"), Js.obj("class" to (if (wide.truthy()) Js.text("member-name") else Js.text("member-name member-name-narrow")), "text" to Js.get(profile, Js.text("name"))), Js.list()), Js.both(Js.get(profile, Js.text("pronouns")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("muted"), "text" to Js.get(profile, Js.text("pronouns"))), Js.list()) }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(chipsOf(Js.get(profile, Js.text("chips"))))), Js.both(mood, { Js.el(Js.text("p"), Js.obj("class" to Js.text("words"), "text" to (if (Js.both(Js.get(mood, Js.text("emoji")), { Js.get(mood, Js.text("text")) }).truthy()) Js.glue(Js.list(Js.get(mood, Js.text("emoji")), Js.text(" "), Js.get(mood, Js.text("text")))) else Js.either(Js.get(mood, Js.text("emoji")), { Js.get(mood, Js.text("text")) }))), Js.list()) }))))), Js.both(Js.get(profile, Js.text("awaiting")), { note(Js.get(ICONS(), Js.text("hourglass")), Js.get(words, Js.text("profile.avatarAwaitingReview")), Js.text("")) }), Js.el(Js.text("p"), Js.obj("class" to (if (Js.get(profile, Js.text("bio")).truthy()) Js.text("words body") else Js.text("muted")), "text" to Js.either(Js.get(profile, Js.text("bio")), { Js.get(words, Js.text("profile.noBio")) })), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-foot")), Js.list(Js.both(Js.get(profile, Js.text("counts")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("chats"))), Js.get(profile, Js.text("counts")))) }), Js.both(Js.get(profile, Js.text("joined")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("calendar"))), Js.get(profile, Js.text("joined")))) }))), Js.both(next, { Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list((if (Js.get(Js.get(state, Js.text("fun")), Js.text("gold")).truthy()) Js.el(Js.text("span"), Js.obj("class" to Js.text("icon in-button gold"), "text" to Js.get(ICONS(), Js.text("award"))), Js.list()) else countIcon(Js.get(ICONS(), Js.text("award")))), Js.get(next, Js.text("text")))), Js.both(Js.get(next, Js.text("share")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("next-bar")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-fill"), "style" to Js.obj("width" to Js.get(next, Js.text("share")))), Js.list()))) }))) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(memberButtons(state)))))
}

private fun social(given124_: Value): Value {
  val from125_ = given124_
  val name = Js.get(from125_, Js.text("name"))
  val handle = Js.get(from125_, Js.text("handle"))
  val href = Js.get(from125_, Js.text("href"))
  return (if (href.truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("social"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(ICONS(), Js.text("link"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("text-link"), "text" to handle), Js.list()))) else Js.el(Js.text("div"), Js.obj("class" to Js.text("social")), Js.list(countIcon(Js.get(ICONS(), Js.text("person"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted"), "text" to name), Js.list()), Js.el(Js.text("span"), Js.obj("text" to handle), Js.list()))))
}

private fun memberLinks(given126_: Value): Value {
  val from127_ = given126_
  val title = Js.get(from127_, Js.text("title"))
  val open = Js.get(from127_, Js.text("open"))
  val all = Js.get(from127_, Js.text("all"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("fold"), "aria-expanded" to open, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleLinks"), "with" to Js.list(Js.not(open)))))), Js.list(icon(Js.get(ICONS(), Js.text("globe"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow bold"), "text" to title), Js.list()), icon((if (open.truthy()) Js.get(ICONS(), Js.text("up")) else Js.get(ICONS(), Js.text("down")))))), Js.both(open, { Js.el(Js.text("div"), Js.obj("class" to Js.text("socials")), Js.list(Js.map(all, fun(item0_: Value, item1_: Value): Value {
    return social(item0_)
  }))) })))
}

private fun memberSummary(given128_: Value): Value {
  val from129_ = given128_
  val words = Js.get(from129_, Js.text("words"))
  val from130_ = Js.get(from129_, Js.text("profile"))
  val summary = Js.get(from130_, Js.text("summary"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("chart")), Js.get(words, Js.text("userSummary.title")), Js.text("panel-title")), Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(Js.get(summary, Js.text("stats")), fun(given131_: Value, unused1_: Value): Value {
    val from132_ = given131_
    val label = Js.get(from132_, Js.text("label"))
    val count = Js.get(from132_, Js.text("count"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("stat")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("stat-count"), "text" to count), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to label), Js.list())))
  }))), Js.map(Js.get(summary, Js.text("lists")), fun(given133_: Value, unused1_: Value): Value {
    val from134_ = given133_
    val title = Js.get(from134_, Js.text("title"))
    val rows = Js.get(from134_, Js.text("rows"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("h3"), Js.obj("class" to Js.text("bold"), "text" to title), Js.list()), (if (Js.more(Js.get(rows, Js.text("length")), Js.number(0.0)).truthy()) Js.map(rows, fun(row: Value, unused1_: Value): Value {
      return postRow(row, words, Js.no())
    }) else Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("userSummary.empty"))), Js.list()))))
  }), Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("h3"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("userSummary.topBoards"))), Js.list()), Js.both(Js.same(Js.get(Js.get(summary, Js.text("boards")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("userSummary.empty"))), Js.list()) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(Js.get(summary, Js.text("boards")), fun(given135_: Value, unused1_: Value): Value {
    val from136_ = given135_
    val id = Js.get(from136_, Js.text("id"))
    val label = Js.get(from136_, Js.text("label"))
    val count = Js.get(from136_, Js.text("count"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("post-tag"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openBoard"), "with" to Js.list(id))))), Js.list(countIcon(boardIcon(id)), Js.glue(Js.list(label, Js.text(" ("), count, Js.text(")")))))
  })))))))
}

private fun memberYear(given137_: Value): Value {
  val from138_ = given137_
  val words = Js.get(from138_, Js.text("words"))
  val from139_ = Js.get(from138_, Js.text("profile"))
  val year = Js.get(from139_, Js.text("year"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("calendar")), Js.get(year, Js.text("title")), Js.text("panel-title")), Js.both(Js.more(Js.get(Js.get(year, Js.text("years")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("rewind.yearsLabel"))), Js.list(Js.map(Js.get(year, Js.text("years")), fun(given140_: Value, unused1_: Value): Value {
    val from141_ = given140_
    val one = Js.get(from141_, Js.text("year"))
    val picked = Js.get(from141_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("view picked") else Js.text("view")), "aria-pressed" to picked, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pickYear"), "with" to Js.list(one))))), Js.list(countIcon((if (picked.truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("calendar")))), Js.glue(Js.list(one))))
  }))) }), (if (Js.get(year, Js.text("empty")).truthy()) nothing(Js.get(ICONS(), Js.text("calendar")), Js.get(year, Js.text("empty"))) else Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(Js.get(year, Js.text("stats")), fun(given142_: Value, unused1_: Value): Value {
    val from143_ = given142_
    val label = Js.get(from143_, Js.text("label"))
    val count = Js.get(from143_, Js.text("count"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("stat")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("stat-count"), "text" to count), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to label), Js.list())))
  }))), Js.map(Js.get(year, Js.text("lines")), fun(text: Value, unused1_: Value): Value {
    return Js.el(Js.text("p"), Js.obj("text" to text), Js.list())
  }), Js.both(Js.get(year, Js.text("best")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("h3"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("rewind.topPost"))), Js.list()), postRow(Js.get(year, Js.text("best")), words, Js.no()))) })))))
}

private fun memberPosts(given144_: Value): Value {
  val from145_ = given144_
  val words = Js.get(from145_, Js.text("words"))
  val profile = Js.get(from145_, Js.text("profile"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("profile.threadsTitle")), Js.text("panel-title")), Js.both(Js.same(Js.get(profile, Js.text("postsStatus")), Js.text("loading")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("common.loading"))), Js.list()) }), Js.both(Js.same(Js.get(profile, Js.text("postsStatus")), Js.text("failed")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("profile.threadsLoadFailed")), Js.text("note-red")) }), Js.both(Js.both(Js.same(Js.get(profile, Js.text("postsStatus")), Js.text("ready")), { Js.same(Js.get(Js.get(profile, Js.text("posts")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("profile.threadsEmpty"))), Js.list()) }), Js.map(Js.get(profile, Js.text("posts")), fun(post: Value, unused1_: Value): Value {
    return postRow(post, words, Js.get(post, Js.text("pins")))
  })))
}

private fun wallNote(one: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to (if (Js.get(one, Js.text("pinned")).truthy()) Js.text("wall-note wall-pinned") else Js.text("wall-note"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("marks")), Js.list(Js.both(Js.get(one, Js.text("author")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("name name-link"), "text" to Js.get(Js.get(one, Js.text("author")), Js.text("name")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openMember"), "with" to Js.list(Js.get(Js.get(one, Js.text("author")), Js.text("name"))))))), Js.list()) }), chipsOf(Js.get(one, Js.text("chips"))), Js.both(Js.get(one, Js.text("pinned")), { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon pinned"), "text" to Js.get(ICONS(), Js.text("pin"))), Js.list()), Js.get(words, Js.text("wall.pinned")))) }), Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "title" to Js.get(one, Js.text("full")), "text" to Js.get(one, Js.text("ago"))), Js.list()))), written(one, words), Js.both(Js.either(Js.get(one, Js.text("replies")), { Js.get(one, Js.text("pins")) }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.both(Js.both(Js.get(one, Js.text("replies")), { Js.get(one, Js.text("author")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("wallReply"), "with" to Js.list(Js.get(Js.get(one, Js.text("author")), Js.text("name"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("reply"))), Js.get(words, Js.text("wall.reply")))) }), Js.both(Js.get(one, Js.text("pins")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("wallPin"), "with" to Js.list(Js.get(one, Js.text("note")), Js.not(Js.get(one, Js.text("pinned")))))))), Js.list(countIcon((if (Js.get(one, Js.text("pinned")).truthy()) Js.get(ICONS(), Js.text("unpin")) else Js.get(ICONS(), Js.text("pin")))), Js.get(words, (if (Js.get(one, Js.text("pinned")).truthy()) Js.text("wall.unpin") else Js.text("wall.pin"))))) }))) })))
}

private fun memberWall(state: Value): Value {
  val from146_ = state
  val words = Js.get(from146_, Js.text("words"))
  val profile = Js.get(from146_, Js.text("profile"))
  val asked = Js.get(from146_, Js.text("asked"))
  val from147_ = Js.get(profile, Js.text("wall"))
  val status = Js.get(from147_, Js.text("status"))
  val notes = Js.get(from147_, Js.text("notes"))
  val empty = Js.get(from147_, Js.text("empty"))
  val write = Js.get(from147_, Js.text("write"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("wall.title")), Js.text("panel-title")), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("wall.intro"))), Js.list()), Js.both(Js.both(write, { asked }), { questions(state) }), Js.both(Js.both(write, { Js.not(asked) }), { writeBox(write, Js.get(words, Js.text("wall.postLabel")), state) }), Js.both(Js.both(write, { Js.not(asked) }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(sendButton(write, Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("wall.postButton")), words))) }), Js.both(Js.same(status, Js.text("loading")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("common.loading"))), Js.list()) }), Js.both(Js.same(status, Js.text("failed")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("wall.loadFailed")), Js.text("note-red")) }), Js.both(Js.both(Js.same(status, Js.text("ready")), { Js.same(Js.get(notes, Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to empty), Js.list()) }), Js.map(notes, fun(one: Value, unused1_: Value): Value {
    return wallNote(one, words)
  })))
}

private fun memberPage(state: Value): Value {
  val from148_ = state
  val words = Js.get(from148_, Js.text("words"))
  val profile = Js.get(from148_, Js.text("profile"))
  val from149_ = profile
  val status = Js.get(from149_, Js.text("status"))
  val closed = Js.get(from149_, Js.text("closed"))
  val pinned = Js.get(from149_, Js.text("pinned"))
  val banned = Js.get(from149_, Js.text("banned"))
  val links = Js.get(from149_, Js.text("links"))
  val summary = Js.get(from149_, Js.text("summary"))
  val fields = Js.get(from149_, Js.text("fields"))
  val title = pageTop(state, Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("common.profile")))
  if (Js.same(status, Js.text("loading")).truthy()) {
    return Js.list(title, nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))))
  }
  if (Js.same(status, Js.text("failed")).truthy()) {
    return Js.list(title, Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(profile, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("post")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry")))))))
  }
  if (closed.truthy()) {
    return Js.list(title, Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("lock"))), Js.list()), Js.el(Js.text("h2"), Js.obj("class" to Js.text("heading"), "text" to Js.get(closed, Js.text("title"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(closed, Js.text("text"))), Js.list()))))
  }
  return Js.list(title, memberTop(state), Js.both(pinned, { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("pin")), Js.get(words, Js.text("profile.pinnedTitle")), Js.text("panel-title")), postRow(pinned, words, Js.no()), Js.both(Js.get(profile, Js.text("pins")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pinPost"), "with" to Js.list(Js.nothing()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("unpin"))), Js.get(words, Js.text("profile.unpinThread")))))) }))) }), Js.both(banned, { note(Js.get(ICONS(), Js.text("ban")), banned, Js.text("note-red")) }), Js.both(links, { memberLinks(links) }), Js.both(summary, { memberSummary(state) }), Js.both(Js.get(profile, Js.text("year")), { memberYear(state) }), Js.both(Js.more(Js.get(fields, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("userFields.profileTitle")), Js.text("panel-title")), Js.map(fields, fun(given150_: Value, unused1_: Value): Value {
    val from151_ = given150_
    val label = Js.get(from151_, Js.text("label"))
    val value = Js.get(from151_, Js.text("value"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to label), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("words"), "text" to value), Js.list())))
  }))) }), memberPosts(state), Js.both(Js.get(profile, Js.text("wall")), { memberWall(state) }))
}

private fun memberCard(given152_: Value): Value {
  val from153_ = given152_
  val words = Js.get(from153_, Js.text("words"))
  val from154_ = Js.get(from153_, Js.text("card"))
  val status = Js.get(from154_, Js.text("status"))
  val member = Js.get(from154_, Js.text("member"))
  val chips = Js.get(from154_, Js.text("chips"))
  val why = Js.get(from154_, Js.text("note"))
  val bio = Js.get(from154_, Js.text("bio"))
  val joined = Js.get(from154_, Js.text("joined"))
  val count = Js.get(from154_, Js.text("posts"))
  val href = Js.get(from154_, Js.text("href"))
  val wide = Js.get(from153_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums card-window") else Js.text("forums"))), Js.list(Js.both(Js.same(status, Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.different(status, Js.text("loading")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("marks")), Js.list(Js.both(member, { Js.el(Js.text("div"), Js.obj(), Js.list(avatar(member, Js.text("")), Js.both(Js.get(member, Js.text("crowned")), { Js.el(Js.text("img"), Js.obj("class" to Js.text("crown"), "src" to CROWN(), "alt" to Js.text("")), Js.list()) }))) }), chipsOf(chips))) }), Js.both(why, { note(Js.get(ICONS(), Js.text("lock")), why, Js.text("")) }), Js.both(bio, { Js.el(Js.text("p"), Js.obj("class" to Js.text("words"), "text" to bio), Js.list()) }), Js.both(Js.either(joined, { count }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-foot")), Js.list(Js.both(joined, { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("calendar"))), joined)) }), Js.both(count, { Js.el(Js.text("span"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("chat"))), count)) }))) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.both(Js.both(Js.same(status, Js.text("ready")), { Js.not(why) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(ICONS(), Js.text("person"))), Js.get(words, Js.text("userCard.viewProfile")))) }), closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun marked(part: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(part, Js.text("hit")).truthy()) Js.text("hit") else Js.text("")), "text" to Js.get(part, Js.text("text"))), Js.list())
}

private fun choices(given155_: Value): Value {
  val from156_ = given155_
  val kind = Js.get(from156_, Js.text("kind"))
  val label = Js.get(from156_, Js.text("label"))
  val all = Js.get(from156_, Js.text("all"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to label), Js.list(icon((if (Js.same(kind, Js.text("since")).truthy()) Js.get(ICONS(), Js.text("calendar")) else Js.get(ICONS(), Js.text("sort")))), Js.map(all, fun(given157_: Value, unused1_: Value): Value {
    val from158_ = given157_
    val text = Js.get(from158_, Js.text("text"))
    val href = Js.get(from158_, Js.text("href"))
    val picked = Js.get(from158_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("view picked") else Js.text("view")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.both(picked, { countIcon(Js.get(ICONS(), Js.text("check"))) }), text))
  })))
}

private fun findBox(given159_: Value): Value {
  val from160_ = given159_
  val words = Js.get(from160_, Js.text("words"))
  val wanted = Js.get(from160_, Js.text("wanted"))
  val wide = Js.get(from160_, Js.text("wide"))
  val recent = Js.get(from160_, Js.text("recent"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("search"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("shell.searchLabel")), "placeholder" to Js.get(words, Js.text("shell.searchPlaceholder")), "maxlength" to Js.number(100.0), "value" to wanted, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("search")))), "enter" to Js.list(Js.obj("do" to Js.text("search"), "with" to Js.list())))), Js.list()), Js.both(Js.both(Js.both(wide, { recent }), { Js.not(Js.get(recent, Js.text("open"))) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button box-button"), "aria-label" to Js.get(words, Js.text("search.recentTitle")), "title" to Js.get(words, Js.text("search.recentTitle")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("recent")))))), Js.list(icon(Js.get(ICONS(), Js.text("history"))))) }), Js.both(Js.not(wide), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary icon-button box-button"), "aria-label" to Js.get(words, Js.text("shell.search")), "title" to Js.get(words, Js.text("shell.search")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("search"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("magnifier"))))) })))
}

private fun lately(given161_: Value): Value {
  val from162_ = given161_
  val words = Js.get(from162_, Js.text("words"))
  val recent = Js.get(from162_, Js.text("recent"))
  return Js.both(Js.both(recent, { Js.get(recent, Js.text("open")) }), { Js.el(Js.text("section"), Js.obj("class" to Js.text("names"), "aria-label" to Js.get(words, Js.text("search.recentTitle"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, Js.text("search.recentTitle")))), Js.map(Js.get(recent, Js.text("all")), fun(text: Value, unused1_: Value): Value {
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("searchAgain"), "with" to Js.list(text))))), Js.list(icon(Js.get(ICONS(), Js.text("magnifier"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow recent-text"), "text" to text), Js.list())))
  }), Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("forgetSearches"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("search.recentClear")))))) })
}

private fun found(letter: Value, title: Value, about: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("found")), Js.list(icon(letter), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(title, about))))
}

private fun foundReply(given163_: Value, words: Value): Value {
  val from164_ = given163_
  val where = Js.get(from164_, Js.text("where"))
  val parts = Js.get(from164_, Js.text("parts"))
  val href = Js.get(from164_, Js.text("href"))
  return Js.el(Js.text("article"), Js.obj("class" to Js.text("panel")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("reply"))), where)), Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("feed.openThread"))))))
}

private fun foundPerson(given165_: Value): Value {
  val from166_ = given165_
  val parts = Js.get(from166_, Js.text("parts"))
  val href = Js.get(from166_, Js.text("href"))
  val bio = Js.get(from166_, Js.text("bio"))
  return found(Js.get(ICONS(), Js.text("person")), Js.el(Js.text("button"), Js.obj("class" to Js.text("found-title"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))))), Js.both(bio, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to bio), Js.list()) }))
}

private fun foundPost(given167_: Value): Value {
  val from168_ = given167_
  val parts = Js.get(from168_, Js.text("parts"))
  val href = Js.get(from168_, Js.text("href"))
  val about = Js.get(from168_, Js.text("line"))
  return found(Js.get(ICONS(), Js.text("newspaper")), Js.el(Js.text("button"), Js.obj("class" to Js.text("found-title"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words")), Js.list(Js.map(parts, fun(item0_: Value, item1_: Value): Value {
    return marked(item0_)
  }))))), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to about), Js.list()))
}

private fun everyWord(given169_: Value): Value {
  val from170_ = given169_
  val words = Js.get(from170_, Js.text("words"))
  val search = Js.get(from170_, Js.text("search"))
  return Js.list(Js.both(Js.not(Js.get(search, Js.text("asked"))), { note(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("search.fullHint")), Js.text("")) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.same(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, Js.text("search.fullEmpty"))) }), Js.both(Js.more(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(Js.map(Js.get(search, Js.text("found")), fun(item0_: Value, item1_: Value): Value {
    return foundPost(item0_)
  }))) }), Js.both(Js.get(search, Js.text("hasMore")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "disabled" to Js.get(search, Js.text("loadingMore")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadMore"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, (if (Js.get(search, Js.text("loadingMore")).truthy()) Js.text("common.loading") else Js.text("longPost.showMore"))))) }))
}

private fun quickly(state: Value): Value {
  val from171_ = state
  val words = Js.get(from171_, Js.text("words"))
  val search = Js.get(from171_, Js.text("search"))
  val foundPosts = Js.get(from171_, Js.text("foundPosts"))
  return Js.list(Js.both(Js.get(search, Js.text("replies")), { heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("feed.repliesTitle")), Js.text("heading")) }), Js.both(Js.get(search, Js.text("replies")), { (if (Js.get(Js.get(search, Js.text("replies")), Js.text("length")).truthy()) Js.map(Js.get(search, Js.text("replies")), fun(one: Value, unused1_: Value): Value {
    return foundReply(one, words)
  }) else nothing(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("feed.noReplyMatches")))) }), Js.el(Js.text("section"), Js.obj("class" to Js.text("panel")), Js.list(heading(Js.get(ICONS(), Js.text("people")), Js.get(words, Js.text("feed.peopleTitle")), Js.text("panel-title")), (if (Js.get(Js.get(search, Js.text("people")), Js.text("length")).truthy()) Js.map(Js.get(search, Js.text("people")), fun(item0_: Value, item1_: Value): Value {
    return foundPerson(item0_)
  }) else Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("feed.noUserMatches"))), Js.list())))), heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("feed.postsTitle")), Js.text("heading")), (if (Js.get(foundPosts, Js.text("length")).truthy()) Js.map(foundPosts, fun(post: Value, index: Value): Value {
    return inList(post, index, state)
  }) else nothing(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("render.noPosts")))))
}

private fun results(state: Value): Value {
  val from172_ = state
  val words = Js.get(from172_, Js.text("words"))
  val search = Js.get(from172_, Js.text("search"))
  return Js.list(Js.both(Js.get(state, Js.text("wide")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("page-top")), Js.list(inRow(heading(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, (if (Js.get(search, Js.text("full")).truthy()) Js.text("modules.label.search") else Js.text("feed.searchResults"))), Js.text("heading"))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("common.close")), "title" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("closeSearch"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("cross"))))))) }), Js.both(Js.get(search, Js.text("asked")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(search, Js.text("title"))), Js.list()) }), Js.both(Js.get(search, Js.text("asked")), { Js.map(Js.get(search, Js.text("choices")), fun(item0_: Value, item1_: Value): Value {
    return choices(item0_)
  }) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.get(search, Js.text("full")) }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(search, Js.text("classic"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("magnifier"))), Js.get(words, Js.text("search.fullClassic")))))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(search, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("list")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry")))))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("ready")), { (if (Js.get(search, Js.text("full")).truthy()) everyWord(state) else Js.both(Js.get(search, Js.text("asked")), { quickly(state) })) }))
}

private fun listedPost(given173_: Value, index: Value, words: Value): Value {
  val from174_ = given173_
  val id = Js.get(from174_, Js.text("id"))
  val text = Js.get(from174_, Js.text("text"))
  val board = Js.get(from174_, Js.text("board"))
  val boardLabel = Js.get(from174_, Js.text("boardLabel"))
  val boardIndex = Js.get(from174_, Js.text("boardIndex"))
  val by = Js.get(from174_, Js.text("by"))
  val answers = Js.get(from174_, Js.text("replies"))
  val likes = Js.get(from174_, Js.text("likes"))
  val day = Js.get(from174_, Js.text("day"))
  return Js.el(Js.text("article"), Js.obj("id" to Js.glue(Js.list(Js.text("slip-"), id)), "class" to Js.glue(Js.list(Js.text("slip "), Js.get(STRIPS(), Js.remainder(index, Js.number(3.0))))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pick"), "with" to Js.list(id))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("slip-top")), Js.list(scrap(board, boardIndex), Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-name"), "text" to Js.fallback(by, { Js.get(words, Js.text("render.removedAccount")) })), Js.list()), Js.both(day, { Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-time"), "text" to day), Js.list()) }))), Js.el(Js.text("p"), Js.obj("class" to Js.text("slip-text"), "text" to text), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("slip-marks")), Js.list(Js.el(Js.text("span"), Js.obj("text" to boardLabel), Js.list()), Js.both(Js.different(likes, Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), likes) }), Js.both(Js.different(answers, Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("render.replies")), answers) })))))
}

private fun STAT_ICONS(): Value {
  return Js.obj("threads" to Js.get(ICONS(), Js.text("newspaper")), "posts" to Js.get(ICONS(), Js.text("newspaper")), "replies" to Js.get(ICONS(), Js.text("chats")), "reactionsReceived" to Js.get(ICONS(), Js.text("smile")), "likesReceived" to Js.get(ICONS(), Js.text("thumbUp")), "likesGiven" to Js.get(ICONS(), Js.text("thumbUp")))
}

private fun PLACE_LOOKS(): Value {
  return Js.list(Js.text("place place-first"), Js.text("place place-second"), Js.text("place place-third"))
}

private fun listedPerson(given175_: Value): Value {
  val from176_ = given175_
  val name = Js.get(from176_, Js.text("name"))
  val href = Js.get(from176_, Js.text("href"))
  val rank = Js.get(from176_, Js.text("rank"))
  val stats = Js.get(from176_, Js.text("stats"))
  val score = Js.get(from176_, Js.text("score"))
  val joined = Js.get(from176_, Js.text("joined"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("slip person-row"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list((if (rank.truthy()) Js.el(Js.text("span"), Js.obj("class" to Js.fallback(Js.get(PLACE_LOOKS(), Js.subtract(rank, Js.number(1.0))), { Js.text("place") }), "text" to Js.glue(Js.list(Js.text("#"), rank))), Js.list()) else icon(Js.get(ICONS(), Js.text("person")))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("person-name"), "text" to name), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("slip-marks")), Js.list(Js.map(stats, fun(stat: Value, unused1_: Value): Value {
    return Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-count")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon slip-icon"), "text" to Js.get(STAT_ICONS(), Js.get(stat, Js.text("name")))), Js.list()), Js.el(Js.text("span"), Js.obj("text" to Js.glue(Js.list(Js.get(stat, Js.text("count")), Js.text(" "), Js.get(stat, Js.text("label"))))), Js.list())))
  }))), Js.both(joined, { Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "text" to joined), Js.list()) }))), Js.both(score, { Js.el(Js.text("div"), Js.obj("class" to Js.text("score")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("stat-count"), "text" to Js.get(score, Js.text("count"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "text" to Js.get(score, Js.text("label"))), Js.list()))) })))
}

private fun listBox(given177_: Value): Value {
  val from178_ = given177_
  val label = Js.get(from178_, Js.text("label"))
  val button = Js.get(from178_, Js.text("button"))
  val text = Js.get(from178_, Js.text("text"))
  val most = Js.get(from178_, Js.text("most"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("in-list"), "type" to Js.text("search"), "aria-label" to label, "placeholder" to label, "maxlength" to most, "value" to text, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("in-list")))), "enter" to Js.list(Js.obj("do" to Js.text("findInList"), "with" to Js.list())))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary icon-button box-button"), "aria-label" to button, "title" to button, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("findInList"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("magnifier")))))))
}

private fun listRows(given179_: Value): Value {
  val from180_ = given179_
  val words = Js.get(from180_, Js.text("words"))
  val listed = Js.get(from180_, Js.text("listed"))
  return Js.list(Js.both(Js.get(listed, Js.text("empty")), { nothing(Js.get(LIST_ICONS(), Js.get(listed, Js.text("kind"))), Js.get(listed, Js.text("empty"))) }), Js.both(Js.more(Js.get(Js.get(listed, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(Js.get(listed, Js.text("tags")), fun(given181_: Value, unused1_: Value): Value {
    val from182_ = given181_
    val label = Js.get(from182_, Js.text("label"))
    val href = Js.get(from182_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("post-tag post-tag-big"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(ICONS(), Js.text("tag"))), label))
  }))) }), Js.map(Js.get(listed, Js.text("posts")), fun(one: Value, index: Value): Value {
    return listedPost(one, index, words)
  }), Js.map(Js.get(listed, Js.text("people")), fun(one: Value, unused1_: Value): Value {
    return listedPerson(one)
  }), Js.both(Js.get(listed, Js.text("hasMore")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary older"), "disabled" to Js.get(listed, Js.text("loadingMore")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("loadMore"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, (if (Js.get(listed, Js.text("loadingMore")).truthy()) Js.text("common.loading") else Js.text("longPost.showMore"))))) }))
}

private fun readingPage(text: Value, words: Value): Value {
  return Js.el(Js.text("article"), Js.obj("class" to Js.text("card reading")), Js.list(Js.both(Js.get(text, Js.text("note")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(text, Js.text("note")), Js.text("")) }), Js.both(Js.get(text, Js.text("updated")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(text, Js.text("updated"))), Js.list()) }), Js.map(Js.get(text, Js.text("blocks")), fun(one: Value, unused1_: Value): Value {
    return block(text, one, words)
  }), Js.both(Js.get(text, Js.text("post")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(text, Js.text("post"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("chat"))), Js.get(words, Js.text("publishedPage.discussion")))))) })))
}

private fun readerPage(state: Value): Value {
  val from183_ = state
  val words = Js.get(from183_, Js.text("words"))
  val reader = Js.get(from183_, Js.text("reader"))
  return Js.list(pageTop(state, Js.get(LIST_ICONS(), Js.get(reader, Js.text("kind"))), Js.get(reader, Js.text("title"))), Js.both(Js.same(Js.get(reader, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(reader, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(reader, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("post")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry")))))) }), (if (Js.get(reader, Js.text("empty")).truthy()) nothing(Js.get(LIST_ICONS(), Js.get(reader, Js.text("kind"))), Js.get(reader, Js.text("empty"))) else Js.both(Js.get(reader, Js.text("text")), { readingPage(Js.get(reader, Js.text("text")), words) })))
}

private fun listing(state: Value): Value {
  val from184_ = state
  val words = Js.get(from184_, Js.text("words"))
  val listed = Js.get(from184_, Js.text("listed"))
  return Js.list(Js.both(Js.get(state, Js.text("wide")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("page-top")), Js.list(inRow(heading(Js.get(LIST_ICONS(), Js.get(listed, Js.text("kind"))), Js.get(listed, Js.text("title")), Js.text("heading"))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("common.close")), "title" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("closeList"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("cross"))))))) }), Js.both(Js.get(listed, Js.text("find")), { listBox(Js.get(listed, Js.text("find"))) }), Js.both(Js.get(listed, Js.text("syntax")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("filter.help"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("code"), "dir" to Js.text("ltr"), "text" to Js.get(listed, Js.text("syntax"))), Js.list()))) }), Js.map(Js.get(listed, Js.text("choices")), fun(item0_: Value, item1_: Value): Value {
    return choices(item0_)
  }), Js.both(Js.get(listed, Js.text("points")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(listed, Js.text("points"))), Js.list()) }), Js.both(Js.get(listed, Js.text("ignored")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(listed, Js.text("ignored")), Js.text("")) }), Js.both(Js.same(Js.get(listed, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(listed, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(listed, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("list")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry")))))) }), Js.both(Js.same(Js.get(listed, Js.text("status")), Js.text("ready")), { listRows(state) }), Js.both(Js.get(listed, Js.text("members")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.text("/users")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("people"))), Js.get(words, Js.text("userDirectory.allMembers")))))) }))
}

private fun savedTools(given185_: Value): Value {
  val from186_ = given185_
  val words = Js.get(from186_, Js.text("words"))
  val savedList = Js.get(from186_, Js.text("savedList"))
  return Js.both(savedList, { Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("feed.savedPrivate"))), Js.list()), Js.both(Js.get(savedList, Js.text("makes")), { Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("folders.filterLabel"))), Js.list(Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(Js.get(savedList, Js.text("folder")), Js.nothing()).truthy()) Js.text("view picked") else Js.text("view")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SAVED()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("bookmarks"))), Js.get(words, Js.text("folders.allSaved")))), Js.map(Js.get(savedList, Js.text("folders")), fun(given187_: Value, unused1_: Value): Value {
    val from188_ = given187_
    val name = Js.get(from188_, Js.text("name"))
    val href = Js.get(from188_, Js.text("href"))
    val picked = Js.get(from188_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("view picked") else Js.text("view")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(ICONS(), Js.text("folder"))), name))
  }), Js.el(Js.text("button"), Js.obj("class" to Js.text("view"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("newFolder"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("plus"))), Js.get(words, Js.text("folders.new")))))) }), Js.both(Js.get(savedList, Js.text("name")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("renameFolder"), "with" to Js.list(Js.get(savedList, Js.text("folder"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("folders.rename")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("deleteFolder"), "with" to Js.list(Js.get(savedList, Js.text("folder"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("folders.delete")))))) }), Js.both(Js.different(Js.get(savedList, Js.text("find")), Js.nothing()), { Js.el(Js.text("input"), Js.obj("class" to Js.text("box"), "name" to Js.text("in-saved"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("feed.savedSearchLabel")), "placeholder" to Js.get(words, Js.text("feed.savedSearchLabel")), "maxlength" to Js.number(100.0), "value" to Js.get(savedList, Js.text("find")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("in-saved")))))), Js.list()) })) })
}

private fun folderWindow(given189_: Value): Value {
  val from190_ = given189_
  val words = Js.get(from190_, Js.text("words"))
  val naming = Js.get(from190_, Js.text("naming"))
  val wide = Js.get(from190_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("folders.namePrompt"))), Js.list()), Js.el(Js.text("input"), Js.obj("class" to Js.text("box"), "name" to Js.text("folder"), "type" to Js.text("text"), "aria-label" to Js.get(words, Js.text("folders.namePrompt")), "maxlength" to Js.number(40.0), "value" to Js.get(naming, Js.text("text")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("folder")))), "enter" to Js.list(Js.obj("do" to Js.text("saveFolder"), "with" to Js.list())))), Js.list()))), Js.both(Js.get(naming, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(naming, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.either(Js.get(naming, Js.text("busy")), { Js.not(Js.get(naming, Js.text("fits"))) }), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("saveFolder"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(naming, Js.text("busy")).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("check")))), Js.get(words, (if (Js.get(naming, Js.text("busy")).truthy()) Js.text("common.loading") else Js.text("common.save"))))), closeButton(Js.get(words, Js.text("common.cancel")))))))
}

private fun shelfWindow(given191_: Value): Value {
  val from192_ = given191_
  val words = Js.get(from192_, Js.text("words"))
  val shelf = Js.get(from192_, Js.text("shelf"))
  val wide = Js.get(from192_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.map(shelf, fun(given193_: Value, unused1_: Value): Value {
    val from194_ = given193_
    val id = Js.get(from194_, Js.text("id"))
    val name = Js.get(from194_, Js.text("name"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("shelve"), "with" to Js.list(id))))), Js.list(icon(Js.get(ICONS(), Js.text("folder"))), name))
  }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(closeButton(Js.get(words, Js.text("common.cancel")))))))
}

private fun notice(given195_: Value, words: Value): Value {
  val from196_ = given195_
  val id = Js.get(from196_, Js.text("id"))
  val day = Js.get(from196_, Js.text("day"))
  val text = Js.get(from196_, Js.text("text"))
  val kind = Js.get(from196_, Js.text("kind"))
  val unread = Js.get(from196_, Js.text("unread"))
  val ago = Js.get(from196_, Js.text("ago"))
  val full = Js.get(from196_, Js.text("full"))
  return Js.list(Js.both(day, { Js.el(Js.text("h3"), Js.obj("class" to Js.text("day"), "text" to day), Js.list()) }), Js.el(Js.text("button"), Js.obj("class" to (if (unread.truthy()) Js.text("notice notice-new") else Js.text("notice")), "aria-label" to (if (unread.truthy()) Js.glue(Js.list(Js.get(words, Js.text("bell.unreadTag")), Js.text(", "), text)) else text), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openNotice"), "with" to Js.list(id))))), Js.list(icon((if (Js.same(kind, Js.text("reply")).truthy()) Js.get(ICONS(), Js.text("reply")) else Js.get(ICONS(), Js.text("megaphone")))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(Js.el(Js.text("p"), Js.obj("class" to (if (unread.truthy()) Js.text("words bold") else Js.text("words")), "text" to text), Js.list()), Js.both(ago, { Js.el(Js.text("span"), Js.obj("class" to Js.text("time"), "title" to full, "text" to ago), Js.list()) }))))))
}

private fun notices(state: Value): Value {
  val from197_ = state
  val words = Js.get(from197_, Js.text("words"))
  val bell = Js.get(from197_, Js.text("bell"))
  if (Js.same(Js.get(bell, Js.text("status")), Js.text("loading")).truthy()) {
    return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
  }
  if (Js.same(Js.get(bell, Js.text("status")), Js.text("failed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("empty")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(ICONS(), Js.text("warning"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(bell, Js.text("message"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("list")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))))))
  }
  if (Js.not(Js.get(bell, Js.text("any"))).truthy()) {
    return nothing(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("bell.empty")))
  }
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("check"), "aria-pressed" to Js.get(bell, Js.text("unreadOnly")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchUnread"), "with" to Js.list())))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (Js.get(bell, Js.text("unreadOnly")).truthy()) Js.text("check-box check-on") else Js.text("check-box"))), Js.list(Js.both(Js.get(bell, Js.text("unreadOnly")), { icon(Js.get(ICONS(), Js.text("check"))) }))), Js.get(words, Js.text("bell.unreadOnly")))), Js.both(Js.get(state, Js.text("unread")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("readAll"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("readAll"))), Js.get(words, Js.text("bell.markAllRead")))) }))), Js.both(Js.same(Js.get(Js.get(bell, Js.text("rows")), Js.text("length")), Js.number(0.0)), { nothing(Js.get(ICONS(), Js.text("check")), Js.get(words, Js.text("bell.noUnread"))) }), Js.map(Js.get(bell, Js.text("rows")), fun(row: Value, unused1_: Value): Value {
    return notice(row, words)
  }))
}

private fun bellTitle(given198_: Value, look: Value): Value {
  val from199_ = given198_
  val words = Js.get(from199_, Js.text("words"))
  return heading(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("bell.label")), look)
}

private fun settingButton(given200_: Value, busy: Value): Value {
  val from201_ = given200_
  val id = Js.get(from201_, Js.text("id"))
  val label = Js.get(from201_, Js.text("label"))
  val name = Js.get(from201_, Js.text("icon"))
  val look = Js.get(from201_, Js.text("look"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(look, Js.text("primary")).truthy()) Js.text("button primary") else (if (Js.same(look, Js.text("danger")).truthy()) Js.text("button danger") else Js.text("button quiet"))), "disabled" to busy, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pressSetting"), "with" to Js.list(id))))), Js.list(countIcon(Js.get(ICONS(), name)), label))
}

private fun settingLine(given202_: Value): Value {
  val from203_ = given202_
  val kind = Js.get(from203_, Js.text("kind"))
  val name = Js.get(from203_, Js.text("name"))
  val label = Js.get(from203_, Js.text("label"))
  val help = Js.get(from203_, Js.text("help"))
  val most = Js.get(from203_, Js.text("most"))
  val value = Js.get(from203_, Js.text("value"))
  val sends = Js.get(from203_, Js.text("sends"))
  val placeholder = Js.get(from203_, Js.text("placeholder"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to label), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.both(Js.both(Js.same(kind, Js.text("color")), { value }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("swatch"), "style" to Js.obj("background" to value)), Js.list()) }), Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to name, "type" to (if (Js.same(kind, Js.text("password")).truthy()) Js.text("password") else Js.text("text")), "aria-label" to label, "placeholder" to Js.fallback(placeholder, { Js.text("") }), "maxlength" to most, "value" to value, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(name))), "enter" to Js.list(Js.obj("do" to Js.text("pressSetting"), "with" to Js.list(sends))))), Js.list()))), Js.both(help, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to help), Js.list()) })))
}

private fun settingText(given204_: Value): Value {
  val from205_ = given204_
  val kind = Js.get(from205_, Js.text("kind"))
  val name = Js.get(from205_, Js.text("name"))
  val label = Js.get(from205_, Js.text("label"))
  val help = Js.get(from205_, Js.text("help"))
  val value = Js.get(from205_, Js.text("value"))
  val placeholder = Js.get(from205_, Js.text("placeholder"))
  val bare = Js.get(from205_, Js.text("bare"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.both(Js.not(bare), { Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to label), Js.list()) }), Js.el(Js.text("textarea"), Js.obj("class" to (if (Js.same(kind, Js.text("code")).truthy()) Js.text("box write-box code") else Js.text("box write-box")), "name" to name, "aria-label" to label, "placeholder" to Js.fallback(placeholder, { Js.text("") }), "value" to value, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(name))))), Js.list()), Js.both(help, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to help), Js.list()) })))
}

private fun settingSwitch(given206_: Value, busy: Value): Value {
  val from207_ = given206_
  val id = Js.get(from207_, Js.text("id"))
  val label = Js.get(from207_, Js.text("label"))
  val on = Js.get(from207_, Js.text("on"))
  val help = Js.get(from207_, Js.text("help"))
  val off = Js.get(from207_, Js.text("off"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("check"), "aria-pressed" to on, "disabled" to Js.either(busy, { off }), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("flipSetting"), "with" to Js.list(id, Js.not(on)))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (on.truthy()) Js.text("check-box check-on") else Js.text("check-box"))), Js.list(Js.both(on, { icon(Js.get(ICONS(), Js.text("check"))) }))), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow start"), "text" to label), Js.list()))), Js.both(help, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to help), Js.list()) })))
}

private fun settingChoice(given208_: Value, busy: Value): Value {
  val from209_ = given208_
  val id = Js.get(from209_, Js.text("id"))
  val label = Js.get(from209_, Js.text("label"))
  val options = Js.get(from209_, Js.text("options"))
  val help = Js.get(from209_, Js.text("help"))
  val adds = Js.get(from209_, Js.text("adds"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.both(label, { Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to label), Js.list()) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("views"), "aria-label" to Js.fallback(label, { Js.text("") })), Js.list(Js.map(options, fun(given210_: Value, unused1_: Value): Value {
    val from211_ = given210_
    val value = Js.get(from211_, Js.text("value"))
    val name = Js.get(from211_, Js.text("label"))
    val picked = Js.get(from211_, Js.text("picked"))
    val color = Js.get(from211_, Js.text("color"))
    val letter = Js.get(from211_, Js.text("icon"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("view picked") else Js.text("view")), "aria-pressed" to picked, "disabled" to busy, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("chooseSetting"), "with" to Js.list(id, value))))), Js.list((if (color.truthy()) Js.el(Js.text("div"), Js.obj("class" to Js.text("swatch swatch-small"), "style" to Js.obj("background" to color)), Js.list()) else countIcon((if (letter.truthy()) Js.get(ICONS(), letter) else (if (picked.truthy()) Js.get(ICONS(), Js.text("check")) else (if (adds.truthy()) Js.get(ICONS(), Js.text("plus")) else Js.get(ICONS(), Js.text("box"))))))), name))
  }))), Js.both(help, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to help), Js.list()) })))
}

private fun settingRow(given212_: Value, busy: Value): Value {
  val from213_ = given212_
  val name = Js.get(from213_, Js.text("icon"))
  val picture = Js.get(from213_, Js.text("picture"))
  val title = Js.get(from213_, Js.text("title"))
  val about = Js.get(from213_, Js.text("about"))
  val help = Js.get(from213_, Js.text("help"))
  val href = Js.get(from213_, Js.text("href"))
  val all = Js.get(from213_, Js.text("buttons"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("setting-row")), Js.list((if (picture.truthy()) Js.el(Js.text("img"), Js.obj("class" to Js.text("setting-picture"), "src" to picture, "alt" to Js.text("")), Js.list()) else icon(Js.get(ICONS(), name))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list((if (href.truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("found-title"), "text" to title, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list()) else Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to title), Js.list())), Js.both(about, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to about), Js.list()) }), Js.both(help, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to help), Js.list()) }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.map(all, fun(one: Value, unused1_: Value): Value {
    return settingButton(one, busy)
  })))))
}

private fun settingItem(item: Value, busy: Value, given214_: Value): Value {
  val from215_ = given214_
  val words = Js.get(from215_, Js.text("words"))
  val me = Js.get(from215_, Js.text("me"))
  val from216_ = item
  val kind = Js.get(from216_, Js.text("kind"))
  val text = Js.get(from216_, Js.text("text"))
  val label = Js.get(from216_, Js.text("label"))
  if (Js.same(kind, Js.text("text")).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.fallback(Js.get(item, Js.text("look")), { Js.text("") }), "text" to text), Js.list())
  }
  if (Js.same(kind, Js.text("title")).truthy()) {
    return Js.el(Js.text("h3"), Js.obj("class" to Js.text("bold"), "text" to text), Js.list())
  }
  if (Js.same(kind, Js.text("loading")).truthy()) {
    return Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("common.loading"))), Js.list())
  }
  if (Js.same(kind, Js.text("failed")).truthy()) {
    return aside(Js.get(ICONS(), Js.text("warning")), text, Js.text("note-red"), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("reload"), "with" to Js.list(Js.text("post")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry")))))
  }
  if (Js.same(kind, Js.text("warning")).truthy()) {
    return aside(Js.get(ICONS(), Js.text("warning")), text, Js.text(""), Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("swatch"), "style" to Js.obj("background" to Js.get(item, Js.text("color")))), Js.list()), settingButton(Js.get(item, Js.text("button")), busy))))
  }
  if (Js.same(kind, Js.text("step")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("span"), Js.obj("class" to (if (Js.get(item, Js.text("done")).truthy()) Js.text("icon agreed") else Js.text("icon muted")), "text" to (if (Js.get(item, Js.text("done")).truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("box")))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to (if (Js.get(item, Js.text("done")).truthy()) Js.text("grow") else Js.text("grow muted")), "text" to text), Js.list())))
  }
  if (Js.same(kind, Js.text("quote")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("quote")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("quote-strip")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("quote-text")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words"), "text" to text), Js.list())))))
  }
  if (Js.same(kind, Js.text("switch")).truthy()) {
    return settingSwitch(item, busy)
  }
  if (Js.same(kind, Js.text("choice")).truthy()) {
    return settingChoice(item, busy)
  }
  if (Js.either(Js.same(kind, Js.text("text-box")), { Js.same(kind, Js.text("code")) }).truthy()) {
    return settingText(item)
  }
  if (Js.same(kind, Js.text("buttons")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.map(Js.get(item, Js.text("buttons")), fun(one: Value, unused1_: Value): Value {
      return settingButton(one, busy)
    })))
  }
  if (Js.same(kind, Js.text("row")).truthy()) {
    return settingRow(item, busy)
  }
  if (Js.same(kind, Js.text("face")).truthy()) {
    return Js.both(me, { Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(avatar(me, Js.text("avatar-big")), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small grow"), "text" to text), Js.list()))) })
  }
  if (Js.same(kind, Js.text("code-to-scan")).truthy()) {
    return Js.el(Js.text("img"), Js.obj("class" to Js.text("to-scan"), "src" to Js.get(item, Js.text("address")), "alt" to label), Js.list())
  }
  if (Js.same(kind, Js.text("outside")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "title" to Js.get(words, Js.text("account.answerThere")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openOutside"), "with" to Js.list(Js.get(item, Js.text("href"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("open"))), label))))
  }
  if (Js.same(kind, Js.text("copy")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to label), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("code-block")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("words code"), "dir" to Js.text("ltr"), "text" to text), Js.list()))), Js.both(Js.not(Js.get(item, Js.text("bare"))), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copySetting"), "with" to Js.list(text))))), Js.list(countIcon(Js.get(ICONS(), Js.text("copy"))), Js.get(words, Js.text("render.copyCode")))))) })))
  }
  return settingLine(item)
}

private fun settingPanel(given217_: Value, state: Value): Value {
  val from218_ = given217_
  val name = Js.get(from218_, Js.text("icon"))
  val title = Js.get(from218_, Js.text("title"))
  val about = Js.get(from218_, Js.text("note"))
  val items = Js.get(from218_, Js.text("items"))
  val busy = Js.get(from218_, Js.text("busy"))
  val said = Js.get(from218_, Js.text("said"))
  val good = Js.get(from218_, Js.text("good"))
  return Js.el(Js.text("section"), Js.obj("class" to (if (Js.get(state, Js.text("wide")).truthy()) Js.text("panel panel-wide") else Js.text("panel panel-wide panel-narrow")), "aria-label" to title), Js.list(heading(Js.get(ICONS(), name), title, Js.text("panel-title")), Js.both(about, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to about), Js.list()) }), Js.map(items, fun(item: Value, unused1_: Value): Value {
    return settingItem(item, busy, state)
  }), Js.both(busy, { Js.el(Js.text("p"), Js.obj("class" to Js.text("said")), Js.list(countIcon(Js.get(ICONS(), Js.text("loader"))), Js.get(Js.get(state, Js.text("words")), Js.text("common.loading")))) }), Js.both(said, { note((if (good.truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("warning"))), said, (if (good.truthy()) Js.text("") else Js.text("note-red"))) })))
}

private fun modNotices(state: Value): Value {
  return Js.map(Js.get(state, Js.text("notices")), fun(panel: Value, unused1_: Value): Value {
    return settingPanel(panel, state)
  })
}

private fun settingsPage(state: Value): Value {
  return Js.list(pageTop(state, Js.get(ICONS(), Js.get(Js.get(state, Js.text("group")), Js.text("icon"))), Js.get(Js.get(state, Js.text("group")), Js.text("title"))), Js.map(Js.get(Js.get(state, Js.text("group")), Js.text("panels")), fun(panel: Value, unused1_: Value): Value {
    return settingPanel(panel, state)
  }))
}

private fun settingGroups(state: Value): Value {
  val from219_ = state
  val words = Js.get(from219_, Js.text("words"))
  val from220_ = Js.get(from219_, Js.text("settings"))
  val find = Js.get(from220_, Js.text("find"))
  val groups = Js.get(from220_, Js.text("groups"))
  val hits = Js.get(from220_, Js.text("found"))
  return Js.list(Js.both(Js.get(state, Js.text("wide")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("page-top")), Js.list(inRow(heading(Js.get(ICONS(), Js.text("sliders")), Js.get(words, Js.text("common.settings")), (if (Js.same(Js.get(state, Js.text("room")), Js.text("three")).truthy()) Js.text("pile-title") else Js.text("heading")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("common.close")), "title" to Js.get(words, Js.text("common.close")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("back"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("cross"))))))) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(icon(Js.get(ICONS(), Js.text("magnifier"))), Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("find-setting"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("settings.filterLabel")), "placeholder" to Js.get(words, Js.text("settings.filterLabel")), "maxlength" to Js.number(60.0), "value" to find, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("find-setting")))))), Js.list()))), Js.both(Js.both(hits, { Js.same(Js.get(hits, Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, Js.text("settings.filterEmpty"))) }), (if (hits.truthy()) Js.map(hits, fun(given221_: Value, unused1_: Value): Value {
    val from222_ = given221_
    val group = Js.get(from222_, Js.text("group"))
    val name = Js.get(from222_, Js.text("icon"))
    val title = Js.get(from222_, Js.text("title"))
    val about = Js.get(from222_, Js.text("about"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("slip person-row"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openGroup"), "with" to Js.list(group))))), Js.list(icon(Js.get(ICONS(), name)), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold start"), "text" to title), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to about), Js.list())))))
  }) else Js.map(groups, fun(given223_: Value, unused1_: Value): Value {
    val from224_ = given223_
    val key = Js.get(from224_, Js.text("key"))
    val name = Js.get(from224_, Js.text("icon"))
    val title = Js.get(from224_, Js.text("title"))
    val picked = Js.get(from224_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("slip person-row slip-open") else Js.text("slip person-row")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openGroup"), "with" to Js.list(key))))), Js.list(icon(Js.get(ICONS(), name)), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow bold start"), "text" to title), Js.list()), icon((if (Js.get(state, Js.text("rightToLeft")).truthy()) Js.get(ICONS(), Js.text("back")) else Js.get(ICONS(), Js.text("forward"))))))
  })))
}

private fun online(given225_: Value): Value {
  val from226_ = given225_
  val words = Js.get(from226_, Js.text("words"))
  val here = Js.get(from226_, Js.text("online"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("online")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("online-title")), Js.list(icon(Js.get(ICONS(), Js.text("people"))), Js.el(Js.text("h2"), Js.obj("class" to Js.text("bold grow"), "text" to Js.get(words, Js.text("online.heading"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("online-count"), "text" to Js.get(here, Js.text("count"))), Js.list()))), Js.el(Js.text("p"), Js.obj("class" to Js.text("online-note"), "text" to Js.get(words, Js.text("online.note"))), Js.list()), Js.map(Js.get(here, Js.text("groups")), fun(given227_: Value, unused1_: Value): Value {
    val from228_ = given227_
    val heading = Js.get(from228_, Js.text("heading"))
    val names = Js.get(from228_, Js.text("names"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("online-group")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to heading), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("online-names")), Js.list(Js.map(names, fun(name: Value, unused1_: Value): Value {
      return Js.el(Js.text("button"), Js.obj("class" to Js.text("online-name"), "text" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openMember"), "with" to Js.list(name))))), Js.list())
    })))))
  }), Js.both(Js.get(here, Js.text("more")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(here, Js.text("more"))), Js.list()) })))
}

private fun footer(given229_: Value): Value {
  val from230_ = given229_
  val words = Js.get(from230_, Js.text("words"))
  val can = Js.get(from230_, Js.text("can"))
  val links = Js.get(from230_, Js.text("links"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("footer")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(words, Js.text("shell.footer"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("footer-links")), Js.list(Js.map(links, fun(given231_: Value, unused1_: Value): Value {
    val from232_ = given231_
    val name = Js.get(from232_, Js.text("name"))
    val href = Js.get(from232_, Js.text("href"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("footer-link"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(countIcon(Js.get(FOOTER_ICONS(), name)), Js.el(Js.text("span"), Js.obj("class" to Js.text("footer-word"), "text" to Js.get(words, Js.get(FOOTER_WORDS(), name))), Js.list())))
  }), Js.both(Js.get(can, Js.text("feed")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("footer-link"), "title" to Js.get(words, Js.text("render.copyLink")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyFeed"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("rss"))), Js.el(Js.text("span"), Js.obj("class" to Js.text("footer-word"), "text" to Js.text("RSS")), Js.list()))) })))))
}

private fun boardOf(given233_: Value): Value {
  val from234_ = given233_
  val boards = Js.get(from234_, Js.text("boards"))
  val board = Js.get(from234_, Js.text("board"))
  return Js.find(boards, fun(given235_: Value, unused1_: Value): Value {
    val from236_ = given235_
    val id = Js.get(from236_, Js.text("id"))
    return Js.same(id, board)
  })
}

private fun newPost(given237_: Value, look: Value): Value {
  val from238_ = given237_
  val words = Js.get(from238_, Js.text("words"))
  val me = Js.get(from238_, Js.text("me"))
  val board = Js.get(from238_, Js.text("board"))
  return Js.both(me, { Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("button primary "), look)), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("startPost"), "with" to Js.list())))), Js.list(countIcon((if (Js.same(board, Js.text("suggestions")).truthy()) Js.get(ICONS(), Js.text("lightbulb")) else Js.get(ICONS(), Js.text("pen")))), Js.get(words, (if (Js.same(board, Js.text("suggestions")).truthy()) Js.text("composer.shareSuggestion") else Js.text("composer.startConversation"))))) })
}

private fun happened(state: Value): Value {
  return Js.list(modNotices(state), Js.both(Js.get(state, Js.text("said")), { note(Js.get(ICONS(), Js.text("check")), Js.get(state, Js.text("said")), Js.text("")) }), Js.both(Js.get(state, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(state, Js.text("trouble")), Js.text("note-red")) }))
}

private fun listName(state: Value): Value {
  val here = boardOf(state)
  if (here.truthy()) {
    return Js.obj("letter" to boardIcon(Js.get(here, Js.text("id"))), "label" to Js.get(here, Js.text("label")))
  }
  if (Js.get(state, Js.text("saved")).truthy()) {
    return Js.obj("letter" to Js.get(ICONS(), Js.text("bookmarks")), "label" to Js.get(Js.get(state, Js.text("words")), Js.text("nav.savedPosts")))
  }
  return (if (Js.get(state, Js.text("mine")).truthy()) Js.obj("letter" to Js.get(ICONS(), Js.text("list")), "label" to Js.get(Js.get(state, Js.text("words")), Js.text("feed.myPosts"))) else Js.obj("letter" to Js.get(ICONS(), Js.text("activity")), "label" to Js.get(Js.get(state, Js.text("words")), Js.text("feed.recentActivity"))))
}

private fun LEVEL_ICONS(): Value {
  return Js.obj("normal" to Js.get(ICONS(), Js.text("bell")), "first" to Js.get(ICONS(), Js.text("newspaper")), "watch" to Js.get(ICONS(), Js.text("chats")), "mute" to Js.get(ICONS(), Js.text("quietBell")))
}

private fun watching(given239_: Value): Value {
  val from240_ = given239_
  val onBoard = Js.get(from240_, Js.text("onBoard"))
  val words = Js.get(from240_, Js.text("words"))
  val wide = Js.get(from240_, Js.text("wide"))
  val watch = Js.both(onBoard, { Js.get(onBoard, Js.text("watching")) })
  if (Js.not(watch).truthy()) {
    return Js.nothing()
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("watching")), Js.list(Js.both(Js.get(watch, Js.text("level")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "aria-expanded" to (if (Js.get(watch, Js.text("open")).truthy()) Js.text("true") else Js.text("false")), "disabled" to Js.get(watch, Js.text("busy")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openWatching"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(watch, Js.text("busy")).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(LEVEL_ICONS(), Js.get(watch, Js.text("level"))))), Js.el(Js.text("span"), Js.obj("text" to Js.glue(Js.list(Js.get(words, Js.text("boardWatch.label")), Js.text(" "), Js.get(watch, Js.text("name"))))), Js.list()), countIcon((if (Js.get(watch, Js.text("open")).truthy()) Js.get(ICONS(), Js.text("up")) else Js.get(ICONS(), Js.text("down")))))) }), Js.both(Js.get(watch, Js.text("open")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(Js.get(watch, Js.text("choices")), fun(given241_: Value, unused1_: Value): Value {
    val from242_ = given241_
    val id = Js.get(from242_, Js.text("id"))
    val label = Js.get(from242_, Js.text("label"))
    val picked = Js.get(from242_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("view "), (if (picked.truthy()) Js.text("picked") else Js.text("")), Js.text(" "), (if (wide.truthy()) Js.text("") else Js.text("view-narrow")))), "aria-pressed" to (if (picked.truthy()) Js.text("true") else Js.text("false")), "disabled" to Js.get(watch, Js.text("busy")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("watchBoard"), "with" to Js.list(id))))), Js.list(countIcon(Js.get(LEVEL_ICONS(), id)), label))
  }))) }), Js.both(Js.get(watch, Js.text("said")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "role" to Js.text("status"), "text" to Js.get(watch, Js.text("said"))), Js.list()) })))
}

private fun tile(given243_: Value): Value {
  val from244_ = given243_
  val href = Js.get(from244_, Js.text("href"))
  val src = Js.get(from244_, Js.text("src"))
  val title = Js.get(from244_, Js.text("title"))
  val about = Js.get(from244_, Js.text("about"))
  val author = Js.get(from244_, Js.text("author"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("tile"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("tile-picture"), "src" to src, "alt" to about), Js.list()), Js.both(title, { Js.el(Js.text("span"), Js.obj("class" to Js.text("tile-title"), "text" to title), Js.list()) }), Js.both(author, { Js.el(Js.text("span"), Js.obj("class" to Js.text("tile-author"), "text" to author), Js.list()) })))
}

private fun showcase(given245_: Value): Value {
  val from246_ = given245_
  val onBoard = Js.get(from246_, Js.text("onBoard"))
  val words = Js.get(from246_, Js.text("words"))
  val gallery = Js.both(onBoard, { Js.get(onBoard, Js.text("gallery")) })
  if (Js.not(gallery).truthy()) {
    return Js.nothing()
  }
  val from247_ = gallery
  val status = Js.get(from247_, Js.text("status"))
  val items = Js.get(from247_, Js.text("items"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("images")), Js.get(words, Js.text("traditions.galleryTitle")), Js.text("panel-title")), (if (Js.get(items, Js.text("length")).truthy()) Js.el(Js.text("div"), Js.obj("class" to Js.text("tiles")), Js.list(Js.map(items, fun(item: Value, unused1_: Value): Value {
    return tile(item)
  }))) else Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, (if (Js.same(status, Js.text("loading")).truthy()) Js.text("common.loading") else (if (Js.same(status, Js.text("failed")).truthy()) Js.text("traditions.galleryLoadFailed") else Js.text("traditions.galleryEmpty"))))), Js.list()))))
}

private fun quietIdeas(given248_: Value): Value {
  val from249_ = given248_
  val onBoard = Js.get(from249_, Js.text("onBoard"))
  val words = Js.get(from249_, Js.text("words"))
  return Js.both(Js.both(onBoard, { Js.get(onBoard, Js.text("ideas")) }), { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-wide")), Js.list(heading(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("quietBoard.title")), Js.text("bold")), Js.map(Js.get(onBoard, Js.text("ideas")), fun(idea: Value, unused1_: Value): Value {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("list-item")), Js.list(Js.el(Js.text("span"), Js.obj("text" to Js.text("•")), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to idea), Js.list())))
  }))) })
}

private fun content(state: Value): Value {
  val from250_ = state
  val board = Js.get(from250_, Js.text("board"))
  val wide = Js.get(from250_, Js.text("wide"))
  if (Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("profile")) }).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), (if (Js.get(state, Js.text("profile")).truthy()) memberPage(state) else page(state)), footer(state)))
  }
  if (Js.get(state, Js.text("reader")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), readerPage(state), footer(state)))
  }
  if (Js.get(state, Js.text("group")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), settingsPage(state), footer(state)))
  }
  if (Js.get(state, Js.text("settings")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), settingGroups(state), footer(state)))
  }
  if (Js.get(state, Js.text("search")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), Js.both(Js.not(wide), { Js.list(findBox(state), lately(state)) }), results(state), footer(state)))
  }
  if (Js.get(state, Js.text("listed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), listing(state), footer(state)))
  }
  if (Js.get(state, Js.text("bell")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), Js.both(wide, { bellTitle(state, Js.text("heading")) }), notices(state), footer(state)))
  }
  val here = boardOf(state)
  val from251_ = listName(state)
  val letter = Js.get(from251_, Js.text("letter"))
  val label = Js.get(from251_, Js.text("label"))
  val own = Js.either(Js.get(state, Js.text("mine")), { Js.get(state, Js.text("saved")) })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), Js.both(here, { note(boardIcon(Js.get(here, Js.text("id"))), Js.get(here, Js.text("blurb")), Js.text("")) }), watching(state), Js.both(Js.both(Js.not(here), { Js.not(own) }), { Js.el(Js.text("div"), Js.obj("class" to Js.text("opening")), Js.list(hello(state), introduction(state), Js.both(wide, { door(state) }), greeting(state))) }), Js.both(Js.not(wide), { newPost(state, Js.text("")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("list-top")), Js.list(inRow(heading(letter, label, (if (wide.truthy()) Js.text("heading") else Js.text("pile-title")))), Js.both(Js.both(Js.not(own), { Js.different(board, Js.text("suggestions")) }), { views(state) }))), showcase(state), savedTools(state), posts_(state), quietIdeas(state), footer(state)))
}

private fun sideItem(letter: Value, label: Value, picked: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("side-item side-picked") else Js.text("side-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon side-icon"), "text" to letter), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to label), Js.list())))
}

private fun sideBell(given252_: Value, picked: Value): Value {
  val from253_ = given252_
  val words = Js.get(from253_, Js.text("words"))
  val unread = Js.get(from253_, Js.text("unread"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("side-item side-picked") else Js.text("side-item")), "aria-label" to (if (unread.truthy()) Js.get(unread, Js.text("label")) else Js.get(words, Js.text("bell.label"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(BELL()))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon side-icon"), "text" to Js.get(ICONS(), Js.text("bell"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to Js.get(words, Js.text("shell.alertsShort"))), Js.list()), Js.both(unread, { Js.el(Js.text("span"), Js.obj("class" to Js.text("badge"), "text" to Js.get(unread, Js.text("count"))), Js.list()) })))
}

private fun scrap(id: Value, index: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.glue(Js.list(Js.text("scrap "), Js.get(SCRAPS(), Js.remainder(index, Js.get(SCRAPS(), Js.text("length"))))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon scrap-icon"), "text" to boardIcon(id)), Js.list())))
}

private fun sideBoard(given254_: Value, index: Value, picked: Value): Value {
  val from255_ = given254_
  val id = Js.get(from255_, Js.text("id"))
  val label = Js.get(from255_, Js.text("label"))
  val blurb = Js.get(from255_, Js.text("blurb"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("side-item side-picked") else Js.text("side-item")), "title" to blurb, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openBoard"), "with" to Js.list(id))))), Js.list(scrap(id, index), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to label), Js.list())))
}

private fun brand(given256_: Value): Value {
  val from257_ = given256_
  val words = Js.get(from257_, Js.text("words"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("brand"), "aria-label" to Js.glue(Js.list(Js.get(words, Js.text("shell.brand")), Js.text(", "), Js.get(words, Js.text("forums.title")))), "title" to Js.get(words, Js.text("forums.title")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("showForums"), "with" to Js.list())))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("brand-mark")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("brand-letter"), "text" to Js.get(ICONS(), Js.text("mark"))), Js.list()))), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to Js.get(words, Js.text("shell.brand"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon muted"), "text" to Js.get(ICONS(), Js.text("down"))), Js.list())))
}

private fun theme(given258_: Value): Value {
  val from259_ = given258_
  val words = Js.get(from259_, Js.text("words"))
  val dark = Js.get(from259_, Js.text("dark"))
  val name = Js.get(words, (if (dark.truthy()) Js.text("theme.switchToLight") else Js.text("theme.switchToDark")))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary icon-button"), "aria-label" to name, "title" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchTheme"), "with" to Js.list())))), Js.list(icon((if (dark.truthy()) Js.get(ICONS(), Js.text("moon")) else Js.get(ICONS(), Js.text("sun"))))))
}

private fun sidebar(state: Value): Value {
  val from260_ = state
  val words = Js.get(from260_, Js.text("words"))
  val boards = Js.get(from260_, Js.text("boards"))
  val board = Js.get(from260_, Js.text("board"))
  val search = Js.get(from260_, Js.text("search"))
  val room = Js.get(from260_, Js.text("room"))
  val can = Js.get(from260_, Js.text("can"))
  val mine = Js.get(from260_, Js.text("mine"))
  val saved = Js.get(from260_, Js.text("saved"))
  val me = Js.get(from260_, Js.text("me"))
  val menu = Js.get(from260_, Js.text("menu"))
  val bell = Js.get(from260_, Js.text("bell"))
  val listed = Js.get(from260_, Js.text("listed"))
  val reader = Js.get(from260_, Js.text("reader"))
  val group = Js.get(from260_, Js.text("group"))
  val list = Js.both(Js.not(reader), { Js.either(Js.same(room, Js.text("three")), { Js.not(Js.either(Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("profile")) }), { group })) }) })
  val inFront = Js.both(Js.both(Js.both(Js.both(Js.not(search), { Js.not(bell) }), { Js.not(listed) }), { Js.not(Js.get(state, Js.text("settings"))) }), { list })
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("side")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("side-top")), Js.list(brand(state), findBox(state), lately(state), newPost(state, Js.text("")))), Js.el(Js.text("nav"), Js.obj("class" to Js.text("side-list"), "aria-label" to Js.get(words, Js.text("nav.browse"))), Js.list(sideItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("feed.recentActivity")), Js.both(Js.both(Js.both(inFront, { Js.same(board, Js.nothing()) }), { Js.not(mine) }), { Js.not(saved) }), HOME()), Js.both(Js.get(can, Js.text("mine")), { sideItem(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.both(inFront, { mine }), Js.text("/mine")) }), Js.both(Js.both(me, { Js.get(can, Js.text("saved")) }), { sideItem(Js.get(ICONS(), Js.text("bookmarks")), Js.get(words, Js.text("nav.savedPosts")), Js.both(inFront, { saved }), SAVED()) }), Js.both(Js.get(can, Js.text("alerts")), { sideBell(state, Js.both(bell, { list })) }), Js.both(Js.more(Js.get(boards, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.obj("class" to Js.text("side-title"), "text" to Js.get(words, Js.text("nav.boards"))), Js.list()) }), Js.map(boards, fun(one: Value, index: Value): Value {
    return sideBoard(one, index, Js.both(inFront, { Js.same(board, Js.get(one, Js.text("id"))) }))
  }), Js.both(Js.more(Js.get(places(state), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.obj("class" to Js.text("side-title"), "text" to Js.get(words, Js.text("nav.browse"))), Js.list()) }), Js.map(places(state), fun(given261_: Value, unused1_: Value): Value {
    val from262_ = given261_
    val letter = Js.get(from262_, Js.text("icon"))
    val word = Js.get(from262_, Js.text("word"))
    val href = Js.get(from262_, Js.text("href"))
    val kind = Js.get(from262_, Js.text("kind"))
    return sideItem(letter, Js.get(words, word), (if (reader.truthy()) Js.same(Js.get(reader, Js.text("kind")), kind) else Js.isTruthy(Js.both(Js.both(listed, { list }), { Js.same(Js.get(listed, Js.text("kind")), kind) }))), href)
  }), Js.map(Js.get(state, Js.text("menuLinks")), fun(given263_: Value, unused1_: Value): Value {
    val from264_ = given263_
    val label = Js.get(from264_, Js.text("label"))
    val href = Js.get(from264_, Js.text("href"))
    return sideItem(Js.get(ICONS(), Js.text("link")), label, Js.no(), href)
  }), Js.el(Js.text("button"), Js.obj("class" to (if (Js.either(Js.get(state, Js.text("settings")), { group }).truthy()) Js.text("side-item side-picked") else Js.text("side-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openSettings"), "with" to Js.list(Js.text("")))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon side-icon"), "text" to Js.get(ICONS(), Js.text("sliders"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to Js.get(words, Js.text("common.settings"))), Js.list()))), Js.both(Js.get(state, Js.text("online")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("side-online")), Js.list(online(state))) }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("side-foot")), Js.list((if (me.truthy()) Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(menu, Js.text("me")).truthy()) Js.text("side-item side-picked grow") else Js.text("side-item grow")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("me")))))), Js.list(avatar(me, Js.text("avatar-slip")), Js.el(Js.text("span"), Js.obj("class" to Js.text("slip-name"), "text" to Js.get(me, Js.text("name"))), Js.list()), icon(Js.get(ICONS(), Js.text("up"))))) else Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary grow"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(SIGN_IN()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn"))))), Js.both(Js.not(me), { theme(state) }), Js.both(Js.not(me), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet icon-button"), "aria-label" to Js.get(words, Js.text("language.label")), "title" to Js.get(words, Js.text("language.label")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("language")))))), Js.list(icon(Js.get(ICONS(), Js.text("languages"))))) })))))
}

private fun pile(state: Value): Value {
  val from265_ = state
  val board = Js.get(from265_, Js.text("board"))
  val search = Js.get(from265_, Js.text("search"))
  val here = boardOf(state)
  val from266_ = listName(state)
  val letter = Js.get(from266_, Js.text("letter"))
  val label = Js.get(from266_, Js.text("label"))
  if (search.truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("pile")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-list"), "data-place" to Js.get(state, Js.text("listPlace"))), Js.list(results(state)))))
  }
  if (Js.get(state, Js.text("listed")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("pile")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-list"), "data-place" to Js.get(state, Js.text("listPlace"))), Js.list(listing(state)))))
  }
  if (Js.get(state, Js.text("settings")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("pile")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-list"), "data-place" to Js.get(state, Js.text("listPlace"))), Js.list(settingGroups(state)))))
  }
  if (Js.get(state, Js.text("bell")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("pile")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-top")), Js.list(bellTitle(state, Js.text("pile-title")))), Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-list"), "data-place" to Js.get(state, Js.text("listPlace"))), Js.list(notices(state)))))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("pile")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-top")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("list-top")), Js.list(inRow(heading(letter, label, Js.text("pile-title"))), Js.both(Js.both(Js.both(Js.not(Js.get(state, Js.text("mine"))), { Js.not(Js.get(state, Js.text("saved"))) }), { Js.different(board, Js.text("suggestions")) }), { views(state) }))), Js.both(here, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(here, Js.text("blurb"))), Js.list()) }), watching(state))), Js.el(Js.text("div"), Js.obj("class" to Js.text("pile-list"), "data-place" to Js.get(state, Js.text("listPlace"))), Js.list(savedTools(state), posts_(state), quietIdeas(state)))))
}

private fun desk(state: Value): Value {
  val from267_ = state
  val room = Js.get(from267_, Js.text("room"))
  val profile = Js.get(from267_, Js.text("profile"))
  val reader = Js.get(from267_, Js.text("reader"))
  val thread = Js.either(Js.either(Js.either(Js.get(state, Js.text("thread")), { profile }), { reader }), { Js.get(state, Js.text("group")) })
  if (Js.same(room, Js.text("two")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("desk")), Js.list(sidebar(state), Js.el(Js.text("main"), Js.obj("class" to Js.text("page"), "data-place" to (if (thread.truthy()) Js.get(state, Js.text("pagePlace")) else Js.get(state, Js.text("listPlace")))), Js.list(content(state)))))
  }
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("desk")), Js.list(sidebar(state), pile(state), Js.el(Js.text("main"), Js.obj("class" to Js.text("page"), "data-place" to (if (thread.truthy()) Js.get(state, Js.text("pagePlace")) else Js.text("welcome"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(happened(state), (if (reader.truthy()) readerPage(state) else (if (Js.get(state, Js.text("group")).truthy()) settingsPage(state) else (if (profile.truthy()) memberPage(state) else (if (thread.truthy()) page(state) else Js.el(Js.text("div"), Js.obj("class" to Js.text("opening")), Js.list(showcase(state), hello(state), introduction(state), door(state), greeting(state))))))), footer(state)))))))
}

private fun phoneTop(state: Value): Value {
  val from268_ = state
  val words = Js.get(from268_, Js.text("words"))
  val thread = Js.get(from268_, Js.text("thread"))
  val search = Js.get(from268_, Js.text("search"))
  val rightToLeft = Js.get(from268_, Js.text("rightToLeft"))
  val bell = Js.get(from268_, Js.text("bell"))
  val profile = Js.get(from268_, Js.text("profile"))
  val listed = Js.get(from268_, Js.text("listed"))
  val reader = Js.get(from268_, Js.text("reader"))
  val group = Js.get(from268_, Js.text("group"))
  if (Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.not(thread), { Js.not(profile) }), { Js.not(reader) }), { Js.not(search) }), { Js.not(bell) }), { Js.not(listed) }), { Js.not(group) }), { Js.not(Js.get(state, Js.text("settings"))) }).truthy()) {
    return Js.el(Js.text("header"), Js.obj("class" to Js.text("phone-top")), Js.list(brand(state), Js.el(Js.text("div"), Js.obj("class" to Js.text("grow")), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("top-button"), "aria-label" to Js.get(words, Js.text("shell.search")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("startSearch"), "with" to Js.list())))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon top-icon"), "text" to Js.get(ICONS(), Js.text("magnifier"))), Js.list())))))
  }
  return Js.el(Js.text("header"), Js.obj("class" to Js.text("phone-top")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("top-button"), "aria-label" to Js.get(words, Js.text("common.back")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("back"), "with" to Js.list())))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon top-icon"), "text" to (if (rightToLeft.truthy()) Js.get(ICONS(), Js.text("forward")) else Js.get(ICONS(), Js.text("back")))), Js.list()))), Js.el(Js.text("h2"), Js.obj("class" to Js.text("phone-title grow"), "text" to (if (reader.truthy()) Js.get(reader, Js.text("title")) else (if (group.truthy()) Js.get(group, Js.text("title")) else (if (Js.get(state, Js.text("settings")).truthy()) Js.get(words, Js.text("common.settings")) else (if (Js.both(Js.both(listed, { Js.not(thread) }), { Js.not(profile) }).truthy()) Js.get(listed, Js.text("title")) else Js.get(words, (if (profile.truthy()) Js.text("common.profile") else (if (thread.truthy()) Js.text("post.conversationTitle") else (if (bell.truthy()) Js.text("bell.label") else Js.text("shell.search")))))))))), Js.list()), Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("top-button"), "aria-label" to Js.get(words, Js.text("threadActions.more")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openMenu"), "with" to Js.list(Js.get(Js.get(thread, Js.text("post")), Js.text("id"))))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon top-icon"), "text" to Js.get(ICONS(), Js.text("dots"))), Js.list()))) })))
}

private fun chip(letter: Value, label: Value, picked: Value, id: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("tab picked") else Js.text("tab")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openBoard"), "with" to Js.list(id))))), Js.list(countIcon(letter), label))
}

private fun strip(given269_: Value): Value {
  val from270_ = given269_
  val words = Js.get(from270_, Js.text("words"))
  val boards = Js.get(from270_, Js.text("boards"))
  val board = Js.get(from270_, Js.text("board"))
  val mine = Js.get(from270_, Js.text("mine"))
  val saved = Js.get(from270_, Js.text("saved"))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("strip"), "data-place" to Js.text("boards"), "aria-label" to Js.get(words, Js.text("nav.boards"))), Js.list(chip(Js.get(ICONS(), Js.text("activity")), Js.get(words, Js.text("feed.recentActivity")), Js.both(Js.both(Js.same(board, Js.nothing()), { Js.not(mine) }), { Js.not(saved) }), Js.nothing()), Js.map(boards, fun(given271_: Value, unused1_: Value): Value {
    val from272_ = given271_
    val id = Js.get(from272_, Js.text("id"))
    val label = Js.get(from272_, Js.text("label"))
    return chip(boardIcon(id), label, Js.same(id, board), id)
  })))
}

private fun barItem(letter: Value, label: Value, picked: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-item bar-picked") else Js.text("bar-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to letter), Js.list()), label))
}

private fun barMenu(letter: Value, label: Value, open: Value, name: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("bar-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(name))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (open.truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to letter), Js.list()), label))
}

private fun barBell(given273_: Value, picked: Value): Value {
  val from274_ = given273_
  val words = Js.get(from274_, Js.text("words"))
  val unread = Js.get(from274_, Js.text("unread"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-item bar-picked") else Js.text("bar-item")), "aria-label" to (if (unread.truthy()) Js.get(unread, Js.text("label")) else Js.get(words, Js.text("bell.label"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(BELL()))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("bar-bell")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to Js.get(ICONS(), Js.text("bell"))), Js.list()), Js.both(unread, { Js.el(Js.text("span"), Js.obj("class" to Js.text("badge"), "text" to Js.get(unread, Js.text("count"))), Js.list()) }))), Js.get(words, Js.text("shell.alertsShort"))))
}

private fun bar(state: Value): Value {
  val from275_ = state
  val words = Js.get(from275_, Js.text("words"))
  val board = Js.get(from275_, Js.text("board"))
  val search = Js.get(from275_, Js.text("search"))
  val menu = Js.get(from275_, Js.text("menu"))
  val can = Js.get(from275_, Js.text("can"))
  val me = Js.get(from275_, Js.text("me"))
  val mine = Js.get(from275_, Js.text("mine"))
  val saved = Js.get(from275_, Js.text("saved"))
  val bell = Js.get(from275_, Js.text("bell"))
  val list = Js.not(Js.either(Js.either(Js.either(Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("profile")) }), { Js.get(state, Js.text("reader")) }), { Js.get(state, Js.text("group")) }), { Js.get(state, Js.text("settings")) }))
  return Js.el(Js.text("nav"), Js.obj("class" to Js.text("bar"), "aria-label" to Js.get(words, Js.text("shell.mobileNav"))), Js.list(barItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("shell.home")), Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.same(board, Js.nothing()), { Js.not(mine) }), { Js.not(saved) }), { list }), { Js.not(search) }), { Js.not(bell) }), { Js.not(Js.get(state, Js.text("listed"))) }), HOME()), Js.el(Js.text("button"), Js.obj("class" to (if (search.truthy()) Js.text("bar-item bar-picked") else Js.text("bar-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("startSearch"), "with" to Js.list())))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (search.truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("icon bar-icon"), "text" to Js.get(ICONS(), Js.text("magnifier"))), Js.list()), Js.get(words, Js.text("shell.search")))), Js.both(Js.get(can, Js.text("alerts")), { barBell(state, Js.both(bell, { list })) }), (if (me.truthy()) barMenu(Js.get(ICONS(), Js.text("person")), Js.el(Js.text("span"), Js.obj("class" to Js.text("bar-name"), "text" to Js.get(me, Js.text("name"))), Js.list()), Js.same(menu, Js.text("me")), Js.text("me")) else barItem(Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("shell.signIn")), Js.no(), SIGN_IN())), barMenu(Js.get(ICONS(), Js.text("dots")), Js.get(words, Js.text("nav.more")), Js.same(menu, Js.text("more")), Js.text("more"))))
}

private fun phone(state: Value): Value {
  return Js.list(phoneTop(state), Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.not(Js.get(state, Js.text("thread"))), { Js.not(Js.get(state, Js.text("profile"))) }), { Js.not(Js.get(state, Js.text("reader"))) }), { Js.not(Js.get(state, Js.text("search"))) }), { Js.not(Js.get(state, Js.text("bell"))) }), { Js.not(Js.get(state, Js.text("listed"))) }), { Js.not(Js.get(state, Js.text("settings"))) }), { Js.not(Js.get(state, Js.text("group"))) }), { Js.more(Js.get(Js.get(state, Js.text("boards")), Js.text("length")), Js.number(0.0)) }), { strip(state) }), Js.el(Js.text("main"), Js.obj("class" to Js.text("page page-narrow"), "data-place" to (if (Js.either(Js.either(Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("profile")) }), { Js.get(state, Js.text("reader")) }), { Js.get(state, Js.text("group")) }).truthy()) Js.get(state, Js.text("pagePlace")) else Js.get(state, Js.text("listPlace")))), Js.list(content(state))), bar(state))
}

private fun menuLink(letter: Value, label: Value, href: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(href))))), Js.list(icon(letter), label))
}

private fun heldMark(held: Value, letter: Value, label: Value, name: Value, on: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("mark"), "with" to Js.list(Js.get(held, Js.text("id")), name, Js.not(on)))))), Js.list(icon(letter), label))
}

private fun heldForm(held: Value, letter: Value, label: Value, kind: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openMore"), "with" to Js.list(kind, Js.get(held, Js.text("id"))))))), Js.list(icon(letter), label))
}

private fun heldItems(given276_: Value): Value {
  val from277_ = given276_
  val words = Js.get(from277_, Js.text("words"))
  val held = Js.get(from277_, Js.text("held"))
  val room = Js.get(from277_, Js.text("room"))
  return Js.list(Js.both(Js.not(Js.get(held, Js.text("open"))), { (if (Js.both(Js.same(room, Js.text("three")), { Js.not(Js.get(held, Js.text("reply"))) }).truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pick"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("render.openPost")))) else menuLink(Js.get(ICONS(), Js.text("open")), Js.get(words, Js.text("render.openPost")), Js.get(held, Js.text("href")))) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyLink"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("link"))), Js.get(words, (if (Js.get(held, Js.text("reply")).truthy()) Js.text("render.copyReplyLink") else Js.text("render.copyLink"))))), Js.both(Js.get(held, Js.text("share")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("share"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("share"))), Js.get(words, Js.text("share.button")))) }), Js.both(Js.get(held, Js.text("card")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openQuoteCard"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("images"))), Js.get(words, Js.text("quotecard.action")))) }), Js.both(Js.get(held, Js.text("quotes")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("quote"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("quoting"))), Js.get(words, Js.text("render.quote")))) }), Js.both(Js.get(held, Js.text("words")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openPart"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("marker"))), Js.get(words, Js.text("part.title")))) }), Js.both(Js.different(Js.get(held, Js.text("saved")), Js.nothing()), { heldMark(held, (if (Js.get(held, Js.text("saved")).truthy()) Js.get(ICONS(), Js.text("bookmarks")) else Js.get(ICONS(), Js.text("bookmark"))), Js.get(words, (if (Js.get(held, Js.text("saved")).truthy()) Js.text("render.unsavePost") else Js.text("render.savePost"))), Js.text("save"), Js.get(held, Js.text("saved"))) }), Js.both(Js.same(Js.get(held, Js.text("shelf")), Js.text("in")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openShelf"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("folder"))), Js.get(words, Js.text("folders.addTo")))) }), Js.both(Js.same(Js.get(held, Js.text("shelf")), Js.text("out")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("unshelve"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("folder"))), Js.get(words, Js.text("folders.removeFrom")))) }), Js.both(Js.different(Js.get(held, Js.text("follows")), Js.nothing()), { heldMark(held, (if (Js.get(held, Js.text("follows")).truthy()) Js.get(ICONS(), Js.text("quietBell")) else Js.get(ICONS(), Js.text("bell"))), Js.get(words, (if (Js.get(held, Js.text("follows")).truthy()) Js.text("render.unsubscribe") else Js.text("render.subscribe"))), Js.text("follow"), Js.get(held, Js.text("follows"))) }), Js.both(Js.different(Js.get(held, Js.text("muted")), Js.nothing()), { heldMark(held, Js.get(ICONS(), Js.text("mute")), Js.get(words, (if (Js.get(held, Js.text("muted")).truthy()) Js.text("render.unmuteThread") else Js.text("render.muteThread"))), Js.text("mute"), Js.get(held, Js.text("muted"))) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("reminds")), { heldForm(held, Js.get(ICONS(), Js.text("clock")), Js.get(words, Js.text("bookmarkReminder.label")), Js.text("remind")) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("unpins")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("unpinForMe"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("unpin"))), Js.get(words, Js.text("pinOptions.clear")))) }), Js.both(Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("wikiEdits")), { Js.not(Js.get(held, Js.text("edits"))) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("edit"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("wiki.edit")))) }), Js.both(Js.different(Js.get(Js.get(held, Js.text("more")), Js.text("wiki")), Js.nothing()), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("makeWiki"), "with" to Js.list(Js.get(held, Js.text("id")), Js.not(Js.get(Js.get(held, Js.text("more")), Js.text("wiki")))))))), Js.list(icon(Js.get(ICONS(), Js.text("people"))), Js.get(words, (if (Js.get(Js.get(held, Js.text("more")), Js.text("wiki")).truthy()) Js.text("wiki.unmake") else Js.text("wiki.make"))))) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("tags")), { heldForm(held, Js.get(ICONS(), Js.text("tag")), Js.get(words, Js.text("tags.chipsLabel")), Js.text("tags")) }), Js.both(Js.different(Js.get(Js.get(held, Js.text("more")), Js.text("link")), Js.nothing()), { heldForm(held, Js.get(ICONS(), Js.text("globe")), Js.get(words, (if (Js.get(Js.get(held, Js.text("more")), Js.text("link")).truthy()) Js.text("featuredLink.change") else Js.text("featuredLink.add"))), Js.text("link")) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("makesPolicy")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("changePolicy"), "with" to Js.list(Js.text("start"), Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("scroll"))), Js.get(words, Js.text("policy.make")))) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("publishes")), { heldForm(held, Js.get(ICONS(), Js.text("page")), Js.get(words, Js.text("publishedPage.publish")), Js.text("slug")) }), Js.both(Js.get(held, Js.text("edits")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("edit"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("render.editPost")))) }), Js.both(Js.get(held, Js.text("deletes")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("delete"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, (if (Js.get(held, Js.text("reply")).truthy()) Js.text("render.deleteReply") else Js.text("render.deleteThread"))))) }), Js.both(Js.get(held, Js.text("reports")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("report"), "with" to Js.list(Js.get(held, Js.text("id"))))))), Js.list(icon(Js.get(ICONS(), Js.text("flag"))), Js.get(words, Js.text("render.reportPost")))) }), Js.both(Js.get(held, Js.text("profile")), { menuLink(Js.get(ICONS(), Js.text("person")), Js.glue(Js.list(Js.get(words, Js.text("userCard.viewProfile")), Js.text(" ("), Js.get(held, Js.text("name")), Js.text(")"))), Js.get(held, Js.text("profile"))) }))
}

private fun languages(given278_: Value): Value {
  val from279_ = given278_
  val all = Js.get(from279_, Js.text("languages"))
  val language = Js.get(from279_, Js.text("language"))
  return Js.map(all, fun(given280_: Value, unused1_: Value): Value {
    val from281_ = given280_
    val code = Js.get(from281_, Js.text("code"))
    val name = Js.get(from281_, Js.text("name"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(code, language).truthy()) Js.text("menu-item picked") else Js.text("menu-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("setLanguage"), "with" to Js.list(code))))), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon side-icon"), "text" to (if (Js.same(code, language).truthy()) Js.get(ICONS(), Js.text("check")) else Js.text(""))), Js.list()), name))
  })
}

private fun settings(given282_: Value): Value {
  val from283_ = given282_
  val words = Js.get(from283_, Js.text("words"))
  val dark = Js.get(from283_, Js.text("dark"))
  return Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openSettings"), "with" to Js.list(Js.text("")))))), Js.list(icon(Js.get(ICONS(), Js.text("sliders"))), Js.get(words, Js.text("common.settings")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchTheme"), "with" to Js.list())))), Js.list(icon((if (dark.truthy()) Js.get(ICONS(), Js.text("moon")) else Js.get(ICONS(), Js.text("sun")))), Js.get(words, (if (dark.truthy()) Js.text("theme.switchToLight") else Js.text("theme.switchToDark"))))), Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("toggleMenu"), "with" to Js.list(Js.text("language")))))), Js.list(icon(Js.get(ICONS(), Js.text("languages"))), Js.get(words, Js.text("language.label")))))
}

private fun more(state: Value): Value {
  val from284_ = state
  val words = Js.get(from284_, Js.text("words"))
  val can = Js.get(from284_, Js.text("can"))
  return Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("showForums"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("globe"))), Js.get(words, Js.text("forums.title")))), Js.both(Js.get(can, Js.text("mine")), { menuLink(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.text("/mine")) }), Js.both(Js.both(Js.get(state, Js.text("me")), { Js.get(can, Js.text("saved")) }), { menuLink(Js.get(ICONS(), Js.text("bookmarks")), Js.get(words, Js.text("nav.savedPosts")), SAVED()) }), Js.map(places(state), fun(given285_: Value, unused1_: Value): Value {
    val from286_ = given285_
    val letter = Js.get(from286_, Js.text("icon"))
    val word = Js.get(from286_, Js.text("word"))
    val href = Js.get(from286_, Js.text("href"))
    return menuLink(letter, Js.get(words, word), href)
  }), Js.map(Js.get(state, Js.text("menuLinks")), fun(given287_: Value, unused1_: Value): Value {
    val from288_ = given287_
    val label = Js.get(from288_, Js.text("label"))
    val href = Js.get(from288_, Js.text("href"))
    return menuLink(Js.get(ICONS(), Js.text("link")), label, href)
  }), settings(state), Js.both(Js.get(state, Js.text("online")), { online(state) }))
}

private fun own(given289_: Value): Value {
  val from290_ = given289_
  val words = Js.get(from290_, Js.text("words"))
  val me = Js.get(from290_, Js.text("me"))
  val can = Js.get(from290_, Js.text("can"))
  val wide = Js.get(from290_, Js.text("wide"))
  val dark = Js.get(from290_, Js.text("dark"))
  return Js.list(menuLink(Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("userCard.viewProfile")), Js.get(me, Js.text("href"))), Js.both(Js.get(can, Js.text("mine")), { menuLink(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.text("/mine")) }), Js.both(Js.get(can, Js.text("saved")), { menuLink(Js.get(ICONS(), Js.text("bookmarks")), Js.get(words, Js.text("nav.savedPosts")), SAVED()) }), Js.both(wide, { settings(Js.obj("words" to words, "dark" to dark)) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("signOut"), "with" to Js.list())))), Js.list(icon(Js.get(ICONS(), Js.text("logout"))), Js.get(words, Js.text("common.signOut")))))
}

private fun sheet(letter: Value, title: Value, items: Value): Value {
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("dim"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())))), Js.list()), Js.el(Js.text("section"), Js.obj("class" to Js.text("sheet"), "aria-label" to title, "data-enter" to Js.text("rise")), Js.list(tape(), heading(letter, title, Js.text("sheet-title")), Js.el(Js.text("div"), Js.obj("class" to Js.text("sheet-list")), Js.list(items)))))
}

private fun sideMenu(title: Value, items: Value): Value {
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("veil"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())), "contextmenu" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("menu menu-side"), "aria-label" to title), Js.list(items)))
}

private fun menus(state: Value): Value {
  val from291_ = state
  val words = Js.get(from291_, Js.text("words"))
  val menu = Js.get(from291_, Js.text("menu"))
  val held = Js.get(from291_, Js.text("held"))
  val wide = Js.get(from291_, Js.text("wide"))
  val me = Js.get(from291_, Js.text("me"))
  if (Js.not(wide).truthy()) {
    if (held.truthy()) {
      return sheet(Js.get(ICONS(), Js.text("dots")), Js.fallback(Js.get(held, Js.text("name")), { Js.get(words, Js.text("threadActions.more")) }), heldItems(state))
    }
    if (Js.both(Js.same(menu, Js.text("me")), { me }).truthy()) {
      return sheet(Js.get(ICONS(), Js.text("person")), Js.get(me, Js.text("name")), own(state))
    }
    if (Js.same(menu, Js.text("more")).truthy()) {
      return sheet(Js.get(ICONS(), Js.text("dots")), Js.get(words, Js.text("nav.more")), more(state))
    }
    return Js.both(Js.same(menu, Js.text("language")), { sheet(Js.get(ICONS(), Js.text("languages")), Js.get(words, Js.text("language.label")), languages(state)) })
  }
  if (held.truthy()) {
    return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("veil"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())), "contextmenu" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("menu"), "data-at" to Js.text("mouse")), Js.list(heldItems(state))))
  }
  if (Js.both(Js.same(menu, Js.text("me")), { me }).truthy()) {
    return sideMenu(Js.get(me, Js.text("name")), own(state))
  }
  return Js.both(Js.same(menu, Js.text("language")), { sideMenu(Js.get(words, Js.text("language.label")), languages(state)) })
}

private fun warning(given292_: Value): Value {
  val from293_ = given292_
  val words = Js.get(from293_, Js.text("words"))
  val leaving = Js.get(from293_, Js.text("leaving"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to Js.get(words, Js.text("safety.linkWarningTitle"))), Js.list(heading(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("safety.linkWarningTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.obj("text" to Js.get(words, Js.text("safety.linkWarningBody"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("code-block")), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("code bold"), "text" to leaving), Js.list()))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("back"))), Js.get(words, Js.text("safety.linkWarningBack")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button danger"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goOn"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("warning"))), Js.get(words, Js.text("safety.linkWarningContinue"))))))))))
}

private fun lightbox(given294_: Value): Value {
  val from295_ = given294_
  val words = Js.get(from295_, Js.text("words"))
  val picture = Js.get(from295_, Js.text("picture"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("cover-picture"), "src" to picture, "alt" to Js.get(words, Js.text("shell.lightbox")), "data-fit" to Js.text("whole"), "data-gif" to Js.get(words, Js.text("chat.gifAlt"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))))))
}

private fun MORE_KEYS(): Value {
  return Js.list(Js.obj("keys" to Js.list(Js.text("Ctrl / ⌘"), Js.text("1 – 8")), "word" to Js.text("nav.boards")), Js.obj("keys" to Js.list(Js.text("↑"), Js.text("↓")), "word" to Js.text("feed.postsTitle")), Js.obj("keys" to Js.list(Js.text("Ctrl / ⌘"), Js.text("N")), "word" to Js.text("composer.startConversation")), Js.obj("keys" to Js.list(Js.text("Ctrl / ⌘"), Js.text("F")), "word" to Js.text("shell.search")), Js.obj("keys" to Js.list(Js.text("F5")), "word" to Js.text("app.reload")), Js.obj("keys" to Js.list(Js.text("Alt"), Js.text("←")), "word" to Js.text("common.back")), Js.obj("keys" to Js.list(Js.text("Ctrl / ⌘"), Js.text("W")), "word" to Js.text("common.close")))
}

private fun shortcuts(given296_: Value): Value {
  val from297_ = given296_
  val words = Js.get(from297_, Js.text("words"))
  val help = Js.get(from297_, Js.text("help"))
  val keysOn = Js.get(from297_, Js.text("keysOn"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to Js.get(words, Js.text("shortcuts.title"))), Js.list(heading(Js.get(ICONS(), Js.text("keyboard")), Js.get(words, Js.text("shortcuts.title")), Js.text("panel-title")), Js.map(help, fun(given298_: Value, unused1_: Value): Value {
    val from299_ = given298_
    val key = Js.get(from299_, Js.text("key"))
    val text = Js.get(from299_, Js.text("text"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.both(key, { Js.el(Js.text("span"), Js.obj("class" to Js.text("key"), "text" to key), Js.list()) }), Js.el(Js.text("span"), Js.obj("text" to text), Js.list())))
  }), Js.map(MORE_KEYS(), fun(given300_: Value, unused1_: Value): Value {
    val from301_ = given300_
    val keys = Js.get(from301_, Js.text("keys"))
    val word = Js.get(from301_, Js.text("word"))
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(keys, fun(key: Value, unused1_: Value): Value {
      return Js.el(Js.text("span"), Js.obj("class" to Js.text("key"), "text" to key), Js.list())
    }), Js.el(Js.text("span"), Js.obj("text" to Js.get(words, word)), Js.list())))
  }), Js.el(Js.text("button"), Js.obj("class" to Js.text("check"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("switchKeys"), "with" to Js.list())))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (keysOn.truthy()) Js.text("check-box check-on") else Js.text("check-box"))), Js.list(Js.both(keysOn, { icon(Js.get(ICONS(), Js.text("check"))) }))), Js.get(words, Js.text("ux.keysToggle")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))))))))
}

private fun forum(given302_: Value, words: Value): Value {
  val from303_ = given302_
  val origin = Js.get(from303_, Js.text("origin"))
  val name = Js.get(from303_, Js.text("name"))
  val about = Js.get(from303_, Js.text("about"))
  val open = Js.get(from303_, Js.text("open"))
  val removable = Js.get(from303_, Js.text("removable"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("forum-row")), Js.list(Js.el(Js.text("button"), Js.obj("class" to (if (open.truthy()) Js.text("menu-item picked grow") else Js.text("menu-item grow")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openForum"), "with" to Js.list(origin))))), Js.list(icon((if (open.truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("globe")))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to name), Js.list()), Js.both(about, { Js.el(Js.text("span"), Js.obj("class" to Js.text("forum-about"), "text" to about), Js.list()) }))))), Js.both(removable, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("removeForum"), "with" to Js.list(origin))))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("forums.remove")))) })))
}

private fun forumList(given304_: Value): Value {
  val from305_ = given304_
  val words = Js.get(from305_, Js.text("words"))
  val forums = Js.get(from305_, Js.text("forums"))
  val wide = Js.get(from305_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.map(Js.get(forums, Js.text("all")), fun(one: Value, unused1_: Value): Value {
    return forum(one, words)
  }), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("forums.about"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("address"), "type" to Js.text("text"), "aria-label" to Js.get(words, Js.text("forums.address")), "placeholder" to Js.get(words, Js.text("forums.address")), "maxlength" to Js.number(200.0), "value" to Js.get(forums, Js.text("address")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("address")))), "enter" to Js.list(Js.obj("do" to Js.text("addForum"), "with" to Js.list())))), Js.list()))), Js.both(Js.get(forums, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(forums, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.get(forums, Js.text("checking")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("addForum"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(forums, Js.text("checking")).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("globe")))), Js.get(words, (if (Js.get(forums, Js.text("checking")).truthy()) Js.text("common.loading") else Js.text("forums.add"))))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))))))))
}

private fun onTop(letter: Value, title: Value, inside: Value, given306_: Value): Value {
  val from307_ = given306_
  val wide = Js.get(from307_, Js.text("wide"))
  return (if (wide.truthy()) Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel warning"), "aria-label" to title), Js.list(heading(letter, title, Js.text("panel-title")), inside)))) else sheet(letter, title, inside))
}

private fun closeButton(label: Value): Value {
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("goBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), label))
}

private fun field(name: Value, label: Value, type: Value, value: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to label), Js.list()), Js.el(Js.text("input"), Js.obj("class" to Js.text("box"), "name" to name, "type" to type, "aria-label" to label, "maxlength" to Js.number(200.0), "value" to value, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(name))), "enter" to Js.list(Js.obj("do" to Js.text("signIn"), "with" to Js.list())))), Js.list())))
}

private fun signingIn(given308_: Value): Value {
  val from309_ = given308_
  val words = Js.get(from309_, Js.text("words"))
  val from310_ = Js.get(from309_, Js.text("door"))
  val code = Js.get(from310_, Js.text("code"))
  val typed = Js.get(from310_, Js.text("typed"))
  val busy = Js.get(from310_, Js.text("busy"))
  val trouble = Js.get(from310_, Js.text("trouble"))
  val way = Js.get(from310_, Js.text("way"))
  val waiting = Js.get(from310_, Js.text("waiting"))
  return (if (Js.same(way, Js.text("")).truthy()) Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("common.loading"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(closeButton(Js.get(words, Js.text("common.close")))))) else (if (Js.same(way, Js.text("browser")).truthy()) Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("door.browserNote"))), Js.list()), Js.both(trouble, { note(Js.get(ICONS(), Js.text("warning")), trouble, Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to busy, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("signIn"), "with" to Js.list())))), Js.list(countIcon((if (Js.either(busy, { waiting }).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("signIn")))), Js.get(words, (if (busy.truthy()) Js.text("common.loading") else Js.text("door.inBrowser"))))), Js.both(waiting, { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copySignIn"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("link"))), Js.get(words, Js.text("render.copyLink")))) }), closeButton(Js.get(words, Js.text("common.close")))))) else Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, (if (code.truthy()) Js.text("errors.codeRequired") else Js.text("auth.signInBody")))), Js.list()), Js.both(Js.not(code), { field(Js.text("username"), Js.get(words, Js.text("auth.username")), Js.text("text"), Js.get(typed, Js.text("username"))) }), Js.both(Js.not(code), { field(Js.text("password"), Js.get(words, Js.text("auth.password")), Js.text("password"), Js.get(typed, Js.text("password"))) }), Js.both(code, { field(Js.text("code"), Js.get(words, Js.text("twofa.codeOrBackup")), Js.text("text"), Js.get(typed, Js.text("code"))) }), Js.both(trouble, { note(Js.get(ICONS(), Js.text("warning")), trouble, Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to busy, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("signIn"), "with" to Js.list())))), Js.list(countIcon((if (busy.truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("signIn")))), Js.get(words, (if (busy.truthy()) Js.text("common.loading") else Js.text("common.signIn"))))), closeButton(Js.get(words, Js.text("common.close"))))), Js.both(Js.not(code), { Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openOutside"), "with" to Js.list(SIGN_IN()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("newPerson"))), Js.get(words, Js.text("auth.signUpTitle")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openOutside"), "with" to Js.list(SIGN_IN()))))), Js.list(countIcon(Js.get(ICONS(), Js.text("key"))), Js.get(words, Js.text("auth.forgotLink")))))) }))))
}

private fun bannedWindow(given311_: Value): Value {
  val from312_ = given311_
  val words = Js.get(from312_, Js.text("words"))
  val from313_ = Js.get(from312_, Js.text("door"))
  val ban = Js.get(from313_, Js.text("ban"))
  val typed = Js.get(from313_, Js.text("typed"))
  val busy = Js.get(from313_, Js.text("busy"))
  val trouble = Js.get(from313_, Js.text("trouble"))
  val wide = Js.get(from312_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("p"), Js.obj("text" to Js.get(ban, Js.text("reason"))), Js.list()), Js.both(Js.get(ban, Js.text("case")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(ban, Js.text("case"))), Js.list()) }), note(Js.get(ICONS(), Js.text("hourglass")), Js.get(ban, Js.text("until")), Js.text("")), (if (Js.get(ban, Js.text("sent")).truthy()) note(Js.get(ICONS(), Js.text("check")), Js.get(words, Js.text("appeals.received")), Js.text("")) else Js.both(Js.get(ban, Js.text("can")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("forums")), Js.list(field(Js.text("username"), Js.get(words, Js.text("banned.username")), Js.text("text"), Js.get(typed, Js.text("username"))), field(Js.text("password"), Js.get(words, Js.text("banned.password")), Js.text("password"), Js.get(typed, Js.text("password"))), Js.both(Js.get(ban, Js.text("wantsCode")), { field(Js.text("code"), Js.get(words, Js.text("twofa.codeOrBackup")), Js.text("text"), Js.get(typed, Js.text("code"))) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("banned.appealBody"))), Js.list()), Js.el(Js.text("textarea"), Js.obj("class" to Js.text("box write-box"), "name" to Js.text("appeal"), "aria-label" to Js.get(words, Js.text("banned.appealBody")), "maxlength" to Js.number(1000.0), "value" to Js.get(ban, Js.text("text")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("appeal")))))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(ban, Js.text("count"))), Js.list()))))) })), Js.both(trouble, { note(Js.get(ICONS(), Js.text("warning")), trouble, Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.both(Js.both(Js.get(ban, Js.text("can")), { Js.not(Js.get(ban, Js.text("sent"))) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.either(busy, { Js.not(Js.get(ban, Js.text("ready"))) }), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("sendAppeal"), "with" to Js.list())))), Js.list(countIcon((if (busy.truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("send")))), Js.get(words, (if (busy.truthy()) Js.text("common.loading") else Js.text("banned.appealButton"))))) }), closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun writingPost(state: Value): Value {
  val from314_ = state
  val words = Js.get(from314_, Js.text("words"))
  val writing = Js.get(from314_, Js.text("writing"))
  val wide = Js.get(from314_, Js.text("wide"))
  val asked = Js.get(from314_, Js.text("asked"))
  if (asked.truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(questions(state), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(closeButton(Js.get(words, Js.text("common.close")))))))
  }
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums writer") else Js.text("forums"))), Js.list(Js.both(Js.more(Js.get(Js.get(writing, Js.text("boards")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("composer.category"))), Js.list()), Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("composer.category"))), Js.list(Js.map(Js.get(writing, Js.text("boards")), fun(given315_: Value, unused1_: Value): Value {
    val from316_ = given315_
    val id = Js.get(from316_, Js.text("id"))
    val label = Js.get(from316_, Js.text("label"))
    val picked = Js.get(from316_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("view picked") else Js.text("view")), "aria-pressed" to picked, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pickBoard"), "with" to Js.list(id))))), Js.list(countIcon(boardIcon(id)), label))
  }))))) }), writeBox(writing, Js.get(words, Js.text("feed.composerLabel")), state), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(sendButton(writing, Js.get(ICONS(), Js.text("pen")), Js.get(words, Js.text("feed.postMessage")), words), closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun writer(letter: Value, title: Value, state: Value): Value {
  return (if (Js.get(state, Js.text("wide")).truthy()) Js.el(Js.text("div"), Js.obj("class" to Js.text("cover")), Js.list(Js.el(Js.text("section"), Js.obj("class" to Js.text("panel writer-panel"), "aria-label" to title), Js.list(heading(letter, title, Js.text("panel-title")), writingPost(state))))) else onTop(letter, title, writingPost(state), state))
}

private fun pollLine(name: Value, label: Value, value: Value, most: Value): Value {
  return Js.el(Js.text("input"), Js.obj("class" to Js.text("box"), "name" to name, "type" to Js.text("text"), "aria-label" to label, "placeholder" to label, "maxlength" to most, "value" to value, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(name))), "enter" to Js.list(Js.obj("do" to Js.text("addPoll"), "with" to Js.list())))), Js.list())
}

private fun pollWindow(given317_: Value): Value {
  val from318_ = given317_
  val words = Js.get(from318_, Js.text("words"))
  val form = Js.get(from318_, Js.text("pollForm"))
  val wide = Js.get(from318_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("shell.pollIntro"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("shell.pollQuestion"))), Js.list()), pollLine(Js.text("poll-question"), Js.get(words, Js.text("shell.pollPlaceholder")), Js.get(form, Js.text("question")), Js.number(200.0)))), Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.map(Js.get(form, Js.text("options")), fun(one: Value, index: Value): Value {
    return pollLine(Js.get(one, Js.text("name")), Js.get(words, Js.get(POLL_OPTIONS(), index)), Js.get(one, Js.text("text")), Js.number(80.0))
  }), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("shell.pollOptionsNote"))), Js.list()))), Js.both(Js.get(form, Js.text("twice")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("composer.pollDuplicate")), Js.text("note-red")) }), Js.both(Js.get(form, Js.text("deadline")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("polls.deadlineLabel"))), Js.list()), Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("polls.deadlineLabel"))), Js.list(Js.map(DEADLINES(), fun(given319_: Value, unused1_: Value): Value {
    val from320_ = given319_
    val seconds = Js.get(from320_, Js.text("seconds"))
    val word = Js.get(from320_, Js.text("word"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (Js.same(Js.get(form, Js.text("closes")), seconds).truthy()) Js.text("view picked") else Js.text("view")), "aria-pressed" to Js.same(Js.get(form, Js.text("closes")), seconds), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pollCloses"), "with" to Js.list(seconds))))), Js.list(countIcon((if (Js.same(seconds, Js.number(0.0)).truthy()) Js.get(ICONS(), Js.text("cross")) else Js.get(ICONS(), Js.text("clock")))), Js.get(words, word)))
  }))))) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("composer.pollPreview"))), Js.list()), (if (Js.both(Js.same(Js.get(Js.get(form, Js.text("preview")), Js.text("question")), Js.text("")), { Js.same(Js.get(Js.get(Js.get(form, Js.text("preview")), Js.text("options")), Js.text("length")), Js.number(0.0)) }).truthy()) Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("composer.pollPreviewEmpty"))), Js.list()) else pollPreview(Js.get(form, Js.text("preview")))))), Js.both(Js.both(Js.get(form, Js.text("trouble")), { Js.not(Js.get(form, Js.text("twice"))) }), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.get(form, Js.text("trouble"))), Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("addPoll"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("poll"))), Js.get(words, Js.text("shell.pollAdd")))), closeButton(Js.get(words, Js.text("common.cancel")))))))
}

private fun gif(given321_: Value, words: Value): Value {
  val from322_ = given321_
  val id = Js.get(from322_, Js.text("id"))
  val src = Js.get(from322_, Js.text("src"))
  val picked = Js.get(from322_, Js.text("picked"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("gif gif-picked") else Js.text("gif")), "aria-pressed" to picked, "aria-label" to Js.get(words, Js.text("composer.libraryImage")), "title" to Js.get(words, Js.text("composer.useImage")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pickGif"), "with" to Js.list(id))))), Js.list(Js.el(Js.text("img"), Js.obj("class" to Js.text("gif-picture"), "src" to src, "alt" to Js.text("")), Js.list()), Js.both(picked, { Js.el(Js.text("div"), Js.obj("class" to Js.text("check-box check-on gif-check")), Js.list(icon(Js.get(ICONS(), Js.text("check"))))) })))
}

private fun gifs(all: Value, words: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("thumbs")), Js.list(Js.map(all, fun(one: Value, unused1_: Value): Value {
    return gif(one, words)
  })))
}

private fun galleryPictures(given323_: Value): Value {
  val from324_ = given323_
  val words = Js.get(from324_, Js.text("words"))
  val gallery = Js.get(from324_, Js.text("gallery"))
  return Js.list(Js.both(Js.more(Js.get(Js.get(gallery, Js.text("recent")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, Js.text("shell.galleryRecent")))), gifs(Js.get(gallery, Js.text("recent")), words))) }), Js.el(Js.text("nav"), Js.obj("class" to Js.text("views"), "aria-label" to Js.get(words, Js.text("shell.gallerySort"))), Js.list(Js.el(Js.text("button"), Js.obj("class" to (if (Js.get(gallery, Js.text("popular")).truthy()) Js.text("view") else Js.text("view picked")), "aria-pressed" to Js.not(Js.get(gallery, Js.text("popular"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("sortGallery"), "with" to Js.list(Js.text("newest")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("clock"))), Js.get(words, Js.text("shell.gallerySortNewest")))), Js.el(Js.text("button"), Js.obj("class" to (if (Js.get(gallery, Js.text("popular")).truthy()) Js.text("view picked") else Js.text("view")), "aria-pressed" to Js.get(gallery, Js.text("popular")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("sortGallery"), "with" to Js.list(Js.text("popular")))))), Js.list(countIcon(Js.get(ICONS(), Js.text("people"))), Js.get(words, Js.text("shell.gallerySortPopular")))))), gifs(Js.get(gallery, Js.text("rest")), words), Js.both(Js.get(gallery, Js.text("more")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("moreGifs"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, Js.text("longPost.showMore")))) }))
}

private fun galleryWindow(state: Value): Value {
  val from325_ = state
  val words = Js.get(from325_, Js.text("words"))
  val gallery = Js.get(from325_, Js.text("gallery"))
  val wide = Js.get(from325_, Js.text("wide"))
  val empty = Js.both(Js.same(Js.get(Js.get(gallery, Js.text("recent")), Js.text("length")), Js.number(0.0)), { Js.same(Js.get(Js.get(gallery, Js.text("rest")), Js.text("length")), Js.number(0.0)) })
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("shell.galleryNote"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "disabled" to Js.get(gallery, Js.text("sending")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("addToGallery"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(gallery, Js.text("sending")).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("upload")))), Js.get(words, Js.text("shell.galleryUpload")))), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(words, Js.text("shell.galleryFormats"))), Js.list()))), Js.both(Js.get(gallery, Js.text("said")), { note(Js.get(ICONS(), Js.text("check")), Js.get(gallery, Js.text("said")), Js.text("")) }), Js.both(Js.same(Js.get(gallery, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(gallery, Js.text("status")), Js.text("failed")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(gallery, Js.text("message")), Js.text("note-red")) }), Js.both(Js.same(Js.get(gallery, Js.text("status")), Js.text("ready")), { (if (empty.truthy()) nothing(Js.get(ICONS(), Js.text("images")), Js.get(words, Js.text("traditions.galleryEmpty"))) else galleryPictures(state)) }), Js.both(Js.get(gallery, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(gallery, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.not(Js.get(gallery, Js.text("any"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("insertGifs"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("shell.galleryInsert")))), closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun emojiWindow(given326_: Value): Value {
  val from327_ = given326_
  val words = Js.get(from327_, Js.text("words"))
  val picker = Js.get(from327_, Js.text("picker"))
  val wide = Js.get(from327_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box"), "name" to Js.text("emoji"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("emojiPicker.search")), "placeholder" to Js.get(words, Js.text("emojiPicker.search")), "maxlength" to Js.number(100.0), "value" to Js.get(picker, Js.text("wanted")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("emoji")))), "enter" to Js.list(Js.obj("do" to Js.text("pickEmoji"), "with" to Js.list((if (Js.more(Js.get(Js.get(picker, Js.text("emoji")), Js.text("length")), Js.number(0.0)).truthy()) Js.get(Js.get(Js.get(picker, Js.text("emoji")), Js.number(0.0)), Js.text("id")) else Js.text(""))))))), Js.list()), Js.el(Js.text("nav"), Js.obj("class" to Js.text("emoji-row"), "aria-label" to Js.get(words, Js.text("emojiPicker.title"))), Js.list(Js.map(Js.get(picker, Js.text("groups")), fun(given328_: Value, unused1_: Value): Value {
    val from329_ = given328_
    val id = Js.get(from329_, Js.text("id"))
    val sign = Js.get(from329_, Js.text("sign"))
    val picked = Js.get(from329_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("emoji picked") else Js.text("emoji")), "aria-pressed" to picked, "aria-label" to Js.get(words, Js.get(EMOJI_GROUPS(), id)), "title" to Js.get(words, Js.get(EMOJI_GROUPS(), id)), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("emojiGroup"), "with" to Js.list(id))))), Js.list(Js.fallback(sign, { icon(Js.get(ICONS(), Js.text("history"))) })))
  }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("box-title")), Js.list(Js.get(words, Js.get(EMOJI_GROUPS(), Js.get(picker, Js.text("group")))))), Js.both(Js.get(picker, Js.text("searching")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(picker, Js.text("found"))), Js.list()) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("emoji-row")), Js.list(Js.map(Js.get(picker, Js.text("emoji")), fun(given330_: Value, unused1_: Value): Value {
    val from331_ = given330_
    val id = Js.get(from331_, Js.text("id"))
    val text = Js.get(from331_, Js.text("text"))
    val name = Js.get(from331_, Js.text("name"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("emoji"), "aria-label" to name, "title" to name, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pickEmoji"), "with" to Js.list(id))))), Js.list(text))
  }))), Js.both(Js.get(picker, Js.text("more")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("moreEmoji"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, Js.text("longPost.showMore")))) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("emojiPicker.tone"))), Js.list()), Js.el(Js.text("nav"), Js.obj("class" to Js.text("emoji-row"), "aria-label" to Js.get(words, Js.text("emojiPicker.tone"))), Js.list(Js.map(Js.get(picker, Js.text("tones")), fun(given332_: Value, unused1_: Value): Value {
    val from333_ = given332_
    val id = Js.get(from333_, Js.text("id"))
    val text = Js.get(from333_, Js.text("text"))
    val picked = Js.get(from333_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("emoji picked") else Js.text("emoji")), "aria-pressed" to picked, "aria-label" to (if (Js.same(id, Js.number(0.0)).truthy()) Js.get(words, Js.text("emojiPicker.toneDefault")) else Js.glue(Js.list(Js.get(words, Js.text("emojiPicker.tone")), Js.text(" "), id))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("skinTone"), "with" to Js.list(id))))), Js.list(text))
  }))))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun savedWindow(given334_: Value): Value {
  val from335_ = given334_
  val words = Js.get(from335_, Js.text("words"))
  val saved = Js.get(from335_, Js.text("savedReplies"))
  val wide = Js.get(from335_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box"), "name" to Js.text("saved"), "type" to Js.text("search"), "aria-label" to Js.get(words, Js.text("cannedReplies.search")), "placeholder" to Js.get(words, Js.text("cannedReplies.search")), "maxlength" to Js.number(100.0), "value" to Js.get(saved, Js.text("wanted")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("saved")))))), Js.list()), Js.both(Js.same(Js.get(saved, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(saved, Js.text("status")), Js.text("failed")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(saved, Js.text("message")), Js.text("note-red")) }), Js.both(Js.same(Js.get(saved, Js.text("status")), Js.text("ready")), { (if (Js.more(Js.get(Js.get(saved, Js.text("replies")), Js.text("length")), Js.number(0.0)).truthy()) Js.map(Js.get(saved, Js.text("replies")), fun(given336_: Value, unused1_: Value): Value {
    val from337_ = given336_
    val id = Js.get(from337_, Js.text("id"))
    val title = Js.get(from337_, Js.text("title"))
    val text = Js.get(from337_, Js.text("text"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("found"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pickSaved"), "with" to Js.list(id))))), Js.list(icon(Js.get(ICONS(), Js.text("clipboard"))), Js.el(Js.text("div"), Js.obj("class" to Js.text("found-text grow")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("found-title"), "text" to title), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("muted small"), "text" to text), Js.list())))))
  }) else nothing(Js.get(ICONS(), Js.text("clipboard")), Js.get(saved, Js.text("nothing")))) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun pollTimes(given338_: Value): Value {
  val from339_ = given338_
  val words = Js.get(from339_, Js.text("words"))
  val wide = Js.get(from339_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.map(DEADLINES(), fun(given340_: Value, unused1_: Value): Value {
    val from341_ = given340_
    val seconds = Js.get(from341_, Js.text("seconds"))
    val word = Js.get(from341_, Js.text("word"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pollTime"), "with" to Js.list(seconds))))), Js.list(icon((if (Js.same(seconds, Js.number(0.0)).truthy()) Js.get(ICONS(), Js.text("cross")) else Js.get(ICONS(), Js.text("clock")))), Js.get(words, word)))
  }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(closeButton(Js.get(words, Js.text("common.cancel")))))))
}

private fun changePart(given342_: Value): Value {
  val from343_ = given342_
  val words = Js.get(from343_, Js.text("words"))
  val part = Js.get(from343_, Js.text("part"))
  val wide = Js.get(from343_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("fastEdit.prompt"))), Js.list()), Js.el(Js.text("textarea"), Js.obj("class" to Js.text("box write-box"), "name" to Js.text("part-new"), "aria-label" to Js.get(words, Js.text("fastEdit.prompt")), "value" to Js.get(part, Js.text("instead")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("part-new")))), "enter" to Js.list(Js.obj("do" to Js.text("savePart"), "with" to Js.list())))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("savePart"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("common.save")))), closeButton(Js.get(words, Js.text("common.cancel")))))))
}

private fun partWindow(given344_: Value): Value {
  val from345_ = given344_
  val words = Js.get(from345_, Js.text("words"))
  val part = Js.get(from345_, Js.text("part"))
  val wide = Js.get(from345_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("part.note"))), Js.list()), Js.el(Js.text("textarea"), Js.obj("class" to Js.text("box write-box"), "name" to Js.text("part"), "readonly" to Js.yes(), "aria-label" to Js.get(words, Js.text("part.title")), "value" to Js.get(part, Js.text("text")), "on" to Js.obj("select" to Js.list(Js.obj("do" to Js.text("pickedPart"), "with" to Js.list())))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.both(Js.get(part, Js.text("quotes")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.not(Js.get(part, Js.text("any"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("quotePart"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("quoting"))), Js.get(words, Js.text("render.quote")))) }), Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyPart"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(part, Js.text("copied")).truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("copy")))), Js.get(words, (if (Js.get(part, Js.text("copied")).truthy()) Js.text("takeItDown.packetCopied") else Js.text("takeItDown.packetCopy"))))), Js.both(Js.get(part, Js.text("edits")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "disabled" to Js.not(Js.get(part, Js.text("any"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("editPart"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("common.edit")))) }), closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun shareWindow(given346_: Value): Value {
  val from347_ = given346_
  val words = Js.get(from347_, Js.text("words"))
  val sharing = Js.get(from347_, Js.text("sharing"))
  val copied = Js.get(from347_, Js.text("copied"))
  val wide = Js.get(from347_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyLink"), "with" to Js.list(Js.get(sharing, Js.text("id"))))))), Js.list(icon((if (Js.same(copied, Js.get(sharing, Js.text("id"))).truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("link")))), Js.get(words, (if (Js.same(copied, Js.get(sharing, Js.text("id"))).truthy()) Js.text("render.linkCopied") else Js.text("render.copyLink"))))), Js.map(Js.get(sharing, Js.text("services")), fun(one: Value, unused1_: Value): Value {
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("shareOn"), "with" to Js.list(Js.get(one, Js.text("name"))))))), Js.list(icon(Js.get(ICONS(), Js.text("open"))), Js.get(one, Js.text("label"))))
  }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold"), "text" to Js.get(words, Js.text("share.mastodonInstance"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("input"), Js.obj("class" to Js.text("box grow"), "name" to Js.text("mastodon"), "type" to Js.text("text"), "aria-label" to Js.get(words, Js.text("share.mastodonInstance")), "placeholder" to Js.text("mastodon.social"), "maxlength" to Js.number(253.0), "value" to Js.get(sharing, Js.text("mastodon")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("mastodon")))), "enter" to Js.list(Js.obj("do" to Js.text("saveMastodon"), "with" to Js.list())))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("saveMastodon"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("share.mastodonSave")))))), Js.both(Js.get(sharing, Js.text("wrong")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("share.mastodonInvalid")), Js.text("note-red")) }))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun quoteWindow(given348_: Value): Value {
  val from349_ = given348_
  val words = Js.get(from349_, Js.text("words"))
  val card = Js.get(from349_, Js.text("quoteCard"))
  val wide = Js.get(from349_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.both(Js.get(card, Js.text("picture")), { Js.el(Js.text("img"), Js.obj("class" to (if (wide.truthy()) Js.text("quote-picture") else Js.text("quote-picture quote-picture-small")), "src" to Js.get(card, Js.text("picture")), "alt" to Js.get(card, Js.text("text")), "data-fit" to Js.text("whole")), Js.list()) }), Js.both(Js.get(card, Js.text("said")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "role" to Js.text("status"), "text" to Js.get(card, Js.text("said"))), Js.list()) }), Js.both(Js.get(card, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(card, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "aria-pressed" to Js.get(card, Js.text("light")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("turnQuoteCard"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(card, Js.text("light")).truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("sun")))), Js.get(words, Js.text("quotecard.lightTheme")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.not(Js.get(card, Js.text("ready"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("saveQuoteCard"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("download"))), Js.get(words, Js.text("quotecard.download")))), Js.both(Js.get(card, Js.text("copies")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button secondary"), "disabled" to Js.not(Js.get(card, Js.text("ready"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("copyQuoteCard"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("copy"))), Js.get(words, Js.text("quotecard.copy")))) }), closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun TOUR_ICONS(): Value {
  return Js.obj("account" to Js.get(ICONS(), Js.text("person")), "search" to Js.get(ICONS(), Js.text("magnifier")), "theme" to Js.get(ICONS(), Js.text("sun")))
}

private fun tourWindow(given350_: Value): Value {
  val from351_ = given350_
  val words = Js.get(from351_, Js.text("words"))
  val tour = Js.get(from351_, Js.text("tour"))
  val wide = Js.get(from351_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums card-window") else Js.text("forums"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("search")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("icon empty-icon"), "text" to Js.get(TOUR_ICONS(), Js.get(tour, Js.text("place")))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to Js.get(tour, Js.text("text"))), Js.list()))), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("tourOn"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(tour, Js.text("last")).truthy()) Js.get(ICONS(), Js.text("check")) else Js.get(ICONS(), Js.text("forward")))), Js.get(words, (if (Js.get(tour, Js.text("last")).truthy()) Js.text("common.done") else Js.text("common.next"))))), Js.both(Js.not(Js.get(tour, Js.text("first"))), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("tourBack"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("back"))), Js.get(words, Js.text("common.back")))) }), Js.both(Js.not(Js.get(tour, Js.text("last"))), { closeButton(Js.get(words, Js.text("common.close"))) })))))
}

private fun REMINDERS(): Value {
  return Js.list(Js.obj("when" to Js.text("later"), "word" to Js.text("bookmarkReminder.later")), Js.obj("when" to Js.text("tomorrow"), "word" to Js.text("bookmarkReminder.tomorrow")), Js.obj("when" to Js.text("nextWeek"), "word" to Js.text("bookmarkReminder.nextWeek")))
}

private fun reminderChoices(given352_: Value): Value {
  val from353_ = given352_
  val words = Js.get(from353_, Js.text("words"))
  val form = Js.get(from353_, Js.text("form"))
  return Js.list(Js.map(REMINDERS(), fun(given354_: Value, unused1_: Value): Value {
    val from355_ = given354_
    val when_ = Js.get(from355_, Js.text("when"))
    val word = Js.get(from355_, Js.text("word"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "disabled" to Js.get(form, Js.text("busy")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("remind"), "with" to Js.list(when_))))), Js.list(icon(Js.get(ICONS(), Js.text("clock"))), Js.get(words, word)))
  }), Js.both(Js.get(form, Js.text("there")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "disabled" to Js.get(form, Js.text("busy")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("remind"), "with" to Js.list(Js.text("clear")))))), Js.list(icon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("bookmarkReminder.clear")))) }))
}

private fun tagChoices(given356_: Value): Value {
  val from357_ = given356_
  val words = Js.get(from357_, Js.text("words"))
  val form = Js.get(from357_, Js.text("form"))
  return Js.list(Js.both(Js.get(form, Js.text("waiting")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, Js.text("common.loading"))), Js.list()) }), Js.both(Js.both(Js.both(Js.not(Js.get(form, Js.text("waiting"))), { Js.not(Js.get(form, Js.text("trouble"))) }), { Js.same(Js.get(Js.get(form, Js.text("choices")), Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(ICONS(), Js.text("tag")), Js.get(words, Js.text("tags.none"))) }), Js.map(Js.get(form, Js.text("choices")), fun(given358_: Value, unused1_: Value): Value {
    val from359_ = given358_
    val id = Js.get(from359_, Js.text("id"))
    val label = Js.get(from359_, Js.text("label"))
    val picked = Js.get(from359_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.obj("class" to Js.text("check"), "aria-pressed" to picked, "disabled" to Js.both(Js.get(form, Js.text("full")), { Js.not(picked) }), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("pickTag"), "with" to Js.list(id))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (picked.truthy()) Js.text("check-box check-on") else Js.text("check-box"))), Js.list(Js.both(picked, { icon(Js.get(ICONS(), Js.text("check"))) }))), label))
  }))
}

private fun moreLine(given360_: Value): Value {
  val from361_ = given360_
  val words = Js.get(from361_, Js.text("words"))
  val form = Js.get(from361_, Js.text("form"))
  return Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(words, (if (Js.same(Js.get(form, Js.text("kind")), Js.text("link")).truthy()) Js.text("featuredLink.prompt") else Js.text("publishedPage.badSlug")))), Js.list()), Js.el(Js.text("input"), Js.obj("class" to Js.text("box"), "name" to Js.text("more"), "type" to Js.text("text"), "aria-label" to Js.get(words, (if (Js.same(Js.get(form, Js.text("kind")), Js.text("link")).truthy()) Js.text("featuredLink.add") else Js.text("publishedPage.slugLabel"))), "maxlength" to Js.get(form, Js.text("most")), "value" to Js.get(form, Js.text("text")), "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(Js.text("more")))), "enter" to Js.list(Js.obj("do" to Js.text("saveMore"), "with" to Js.list())))), Js.list()))
}

private fun formTitle(given362_: Value): Value {
  val from363_ = given362_
  val words = Js.get(from363_, Js.text("words"))
  val form = Js.get(from363_, Js.text("form"))
  return (if (Js.same(Js.get(form, Js.text("kind")), Js.text("remind")).truthy()) Js.get(words, Js.text("bookmarkReminder.label")) else (if (Js.same(Js.get(form, Js.text("kind")), Js.text("tags")).truthy()) Js.get(form, Js.text("tagsLabel")) else (if (Js.same(Js.get(form, Js.text("kind")), Js.text("link")).truthy()) Js.get(words, (if (Js.get(form, Js.text("there")).truthy()) Js.text("featuredLink.change") else Js.text("featuredLink.add"))) else Js.get(words, Js.text("publishedPage.slugLabel")))))
}

private fun FORM_ICONS(): Value {
  return Js.obj("remind" to Js.get(ICONS(), Js.text("clock")), "tags" to Js.get(ICONS(), Js.text("tag")), "link" to Js.get(ICONS(), Js.text("globe")), "slug" to Js.get(ICONS(), Js.text("page")))
}

private fun moreWindow(state: Value): Value {
  val from364_ = state
  val words = Js.get(from364_, Js.text("words"))
  val form = Js.get(from364_, Js.text("form"))
  val wide = Js.get(from364_, Js.text("wide"))
  return Js.el(Js.text("div"), Js.obj("class" to (if (wide.truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list((if (Js.same(Js.get(form, Js.text("kind")), Js.text("remind")).truthy()) reminderChoices(state) else (if (Js.same(Js.get(form, Js.text("kind")), Js.text("tags")).truthy()) tagChoices(state) else moreLine(state))))), Js.both(Js.get(form, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(form, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(Js.both(Js.different(Js.get(form, Js.text("kind")), Js.text("remind")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button primary"), "disabled" to Js.either(Js.get(form, Js.text("busy")), { Js.get(form, Js.text("waiting")) }), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("saveMore"), "with" to Js.list())))), Js.list(countIcon((if (Js.get(form, Js.text("busy")).truthy()) Js.get(ICONS(), Js.text("loader")) else Js.get(ICONS(), Js.text("check")))), Js.get(words, (if (Js.get(form, Js.text("busy")).truthy()) Js.text("common.loading") else (if (Js.same(Js.get(form, Js.text("kind")), Js.text("slug")).truthy()) (if (Js.get(form, Js.text("there")).truthy()) Js.text("publishedPage.update") else Js.text("publishedPage.publish")) else Js.text("common.save")))))) }), Js.both(Js.both(Js.same(Js.get(form, Js.text("kind")), Js.text("slug")), { Js.get(form, Js.text("there")) }), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "disabled" to Js.get(form, Js.text("busy")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("takeOff"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("publishedPage.unpublish")))) }), closeButton(Js.get(words, Js.text("common.cancel")))))))
}

private fun toyWindow(given365_: Value): Value {
  val from366_ = given365_
  val words = Js.get(from366_, Js.text("words"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("forums")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("toy"), "data-enter" to Js.text("balls"), "data-colors" to Js.text("#e8a33d #5b8def #e25d7a #4fb39a #9a6fd8")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("buttons")), Js.list(closeButton(Js.get(words, Js.text("common.close")))))))
}

private fun topBanner(given367_: Value): Value {
  val from368_ = given367_
  val words = Js.get(from368_, Js.text("words"))
  val banner = Js.get(from368_, Js.text("banner"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("top-banner"), "aria-label" to Js.get(words, Js.text("banner.label"))), Js.list(icon(Js.get(ICONS(), Js.text("megaphone"))), Js.el(Js.text("p"), Js.obj("class" to Js.text("two-lines grow"), "text" to Js.get(banner, Js.text("text"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("openLink"), "with" to Js.list(Js.get(banner, Js.text("href"))))))), Js.list(countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("banner.readIt")))), Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet small-button"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("hideBanner"), "with" to Js.list())))), Js.list(countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("banner.dismiss"))))))
}

fun posts(state: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("screen"), "dir" to (if (Js.get(state, Js.text("rightToLeft")).truthy()) Js.text("rtl") else Js.text("ltr"))), Js.list(Js.both(Js.get(state, Js.text("beta")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("beta-strip"), "text" to Js.get(Js.get(state, Js.text("words")), Js.text("app.betaBanner"))), Js.list()) }), Js.both(Js.get(state, Js.text("announcement")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("announcement"), "text" to Js.get(state, Js.text("announcement"))), Js.list()) }), Js.both(Js.get(state, Js.text("banner")), { topBanner(state) }), (if (Js.get(state, Js.text("wide")).truthy()) desk(state) else phone(state)), menus(state), Js.both(Js.get(state, Js.text("leaving")), { warning(state) }), Js.both(Js.get(state, Js.text("forums")), { onTop(Js.get(ICONS(), Js.text("globe")), Js.get(Js.get(state, Js.text("words")), Js.text("forums.title")), forumList(state), state) }), Js.both(Js.get(state, Js.text("writing")), { writer((if (Js.get(Js.get(state, Js.text("writing")), Js.text("idea")).truthy()) Js.get(ICONS(), Js.text("lightbulb")) else Js.get(ICONS(), Js.text("pen"))), Js.get(Js.get(state, Js.text("words")), (if (Js.get(Js.get(state, Js.text("writing")), Js.text("idea")).truthy()) Js.text("composer.shareSuggestion") else Js.text("composer.startConversation"))), state) }), Js.both(Js.get(state, Js.text("about")), { onTop((if (Js.get(Js.get(state, Js.text("about")), Js.text("report")).truthy()) Js.get(ICONS(), Js.text("flag")) else Js.get(ICONS(), Js.text("pen"))), Js.get(Js.get(state, Js.text("words")), (if (Js.get(Js.get(state, Js.text("about")), Js.text("member")).truthy()) Js.text("reports.titleProfile") else (if (Js.get(Js.get(state, Js.text("about")), Js.text("report")).truthy()) Js.text("reports.titlePost") else Js.text("render.editPost")))), writingAbout(state), state) }), Js.both(Js.get(state, Js.text("card")), { onTop(Js.get(ICONS(), Js.text("person")), Js.glue(Js.list(Js.text("@"), Js.get(Js.get(Js.get(state, Js.text("card")), Js.text("member")), Js.text("name")))), memberCard(state), state) }), Js.both(Js.get(state, Js.text("pollForm")), { onTop(Js.get(ICONS(), Js.text("poll")), Js.get(Js.get(state, Js.text("words")), Js.text("shell.pollTitle")), pollWindow(state), state) }), Js.both(Js.get(state, Js.text("gallery")), { onTop(Js.get(ICONS(), Js.text("images")), Js.get(Js.get(state, Js.text("words")), Js.text("shell.galleryTitle")), galleryWindow(state), state) }), Js.both(Js.get(state, Js.text("sharing")), { onTop(Js.get(ICONS(), Js.text("share")), Js.get(Js.get(state, Js.text("words")), Js.text("share.menuLabel")), shareWindow(state), state) }), Js.both(Js.get(state, Js.text("quoteCard")), { onTop(Js.get(ICONS(), Js.text("images")), Js.get(Js.get(state, Js.text("words")), Js.text("quotecard.title")), quoteWindow(state), state) }), Js.both(Js.get(state, Js.text("picker")), { onTop(Js.get(ICONS(), Js.text("smile")), Js.get(Js.get(state, Js.text("words")), Js.text("emojiPicker.title")), emojiWindow(state), state) }), Js.both(Js.get(state, Js.text("savedReplies")), { onTop(Js.get(ICONS(), Js.text("clipboard")), Js.get(Js.get(state, Js.text("words")), Js.text("modules.label.cannedReplies")), savedWindow(state), state) }), Js.both(Js.get(state, Js.text("pollTime")), { onTop(Js.get(ICONS(), Js.text("clock")), Js.get(Js.get(state, Js.text("words")), Js.text("polls.deadlineLabel")), pollTimes(state), state) }), Js.both(Js.get(state, Js.text("part")), { (if (Js.same(Js.get(Js.get(state, Js.text("part")), Js.text("instead")), Js.nothing()).truthy()) onTop(Js.get(ICONS(), Js.text("marker")), Js.get(Js.get(state, Js.text("words")), Js.text("part.title")), partWindow(state), state) else onTop(Js.get(ICONS(), Js.text("pen")), Js.get(Js.get(state, Js.text("words")), Js.text("render.editPost")), changePart(state), state)) }), Js.both(Js.get(state, Js.text("naming")), { onTop(Js.get(ICONS(), Js.text("folder")), Js.get(Js.get(state, Js.text("words")), (if (Js.get(Js.get(state, Js.text("naming")), Js.text("new")).truthy()) Js.text("folders.new") else Js.text("folders.rename"))), folderWindow(state), state) }), Js.both(Js.get(state, Js.text("shelf")), { onTop(Js.get(ICONS(), Js.text("folder")), Js.get(Js.get(state, Js.text("words")), Js.text("folders.addTo")), shelfWindow(state), state) }), Js.both(Js.get(state, Js.text("form")), { onTop(Js.get(FORM_ICONS(), Js.get(Js.get(state, Js.text("form")), Js.text("kind"))), formTitle(state), moreWindow(state), state) }), Js.both(Js.get(state, Js.text("tour")), { onTop(Js.get(ICONS(), Js.text("compass")), Js.get(Js.get(state, Js.text("words")), Js.text("newcomer.tourStart")), tourWindow(state), state) }), Js.both(Js.get(state, Js.text("asking")), { question(state) }), Js.both(Js.both(Js.get(state, Js.text("door")), { Js.get(Js.get(state, Js.text("door")), Js.text("ban")) }), { onTop(Js.get(ICONS(), Js.text("gavel")), Js.get(Js.get(state, Js.text("words")), Js.text("banned.heading")), bannedWindow(state), state) }), Js.both(Js.both(Js.get(state, Js.text("door")), { Js.not(Js.get(Js.get(state, Js.text("door")), Js.text("ban"))) }), { onTop(Js.get(ICONS(), Js.text("signIn")), Js.get(Js.get(state, Js.text("words")), (if (Js.get(Js.get(state, Js.text("door")), Js.text("code")).truthy()) Js.text("auth.totpTitle") else Js.text("common.signIn"))), Js.el(Js.text("div"), Js.obj("class" to (if (Js.get(state, Js.text("wide")).truthy()) Js.text("forums forums-wide") else Js.text("forums"))), Js.list(signingIn(state))), state) }), Js.both(Js.get(state, Js.text("help")), { shortcuts(state) }), Js.both(Js.get(state, Js.text("picture")), { lightbox(state) }), Js.both(Js.get(Js.get(state, Js.text("fun")), Js.text("toy")), { onTop(Js.get(ICONS(), Js.text("sparkles")), Js.get(Js.get(state, Js.text("words")), Js.text("fun.toyTitle")), toyWindow(state), state) }), Js.both(Js.get(Js.get(state, Js.text("fun")), Js.text("party")), { Js.el(Js.text("div"), Js.obj("class" to Js.text("confetti"), "data-enter" to Js.text("confetti"), "data-colors" to Js.text("#26ccff #a25afd #ff5e7e #88ff5a #fcff42 #ffa62d #ff36ff")), Js.list()) })))
}

private fun styles0() = listOf<Rule>(
  Rule("screen", "", Style(row = false, grow = 1f, background = 0xf7efdcffL to 0x131b27ffL, color = 0x24364affL to 0xe8e4d8ffL, fontSize = 16f, lineHeight = 1.6f, dotGap = 12f, dotSize = 1.2f, dotColor = 0xcfbf9cffL to 0x26344affL)),
  Rule("page", "", Style(row = false, scroll = true, paddingTop = 25.6f, paddingRight = 20f, paddingBottom = 48f, paddingLeft = 20f, grow = 1f)),
  Rule("page-narrow", "", Style(paddingTop = 23.2f, paddingRight = 10f, paddingBottom = 40f, paddingLeft = 10f)),
  Rule("column", "", Style(row = false, centered = true, gap = 16f, maxWidth = 780f)),
  Rule("grow", "", Style(grow = 1f)),
  Rule("icon", "", Style(fontSize = 18f, lineHeight = 1.1f, weight = 400f, font = "Wempos Forum Icons")),
  Rule("heading-row", "", Style(row = true, gap = 8.8f, align = "center")),
  Rule("heading-icon", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 23.2f)),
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
  Rule("chosen", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, color = 0x2d573fffL to 0xd7ecd9ffL, borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 2f, dashed = false)),
  Rule("count-button", "", Style(paddingTop = 6.4f, paddingRight = 11.2f, paddingBottom = 6.4f, paddingLeft = 11.2f)),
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
  Rule("beta-strip", "", Style(paddingTop = 7.2f, paddingRight = 14.4f, paddingBottom = 7.2f, paddingLeft = 14.4f, background = 0xb3261effL to 0xb3261effL, color = 0xffffffffL to 0xffffffffL, fontSize = 15.2f, weight = 700f, textAlign = "center", edge = "bottom", edgeWidth = 2f, edgeColor = 0x5c0000ffL to 0x5c0000ffL, edgeDashed = false)),
  Rule("top-banner", "", Style(row = true, gap = 9.6f, paddingTop = 7.2f, paddingRight = 16f, paddingBottom = 7.2f, paddingLeft = 16f, align = "center", background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, edge = "bottom", edgeWidth = 2f, edgeColor = 0xcbbd9fffL to 0x3d4d61ffL, edgeDashed = false)),
  Rule("translation", "", Style(row = true, wrap = true, gap = 6.4f, align = "center", color = 0x52606fffL to 0xa4aebaffL)),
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
  Rule("bar-name", "", Style(maxWidth = 72f, clamp = 1f)),
  Rule("bar-icon", "", Style(fontSize = 24f)),
  Rule("opening", "", Style(row = false, gap = 25.6f)),
  Rule("list-top", "", Style(row = true, wrap = true, gap = 9.6f, align = "center")),
  Rule("intro", "", Style(row = false, gap = 16f, paddingTop = 27.2f, paddingRight = 27.2f, paddingBottom = 27.2f, paddingLeft = 27.2f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0x687f5fffL to 0x687f5fffL, borderWidth = 2f, radiusTopLeft = 18.4f, radiusTopRight = 12f, radiusBottomRight = 16f, radiusBottomLeft = 9.6f, shadowX = 5f, shadowY = 6f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, tilt = -0.25f, shadowBlur = 0f, dashed = false, ruleGap = 31.68f, ruleWidth = 0.64f, ruleColor = 0x5b7c5b1fL to 0x5b7c5b1fL)),
  Rule("intro-narrow", "", Style(paddingTop = 18.4f, paddingRight = 18.4f, paddingBottom = 18.4f, paddingLeft = 18.4f, tilt = -0.15f)),
  Rule("tape", "", Style(row = true, width = 88f, height = 21.6f, justify = "between", background = 0xf3cf67b8L to 0xf3cf67b8L, floats = true, top = -12.8f, left = 22.4f, tilt = -3f)),
  Rule("tape-end", "", Style(width = 1f, background = 0xd3a954ffL to 0xd3a954ffL)),
  Rule("intro-title", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 44f, lineHeight = 1.15f, weight = 700f, letterSpacing = -0.045f)),
  Rule("intro-title-narrow", "", Style(paddingTop = 0f, paddingRight = 28.8f, paddingBottom = 0f, paddingLeft = 0f, fontSize = 32f)),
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
  Rule("panel-wide", "", Style(gap = 12.8f, align = "stretch")),
  Rule("tools", "", Style(row = true, wrap = true, gap = 4.8f)),
  Rule("tools-touch", "", Style(row = true, gap = 8f, paddingTop = 0f, paddingRight = 4.8f, paddingBottom = 5.6f, paddingLeft = 0f, swipe = true)),
  Rule("tool", "", Style(paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 0f, width = 36.8f, minHeight = 36.8f)),
  Rule("tool-touch", "", Style(width = 44f, minHeight = 44f)),
  Rule("tool-words", "", Style(paddingTop = 0f, paddingRight = 11.2f, paddingBottom = 0f, paddingLeft = 11.2f, minHeight = 36.8f, fontSize = 14.4f)),
  Rule("tool-words-touch", "", Style(minHeight = 44f)),
  Rule("format-help", "", Style(row = false, gap = 4.8f, paddingTop = 9.6f, paddingRight = 12.8f, paddingBottom = 9.6f, paddingLeft = 12.8f, background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x87917effL to 0x87917effL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, lineHeight = 1.45f, dashed = false)),
  Rule("format-line", "", Style(row = true, gap = 12f, align = "center")),
  Rule("format-typed", "", Style(width = 136f, fontSize = 14.4f, font = "monospace")),
  Rule("names", "", Style(row = false, paddingTop = 5.6f, paddingRight = 5.6f, paddingBottom = 5.6f, paddingLeft = 5.6f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x87917effL to 0x87917effL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("thumbs", "", Style(row = true, wrap = true, gap = 9.6f, align = "start")),
  Rule("thumb", "", Style(row = false, gap = 5.6f, align = "center")),
  Rule("thumb-button", "", Style(width = 96f, height = 96f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f)),
  Rule("thumb-button", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("thumb-picture", "", Style(width = 96f, height = 96f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, dashed = false)),
  Rule("watching", "", Style(row = false, gap = 8f, align = "start")),
  Rule("tiles", "", Style(row = true, wrap = true, gap = 11.2f, align = "start")),
  Rule("tile", "", Style(row = false, gap = 3.2f, width = 137.6f, align = "start", textAlign = "start")),
  Rule("tile", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("tile-picture", "", Style(width = 137.6f, height = 112f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 9.6f, radiusTopRight = 12.8f, radiusBottomRight = 8f, radiusBottomLeft = 11.2f, dashed = false)),
  Rule("tile-title", "", Style(fontSize = 14.4f, lineHeight = 1.3f, weight = 700f, clamp = 2f)),
  Rule("tile-author", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f, lineHeight = 1.3f)),
  Rule("gif", "", Style(width = 102.4f, height = 102.4f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 3f, radiusTopLeft = 9.6f, radiusTopRight = 9.6f, radiusBottomRight = 9.6f, radiusBottomLeft = 9.6f, dashed = false)),
  Rule("gif-picked", "", Style(borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 3f, dashed = false)),
  Rule("gif", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
)

private fun styles1() = listOf<Rule>(
  Rule("gif-picture", "", Style(width = 96f, height = 96f, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("gif-check", "", Style(floats = true, top = 4f, right = 4f)),
  Rule("emoji-row", "", Style(row = true, wrap = true, gap = 3.2f)),
  Rule("emoji", "", Style(row = true, width = 44f, height = 44f, align = "center", justify = "center", radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, fontSize = 24f, lineHeight = 1f)),
  Rule("emoji", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("emoji", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("aside", "", Style(row = false, gap = 8f, align = "start")),
  Rule("behind", "", Style(row = false, gap = 4f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, align = "start", background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("player", "", Style(row = false, gap = 8f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("behind", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("behind", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("write-box", "", Style(minHeight = 112f, justify = "start")),
  Rule("too-long", "", Style(color = 0x842f27ffL to 0xf4b0a4ffL, weight = 700f)),
  Rule("answering", "", Style(row = true, gap = 8f, align = "center")),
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
  Rule("quote-picture", "", Style(width = 480f, height = 252f)),
  Rule("quote-picture-small", "", Style(width = 328f, height = 172.8f)),
  Rule("writer", "", Style(width = 704f)),
  Rule("writer-panel", "", Style(scroll = true, maxWidth = 768f)),
  Rule("forum-row", "", Style(row = true, gap = 8f, align = "center")),
  Rule("forum-about", "", Style(fontSize = 13.6f, weight = 400f)),
  Rule("key", "", Style(paddingTop = 0f, paddingRight = 8f, paddingBottom = 0f, paddingLeft = 8f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 5.6f, radiusTopRight = 5.6f, radiusBottomRight = 5.6f, radiusBottomLeft = 5.6f, shadowX = 1f, shadowY = 2f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, fontSize = 13.6f, weight = 700f, shadowBlur = 0f, dashed = false)),
  Rule("check", "", Style(row = true, gap = 9.6f, align = "center")),
  Rule("check-box", "", Style(row = true, width = 24f, height = 24f, align = "center", justify = "center", background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 4.8f, radiusTopRight = 4.8f, radiusBottomRight = 4.8f, radiusBottomLeft = 4.8f, lineHeight = 1f, dashed = false)),
  Rule("check-on", "", Style(background = 0x397357ffL to 0x378255ffL, color = 0xffffffffL to 0xffffffffL)),
  Rule("empty", "", Style(row = false, gap = 12.8f, paddingTop = 32f, paddingRight = 16f, paddingBottom = 32f, paddingLeft = 16f, align = "center", color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xa79a7affL to 0xa79a7affL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, textAlign = "center", dashed = true)),
  Rule("empty-icon", "", Style(color = 0x397357ffL to 0x378255ffL, fontSize = 32f)),
  Rule("note", "", Style(row = true, gap = 9.6f, paddingTop = 8f, paddingRight = 12.8f, paddingBottom = 8f, paddingLeft = 12.8f, align = "start", background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x87917effL to 0x87917effL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, fontSize = 14.72f, lineHeight = 1.45f, dashed = false)),
  Rule("hello", "", Style(align = "center")),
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
  Rule("card-answer", "", Style(borderColor = 0x334a3affL to 0xc9e4cdffL, borderWidth = 2f, dashed = false, edge = "left", edgeWidth = 6f, edgeColor = 0x334a3affL to 0xc9e4cdffL, edgeDashed = false)),
  Rule("answer-chip", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x334a3affL to 0xc9e4cdffL, borderWidth = 1f, dashed = false)),
  Rule("marks", "", Style(row = true, wrap = true, gap = 9.6f, align = "center")),
  Rule("rank", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.6f, weight = 800f)),
  Rule("avatar", "", Style(clip = true, width = 40f, height = 40f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x738467ffL to 0x738467ffL, borderWidth = 2f, radiusTopLeft = 20f, radiusTopRight = 20f, radiusBottomRight = 20f, radiusBottomLeft = 20f, dashed = false)),
  Rule("avatar-drawn", "", Style(row = false, paddingTop = 6.75f, paddingRight = 6.75f, paddingBottom = 6.75f, paddingLeft = 6.75f)),
  Rule("avatar-row", "", Style(row = true)),
  Rule("avatar-square", "", Style(width = 4.5f, height = 4.5f)),
  Rule("avatar-small", "", Style(width = 24f, height = 24f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 12f, radiusTopRight = 12f, radiusBottomRight = 12f, radiusBottomLeft = 12f, dashed = false)),
  Rule("avatar-big", "", Style(width = 80f, height = 80f, radiusTopLeft = 40f, radiusTopRight = 40f, radiusBottomRight = 40f, radiusBottomLeft = 40f)),
  Rule("avatar-drawn-big", "", Style(paddingTop = 15.5f, paddingRight = 15.5f, paddingBottom = 15.5f, paddingLeft = 15.5f)),
  Rule("avatar-square-big", "", Style(width = 9f, height = 9f)),
  Rule("crown", "", Style(width = 23.4f, height = 20.9f, floats = true, top = -12f, left = 8.32f)),
  Rule("name", "", Style(weight = 700f)),
  Rule("name-link", "", Style(lineHeight = 1.3f, edge = "bottom", edgeWidth = 2f, edgeColor = 0x397357ffL to 0x378255ffL, edgeDashed = false)),
  Rule("chip", "", Style(paddingTop = 0.8f, paddingRight = 7.2f, paddingBottom = 0.8f, paddingLeft = 7.2f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1f, radiusTopLeft = 12.8f, radiusTopRight = 12.8f, radiusBottomRight = 12.8f, radiusBottomLeft = 12.8f, fontSize = 11.52f, weight = 700f, letterSpacing = 0.04f, dashed = false)),
  Rule("waiting-chip", "", Style(row = true, gap = 5.6f, align = "center")),
  Rule("chip-owner", "", Style(color = 0x8d690fffL to 0xf0c674ffL, borderColor = 0x8d690fffL to 0xf0c674ffL, borderWidth = 1f, dashed = false)),
  Rule("chip-admin", "", Style(color = 0x334a3affL to 0xc9e4cdffL)),
  Rule("chip-flair", "", Style(borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 1f, letterSpacing = 0f, dashed = false)),
  Rule("featured", "", Style(maxWidth = 256f, color = 0x52606fffL to 0xa4aebaffL, weight = 400f, clamp = 1f)),
  Rule("decided-resolved", "", Style(color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x334a3affL to 0xc9e4cdffL, borderWidth = 1f, dashed = false)),
  Rule("decided-declined", "", Style(color = 0xb3261effL to 0xb3261effL, borderColor = 0xb3261effL to 0xb3261effL, borderWidth = 1f, dashed = false)),
  Rule("time", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 13.12f)),
  Rule("time-link", "", Style(decoration = "underline")),
  Rule("in-button", "", Style(fontSize = 16f)),
  Rule("pinned", "", Style(color = 0x8d690fffL to 0xf0c674ffL)),
  Rule("written", "", Style(row = false, gap = 11.2f)),
  Rule("folded", "", Style(clip = true, maxHeight = 288f)),
  Rule("words", "", Style(flow = true)),
  Rule("body", "", Style(lineHeight = 1.75f)),
  Rule("math-lines", "", Style(row = false, gap = 3.2f, grow = 1f)),
  Rule("math-row", "", Style(row = true, wrap = true, gap = 4.48f, align = "center")),
  Rule("math-own", "", Style(row = true, paddingTop = 6.4f, paddingRight = 0f, paddingBottom = 6.4f, paddingLeft = 0f, justify = "center")),
  Rule("math-word", "", Style(row = true, align = "center")),
  Rule("heading-1", "", Style(fontSize = 21.6f, weight = 700f)),
  Rule("heading-2", "", Style(fontSize = 18.4f, weight = 700f)),
  Rule("heading-3", "", Style(weight = 700f)),
  Rule("text-strong", "", Style(weight = 700f)),
  Rule("text-em", "", Style(italic = true)),
  Rule("text-del", "", Style(decoration = "through")),
  Rule("text-code", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, font = "monospace")),
)

private fun styles2() = listOf<Rule>(
  Rule("text-link", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, decoration = "underline")),
  Rule("text-mention", "", Style(color = 0x245f49ffL to 0x7fd0a2ffL, weight = 700f)),
  Rule("spoiler", "", Style(background = 0x24364affL to 0xe8e4d8ffL, color = 0x24364affL to 0xe8e4d8ffL)),
  Rule("text-spoiler", "", Style(background = 0xe7efd9ffL to 0x253c30ffL)),
  Rule("code-block", "", Style(row = false, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("code", "", Style(fontSize = 14.4f, font = "monospace")),
  Rule("code-top", "", Style(row = true, gap = 8f, align = "center")),
  Rule("code-name", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 12.8f, weight = 700f)),
  Rule("code-line", "", Style(row = true, gap = 9.6f)),
  Rule("line-number", "", Style(width = 35.2f, color = 0x52606fffL to 0xa4aebaffL, fontSize = 14.4f, textAlign = "end", font = "monospace")),
  Rule("line-prompt", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 14.4f, weight = 700f, font = "monospace")),
  Rule("code-comment", "", Style(italic = true, color = 0x5c6670ffL to 0xa4aebaffL)),
  Rule("code-punctuation", "", Style(color = 0x4a5560ffL to 0xc8ccd4ffL)),
  Rule("code-keyword", "", Style(color = 0x86378bffL to 0xe3a6f0ffL)),
  Rule("code-string", "", Style(color = 0x2c6a2cffL to 0xa8dc8fffL)),
  Rule("code-number", "", Style(color = 0x985000ffL to 0xf5b77affL)),
  Rule("code-function", "", Style(color = 0x1d5d9bffL to 0x8cc4ffffL)),
  Rule("code-class", "", Style(color = 0x7a5200ffL to 0xf0d080ffL)),
  Rule("code-operator", "", Style(color = 0x7a4a2affL to 0xe0c0a0ffL)),
  Rule("code-regex", "", Style(color = 0xa8321fffL to 0xff9e8affL)),
  Rule("code-deleted", "", Style(background = 0xfbe3e1ffL to 0x4a2a30ffL, color = 0xa3282bffL to 0xff9a9affL)),
  Rule("code-inserted", "", Style(background = 0xe3f2e3ffL to 0x24432effL, color = 0x22672effL to 0x9fe0a8ffL)),
  Rule("tree-row", "", Style(row = true, gap = 4.8f, align = "center", radiusTopLeft = 4.8f, radiusTopRight = 4.8f, radiusBottomRight = 4.8f, radiusBottomLeft = 4.8f)),
  Rule("tree-row", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("tree-row", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("tree-leaf", "", Style(paddingTop = 0f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 22.4f)),
  Rule("reading", "", Style(row = false, gap = 11.2f)),
  Rule("details", "", Style(row = false, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("details-head", "", Style(row = true, gap = 8f, paddingTop = 5.6f, paddingRight = 13.6f, paddingBottom = 5.6f, paddingLeft = 13.6f, minHeight = 44f, align = "center", weight = 700f, textAlign = "start")),
  Rule("details-head", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("details-head", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("details-inside", "", Style(row = false, gap = 11.2f, paddingTop = 3.2f, paddingRight = 13.6f, paddingBottom = 12f, paddingLeft = 13.6f)),
  Rule("notes", "", Style(row = false, gap = 3.2f, paddingTop = 8f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 0f, color = 0x52606fffL to 0xa4aebaffL, edge = "top", edgeWidth = 1f, edgeColor = 0xcbbd9fffL to 0x3d4d61ffL, edgeDashed = false)),
  Rule("text-note", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, color = 0x245f49ffL to 0x7fd0a2ffL, fontSize = 12.8f, weight = 700f)),
  Rule("text-aside", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 14.72f)),
  Rule("text-date", "", Style(decoration = "underline")),
  Rule("tick", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 20f, weight = 400f, font = "Wempos Forum Icons")),
  Rule("tick-fixed", "", Style(color = 0x52606fffL to 0xa4aebaffL, fontSize = 20f, weight = 400f, font = "Wempos Forum Icons")),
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
  Rule("votes", "", Style(row = true, gap = 4f, align = "center")),
  Rule("vote-score", "", Style(width = 32f, weight = 700f, textAlign = "center")),
  Rule("emoji-face", "", Style(fontSize = 16.8f, lineHeight = 1f, weight = 400f)),
  Rule("emoji-reactions", "", Style(row = true, wrap = true, gap = 5.6f, align = "center")),
  Rule("emoji-reaction", "", Style(paddingTop = 4f, paddingRight = 9.6f, paddingBottom = 4f, paddingLeft = 9.6f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 16f, radiusTopRight = 16f, radiusBottomRight = 16f, radiusBottomLeft = 16f, dashed = false)),
  Rule("emoji-choice", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("emoji-choice", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("emoji-mine", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, color = 0x2d573fffL to 0xd7ecd9ffL, borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 1.5f, dashed = false)),
  Rule("emoji-old", "", Style(opacity = 0.6f)),
  Rule("agreed", "", Style(color = 0x334a3affL to 0xc9e4cdffL, weight = 700f)),
  Rule("poll", "", Style(row = false, gap = 4.8f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("poll-question", "", Style(row = true, gap = 8f, align = "center", color = 0x2d573fffL to 0xd7ecd9ffL, weight = 700f)),
  Rule("poll-foot", "", Style(row = true, wrap = true, gap = 14.4f)),
  Rule("poll-row", "", Style(row = true, gap = 8f, align = "center")),
  Rule("poll-choice", "", Style(paddingTop = 0f, paddingRight = 6.4f, paddingBottom = 0f, paddingLeft = 6.4f, minHeight = 38.4f, radiusTopLeft = 7.2f, radiusTopRight = 7.2f, radiusBottomRight = 7.2f, radiusBottomLeft = 7.2f)),
  Rule("poll-choice", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("poll-choice", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("poll-mark", "", Style(row = true, width = 21.6f, height = 21.6f, align = "center", justify = "center", background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0x9a9d82ffL to 0x4e5e74ffL, borderWidth = 2f, radiusTopLeft = 11.2f, radiusTopRight = 11.2f, radiusBottomRight = 11.2f, radiusBottomLeft = 11.2f, dashed = false)),
  Rule("poll-mine", "", Style(background = 0x397357ffL to 0x378255ffL, color = 0xffffffffL to 0xffffffffL, borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 2f, dashed = false)),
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
)

private fun styles3() = listOf<Rule>(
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
  Rule("pile-title", "", Style(fontSize = 19.2f, weight = 700f, letterSpacing = -0.02f)),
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
  Rule("sheet-title", "", Style(paddingTop = 0f, paddingRight = 0f, paddingBottom = 8f, paddingLeft = 0f, fontSize = 19.2f, weight = 700f)),
  Rule("sheet-list", "", Style(row = false, scroll = true)),
  Rule("day", "", Style(paddingTop = 8f, paddingRight = 0f, paddingBottom = 0f, paddingLeft = 0f, color = 0x52606fffL to 0xa4aebaffL, fontSize = 15.2f, weight = 700f)),
  Rule("notice", "", Style(row = true, gap = 9.6f, paddingTop = 8f, paddingRight = 11.2f, paddingBottom = 8f, paddingLeft = 11.2f, minHeight = 44f, align = "center", borderColor = 0x87917effL to 0x87917effL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, textAlign = "start", dashed = false)),
  Rule("notice", "hover", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("notice", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("notice-new", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 1.5f, dashed = false)),
  Rule("badge", "", Style(paddingTop = 0f, paddingRight = 7.2f, paddingBottom = 0f, paddingLeft = 7.2f, background = 0x9c4035ffL to 0xa03d2cffL, color = 0xffffffffL to 0xffffffffL, radiusTopLeft = 9.6f, radiusTopRight = 9.6f, radiusBottomRight = 9.6f, radiusBottomLeft = 9.6f, fontSize = 12.8f, weight = 700f, textAlign = "center")),
  Rule("bar-bell", "", Style(row = true, gap = 3.2f, align = "center")),
  Rule("member", "", Style(row = false, gap = 14.4f, paddingTop = 27.2f, paddingRight = 23.2f, paddingBottom = 23.2f, paddingLeft = 23.2f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 2f, radiusTopLeft = 18.4f, radiusTopRight = 12f, radiusBottomRight = 16f, radiusBottomLeft = 9.6f, shadowX = 5f, shadowY = 6f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f, dashed = false)),
  Rule("member-narrow", "", Style(paddingTop = 23.2f, paddingRight = 16.8f, paddingBottom = 16.8f, paddingLeft = 16.8f)),
  Rule("member-banner", "", Style(paddingTop = 9.6f, paddingRight = 12.8f, paddingBottom = 9.6f, paddingLeft = 12.8f, minHeight = 5.6f, background = 0x397357ffL to 0x378255ffL, radiusTopLeft = 8.8f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 8.8f)),
  Rule("member-banner-text", "", Style(color = 0xffffffffL to 0xffffffffL, weight = 700f)),
  Rule("member-head", "", Style(row = true, gap = 17.6f, align = "center")),
  Rule("member-head-narrow", "", Style(gap = 12.8f)),
  Rule("member-lines", "", Style(row = false, gap = 5.6f)),
  Rule("member-name", "", Style(fontSize = 33.6f, lineHeight = 1.15f, weight = 700f, letterSpacing = -0.035f)),
  Rule("member-name-narrow", "", Style(fontSize = 24f)),
  Rule("chip-badge", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, letterSpacing = 0f)),
  Rule("crown-big", "", Style(width = 38f, height = 34f, top = -17.6f, left = 21.6f)),
  Rule("next-bar", "", Style(clip = true, width = 224f, height = 10.4f, background = 0xc8e2e9ffL to 0x2a3d52ffL, radiusTopLeft = 6.4f, radiusTopRight = 6.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 6.4f)),
  Rule("member-row", "", Style(row = true, gap = 9.6f, align = "center")),
  Rule("fold", "", Style(row = true, gap = 9.6f, minHeight = 38.4f, align = "center")),
  Rule("fold", "focus", Style(outlineWidth = 3f, outlineColor = 0x0758c9ffL to 0x8ab6ffffL)),
  Rule("socials", "", Style(row = true, wrap = true, gap = 11.2f)),
  Rule("social", "", Style(row = true, gap = 5.6f, minHeight = 32f, align = "center")),
  Rule("stat", "", Style(row = false, paddingTop = 6.4f, paddingRight = 14.4f, paddingBottom = 6.4f, paddingLeft = 14.4f, align = "center", borderColor = 0x87917effL to 0x87917effL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("stat-count", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 21.6f, lineHeight = 1.2f, weight = 700f)),
  Rule("wall-note", "", Style(row = false, gap = 8f, paddingTop = 10.4f, paddingRight = 13.6f, paddingBottom = 10.4f, paddingLeft = 13.6f, background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("wall-pinned", "", Style(borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 2f, dashed = false)),
  Rule("card-window", "", Style(width = 352f)),
  Rule("swatch", "", Style(width = 30.4f, height = 30.4f, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("swatch-small", "", Style(width = 16f, height = 16f, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 1.5f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, dashed = false)),
  Rule("start", "", Style(textAlign = "start")),
  Rule("setting-row", "", Style(row = true, gap = 9.6f, paddingTop = 8f, paddingRight = 11.2f, paddingBottom = 8f, paddingLeft = 11.2f, align = "center", background = 0xfffdf8ffL to 0x232f40ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("setting-picture", "", Style(width = 35.2f, height = 35.2f, radiusTopLeft = 4.8f, radiusTopRight = 4.8f, radiusBottomRight = 4.8f, radiusBottomLeft = 4.8f)),
  Rule("to-scan", "", Style(width = 224f, height = 224f, background = 0xffffffffL to 0xffffffffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, radiusTopLeft = 8f, radiusTopRight = 8f, radiusBottomRight = 8f, radiusBottomLeft = 8f, dashed = false)),
  Rule("person-row", "", Style(row = true, gap = 12.8f, align = "center")),
  Rule("person-name", "", Style(weight = 700f, clamp = 1f, textAlign = "start")),
  Rule("recent-text", "", Style(clamp = 1f, textAlign = "start")),
  Rule("place", "", Style(row = true, width = 41.6f, height = 35.2f, align = "center", justify = "center", color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 1.5f, radiusTopLeft = 6.4f, radiusTopRight = 9.6f, radiusBottomRight = 7.2f, radiusBottomLeft = 10.4f, weight = 700f, dashed = false)),
  Rule("place-first", "", Style(background = 0xf3cf67ffL to 0xf3cf67ffL, color = 0x24190affL to 0x24190affL, tilt = -4f)),
  Rule("place-second", "", Style(background = 0x6d9ba4ffL to 0x6d9ba4ffL, color = 0x24190affL to 0x24190affL, tilt = 3f)),
)

private fun styles4() = listOf<Rule>(
  Rule("place-third", "", Style(background = 0xd48764ffL to 0xd48764ffL, color = 0x24190affL to 0x24190affL, tilt = -2f)),
  Rule("score", "", Style(row = false, align = "center")),
  Rule("post-tag-big", "", Style(paddingTop = 4.8f, paddingRight = 16f, paddingBottom = 4.8f, paddingLeft = 16f, minHeight = 40f, fontSize = 16f)),
  Rule("toy", "", Style(clip = true, width = 360f, height = 300f, background = 0xe7efd9ffL to 0x253c30ffL, borderColor = 0x87917effL to 0x87917effL, borderWidth = 1.5f, radiusTopLeft = 7.2f, radiusTopRight = 10.4f, radiusBottomRight = 6.4f, radiusBottomLeft = 8.8f, dashed = false)),
  Rule("confetti", "", Style(floats = true, top = 0f, right = 0f, bottom = 0f, left = 0f)),
  Rule("gold", "", Style(color = 0xe8a33dffL to 0xe8a33dffL)),
)

val STYLES = styles0() + styles1() + styles2() + styles3() + styles4()

private fun strong0() = listOf<Pair<Int, Style>>(
  0 to Style(background = 0xffffffffL to 0x000000ffL, color = 0x000000ffL to 0xffffffffL, dotColor = 0xffffffffL to 0x000000ffL),
  7 to Style(color = 0x0c2618ffL to 0xffffffffL),
  8 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  14 to Style(color = 0x8f2416ffL to 0x8f2416ffL),
  16 to Style(borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  18 to Style(shadowColor = 0x000000ffL to 0xffffffffL),
  19 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  20 to Style(background = 0x1f4d36ffL to 0x1f4d36ffL),
  21 to Style(background = 0x0c2618ffL to 0x0c2618ffL),
  22 to Style(color = 0x000000ffL to 0x000000ffL),
  23 to Style(background = 0xf3cf67ffL to 0xf3cf67ffL),
  24 to Style(background = 0x8f2416ffL to 0x8f2416ffL),
  25 to Style(background = 0xffffffffL to 0x000000ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x000000ffL to 0xffffffffL),
  26 to Style(background = 0x6b1a12ffL to 0x8f2416ffL),
  27 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  28 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  31 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  35 to Style(background = 0xffffffffL to 0x000000ffL, color = 0x000000ffL to 0xffffffffL, borderColor = 0x000000ffL to 0xffffffffL),
  38 to Style(color = 0x000000ffL to 0x000000ffL, borderColor = 0x000000ffL to 0x000000ffL),
  41 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, edgeColor = 0x000000ffL to 0xffffffffL),
  42 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  43 to Style(color = 0x000000ffL to 0x000000ffL),
  45 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  47 to Style(color = 0x0c2618ffL to 0xffffffffL),
  48 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  49 to Style(background = 0xffffffffL to 0x000000ffL, edgeColor = 0x000000ffL to 0xffffffffL),
  50 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  51 to Style(color = 0x0c2618ffL to 0xffffffffL),
  53 to Style(background = 0x1f4d36ffL to 0x1f4d36ffL),
  58 to Style(background = 0xffffffffL to 0x000000ffL, shadowColor = 0x000000ffL to 0xffffffffL),
  62 to Style(color = 0x0c2618ffL to 0xffffffffL),
  64 to Style(color = 0x0c2618ffL to 0xffffffffL),
  66 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL),
  67 to Style(background = 0xffffffffL to 0x000000ffL, color = 0x6b1a12ffL to 0xffc9c0ffL),
  68 to Style(color = 0x000000ffL to 0x000000ffL),
  69 to Style(color = 0x8f2416ffL to 0x8f2416ffL),
  72 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  81 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x000000ffL to 0xffffffffL),
  84 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  88 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  89 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  93 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  94 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  96 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  97 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  98 to Style(borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  99 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  104 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  105 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  107 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  108 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  109 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  110 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  112 to Style(color = 0x6b1a12ffL to 0xffc9c0ffL),
  116 to Style(color = 0x333333ffL to 0xd6d6d6ffL, borderColor = 0x000000ffL to 0xffffffffL),
  118 to Style(color = 0x333333ffL to 0xd6d6d6ffL, borderColor = 0x000000ffL to 0xffffffffL),
  120 to Style(color = 0x000000ffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  121 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x000000ffL to 0xffffffffL),
  122 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  124 to Style(color = 0x00502fffL to 0x8ff0b8ffL),
  133 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  135 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  136 to Style(background = 0x1f4d36ffL to 0x1f4d36ffL),
  137 to Style(color = 0x333333ffL to 0xd6d6d6ffL, borderColor = 0x000000ffL to 0xffffffffL),
  138 to Style(color = 0x1f4d36ffL to 0x1f4d36ffL),
  139 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x000000ffL to 0xffffffffL),
  141 to Style(background = 0xffffffffL to 0x000000ffL, color = 0x6b1a12ffL to 0xffc9c0ffL, borderColor = 0x8f2416ffL to 0x8f2416ffL),
  142 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  143 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  145 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  146 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  147 to Style(background = 0x000000ffL to 0xffffffffL, borderColor = 0x000000ffL to 0xffffffffL),
  148 to Style(edgeColor = 0x8f2416ffL to 0x8f2416ffL),
  152 to Style(borderColor = 0x8f2416ffL to 0x8f2416ffL, edgeColor = 0x8f2416ffL to 0x8f2416ffL),
  153 to Style(background = 0xffffffffL to 0x000000ffL),
  158 to Style(borderColor = 0x0c2618ffL to 0xffffffffL, edgeColor = 0x0c2618ffL to 0xffffffffL),
  159 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x0c2618ffL to 0xffffffffL),
  161 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  162 to Style(background = 0xffffffffL to 0x000000ffL),
  166 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  172 to Style(edgeColor = 0x1f4d36ffL to 0x1f4d36ffL),
  173 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  175 to Style(color = 0x5a4000ffL to 0xf3cf67ffL, borderColor = 0x5a4000ffL to 0xf3cf67ffL),
  176 to Style(color = 0x0c2618ffL to 0xffffffffL),
  177 to Style(borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  178 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  179 to Style(color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x0c2618ffL to 0xffffffffL),
  181 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  184 to Style(color = 0x5a4000ffL to 0xf3cf67ffL),
  199 to Style(background = 0xe2efd0ffL to 0x0c2618ffL),
  200 to Style(color = 0x00502fffL to 0x8ff0b8ffL),
  201 to Style(color = 0x00502fffL to 0x8ff0b8ffL),
  202 to Style(background = 0x000000ffL to 0xffffffffL, color = 0x000000ffL to 0xffffffffL),
  203 to Style(background = 0xe2efd0ffL to 0x0c2618ffL),
  204 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  207 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  209 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  210 to Style(color = 0x0c2618ffL to 0xffffffffL),
  223 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  224 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
)

private fun strong1() = listOf<Pair<Int, Style>>(
  227 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  229 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  230 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  232 to Style(color = 0x333333ffL to 0xd6d6d6ffL, edgeColor = 0x000000ffL to 0xffffffffL),
  233 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x00502fffL to 0x8ff0b8ffL),
  234 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  236 to Style(color = 0x0c2618ffL to 0xffffffffL),
  237 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  240 to Style(background = 0xe2efd0ffL to 0x0c2618ffL),
  241 to Style(background = 0x000000ffL to 0xffffffffL),
  245 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  246 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  248 to Style(color = 0x0c2618ffL to 0xffffffffL),
  250 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  255 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  256 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  257 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  258 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  260 to Style(color = 0x0c2618ffL to 0xffffffffL),
  261 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  262 to Style(color = 0x0c2618ffL to 0xffffffffL),
  266 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  267 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  268 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  269 to Style(background = 0x1f4d36ffL to 0x1f4d36ffL, borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  271 to Style(background = 0xe2efd0ffL to 0x0a1a2affL),
  272 to Style(background = 0x1f4d36ffL to 0x1f4d36ffL),
  273 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  274 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  276 to Style(background = 0x8f2416ffL to 0x8f2416ffL),
  277 to Style(background = 0xffffffffL to 0x000000ffL, color = 0x00502fffL to 0x8ff0b8ffL, borderColor = 0x000000ffL to 0xffffffffL),
  278 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  280 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  282 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  284 to Style(background = 0xe2efd0ffL to 0x0c2618ffL),
  285 to Style(color = 0x8f2416ffL to 0x8f2416ffL),
  286 to Style(background = 0x8f2416ffL to 0x8f2416ffL),
  288 to Style(background = 0x000000ffL to 0xffffffffL),
  290 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x000000ffL to 0xffffffffL),
  295 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  297 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  298 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  301 to Style(color = 0x00502fffL to 0x8ff0b8ffL),
  303 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  305 to Style(color = 0x00502fffL to 0x8ff0b8ffL),
  311 to Style(background = 0xffffffffL to 0x000000ffL, edgeColor = 0x000000ffL to 0xffffffffL),
  314 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  316 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  317 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  318 to Style(color = 0x000000ffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  319 to Style(background = 0xf3cf67ffL to 0xf3cf67ffL),
  321 to Style(borderColor = 0x000000ffL to 0x000000ffL),
  329 to Style(edgeColor = 0x000000ffL to 0xffffffffL),
  330 to Style(edgeColor = 0x000000ffL to 0xffffffffL),
  334 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  336 to Style(shadowColor = 0x000000ffL to 0xffffffffL),
  337 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  338 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, borderColor = 0x000000ffL to 0xffffffffL, edgeColor = 0x8f2416ffL to 0x8f2416ffL),
  343 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  345 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  349 to Style(background = 0xffffffffL to 0x000000ffL, edgeColor = 0x000000ffL to 0xffffffffL),
  351 to Style(color = 0x000000ffL to 0xffffffffL),
  352 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  356 to Style(background = 0xffffffffL to 0x000000ffL, edgeColor = 0x000000ffL to 0xffffffffL),
  359 to Style(color = 0x333333ffL to 0xd6d6d6ffL),
  360 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  361 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  362 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  363 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  364 to Style(background = 0x6b1a12ffL to 0x8f2416ffL),
  366 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x1f4d36ffL to 0x1f4d36ffL, shadowColor = 0x000000ffL to 0xffffffffL),
  368 to Style(background = 0x1f4d36ffL to 0x1f4d36ffL),
  375 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL),
  377 to Style(background = 0xe2efd0ffL to 0x0a1a2affL),
  380 to Style(outlineColor = 0x0040b0ffL to 0xffd84dffL),
  383 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  384 to Style(color = 0x0c2618ffL to 0xffffffffL),
  385 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  386 to Style(borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  388 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  389 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  391 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL),
  393 to Style(borderColor = 0x000000ffL to 0xffffffffL),
  397 to Style(color = 0x333333ffL to 0xd6d6d6ffL, borderColor = 0x000000ffL to 0xffffffffL),
  403 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, borderColor = 0x000000ffL to 0xffffffffL),
)

val STRONG = strong0() + strong1()
