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
public enum PostsScreen {
  private static func ICONS() -> Value {
    return Js.object([("home", Js.text("")), ("list", Js.text("")), ("bell", Js.text("")), ("logout", Js.text("")), ("dots", Js.text("")), ("sun", Js.text("")), ("moon", Js.text("")), ("magnifier", Js.text("")), ("mark", Js.text("")), ("lightbulb", Js.text("")), ("trophy", Js.text("")), ("scroll", Js.text("")), ("tag", Js.text("")), ("thumbUp", Js.text("")), ("thumbDown", Js.text("")), ("eye", Js.text("")), ("chat", Js.text("")), ("open", Js.text("")), ("link", Js.text("")), ("pin", Js.text("")), ("image", Js.text("")), ("lock", Js.text("")), ("languages", Js.text("")), ("poll", Js.text("")), ("person", Js.text("")), ("back", Js.text("")), ("forward", Js.text("")), ("cross", Js.text("")), ("flag", Js.text("")), ("reply", Js.text("")), ("quote", Js.text("")), ("shield", Js.text("")), ("share", Js.text("")), ("signIn", Js.text("")), ("refresh", Js.text("")), ("up", Js.text("")), ("down", Js.text("")), ("history", Js.text("")), ("arrowUp", Js.text("")), ("arrowDown", Js.text("")), ("compass", Js.text("")), ("personRound", Js.text("")), ("award", Js.text("")), ("check", Js.text("")), ("activity", Js.text("")), ("clock", Js.text("")), ("calendar", Js.text("")), ("sort", Js.text("")), ("chats", Js.text("")), ("people", Js.text("")), ("newspaper", Js.text("")), ("hourglass", Js.text("")), ("warning", Js.text("")), ("inbox", Js.text("")), ("loader", Js.text("")), ("puzzle", Js.text("")), ("palette", Js.text("")), ("question", Js.text("")), ("megaphone", Js.text("")), ("hash", Js.text("")), ("code", Js.text("")), ("page", Js.text("")), ("scale", Js.text("")), ("globe", Js.text("")), ("sparkles", Js.text("")), ("keyboard", Js.text("")), ("funnel", Js.text("")), ("pen", Js.text("")), ("key", Js.text("")), ("newPerson", Js.text("")), ("undo", Js.text("")), ("trash", Js.text("")), ("bookmark", Js.text("")), ("bookmarks", Js.text("")), ("quietBell", Js.text("")), ("mute", Js.text("")), ("readAll", Js.text("")), ("ban", Js.text("")), ("unpin", Js.text("")), ("followed", Js.text("")), ("chart", Js.text("")), ("bold", Js.text("")), ("italic", Js.text("")), ("strike", Js.text("")), ("textQuote", Js.text("")), ("title", Js.text("")), ("codeBlock", Js.text("")), ("eyeOff", Js.text("")), ("paperclip", Js.text("")), ("images", Js.text("")), ("upload", Js.text("")), ("quoting", Js.text("")), ("copy", Js.text("")), ("smile", Js.text("")), ("marker", Js.text("")), ("clipboard", Js.text("")), ("capitals", Js.text("")), ("unlock", Js.text("")), ("folder", Js.text("")), ("plus", Js.text("")), ("rising", Js.text("")), ("answer", Js.text("")), ("box", Js.text("")), ("boxDone", Js.text("")), ("tree", Js.text("")), ("rss", Js.text("")), ("sliders", Js.text("")), ("gavel", Js.text("")), ("unfollow", Js.text("")), ("terminal", Js.text("")), ("smartphone", Js.text("")), ("database", Js.text("")), ("save", Js.text("")), ("fingerprint", Js.text("")), ("send", Js.text("")), ("download", Js.text("")), ("play", Js.text("")), ("film", Js.text("")), ("music", Js.text(""))])
  }

  private static func TAG_ICONS() -> Value {
    return Js.list([Js.get(ICONS(), Js.text("globe")), Js.get(ICONS(), Js.text("palette")), Js.get(ICONS(), Js.text("tag")), Js.get(ICONS(), Js.text("image")), Js.get(ICONS(), Js.text("sparkles"))])
  }

  private static func TAG_LOOKS() -> Value {
    return Js.list([Js.text(""), Js.text("tag-red"), Js.text("tag-yellow")])
  }

  private static func STRIPS() -> Value {
    return Js.list([Js.text("strip-green"), Js.text("strip-orange"), Js.text("strip-blue")])
  }

  private static func CROWN() -> Value {
    return Js.text("art:crown")
  }

  private static func HOME() -> Value {
    return Js.text("/")
  }

  private static func SIGN_IN() -> Value {
    return Js.text("/signin")
  }

  private static func BELL() -> Value {
    return Js.text("/notifications")
  }

  private static func SAVED() -> Value {
    return Js.text("/bookmarks")
  }

  private static func PLACES() -> Value {
    return Js.list([Js.object([("icon", Js.get(ICONS(), Js.text("rising"))), ("word", Js.text("app.pageTop")), ("href", Js.text("/top")), ("needs", Js.text("top")), ("kind", Js.text("top"))]), Js.object([("icon", Js.get(ICONS(), Js.text("trophy"))), ("word", Js.text("nav.leaderboard")), ("href", Js.text("/leaderboard")), ("needs", Js.text("leaderboard")), ("kind", Js.text("leaders"))]), Js.object([("icon", Js.get(ICONS(), Js.text("people"))), ("word", Js.text("app.pageUsers")), ("href", Js.text("/users")), ("needs", Js.text("members")), ("kind", Js.text("members"))]), Js.object([("icon", Js.get(ICONS(), Js.text("scroll"))), ("word", Js.text("nav.rules")), ("href", Js.text("/rules")), ("needs", Js.text("rules")), ("kind", Js.text("rules"))]), Js.object([("icon", Js.get(ICONS(), Js.text("tag"))), ("word", Js.text("nav.tags")), ("href", Js.text("/tags")), ("needs", Js.text("tags")), ("kind", Js.text("tags"))]), Js.object([("icon", Js.get(ICONS(), Js.text("funnel"))), ("word", Js.text("app.pageFilter")), ("href", Js.text("/filter")), ("needs", Js.text("filter")), ("kind", Js.text("filter"))])])
  }

  private static func BOARD_ICONS() -> Value {
    return Js.object([("general", Js.get(ICONS(), Js.text("chat"))), ("game-dev", Js.get(ICONS(), Js.text("puzzle"))), ("showcase", Js.get(ICONS(), Js.text("palette"))), ("help", Js.get(ICONS(), Js.text("question"))), ("suggestions", Js.get(ICONS(), Js.text("lightbulb"))), ("updates", Js.get(ICONS(), Js.text("megaphone"))), ("polls", Js.get(ICONS(), Js.text("poll")))])
  }

  private static func boardIcon(_ id: Value) -> Value {
    return Js.fallback(Js.get(BOARD_ICONS(), id), { Js.get(ICONS(), Js.text("hash")) })
  }

  private static func SCRAPS() -> Value {
    return Js.list([Js.text("scrap-green"), Js.text("scrap-orange"), Js.text("scrap-blue"), Js.text("scrap-yellow"), Js.text("scrap-red")])
  }

  private static func FOOTER_ICONS() -> Value {
    return Js.object([("source", Js.get(ICONS(), Js.text("code"))), ("terms", Js.get(ICONS(), Js.text("page"))), ("privacy", Js.get(ICONS(), Js.text("shield"))), ("faq", Js.get(ICONS(), Js.text("question"))), ("copyright", Js.get(ICONS(), Js.text("scale"))), ("takeDown", Js.get(ICONS(), Js.text("flag")))])
  }

  private static func FOOTER_WORDS() -> Value {
    return Js.object([("source", Js.text("shell.sourceCode")), ("terms", Js.text("shell.terms")), ("privacy", Js.text("shell.privacy")), ("faq", Js.text("shell.faq")), ("copyright", Js.text("shell.copyright")), ("takeDown", Js.text("shell.takeItDown"))])
  }

  private static func icon(_ letter: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", Js.text("icon")), ("text", letter)]), Js.list([]))
  }

  private static func places(_ given1_: Value) -> Value {
    let from2_ = given1_
    let can = Js.get(from2_, Js.text("can"))
    return Js.filter(PLACES(), { (given3_: Value, unused1_: Value) -> Value in
      let from4_ = given3_
      let needs = Js.get(from4_, Js.text("needs"))
      return Js.get(can, needs)
    })
  }

  private static func LIST_ICONS() -> Value {
    return Js.object([("tags", Js.get(ICONS(), Js.text("tag"))), ("tag", Js.get(ICONS(), Js.text("tag"))), ("leaders", Js.get(ICONS(), Js.text("trophy"))), ("top", Js.get(ICONS(), Js.text("rising"))), ("filter", Js.get(ICONS(), Js.text("funnel"))), ("members", Js.get(ICONS(), Js.text("people"))), ("rules", Js.get(ICONS(), Js.text("scroll"))), ("about", Js.get(ICONS(), Js.text("question"))), ("legal", Js.get(ICONS(), Js.text("scale"))), ("published", Js.get(ICONS(), Js.text("newspaper")))])
  }

  private static func countIcon(_ letter: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", Js.text("icon in-button")), ("text", letter)]), Js.list([]))
  }

  private static func heading(_ letter: Value, _ text: Value, _ look: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("heading-row"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon heading-icon")), ("text", letter)]), Js.list([])), Js.el(Js.text("h2"), Js.object([("class", look), ("text", text)]), Js.list([]))]))
  }

  private static func inRow(_ title: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("grow"))]), Js.list([title]))
  }

  private static func note(_ letter: Value, _ text: Value, _ look: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.glue(Js.list([Js.text("note "), look])))]), Js.list([icon(letter), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", text)]), Js.list([]))]))
  }

  private static func nothing(_ letter: Value, _ text: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", letter)]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", text)]), Js.list([]))]))
  }

  private static func piece(_ post: Value, _ part: Value) -> Value {
    if Js.get(part, Js.text("href")).truthy {
      return Js.el(Js.text("span"), Js.object([("class", (Js.same(Js.get(part, Js.text("type")), Js.text("link")).truthy ? Js.text("text-link") : Js.text("text-mention"))), ("text", Js.get(part, Js.text("text"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(part, Js.text("href"))]))])]))]))]), Js.list([]))
    }
    if Js.both(Js.same(Js.get(part, Js.text("type")), Js.text("spoiler")), { Js.not(Js.get(part, Js.text("open"))) }).truthy {
      return Js.el(Js.text("span"), Js.object([("class", Js.text("spoiler")), ("text", Js.get(part, Js.text("text"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("showSpoiler")), ("with", Js.list([Js.get(post, Js.text("id")), Js.get(part, Js.text("spoiler"))]))])]))]))]), Js.list([]))
    }
    if Js.same(Js.get(part, Js.text("type")), Js.text("note")).truthy {
      return Js.el(Js.text("span"), Js.object([("class", Js.text("text-note")), ("text", Js.glue(Js.list([Js.text(" "), Js.get(part, Js.text("text")), Js.text(" ")]))), ("title", Js.get(part, Js.text("title"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pressIn")), ("with", Js.list([Js.get(post, Js.text("id")), Js.get(part, Js.text("name"))]))])]))]))]), Js.list([]))
    }
    if Js.same(Js.get(part, Js.text("type")), Js.text("check")).truthy {
      let mark = (Js.get(part, Js.text("done")).truthy ? Js.get(ICONS(), Js.text("boxDone")) : Js.get(ICONS(), Js.text("box")))
      if Js.either(Js.not(Js.get(post, Js.text("ticks"))), { Js.get(part, Js.text("fixed")) }).truthy {
        return Js.el(Js.text("span"), Js.object([("class", Js.text("tick-fixed")), ("text", mark), ("title", Js.get(part, Js.text("title")))]), Js.list([]))
      }
      return Js.el(Js.text("span"), Js.object([("class", Js.text("tick")), ("text", mark), ("title", Js.get(part, Js.text("title"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("tickBox")), ("with", Js.list([Js.get(post, Js.text("id")), Js.get(part, Js.text("box")), Js.not(Js.get(part, Js.text("done")))]))])]))]))]), Js.list([]))
    }
    return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("text-"), Js.get(part, Js.text("type"))]))), ("text", Js.get(part, Js.text("text"))), ("title", Js.get(part, Js.text("title")))]), Js.list([]))
  }

  private static func drawnMath(_ given5_: Value) -> Value {
    let from6_ = given5_
    let text = Js.get(from6_, Js.text("text"))
    let picture = Js.get(from6_, Js.text("picture"))
    let width = Js.get(from6_, Js.text("width"))
    let height = Js.get(from6_, Js.text("height"))
    return Js.el(Js.text("img"), Js.object([("style", Js.object([("width", width), ("height", height)])), ("src", picture), ("alt", text), ("data-fit", Js.text("whole"))]), Js.list([]))
  }

  private static func word(_ post: Value, _ parts: Value, _ look: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("math-word"))]), Js.list([Js.map(parts, { (part: Value, unused1_: Value) -> Value in
      return (Js.get(part, Js.text("picture")).truthy ? drawnMath(part) : Js.el(Js.text("p"), Js.object([("class", Js.glue(Js.list([Js.text("words "), look])))]), Js.list([piece(post, part)])))
    })]))
  }

  private static func mathRow(_ post: Value, _ given7_: Value, _ look: Value) -> Value {
    let from8_ = given7_
    let own = Js.get(from8_, Js.text("own"))
    let words = Js.get(from8_, Js.text("words"))
    return Js.el(Js.text("div"), Js.object([("class", (own.truthy ? Js.text("math-own") : Js.text("math-row")))]), Js.list([Js.map(words, { (parts: Value, unused1_: Value) -> Value in
      return word(post, parts, look)
    })]))
  }

  private static func line(_ post: Value, _ parts: Value, _ look: Value, _ rows: Value) -> Value {
    if rows.truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("math-lines"))]), Js.list([Js.map(rows, { (row: Value, unused1_: Value) -> Value in
        return mathRow(post, row, look)
      })]))
    }
    return Js.el(Js.text("p"), Js.object([("class", Js.glue(Js.list([Js.text("words "), look])))]), Js.list([Js.map(parts, { (part: Value, unused1_: Value) -> Value in
      return piece(post, part)
    })]))
  }

  private static func behind(_ preview: Value, _ words: Value) -> Value {
    let from9_ = preview
    let href = Js.get(from9_, Js.text("href"))
    let status = Js.get(from9_, Js.text("status"))
    let found = Js.get(from9_, Js.text("found"))
    if Js.same(status, Js.text("failed")).truthy {
      return Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("safety.previewUnavailable")))]), Js.list([]))
    }
    if Js.different(status, Js.text("ready")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("disabled", Js.same(status, Js.text("asked"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("showPreview")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon((Js.same(status, Js.text("asked")).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("eye")))), Js.get(words, (Js.same(status, Js.text("asked")).truthy ? Js.text("common.loading") : Js.text("safety.previewShow")))]))]))
    }
    return Js.el(Js.text("button"), Js.object([("class", Js.text("behind")), ("aria-label", Js.get(words, Js.text("safety.previewLabel"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("link"))), Js.get(found, Js.text("site"))])), Js.both(Js.get(found, Js.text("title")), { Js.el(Js.text("span"), Js.object([("class", Js.text("found-title")), ("text", Js.get(found, Js.text("title")))]), Js.list([])) }), Js.both(Js.get(found, Js.text("about")), { Js.el(Js.text("p"), Js.object([("class", Js.text("small")), ("text", Js.get(found, Js.text("about")))]), Js.list([])) })]))
  }

  private static func player(_ given10_: Value, _ words: Value) -> Value {
    let from11_ = given10_
    let plays = Js.get(from11_, Js.text("plays"))
    let href = Js.get(from11_, Js.text("href"))
    let text = Js.get(from11_, Js.text("text"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("player"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon((Js.same(plays, Js.text("audio")).truthy ? Js.get(ICONS(), Js.text("music")) : (Js.same(plays, Js.text("model")).truthy ? Js.get(ICONS(), Js.text("puzzle")) : Js.get(ICONS(), Js.text("film"))))), Js.el(Js.text("p"), Js.object([("class", Js.text("words grow")), ("text", text)]), Js.list([]))])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon((Js.same(plays, Js.text("youtube")).truthy ? Js.get(ICONS(), Js.text("open")) : Js.get(ICONS(), Js.text("play")))), Js.get(words, (Js.same(plays, Js.text("youtube")).truthy ? Js.text("embed.youtubeOpen") : (Js.same(plays, Js.text("model")).truthy ? Js.text("embed.modelLoad") : Js.text("embed.player.play"))))]))]))]))
  }

  private static func coloured(_ given12_: Value) -> Value {
    let from13_ = given12_
    let look = Js.get(from13_, Js.text("look"))
    let text = Js.get(from13_, Js.text("text"))
    return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("code-"), Js.either(look, { Js.text("plain") })]))), ("text", text)]), Js.list([]))
  }

  private static func codeLine(_ given14_: Value) -> Value {
    let from15_ = given14_
    let number = Js.get(from15_, Js.text("number"))
    let parts = Js.get(from15_, Js.text("parts"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("code-line"))]), Js.list([Js.both(number, { Js.el(Js.text("span"), Js.object([("class", (Js.either(Js.same(number, Js.text("$")), { Js.same(number, Js.text(" ")) }).truthy ? Js.text("line-prompt") : Js.text("line-number"))), ("text", number)]), Js.list([])) }), Js.el(Js.text("p"), Js.object([("class", Js.text("words code grow"))]), Js.list([(Js.get(parts, Js.text("length")).truthy ? Js.map(parts, { (part: Value, unused1_: Value) -> Value in
      return coloured(part)
    }) : Js.text(" "))]))]))
  }

  private static func treeRow(_ post: Value, _ given16_: Value) -> Value {
    let from17_ = given16_
    let key = Js.get(from17_, Js.text("key"))
    let look = Js.get(from17_, Js.text("look"))
    let text = Js.get(from17_, Js.text("text"))
    let space = Js.get(from17_, Js.text("space"))
    let name = Js.get(from17_, Js.text("name"))
    let open_ = Js.get(from17_, Js.text("open"))
    let said = Js.list([Js.both(key, { Js.el(Js.text("span"), Js.object([("class", Js.text("code-keyword")), ("text", Js.glue(Js.list([key, Js.text(": ")])))]), Js.list([])) }), Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("code-"), look]))), ("text", text)]), Js.list([]))])
    return Js.el(Js.text("div"), Js.object([("class", Js.text("code-line"))]), Js.list([Js.el(Js.text("div"), Js.object([("style", Js.object([("width", space)]))]), Js.list([])), (name.truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("tree-row")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pressIn")), ("with", Js.list([Js.get(post, Js.text("id")), name]))])]))]))]), Js.list([countIcon((open_.truthy ? Js.get(ICONS(), Js.text("up")) : Js.get(ICONS(), Js.text("down")))), Js.el(Js.text("p"), Js.object([("class", Js.text("code"))]), Js.list([said]))])) : Js.el(Js.text("p"), Js.object([("class", Js.text("words code tree-leaf grow"))]), Js.list([said])))]))
  }

  private static func codeBlock(_ post: Value, _ given18_: Value, _ words: Value) -> Value {
    let from19_ = given18_
    let info = Js.get(from19_, Js.text("info"))
    let text = Js.get(from19_, Js.text("text"))
    let lines = Js.get(from19_, Js.text("lines"))
    let tree = Js.get(from19_, Js.text("tree"))
    let copied = Js.get(from19_, Js.text("copied"))
    let showsTree = Js.both(tree, { Js.get(tree, Js.text("open")) })
    return Js.el(Js.text("div"), Js.object([("class", Js.text("code-block"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("code-top"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("code-name grow")), ("text", info)]), Js.list([])), Js.both(tree, { Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("button quiet small-button "), (showsTree.truthy ? Js.text("chosen") : Js.text(""))]))), ("aria-pressed", (showsTree.truthy ? Js.text("true") : Js.text("false"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pressIn")), ("with", Js.list([Js.get(post, Js.text("id")), Js.get(tree, Js.text("name"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("tree"))), Js.get(words, Js.text("render.jsonTree"))])) }), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyCode")), ("with", Js.list([text]))])]))]))]), Js.list([countIcon((copied.truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("copy")))), Js.get(words, (copied.truthy ? Js.text("render.codeCopied") : Js.text("render.copyCode")))]))])), (showsTree.truthy ? Js.map(Js.get(tree, Js.text("rows")), { (row: Value, unused1_: Value) -> Value in
      return treeRow(post, row)
    }) : (lines.truthy ? Js.map(lines, { (one: Value, unused1_: Value) -> Value in
      return codeLine(one)
    }) : Js.el(Js.text("p"), Js.object([("class", Js.text("words code"))]), Js.list([text]))))]))
  }

  private static func details(_ post: Value, _ given20_: Value, _ words: Value) -> Value {
    let from21_ = given20_
    let name = Js.get(from21_, Js.text("name"))
    let text = Js.get(from21_, Js.text("text"))
    let open_ = Js.get(from21_, Js.text("open"))
    let blocks = Js.get(from21_, Js.text("blocks"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("details"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("details-head")), ("aria-expanded", (open_.truthy ? Js.text("true") : Js.text("false"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pressIn")), ("with", Js.list([Js.get(post, Js.text("id")), name]))])]))]))]), Js.list([countIcon((open_.truthy ? Js.get(ICONS(), Js.text("up")) : Js.get(ICONS(), Js.text("down")))), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", text)]), Js.list([]))])), Js.both(open_, { Js.el(Js.text("div"), Js.object([("class", Js.text("details-inside"))]), Js.list([Js.map(blocks, { (one: Value, unused1_: Value) -> Value in
      return block(post, one, words)
    })])) })]))
  }

  private static func block(_ post: Value, _ one: Value, _ words: Value) -> Value {
    let from22_ = one
    let kind = Js.get(from22_, Js.text("kind"))
    let level = Js.get(from22_, Js.text("level"))
    let lines = Js.get(from22_, Js.text("lines"))
    let rows = Js.either(Js.get(one, Js.text("rows")), { Js.list([]) })
    if Js.same(kind, Js.text("code")).truthy {
      return codeBlock(post, one, words)
    }
    if Js.same(kind, Js.text("details")).truthy {
      return details(post, one, words)
    }
    if Js.same(kind, Js.text("player")).truthy {
      return player(one, words)
    }
    if Js.same(kind, Js.text("heading")).truthy {
      let look = Js.glue(Js.list([Js.text("heading-"), (Js.more(level, Js.number(2.0)).truthy ? Js.number(3.0) : level)]))
      if Js.get(rows, Js.text("length")).truthy {
        return line(post, Js.get(lines, Js.number(0.0)), look, Js.get(rows, Js.number(0.0)))
      }
      return Js.el(Js.text("h3"), Js.object([("class", Js.glue(Js.list([Js.text("words "), look])))]), Js.list([Js.map(Js.get(lines, Js.number(0.0)), { (part: Value, unused1_: Value) -> Value in
        return piece(post, part)
      })]))
    }
    if Js.same(kind, Js.text("list")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("list"))]), Js.list([Js.map(lines, { (parts: Value, index: Value) -> Value in
        return Js.el(Js.text("div"), Js.object([("class", Js.text("list-item"))]), Js.list([Js.el(Js.text("span"), Js.object([("text", Js.text("•"))]), Js.list([])), line(post, parts, Js.text("grow"), Js.get(rows, index))]))
      })]))
    }
    if Js.same(kind, Js.text("notes")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("notes")), ("aria-label", Js.get(one, Js.text("label")))]), Js.list([Js.map(lines, { (parts: Value, index: Value) -> Value in
        return Js.el(Js.text("div"), Js.object([("class", Js.text("list-item"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("small")), ("text", Js.glue(Js.list([Js.add(index, Js.number(1.0)), Js.text(".")])))]), Js.list([])), line(post, parts, Js.text("small grow"), Js.nothing())]))
      })]))
    }
    if Js.same(kind, Js.text("quote")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("quote"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("quote-strip"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("quote-text"))]), Js.list([Js.map(lines, { (parts: Value, index: Value) -> Value in
        return line(post, parts, Js.text(""), Js.get(rows, index))
      })]))]))
    }
    return line(post, Js.get(lines, Js.number(0.0)), Js.text("body"), Js.get(rows, Js.number(0.0)))
  }

  private static func translation(_ post: Value, _ given23_: Value, _ words: Value) -> Value {
    let from24_ = given23_
    let said = Js.get(from24_, Js.text("said"))
    let on = Js.get(from24_, Js.text("on"))
    let original = Js.get(from24_, Js.text("original"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("translation"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("languages"))), Js.el(Js.text("p"), Js.object([("class", Js.text("small")), ("text", said)]), Js.list([])), Js.both(on, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("aria-pressed", original), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchOriginal")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon((original.truthy ? Js.get(ICONS(), Js.text("languages")) : Js.get(ICONS(), Js.text("eye")))), Js.get(words, (original.truthy ? Js.text("render.showTranslation") : Js.text("render.showOriginal")))])) }), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("turnTranslation")), ("with", Js.list([Js.not(on)]))])]))]))]), Js.list([countIcon((on.truthy ? Js.get(ICONS(), Js.text("cross")) : Js.get(ICONS(), Js.text("languages")))), Js.get(words, (on.truthy ? Js.text("autoTranslate.turnOff") : Js.text("autoTranslate.turnOn")))]))]))
  }

  private static func written(_ post: Value, _ words: Value) -> Value {
    let blocks = Js.map(Js.get(post, Js.text("blocks")), { (one: Value, unused1_: Value) -> Value in
      return Js.list([block(post, one, words), Js.both(Js.get(one, Js.text("preview")), { behind(Js.get(one, Js.text("preview")), words) })])
    })
    let line = Js.both(Js.get(post, Js.text("translation")), { translation(post, Js.get(post, Js.text("translation")), words) })
    if Js.not(Js.get(post, Js.text("long"))).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("written"))]), Js.list([blocks, line]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("written"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (Js.get(post, Js.text("unfolded")).truthy ? Js.text("written") : Js.text("written folded")))]), Js.list([blocks])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleFold")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon((Js.get(post, Js.text("unfolded")).truthy ? Js.get(ICONS(), Js.text("up")) : Js.get(ICONS(), Js.text("down")))), Js.get(words, (Js.get(post, Js.text("unfolded")).truthy ? Js.text("longPost.showLess") : Js.text("longPost.showMore")))])), line]))
  }

  private static func avatar(_ given25_: Value, _ look: Value) -> Value {
    let from26_ = given25_
    let picture = Js.get(from26_, Js.text("picture"))
    let drawing = Js.get(from26_, Js.text("drawing"))
    let about = Js.get(from26_, Js.text("about"))
    if picture.truthy {
      return Js.el(Js.text("img"), Js.object([("class", Js.glue(Js.list([Js.text("avatar "), look]))), ("src", picture), ("alt", about)]), Js.list([]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.glue(Js.list([Js.text("avatar avatar-drawn "), (Js.same(look, Js.text("avatar-big")).truthy ? Js.text("avatar-big avatar-drawn-big") : look)]))), ("aria-label", about)]), Js.list([Js.map(Js.get(drawing, Js.text("rows")), { (row: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("div"), Js.object([("class", Js.text("avatar-row"))]), Js.list([Js.map(row, { (filled: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("div"), Js.object([("class", (Js.same(look, Js.text("avatar-big")).truthy ? Js.text("avatar-square avatar-square-big") : Js.text("avatar-square"))), ("style", (filled.truthy ? Js.object([("background", Js.get(drawing, Js.text("color")))]) : Js.nothing()))]), Js.list([]))
      })]))
    })]))
  }

  private static func chipsOf(_ all: Value) -> Value {
    return Js.map(all, { (given27_: Value, unused1_: Value) -> Value in
      let from28_ = given27_
      let kind = Js.get(from28_, Js.text("kind"))
      let text = Js.get(from28_, Js.text("text"))
      let title = Js.get(from28_, Js.text("title"))
      return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("chip chip-"), kind]))), ("title", title), ("text", (Js.either(Js.same(kind, Js.text("flair")), { Js.same(kind, Js.text("badge")) }).truthy ? text : Js.upper(text)))]), Js.list([]))
    })
  }

  private static func byline(_ post: Value, _ words: Value) -> Value {
    let from29_ = post
    let author = Js.get(from29_, Js.text("author"))
    let rank = Js.get(from29_, Js.text("rank"))
    let place = Js.both(rank, { Js.el(Js.text("span"), Js.object([("class", Js.text("rank")), ("text", Js.glue(Js.list([Js.text("#"), rank])))]), Js.list([])) })
    if Js.not(author).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("author"))]), Js.list([place, Js.el(Js.text("span"), Js.object([("class", Js.text("name")), ("text", Js.get(words, Js.text("render.removedAccount")))]), Js.list([]))]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("author"))]), Js.list([place, Js.el(Js.text("div"), Js.object([]), Js.list([avatar(author, Js.text("")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.object([("class", Js.text("crown")), ("src", CROWN()), ("alt", Js.text(""))]), Js.list([])) })])), Js.el(Js.text("button"), Js.object([("class", Js.text("name name-link")), ("text", Js.get(author, Js.text("name"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openMember")), ("with", Js.list([Js.get(author, Js.text("name"))]))])]))]))]), Js.list([])), chipsOf(Js.get(author, Js.text("chips")))]))
  }

  private static func marks(_ post: Value, _ words: Value, _ fresh: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("marks"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("title", Js.get(post, Js.text("full"))), ("text", Js.get(post, Js.text("ago")))]), Js.list([])), Js.both(Js.get(post, Js.text("edited")), { Js.el(Js.text("button"), Js.object([("class", Js.text("time time-link")), ("text", Js.glue(Js.list([Js.get(words, Js.text("render.edited")), Js.text(" "), Js.get(words, Js.text("render.history"))]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleHistory")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([])) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon pinned")), ("text", Js.get(ICONS(), Js.text("pin"))), ("aria-label", Js.get(words, Js.text("render.pinned"))), ("title", Js.get(words, Js.text("render.pinned")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("featured")), { (Js.get(Js.get(post, Js.text("featured")), Js.text("href")).truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("chip featured")), ("text", Js.get(Js.get(post, Js.text("featured")), Js.text("host"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(Js.get(post, Js.text("featured")), Js.text("href"))]))])]))]))]), Js.list([])) : Js.el(Js.text("span"), Js.object([("class", Js.text("chip featured")), ("title", Js.get(words, Js.text("render.newMemberTitle"))), ("text", Js.get(Js.get(post, Js.text("featured")), Js.text("host")))]), Js.list([]))) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon muted")), ("text", Js.get(ICONS(), Js.text("lock"))), ("aria-label", Js.get(words, Js.text("threadLock.note"))), ("title", Js.get(words, Js.text("threadLock.note")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("chip decided-"), Js.get(post, Js.text("decided"))]))), ("text", Js.get(words, (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy ? Js.text("render.resolved") : Js.text("render.declined"))))]), Js.list([])) }), Js.both(Js.get(post, Js.text("solved")), { Js.el(Js.text("span"), Js.object([("class", Js.text("chip decided-resolved")), ("text", Js.get(words, Js.text("solved.badge")))]), Js.list([])) }), Js.both(Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("answer")) }), { Js.el(Js.text("span"), Js.object([("class", Js.text("chip answer-chip")), ("text", Js.get(words, Js.text("solved.answer")))]), Js.list([])) }), Js.both(Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("wiki")) }), { Js.el(Js.text("span"), Js.object([("class", Js.text("chip")), ("text", Js.get(words, Js.text("wiki.badge")))]), Js.list([])) }), Js.both(fresh, { Js.el(Js.text("span"), Js.object([("class", Js.text("new-chip")), ("text", Js.get(words, Js.text("catchUp.newChip")))]), Js.list([])) })]))
  }

  private static func pictures(_ post: Value, _ words: Value) -> Value {
    let all = Js.get(post, Js.text("pictures"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("pictures"))]), Js.list([Js.map(all, { (given30_: Value, index: Value) -> Value in
      let from31_ = given30_
      let src = Js.get(from31_, Js.text("src"))
      let awaiting = Js.get(from31_, Js.text("awaiting"))
      return Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("picture-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openPicture")), ("with", Js.list([src]))])]))])), ("aria-label", (Js.more(Js.get(all, Js.text("length")), Js.number(1.0)).truthy ? Js.join(Js.split(Js.join(Js.split(Js.get(words, Js.text("render.viewFullImageOf")), Js.text("{index}")), Js.add(index, Js.number(1.0))), Js.text("{total}")), Js.get(all, Js.text("length"))) : Js.get(words, Js.text("render.viewFullImage"))))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("picture")), ("src", src), ("alt", Js.text("")), ("data-gif", Js.get(words, Js.text("chat.gifAlt")))]), Js.list([]))])), Js.both(awaiting, { note(Js.get(ICONS(), Js.text("image")), Js.get(words, Js.text("render.imageAwaitingReview")), Js.text("")) })])
    })]))
  }

  private static func reply(_ post: Value, _ given32_: Value) -> Value {
    let from33_ = given32_
    let name = Js.get(from33_, Js.text("name"))
    let picture = Js.get(from33_, Js.text("picture"))
    let text = Js.get(from33_, Js.text("text"))
    let ago = Js.get(from33_, Js.text("ago"))
    let full = Js.get(from33_, Js.text("full"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("reply")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([Js.both(picture, { Js.el(Js.text("img"), Js.object([("class", Js.text("avatar avatar-small")), ("src", picture), ("alt", Js.text(""))]), Js.list([])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-name")), ("text", name)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-text")), ("text", text)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-time")), ("title", full), ("text", ago)]), Js.list([]))]))
  }

  private static func replies(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("replies"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chats"))), Js.get(words, Js.text("render.repliesCaption"))])), Js.map(Js.get(post, Js.text("latestReplies")), { (one: Value, unused1_: Value) -> Value in
      return reply(post, one)
    })]))
  }

  private static func pollRow(_ post: Value, _ given34_: Value, _ given36_: Value) -> Value {
    let from35_ = given34_
    let id = Js.get(from35_, Js.text("id"))
    let label = Js.get(from35_, Js.text("label"))
    let count = Js.get(from35_, Js.text("count"))
    let share = Js.get(from35_, Js.text("share"))
    let mine = Js.get(from35_, Js.text("mine"))
    let vote = Js.get(from35_, Js.text("vote"))
    let from37_ = given36_
    let words = Js.get(from37_, Js.text("words"))
    let me = Js.get(from37_, Js.text("me"))
    let inside = Js.list([Js.both(me, { Js.el(Js.text("div"), Js.object([("class", (mine.truthy ? Js.text("poll-mark poll-mine") : Js.text("poll-mark")))]), Js.list([Js.both(mine, { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", Js.get(ICONS(), Js.text("check")))]), Js.list([])) })])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("poll-label")), ("text", label)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("poll-bar"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-fill")), ("style", Js.object([("width", share)]))]), Js.list([]))])), Js.both(mine, { Js.el(Js.text("span"), Js.object([("class", Js.text("chip")), ("text", Js.get(words, Js.text("polls.yourVote")))]), Js.list([])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("muted")), ("text", count)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("poll-share")), ("text", share)]), Js.list([]))])
    if Js.either(Js.not(me), { Js.not(Js.get(Js.get(post, Js.text("poll")), Js.text("open"))) }).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("poll-row"))]), Js.list([inside]))
    }
    return Js.el(Js.text("button"), Js.object([("class", Js.text("poll-row poll-choice")), ("aria-label", vote), ("aria-pressed", mine), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("vote")), ("with", Js.list([Js.get(post, Js.text("id")), id]))])]))]))]), Js.list([inside]))
  }

  private static func poll(_ post: Value, _ state: Value) -> Value {
    let from38_ = state
    let words = Js.get(from38_, Js.text("words"))
    let can = Js.get(from38_, Js.text("can"))
    let from39_ = Js.get(post, Js.text("poll"))
    let question = Js.get(from39_, Js.text("question"))
    let options = Js.get(from39_, Js.text("options"))
    let total = Js.get(from39_, Js.text("total"))
    let when = Js.get(from39_, Js.text("note"))
    let voted = Js.get(from39_, Js.text("voted"))
    let open_ = Js.get(from39_, Js.text("open"))
    let runs = Js.get(from39_, Js.text("runs"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("poll"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-question"))]), Js.list([icon(Js.get(ICONS(), Js.text("poll"))), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", question)]), Js.list([]))])), Js.map(options, { (option: Value, unused1_: Value) -> Value in
      return pollRow(post, option, state)
    }), Js.el(Js.text("div"), Js.object([("class", Js.text("poll-foot"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("people"))), total])), Js.both(when, { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("clock"))), when])) })])), Js.both(voted, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("polls.changeHint")))]), Js.list([])) }), Js.both(Js.both(voted, { Js.get(can, Js.text("unvote")) }), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("vote")), ("with", Js.list([Js.get(post, Js.text("id")), Js.nothing()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("undo"))), Js.get(words, Js.text("polls.unvote"))]))])) }), Js.both(runs, { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("runPoll")), ("with", Js.list([Js.get(post, Js.text("id")), open_]))])]))]))]), Js.list([countIcon((open_.truthy ? Js.get(ICONS(), Js.text("lock")) : Js.get(ICONS(), Js.text("unlock")))), Js.get(words, (open_.truthy ? Js.text("polls.close") : Js.text("polls.reopen")))])), Js.both(open_, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openPollTime")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("clock"))), Js.get(words, Js.text("polls.deadlineLabel"))])) })])) })]))
  }

  private static func history(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("history"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, Js.text("render.earlierVersions"))])), Js.both(Js.same(Js.get(Js.get(post, Js.text("history")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("render.noEarlierVersions")))]), Js.list([])) }), Js.map(Js.get(post, Js.text("history")), { (given40_: Value, unused1_: Value) -> Value in
      let from41_ = given40_
      let ago = Js.get(from41_, Js.text("ago"))
      let full = Js.get(from41_, Js.text("full"))
      let text = Js.get(from41_, Js.text("text"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("history-version"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("title", full), ("text", ago)]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([text]))]))
    })]))
  }

  private static func openButton(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("title", Js.get(words, Js.text("render.openPost"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("feed.openThread"))]))
  }

  private static func reaction(_ post: Value, _ value: Value, _ label: Value, _ count: Value, _ heat: Value, _ face: Value) -> Value {
    let name = (Js.same(count, Js.nothing()).truthy ? label : Js.glue(Js.list([label, Js.text(" ("), count, Js.text(")")])))
    let chosen = Js.same(Js.get(post, Js.text("opinion")), value)
    return Js.el(Js.text("button"), Js.object([("class", (chosen.truthy ? Js.text("button quiet count-button chosen") : Js.text("button quiet count-button"))), ("aria-pressed", chosen), ("aria-label", name), ("title", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("react")), ("with", Js.list([Js.get(post, Js.text("id")), value]))])]))]))]), Js.list([(face.truthy ? Js.el(Js.text("span"), Js.object([("class", Js.text("emoji-face")), ("text", face)]), Js.list([])) : countIcon((Js.same(value, Js.text("like")).truthy ? Js.get(ICONS(), Js.text("thumbUp")) : Js.get(ICONS(), Js.text("thumbDown"))))), Js.both(Js.different(count, Js.nothing()), { Js.el(Js.text("span"), Js.object([("class", (heat.truthy ? Js.glue(Js.list([Js.text("heat-"), heat])) : Js.text(""))), ("text", count)]), Js.list([])) })]))
  }

  private static func voteButton(_ post: Value, _ up: Value, _ chosen: Value, _ given42_: Value) -> Value {
    let from43_ = given42_
    let words = Js.get(from43_, Js.text("words"))
    return Js.el(Js.text("button"), Js.object([("class", (chosen.truthy ? Js.text("button quiet icon-button chosen") : Js.text("button quiet icon-button"))), ("disabled", Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("busy"))), ("aria-pressed", chosen), ("aria-label", Js.get(words, (up.truthy ? Js.text("postVotes.up") : Js.text("postVotes.down")))), ("title", Js.get(words, (up.truthy ? Js.text("postVotes.up") : Js.text("postVotes.down")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("voteOn")), ("with", Js.list([Js.get(post, Js.text("id")), up]))])]))]))]), Js.list([icon((up.truthy ? Js.get(ICONS(), Js.text("arrowUp")) : Js.get(ICONS(), Js.text("arrowDown"))))]))
  }

  private static func votes(_ post: Value, _ state: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("votes"))]), Js.list([Js.both(Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("can")), { voteButton(post, Js.yes(), Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("up")), state) }), Js.both(Js.different(Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("score")), Js.nothing()), { Js.el(Js.text("span"), Js.object([("class", Js.text("vote-score")), ("aria-label", Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("label"))), ("title", Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("label"))), ("text", Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("score")))]), Js.list([])) }), Js.both(Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("can")), { voteButton(post, Js.no(), Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("votes")), Js.text("down")), state) })]))
  }

  private static func emoji(_ post: Value, _ given44_: Value, _ me: Value) -> Value {
    let from45_ = given44_
    let face = Js.get(from45_, Js.text("emoji"))
    let count = Js.get(from45_, Js.text("count"))
    let mine = Js.get(from45_, Js.text("mine"))
    let frozen = Js.get(from45_, Js.text("frozen"))
    let label = Js.get(from45_, Js.text("label"))
    return (Js.either(frozen, { Js.not(me) }).truthy ? Js.el(Js.text("span"), Js.object([("class", (frozen.truthy ? Js.text("emoji-reaction emoji-old") : Js.text("emoji-reaction"))), ("aria-label", label), ("title", label), ("text", (Js.same(count, Js.nothing()).truthy ? face : Js.glue(Js.list([face, Js.text(" "), count]))))]), Js.list([])) : Js.el(Js.text("button"), Js.object([("class", (mine.truthy ? Js.text("emoji-reaction emoji-choice emoji-mine") : Js.text("emoji-reaction emoji-choice"))), ("aria-pressed", mine), ("aria-label", label), ("title", label), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reactWith")), ("with", Js.list([Js.get(post, Js.text("id")), face]))])]))])), ("text", (Js.same(count, Js.nothing()).truthy ? face : Js.glue(Js.list([face, Js.text(" "), count]))))]), Js.list([])))
  }

  private static func policy(_ post: Value, _ given46_: Value, _ words: Value) -> Value {
    let from47_ = given46_
    let version = Js.get(from47_, Js.text("version"))
    let count = Js.get(from47_, Js.text("count"))
    let accepted = Js.get(from47_, Js.text("accepted"))
    let accepts = Js.get(from47_, Js.text("accepts"))
    let manages = Js.get(from47_, Js.text("manages"))
    let names = Js.get(from47_, Js.text("names"))
    let busy = Js.get(from47_, Js.text("busy"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("poll"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-question"))]), Js.list([icon(Js.get(ICONS(), Js.text("scroll"))), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", Js.get(words, Js.text("policy.title")))]), Js.list([]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.glue(Js.list([version, Js.text(" · "), count])))]), Js.list([])), (accepted.truthy ? Js.el(Js.text("p"), Js.object([("class", Js.text("agreed")), ("text", Js.get(words, Js.text("policy.accepted")))]), Js.list([])) : (accepts.truthy ? Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", busy), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("changePolicy")), ("with", Js.list([Js.text("accept"), Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("policy.accept"))]))])) : Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("policy.signIn")))]), Js.list([])))), Js.both(manages, { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("disabled", busy), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("changePolicy")), ("with", Js.list([Js.text("bump"), Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("megaphone"))), Js.get(words, Js.text("policy.bump"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("disabled", busy), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("changePolicy")), ("with", Js.list([Js.text("stop"), Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("policy.stop"))]))])) }), Js.both(names, { Js.el(Js.text("p"), Js.object([("class", Js.text("small")), ("text", Js.glue(Js.list([Js.get(words, Js.text("policy.members")), Js.text(": "), (Js.get(names, Js.text("length")).truthy ? Js.join(names, Js.text(", ")) : Js.get(words, Js.text("policy.noMembers")))])))]), Js.list([])) })]))
  }

  private static func besides(_ post: Value, _ given48_: Value) -> Value {
    let from49_ = given48_
    let words = Js.get(from49_, Js.text("words"))
    let me = Js.get(from49_, Js.text("me"))
    return Js.list([Js.both(Js.more(Js.get(Js.get(Js.get(post, Js.text("more")), Js.text("reactions")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("emoji-reactions")), ("aria-label", Js.get(words, Js.text("emojiReactions.label")))]), Js.list([Js.map(Js.get(Js.get(post, Js.text("more")), Js.text("reactions")), { (one: Value, unused1_: Value) -> Value in
      return emoji(post, one, me)
    })])) }), Js.both(Js.get(Js.get(post, Js.text("more")), Js.text("reminder")), { Js.el(Js.text("div"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("clock"))), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", Js.get(Js.get(post, Js.text("more")), Js.text("reminder")))]), Js.list([]))])) }), Js.both(Js.get(Js.get(post, Js.text("more")), Js.text("slug")), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(Js.get(post, Js.text("more")), Js.text("slug"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("page"))), Js.get(words, Js.text("publishedPage.link"))]))])) }), Js.both(Js.get(Js.get(post, Js.text("more")), Js.text("policy")), { policy(post, Js.get(Js.get(post, Js.text("more")), Js.text("policy")), words) })])
  }

  private static func buttons(_ post: Value, _ given50_: Value, _ state: Value) -> Value {
    let from51_ = given50_
    let toggle = Js.get(from51_, Js.text("toggle"))
    let opened = Js.get(from51_, Js.text("opened"))
    let answers = Js.get(from51_, Js.text("answers"))
    let from52_ = state
    let words = Js.get(from52_, Js.text("words"))
    let room = Js.get(from52_, Js.text("room"))
    let copied = Js.get(from52_, Js.text("copied"))
    let thread = Js.get(from52_, Js.text("thread"))
    let starts = Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.same(Js.get(Js.get(thread, Js.text("post")), Js.text("id")), Js.get(post, Js.text("id"))) })
    let opens = Js.both(Js.not(starts), { Js.either(Js.different(room, Js.text("phone")), { thread }) })
    return Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.both(Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("votes")) }), { votes(post, state) }), reaction(post, Js.text("like"), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes")), Js.get(post, Js.text("likeHeat")), (Js.get(post, Js.text("more")).truthy ? Js.get(Js.get(post, Js.text("more")), Js.text("face")) : Js.nothing())), reaction(post, Js.text("dislike"), Js.get(words, Js.text("render.dislike")), Js.get(post, Js.text("dislikes")), Js.nothing(), Js.nothing()), Js.both(Js.different(Js.get(post, Js.text("views")), Js.nothing()), { Js.el(Js.text("div"), Js.object([("class", Js.text("button quiet count-button")), ("aria-label", Js.glue(Js.list([Js.get(words, Js.text("render.views")), Js.text(" ("), Js.get(post, Js.text("views")), Js.text(")")]))), ("title", Js.get(words, Js.text("render.views")))]), Js.list([countIcon(Js.get(ICONS(), Js.text("eye"))), Js.el(Js.text("span"), Js.object([("class", (Js.get(post, Js.text("viewHeat")).truthy ? Js.glue(Js.list([Js.text("heat-"), Js.get(post, Js.text("viewHeat"))])) : Js.text(""))), ("text", Js.get(post, Js.text("views")))]), Js.list([]))])) }), Js.both(Js.more(Js.get(post, Js.text("replies")), Js.number(0.0)), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet count-button")), ("aria-label", Js.glue(Js.list([Js.get(words, Js.text("render.replies")), Js.text(" ("), Js.get(post, Js.text("replies")), Js.text(")")]))), ("title", Js.get(words, Js.text("render.replies"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chat"))), Js.get(post, Js.text("replies"))])) }), Js.both(Js.both(starts, { Js.get(thread, Js.text("share")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("share")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("share"))), Js.get(words, Js.text("share.button"))])) }), Js.both(opens, { openButton(post, words) }), Js.both(answers, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("answer")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("reply"))), Js.get(words, Js.text("common.reply"))])) }), Js.both(toggle, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleReplies")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon((opened.truthy ? Js.get(ICONS(), Js.text("up")) : Js.get(ICONS(), Js.text("down")))), toggle])) }), Js.both(Js.both(Js.get(post, Js.text("more")), { Js.different(Js.get(Js.get(post, Js.text("more")), Js.text("see")), Js.nothing()) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([Js.get(Js.get(post, Js.text("more")), Js.text("see"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("answer"))), Js.get(words, Js.text("solved.jump"))])) }), Js.both(Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("marks")) }), { Js.el(Js.text("button"), Js.object([("class", (Js.get(Js.get(post, Js.text("more")), Js.text("answer")).truthy ? Js.text("button secondary") : Js.text("button quiet"))), ("disabled", Js.get(Js.get(post, Js.text("more")), Js.text("marking"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("markAnswer")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon((Js.get(Js.get(post, Js.text("more")), Js.text("answer")).truthy ? Js.get(ICONS(), Js.text("undo")) : Js.get(ICONS(), Js.text("answer")))), Js.get(words, (Js.get(Js.get(post, Js.text("more")), Js.text("answer")).truthy ? Js.text("solved.unmark") : Js.text("solved.mark")))])) }), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("threadActions.more"))), ("title", Js.get(words, Js.text("threadActions.more"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("dots")))])), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("render.linkCopied"))])) })]))
  }

  private static func card(_ post: Value, _ about: Value, _ state: Value) -> Value {
    let from53_ = about
    let index = Js.get(from53_, Js.text("index"))
    let fresh = Js.get(from53_, Js.text("fresh"))
    let from54_ = state
    let words = Js.get(from54_, Js.text("words"))
    let wide = Js.get(from54_, Js.text("wide"))
    let thread = Js.get(from54_, Js.text("thread"))
    let here = Js.both(thread, { Js.same(Js.get(thread, Js.text("at")), Js.get(post, Js.text("id"))) })
    let look = Js.glue(Js.list([Js.text("card "), (wide.truthy ? Js.text("") : Js.text("card-narrow")), Js.text(" "), (Js.get(post, Js.text("hidden")).truthy ? Js.text("card-hidden") : Js.text("")), Js.text(" "), (fresh.truthy ? Js.text("strip-new") : Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))), Js.text(" "), (here.truthy ? Js.text("card-here") : (Js.both(Js.get(post, Js.text("more")), { Js.get(Js.get(post, Js.text("more")), Js.text("answer")) }).truthy ? Js.text("card-answer") : Js.text("")))]))
    let inside = Js.list([Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("top-line") : Js.text("top-line top-line-narrow")))]), Js.list([byline(post, words), marks(post, words, fresh)])), Js.both(Js.get(post, Js.text("notice")), { note(Js.get(ICONS(), Js.text("hourglass")), Js.get(post, Js.text("notice")), Js.text("note-red")) }), written(post, words), Js.both(Js.get(post, Js.text("inReplyTo")), { Js.el(Js.text("button"), Js.object([("class", Js.text("in-reply-to")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("href"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("reply"))), Js.el(Js.text("span"), Js.object([("class", Js.text("two-lines grow")), ("text", Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("text")))]), Js.list([]))])) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { pictures(post, words) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("latestReplies")), Js.text("length")), Js.number(0.0)), { replies(post, words) }), Js.both(Js.get(post, Js.text("poll")), { poll(post, state) }), buttons(post, about, state), Js.both(Js.get(post, Js.text("more")), { besides(post, state) }), Js.both(Js.get(post, Js.text("history")), { history(post, words) })])
    if Js.either(wide, { thread }).truthy {
      return Js.el(Js.text("article"), Js.object([("id", Js.glue(Js.list([Js.text("post-"), Js.get(post, Js.text("id"))]))), ("class", look), ("on", Js.object([("contextmenu", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([inside]))
    }
    return Js.el(Js.text("article"), Js.object([("id", Js.glue(Js.list([Js.text("post-"), Js.get(post, Js.text("id"))]))), ("class", Js.glue(Js.list([look, Js.text(" card-tap")]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])])), ("contextmenu", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([inside]))
  }

  private static func slipCount(_ letter: Value, _ label: Value, _ count: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", Js.text("slip-count")), ("aria-label", Js.glue(Js.list([label, Js.text(" ("), count, Js.text(")")])))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", letter)]), Js.list([])), Js.el(Js.text("span"), Js.object([("text", count)]), Js.list([]))]))
  }

  private static func slip(_ post: Value, _ index: Value, _ given55_: Value) -> Value {
    let from56_ = given55_
    let words = Js.get(from56_, Js.text("words"))
    let thread = Js.get(from56_, Js.text("thread"))
    let copied = Js.get(from56_, Js.text("copied"))
    let from57_ = post
    let author = Js.get(from57_, Js.text("author"))
    let open_ = Js.both(thread, { Js.same(Js.get(thread, Js.text("id")), Js.get(post, Js.text("id"))) })
    return Js.el(Js.text("article"), Js.object([("id", Js.glue(Js.list([Js.text("slip-"), Js.get(post, Js.text("id"))]))), ("class", Js.glue(Js.list([Js.text("slip "), (Js.get(post, Js.text("hidden")).truthy ? Js.text("card-hidden") : Js.text("")), Js.text(" "), (open_.truthy ? Js.text("slip-open") : Js.get(STRIPS(), Js.remainder(index, Js.number(3.0))))]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pick")), ("with", Js.list([Js.get(post, Js.text("id"))]))])])), ("contextmenu", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("slip-top"))]), Js.list([Js.both(author, { Js.el(Js.text("div"), Js.object([]), Js.list([avatar(author, Js.text("avatar-slip")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.object([("class", Js.text("crown crown-slip")), ("src", CROWN()), ("alt", Js.text(""))]), Js.list([])) })])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("slip-name")), ("text", (author.truthy ? Js.get(author, Js.text("name")) : Js.get(words, Js.text("render.removedAccount"))))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("slip-time")), ("title", Js.get(post, Js.text("full"))), ("text", Js.get(post, Js.text("ago")))]), Js.list([]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("slip-text")), ("text", Js.get(post, Js.text("gist")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("slip-marks"))]), Js.list([Js.both(Js.get(post, Js.text("rank")), { Js.el(Js.text("span"), Js.object([("class", Js.text("rank")), ("text", Js.glue(Js.list([Js.text("#"), Js.get(post, Js.text("rank"))])))]), Js.list([])) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon pinned")), ("text", Js.get(ICONS(), Js.text("pin"))), ("aria-label", Js.get(words, Js.text("render.pinned")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", Js.get(ICONS(), Js.text("lock"))), ("aria-label", Js.get(words, Js.text("threadLock.note")))]), Js.list([])) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", Js.get(ICONS(), Js.text("image")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("poll")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", Js.get(ICONS(), Js.text("poll")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("chip decided-"), Js.get(post, Js.text("decided"))]))), ("text", Js.get(words, (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy ? Js.text("render.resolved") : Js.text("render.declined"))))]), Js.list([])) }), Js.both(Js.get(post, Js.text("solved")), { Js.el(Js.text("span"), Js.object([("class", Js.text("chip decided-resolved")), ("text", Js.get(words, Js.text("solved.badge")))]), Js.list([])) }), Js.both(Js.different(Js.get(post, Js.text("likes")), Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes"))) }), Js.both(Js.different(Js.get(post, Js.text("replies")), Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("render.replies")), Js.get(post, Js.text("replies"))) }), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("render.linkCopied"))])) })]))]))
  }

  private static func inList(_ post: Value, _ index: Value, _ state: Value) -> Value {
    return (Js.same(Js.get(state, Js.text("room")), Js.text("three")).truthy ? slip(post, index, state) : card(post, Js.object([("index", index), ("toggle", Js.nothing()), ("opened", Js.no()), ("answers", Js.no()), ("fresh", Js.no())]), state))
  }

  private static func tape() -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("tape"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("tape-end"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("tape-end"))]), Js.list([]))]))
  }

  private static func introduction(_ given58_: Value) -> Value {
    let from59_ = given58_
    let words = Js.get(from59_, Js.text("words"))
    let wide = Js.get(from59_, Js.text("wide"))
    let lively = Js.get(from59_, Js.text("lively"))
    let me = Js.get(from59_, Js.text("me"))
    return Js.el(Js.text("section"), Js.object([("class", (wide.truthy ? Js.text("intro") : Js.text("intro intro-narrow")))]), Js.list([tape(), Js.el(Js.text("h1"), Js.object([("class", (wide.truthy ? Js.text("intro-title") : Js.text("intro-title intro-title-narrow"))), ("data-enter", Js.both(lively, { Js.text("type") })), ("text", Js.get(words, Js.text("feed.introTitle")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("intro-text")), ("text", Js.get(words, Js.text("intro.welcome")))]), Js.list([])), Js.both(wide, { Js.el(Js.text("div"), Js.object([("class", Js.text("tags"))]), Js.list([Js.map(Js.list([Js.text("intro.interestOnline"), Js.text("intro.interestThemes"), Js.text("intro.interestFlairs"), Js.text("intro.interestBanners"), Js.text("intro.interestMore")]), { (word: Value, index: Value) -> Value in
      return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("tag "), Js.fallback(Js.get(TAG_LOOKS(), index), { Js.text("") })])))]), Js.list([countIcon(Js.get(TAG_ICONS(), index)), Js.get(words, word)]))
    })])) }), Js.both(Js.both(Js.not(wide), { Js.not(me) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button primary panel-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn"))])) }), Js.el(Js.text("span"), Js.object([("class", (wide.truthy ? Js.text("doodle doodle-wide") : Js.text("doodle doodle-narrow"))), ("text", Js.text(":3"))]), Js.list([]))]))
  }

  private static func greeting(_ given60_: Value) -> Value {
    let from61_ = given60_
    let words = Js.get(from61_, Js.text("words"))
    let card = Js.get(from61_, Js.text("greeting"))
    let touch = Js.get(from61_, Js.text("touch"))
    return Js.both(card, { Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide")), ("aria-label", Js.get(card, Js.text("title")))]), Js.list([heading(Js.get(ICONS(), Js.text("sparkles")), Js.get(card, Js.text("title")), Js.text("panel-title")), Js.map(Js.get(card, Js.text("texts")), { (text: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("p"), Js.object([("text", text)]), Js.list([]))
    }), Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.map(Js.get(card, Js.text("links")), { (given62_: Value, unused1_: Value) -> Value in
      let from63_ = given62_
      let name = Js.get(from63_, Js.text("icon"))
      let href = Js.get(from63_, Js.text("href"))
      let outside = Js.get(from63_, Js.text("outside"))
      let text = Js.get(from63_, Js.text("text"))
      return (outside.truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openOutside")), ("with", Js.list([outside]))])]))]))]), Js.list([icon(Js.get(ICONS(), name)), Js.el(Js.text("span"), Js.object([("class", Js.text("grow start")), ("text", text)]), Js.list([])), icon(Js.get(ICONS(), Js.text("open")))])) : Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([icon(Js.get(ICONS(), name)), Js.el(Js.text("span"), Js.object([("class", Js.text("grow start")), ("text", text)]), Js.list([]))])))
    })])), Js.map(Js.get(card, Js.text("tips")), { (given64_: Value, unused1_: Value) -> Value in
      let from65_ = given64_
      let text = Js.get(from65_, Js.text("text"))
      let keyboard = Js.get(from65_, Js.text("keyboard"))
      return Js.both(Js.not(Js.both(keyboard, { touch })), { Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([icon((keyboard.truthy ? Js.get(ICONS(), Js.text("keyboard")) : Js.get(ICONS(), Js.text("lightbulb")))), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", text)]), Js.list([]))])) })
    }), Js.both(Js.get(card, Js.text("after")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(card, Js.text("after")))]), Js.list([])) }), Js.both(Js.get(card, Js.text("hint")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(card, Js.text("hint")))]), Js.list([])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.both(Js.get(card, Js.text("tour")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("startTour")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("compass"))), Js.get(words, Js.text("newcomer.tourStart"))])) }), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("hideCard")), ("with", Js.list([Js.get(card, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(card, Js.text("hide"))]))]))])) })
  }

  private static func hello(_ given66_: Value) -> Value {
    let from67_ = given66_
    let words = Js.get(from67_, Js.text("words"))
    let text = Js.get(from67_, Js.text("hello"))
    return Js.both(text, { Js.el(Js.text("section"), Js.object([("class", Js.text("note hello")), ("aria-label", Js.get(words, Js.text("welcome.label")))]), Js.list([icon(Js.get(ICONS(), Js.text("sparkles"))), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", text)]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("hideHello")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("banner.dismiss"))]))])) })
  }

  private static func door(_ given68_: Value) -> Value {
    let from69_ = given68_
    let words = Js.get(from69_, Js.text("words"))
    let me = Js.get(from69_, Js.text("me"))
    return Js.both(Js.not(me), { Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([heading(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("auth.doorTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("auth.signInBody")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button primary panel-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn"))]))])) })
  }

  private static func view(_ letter: Value, _ label: Value, _ picked: Value, _ id: Value, _ wide: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("view "), (picked.truthy ? Js.text("picked") : Js.text("")), Js.text(" "), (wide.truthy ? Js.text("") : Js.text("view-narrow"))]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openView")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(letter), label]))
  }

  private static func views(_ given70_: Value) -> Value {
    let from71_ = given70_
    let words = Js.get(from71_, Js.text("words"))
    let chips = Js.get(from71_, Js.text("chips"))
    let wide = Js.get(from71_, Js.text("wide"))
    let can = Js.get(from71_, Js.text("can"))
    return Js.both(Js.get(can, Js.text("sort")), { Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("feed.viewLabel")))]), Js.list([Js.map(chips, { (chip: Value, unused1_: Value) -> Value in
      return view(Js.get(ICONS(), Js.get(chip, Js.text("icon"))), Js.get(chip, Js.text("label")), Js.get(chip, Js.text("picked")), Js.get(chip, Js.text("id")), wide)
    })])) })
  }

  private static func savedCopies(_ given72_: Value) -> Value {
    let from73_ = given72_
    let words = Js.get(from73_, Js.text("words"))
    let copies = Js.get(from73_, Js.text("copies"))
    return Js.both(copies, { Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("offline.savedListTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", (Js.get(copies, Js.text("length")).truthy ? Js.get(words, Js.text("offline.savedListIntro")) : Js.get(words, Js.text("offline.savedListEmpty"))))]), Js.list([])), Js.map(copies, { (given74_: Value, unused1_: Value) -> Value in
      let from75_ = given74_
      let href = Js.get(from75_, Js.text("href"))
      let text = Js.get(from75_, Js.text("text"))
      let ago = Js.get(from75_, Js.text("ago"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("found")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("found-title")), ("text", text)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", ago)]), Js.list([]))]))]))
    })])) })
  }

  private static func posts_(_ state: Value) -> Value {
    let from76_ = state
    let words = Js.get(from76_, Js.text("words"))
    let status = Js.get(from76_, Js.text("status"))
    let message = Js.get(from76_, Js.text("message"))
    let posts = Js.get(from76_, Js.text("posts"))
    let board = Js.get(from76_, Js.text("board"))
    let hasMore = Js.get(from76_, Js.text("hasMore"))
    let loadingMore = Js.get(from76_, Js.text("loadingMore"))
    let ended = Js.get(from76_, Js.text("ended"))
    if Js.same(status, Js.text("loading")).truthy {
      return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
    }
    if Js.same(status, Js.text("failed")).truthy {
      return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", message)]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("list")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))])), savedCopies(state)])
    }
    if Js.both(Js.not(Js.get(posts, Js.text("length"))), { Js.not(Js.both(hasMore, { Js.get(state, Js.text("savedList")) })) }).truthy {
      return nothing(Js.get(ICONS(), Js.text("inbox")), Js.get(state, Js.text("empty")))
    }
    let older = Js.get(words, (Js.get(state, Js.text("saved")).truthy ? Js.text("feed.loadOlderSaved") : (Js.same(board, Js.text("suggestions")).truthy ? Js.text("feed.loadOlderSuggestions") : Js.text("feed.loadOlderPosts"))))
    return Js.list([Js.both(Js.not(Js.get(posts, Js.text("length"))), { nothing(Js.get(ICONS(), Js.text("magnifier")), Js.get(state, Js.text("empty"))) }), Js.map(posts, { (post: Value, index: Value) -> Value in
      return inList(post, index, state)
    }), Js.both(hasMore, { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("disabled", loadingMore), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadMore")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), (loadingMore.truthy ? Js.get(words, Js.text("common.loading")) : older)])) }), Js.both(ended, { Js.el(Js.text("div"), Js.object([("class", Js.text("end"))]), Js.list([Js.el(Js.text("p"), Js.object([("text", Js.get(words, Js.text("feed.endOfFeed")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toTop")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("arrowUp"))), Js.get(words, Js.text("feed.backToTop"))]))])) })])
  }

  private static func glance(_ given77_: Value) -> Value {
    let from78_ = given77_
    let words = Js.get(from78_, Js.text("words"))
    let thread = Js.get(from78_, Js.text("thread"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("glance")), ("aria-label", Js.get(words, Js.text("glance.label")))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("people"))), Js.get(thread, Js.text("people"))])), Js.both(Js.get(thread, Js.text("top")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([Js.get(Js.get(thread, Js.text("top")), Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("award"))), Js.get(Js.get(thread, Js.text("top")), Js.text("label"))])) })]))
  }

  private static func ways(_ given79_: Value) -> Value {
    let from80_ = given79_
    let words = Js.get(from80_, Js.text("words"))
    let thread = Js.get(from80_, Js.text("thread"))
    let from81_ = thread
    let enough = Js.get(from81_, Js.text("enough"))
    let byAuthor = Js.get(from81_, Js.text("byAuthor"))
    let listed = Js.get(from81_, Js.text("listed"))
    let jumping = Js.get(from81_, Js.text("jumping"))
    let entries = Js.get(from81_, Js.text("entries"))
    return Js.list([Js.both(Js.either(Js.either(enough, { byAuthor }), { listed }), { Js.el(Js.text("nav"), Js.object([("class", Js.text("jumps")), ("aria-label", Js.get(words, Js.text("outline.label")))]), Js.list([Js.el(Js.text("button"), Js.object([("class", (jumping.truthy ? Js.text("button quiet small-button button-open") : Js.text("button quiet small-button"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleJumps")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("compass"))), Js.get(words, Js.text("outline.toggle"))])), Js.both(jumping, { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.both(enough, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToLatest")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("arrowDown"))), Js.get(words, Js.text("post.latestReply"))])) }), Js.both(byAuthor, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToAuthor")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("personRound"))), Js.get(words, Js.text("post.nextAuthorReply"))])) }), Js.both(enough, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([Js.get(Js.get(thread, Js.text("post")), Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("arrowUp"))), Js.get(words, Js.text("post.firstPost"))])) })])) }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("entries"))]), Js.list([Js.map(entries, { (given82_: Value, unused1_: Value) -> Value in
      let from83_ = given82_
      let id = Js.get(from83_, Js.text("id"))
      let name = Js.get(from83_, Js.text("name"))
      let ago = Js.get(from83_, Js.text("ago"))
      return Js.el(Js.text("button"), Js.object([("class", (Js.same(Js.get(thread, Js.text("at")), id).truthy ? Js.text("entry entry-here") : Js.text("entry"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-name")), ("text", name)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("text", ago)]), Js.list([]))]))
    })])) })])) })])
  }

  private static func filterBox(_ given84_: Value) -> Value {
    let from85_ = given84_
    let words = Js.get(from85_, Js.text("words"))
    let thread = Js.get(from85_, Js.text("thread"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter")), ("aria-label", Js.get(words, Js.text("replyFilter.label")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("filter")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("replyFilter.label"))), ("placeholder", Js.get(words, Js.text("replyFilter.placeholder"))), ("value", Js.get(Js.get(thread, Js.text("filter")), Js.text("text"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("filter")]))])]))]))]), Js.list([])), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("clearFilter")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("replyFilter.clear"))])) })])), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")))]), Js.list([])) })]))
  }

  private static func answer(_ one: Value, _ index: Value, _ state: Value) -> Value {
    return Js.list([Js.both(Js.get(one, Js.text("firstNew")), { Js.el(Js.text("div"), Js.object([("id", Js.text("new")), ("class", Js.text("news"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("news-line"))]), Js.list([])), Js.el(Js.text("span"), Js.object([("text", Js.get(Js.get(state, Js.text("words")), Js.text("catchUp.divider")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("news-line"))]), Js.list([]))])) }), card(Js.get(one, Js.text("card")), Js.object([("index", index), ("toggle", Js.get(one, Js.text("toggle"))), ("opened", Js.different(Js.get(one, Js.text("under")), Js.nothing())), ("answers", Js.get(one, Js.text("answers"))), ("fresh", Js.get(one, Js.text("new")))]), state), Js.both(Js.get(one, Js.text("under")), { Js.el(Js.text("div"), Js.object([("class", Js.text("under"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("under-line"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("under-replies"))]), Js.list([Js.both(Js.get(one, Js.text("waiting")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(Js.get(state, Js.text("words")), Js.text("common.loading")))]), Js.list([])) }), Js.both(Js.both(Js.not(Js.get(one, Js.text("waiting"))), { Js.same(Js.get(Js.get(one, Js.text("under")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(Js.get(state, Js.text("words")), Js.text("render.noReplies")))]), Js.list([])) }), Js.map(Js.get(one, Js.text("under")), { (reply: Value, place: Value) -> Value in
      return card(reply, Js.object([("index", place), ("toggle", Js.nothing()), ("opened", Js.no()), ("answers", Js.no()), ("fresh", Js.no())]), state)
    })]))])) })])
  }

  private static func conversation(_ state: Value) -> Value {
    let from86_ = state
    let words = Js.get(from86_, Js.text("words"))
    let thread = Js.get(from86_, Js.text("thread"))
    let wide = Js.get(from86_, Js.text("wide"))
    let from87_ = thread
    let slow = Js.get(from87_, Js.text("slow"))
    let locked = Js.get(from87_, Js.text("locked"))
    let any = Js.get(from87_, Js.text("any"))
    let filter = Js.get(from87_, Js.text("filter"))
    let all = Js.get(from87_, Js.text("replies"))
    let news = Js.get(from87_, Js.text("news"))
    let hasOlder = Js.get(from87_, Js.text("hasOlder"))
    let loadingOlder = Js.get(from87_, Js.text("loadingOlder"))
    if Js.not(any).truthy {
      return Js.list([Js.both(locked, { note(Js.get(ICONS(), Js.text("lock")), Js.get(words, Js.text("threadLock.note")), Js.text("")) }), heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.repliesTitle")), Js.text("heading")), nothing(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.noReplies")))])
    }
    return Js.list([glance(state), Js.both(slow, { note(Js.get(ICONS(), Js.text("hourglass")), slow, Js.text("")) }), Js.both(locked, { note(Js.get(ICONS(), Js.text("lock")), Js.get(words, Js.text("threadLock.note")), Js.text("")) }), heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.repliesTitle")), Js.text("heading")), Js.both(Js.both(wide, { Js.not(Js.get(state, Js.text("touch"))) }), { note(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("post.keysHint")), Js.text("")) }), ways(state), Js.both(filter, { filterBox(state) }), Js.both(news, { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToNew")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("arrowDown"))), news]))])) }), Js.both(Js.different(Js.get(thread, Js.text("byVotes")), Js.nothing()), { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("aria-pressed", Js.get(thread, Js.text("byVotes"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("sortByVotes")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("sort"))), Js.get(words, (Js.get(thread, Js.text("byVotes")).truthy ? Js.text("postVotes.sortOldest") : Js.text("postVotes.sortByVotes")))]))])) }), Js.map(all, { (one: Value, index: Value) -> Value in
      return answer(one, index, state)
    }), Js.both(hasOlder, { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("disabled", loadingOlder), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadOlder")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, (loadingOlder.truthy ? Js.text("common.loading") : Js.text("post.loadOlderReplies")))])) })])
  }

  private static func FORMATS() -> Value {
    return Js.list([Js.object([("kind", Js.text("bold")), ("icon", Js.get(ICONS(), Js.text("bold"))), ("word", Js.text("format.bold")), ("typed", Js.text("**…**"))]), Js.object([("kind", Js.text("italic")), ("icon", Js.get(ICONS(), Js.text("italic"))), ("word", Js.text("format.italic")), ("typed", Js.text("*…*"))]), Js.object([("kind", Js.text("strike")), ("icon", Js.get(ICONS(), Js.text("strike"))), ("word", Js.text("format.strike")), ("typed", Js.text("~~…~~"))]), Js.object([("kind", Js.text("code")), ("icon", Js.get(ICONS(), Js.text("code"))), ("word", Js.text("format.code")), ("typed", Js.text("`…`"))]), Js.object([("kind", Js.text("spoiler")), ("icon", Js.get(ICONS(), Js.text("eyeOff"))), ("word", Js.text("format.spoiler")), ("typed", Js.text("||…||"))]), Js.object([("kind", Js.text("link")), ("icon", Js.get(ICONS(), Js.text("link"))), ("word", Js.text("format.link")), ("typed", Js.text("[…](https://…)"))]), Js.object([("kind", Js.text("quote")), ("icon", Js.get(ICONS(), Js.text("textQuote"))), ("word", Js.text("format.quote")), ("typed", Js.text("> …"))]), Js.object([("kind", Js.text("list")), ("icon", Js.get(ICONS(), Js.text("list"))), ("word", Js.text("format.list")), ("typed", Js.text("- …"))]), Js.object([("kind", Js.text("heading")), ("icon", Js.get(ICONS(), Js.text("title"))), ("word", Js.text("format.heading")), ("typed", Js.text("# …"))]), Js.object([("kind", Js.text("codeBlock")), ("icon", Js.get(ICONS(), Js.text("codeBlock"))), ("word", Js.text("format.codeBlock")), ("typed", Js.text("```"))])])
  }

  private static func formatHelp(_ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("format-help"))]), Js.list([Js.map(FORMATS(), { (one: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("div"), Js.object([("class", Js.text("format-line"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("format-typed")), ("text", Js.get(one, Js.text("typed")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("small grow")), ("text", Js.get(words, Js.get(one, Js.text("word"))))]), Js.list([]))]))
    }), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("format.note")))]), Js.list([]))]))
  }

  private static func toolbar(_ given88_: Value, _ given90_: Value) -> Value {
    let from89_ = given88_
    let name = Js.get(from89_, Js.text("name"))
    let emoji = Js.get(from89_, Js.text("emoji"))
    let saved = Js.get(from89_, Js.text("saved"))
    let from91_ = given90_
    let words = Js.get(from91_, Js.text("words"))
    let touch = Js.get(from91_, Js.text("touch"))
    let helping = Js.get(from91_, Js.text("formatHelp"))
    return Js.list([Js.el(Js.text("div"), Js.object([("class", (touch.truthy ? Js.text("tools-touch") : Js.text("tools"))), ("data-place", (touch.truthy ? Js.glue(Js.list([Js.text("tools-"), name])) : Js.nothing())), ("role", Js.text("toolbar")), ("aria-label", Js.get(words, Js.text("composer.toolbarLabel")))]), Js.list([Js.map(FORMATS(), { (one: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("button"), Js.object([("class", (touch.truthy ? Js.text("button quiet tool tool-touch") : Js.text("button quiet tool"))), ("aria-label", Js.get(words, Js.get(one, Js.text("word")))), ("title", Js.get(words, Js.get(one, Js.text("word")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("format")), ("with", Js.list([name, Js.get(one, Js.text("kind"))]))])]))]))]), Js.list([icon(Js.get(one, Js.text("icon")))]))
    }), Js.both(emoji, { Js.el(Js.text("button"), Js.object([("class", (touch.truthy ? Js.text("button quiet tool tool-touch") : Js.text("button quiet tool"))), ("aria-label", Js.get(words, Js.text("emojiPicker.open"))), ("title", Js.get(words, Js.text("emojiPicker.open"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openEmoji")), ("with", Js.list([name]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("smile")))])) }), Js.both(saved, { Js.el(Js.text("button"), Js.object([("class", (touch.truthy ? Js.text("button quiet tool tool-touch") : Js.text("button quiet tool"))), ("aria-label", Js.get(words, Js.text("modules.label.cannedReplies"))), ("title", Js.get(words, Js.text("cannedReplies.tooltip"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openSaved")), ("with", Js.list([name]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("clipboard")))])) }), Js.el(Js.text("button"), Js.object([("class", (touch.truthy ? Js.text("button quiet tool-words tool-words-touch") : Js.text("button quiet tool-words"))), ("aria-expanded", helping), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("formatHelp")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("question"))), Js.get(words, Js.text("format.summary"))]))])), Js.both(helping, { formatHelp(words) })])
  }

  private static func nameList(_ name: Value, _ names: Value, _ given92_: Value) -> Value {
    let from93_ = given92_
    let words = Js.get(from93_, Js.text("words"))
    let touch = Js.get(from93_, Js.text("touch"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("names")), ("role", Js.text("listbox")), ("aria-label", Js.get(words, Js.text("mentions.listLabel")))]), Js.list([Js.map(names, { (one: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("button"), Js.object([("class", (Js.both(Js.get(one, Js.text("here")), { Js.not(touch) }).truthy ? Js.text("menu-item picked") : Js.text("menu-item"))), ("role", Js.text("option")), ("aria-selected", Js.get(one, Js.text("here"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("mention")), ("with", Js.list([name, Js.get(one, Js.text("name"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("person"))), Js.get(one, Js.text("name"))]))
    })]))
  }

  private static func DEADLINES() -> Value {
    return Js.list([Js.object([("seconds", Js.number(0.0)), ("word", Js.text("polls.deadlineNone"))]), Js.object([("seconds", Js.number(3600.0)), ("word", Js.text("polls.deadlineHour"))]), Js.object([("seconds", Js.number(86400.0)), ("word", Js.text("polls.deadlineDay"))]), Js.object([("seconds", Js.number(604800.0)), ("word", Js.text("polls.deadlineWeek"))]), Js.object([("seconds", Js.number(2592000.0)), ("word", Js.text("polls.deadlineMonth"))])])
  }

  private static func EMOJI_GROUPS() -> Value {
    return Js.object([("recent", Js.text("emojiPicker.group.recent")), ("results", Js.text("emojiPicker.group.results")), ("smileys", Js.text("emojiPicker.group.smileys")), ("people", Js.text("emojiPicker.group.people")), ("animals", Js.text("emojiPicker.group.animals")), ("food", Js.text("emojiPicker.group.food")), ("travel", Js.text("emojiPicker.group.travel")), ("activities", Js.text("emojiPicker.group.activities")), ("objects", Js.text("emojiPicker.group.objects")), ("symbols", Js.text("emojiPicker.group.symbols")), ("flags", Js.text("emojiPicker.group.flags"))])
  }

  private static func POLL_OPTIONS() -> Value {
    return Js.list([Js.text("shell.pollOption1"), Js.text("shell.pollOption2"), Js.text("shell.pollOption3"), Js.text("shell.pollOption4")])
  }

  private static func pollPreview(_ given94_: Value) -> Value {
    let from95_ = given94_
    let question = Js.get(from95_, Js.text("question"))
    let options = Js.get(from95_, Js.text("options"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("poll"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-question"))]), Js.list([icon(Js.get(ICONS(), Js.text("poll"))), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", question)]), Js.list([]))])), Js.map(options, { (option: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("div"), Js.object([("class", Js.text("poll-row"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-mark"))]), Js.list([])), Js.el(Js.text("span"), Js.object([("text", option)]), Js.list([]))]))
    })]))
  }

  private static func thumb(_ src: Value, _ label: Value, _ remove: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("thumb"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("thumb-button")), ("aria-label", label), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openPicture")), ("with", Js.list([src]))])]))]))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("thumb-picture")), ("src", src), ("alt", label)]), Js.list([]))])), remove]))
  }

  private static func thumbs(_ name: Value, _ attached: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("thumbs"))]), Js.list([Js.map(Js.get(attached, Js.text("pictures")), { (one: Value, index: Value) -> Value in
      return thumb(Js.get(one, Js.text("src")), Js.get(one, Js.text("name")), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("title", Js.get(words, Js.text("gifs.removeImage"))), ("aria-label", Js.get(words, Js.text("gifs.removeImage"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("dropPicture")), ("with", Js.list([name, index]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("common.remove"))])))
    }), Js.map(Js.get(attached, Js.text("gifs")), { (one: Value, unused1_: Value) -> Value in
      return thumb(Js.get(one, Js.text("src")), Js.get(words, Js.text("gifs.selectedImage")), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("title", Js.get(words, Js.text("gifs.removeImage"))), ("aria-label", Js.get(words, Js.text("gifs.removeImage"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("dropGif")), ("with", Js.list([name, Js.get(one, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("common.remove"))])))
    })]))
  }

  private static func extras(_ name: Value, _ attached: Value, _ words: Value) -> Value {
    return Js.list([Js.both(Js.either(Js.more(Js.get(Js.get(attached, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { Js.more(Js.get(Js.get(attached, Js.text("gifs")), Js.text("length")), Js.number(0.0)) }), { thumbs(name, attached, words) }), Js.both(Js.get(attached, Js.text("poll")), { Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([pollPreview(Js.get(attached, Js.text("poll"))), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("composer.pollAttached")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("dropPoll")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("common.remove"))]))]))])) }), Js.both(Js.get(attached, Js.text("preparing")), { Js.el(Js.text("div"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("loader"))), Js.get(words, Js.text("common.loading"))])) }), Js.both(Js.get(attached, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(attached, Js.text("trouble")), Js.text("note-red")) }), Js.both(Js.get(attached, Js.text("said")), { note(Js.get(ICONS(), Js.text("check")), Js.get(attached, Js.text("said")), Js.text("")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("disabled", Js.not(Js.get(attached, Js.text("free")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pickPictures")), ("with", Js.list([name]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("paperclip"))), Js.get(words, Js.text("composer.attachImagesLabel"))])), Js.both(Js.get(attached, Js.text("gallery")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("disabled", Js.not(Js.get(attached, Js.text("free")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openGallery")), ("with", Js.list([name]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("images"))), Js.get(words, Js.text("composer.gallery"))])) }), Js.both(Js.both(Js.get(attached, Js.text("polls")), { Js.not(Js.get(attached, Js.text("poll"))) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openPoll")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("poll"))), Js.get(words, Js.text("composer.pollLabel"))])) })])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(attached, Js.text("note")))]), Js.list([]))])
  }

  private static func aside(_ letter: Value, _ text: Value, _ look: Value, _ button: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.glue(Js.list([Js.text("note "), look])))]), Js.list([icon(letter), Js.el(Js.text("div"), Js.object([("class", Js.text("aside grow"))]), Js.list([Js.el(Js.text("p"), Js.object([("text", text)]), Js.list([])), button]))]))
  }

  private static func capsNote(_ name: Value, _ caps: Value, _ words: Value) -> Value {
    return (Js.same(caps, Js.text("loud")).truthy ? aside(Js.get(ICONS(), Js.text("capitals")), Js.get(words, Js.text("capsGuard.notice")), Js.text(""), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("lowerCaps")), ("with", Js.list([name]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("capitals"))), Js.get(words, Js.text("capsGuard.fix"))]))) : aside(Js.get(ICONS(), Js.text("check")), Js.get(words, Js.text("capsGuard.lowered")), Js.text(""), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("undoCaps")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("undo"))), Js.get(words, Js.text("capsGuard.undo"))]))))
  }

  private static func hintNote(_ given96_: Value, _ words: Value) -> Value {
    let from97_ = given96_
    let post = Js.get(from97_, Js.text("post"))
    let text = Js.get(from97_, Js.text("text"))
    let urgent = Js.get(from97_, Js.text("urgent"))
    return aside((urgent.truthy ? Js.get(ICONS(), Js.text("warning")) : Js.get(ICONS(), Js.text("lightbulb"))), text, (urgent.truthy ? Js.text("note-red") : Js.text("")), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("dismissHint")), ("with", Js.list([post]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("composerMessages.dismiss"))])))
  }

  private static func writeBox(_ given98_: Value, _ label: Value, _ state: Value) -> Value {
    let from99_ = given98_
    let name = Js.get(from99_, Js.text("name"))
    let text = Js.get(from99_, Js.text("text"))
    let count = Js.get(from99_, Js.text("count"))
    let full = Js.get(from99_, Js.text("full"))
    let why = Js.get(from99_, Js.text("trouble"))
    let report = Js.get(from99_, Js.text("report"))
    let plain = Js.get(from99_, Js.text("plain"))
    let attached = Js.get(from99_, Js.text("attached"))
    let names = Js.get(from99_, Js.text("names"))
    let caps = Js.get(from99_, Js.text("caps"))
    let hint = Js.get(from99_, Js.text("hint"))
    let template = Js.get(from99_, Js.text("template"))
    let emoji = Js.get(from99_, Js.text("emoji"))
    let saved = Js.get(from99_, Js.text("saved"))
    let restored = Js.get(from99_, Js.text("restored"))
    return Js.list([Js.both(hint, { hintNote(hint, Js.get(state, Js.text("words"))) }), Js.both(Js.both(Js.not(report), { Js.not(plain) }), { toolbar(Js.object([("name", name), ("emoji", emoji), ("saved", saved)]), state) }), Js.el(Js.text("textarea"), Js.object([("class", Js.text("box write-box")), ("name", name), ("aria-label", label), ("placeholder", label), ("data-paste", (Js.either(report, { plain }).truthy ? Js.text("") : Js.text("page"))), ("value", text), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([name]))])])), ("enter", Js.list([Js.object([("do", Js.text("send")), ("with", Js.list([name]))])]))]))]), Js.list([])), Js.both(Js.more(Js.get(names, Js.text("length")), Js.number(0.0)), { nameList(name, names, state) }), Js.both(restored, { Js.el(Js.text("div"), Js.object([("class", Js.text("answering"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), Js.el(Js.text("span"), Js.object([("class", Js.text("muted small grow")), ("text", restored)]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("tossDraft")), ("with", Js.list([name]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(Js.get(state, Js.text("words")), Js.text("drafts.discard"))]))])) }), Js.el(Js.text("p"), Js.object([("class", (full.truthy ? Js.text("small too-long") : Js.text("muted small"))), ("text", count)]), Js.list([])), Js.both(caps, { capsNote(name, caps, Js.get(state, Js.text("words"))) }), Js.both(template, { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("startOver")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("undo"))), Js.get(Js.get(state, Js.text("words")), Js.text("boardTemplates.reset"))]))])) }), Js.both(attached, { extras(name, attached, Js.get(state, Js.text("words"))) }), Js.both(Js.both(Js.get(state, Js.text("wide")), { Js.not(Js.get(state, Js.text("touch"))) }), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(Js.get(state, Js.text("words")), Js.text("composer.sendShortcut")))]), Js.list([])) }), Js.both(why, { note(Js.get(ICONS(), Js.text("warning")), why, Js.text("note-red")) })])
  }

  private static func sendButton(_ given100_: Value, _ letter: Value, _ label: Value, _ words: Value) -> Value {
    let from101_ = given100_
    let name = Js.get(from101_, Js.text("name"))
    let empty = Js.get(from101_, Js.text("empty"))
    let full = Js.get(from101_, Js.text("full"))
    let busy = Js.get(from101_, Js.text("busy"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.either(Js.either(empty, { full }), { busy })), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("send")), ("with", Js.list([name]))])]))]))]), Js.list([countIcon((busy.truthy ? Js.get(ICONS(), Js.text("loader")) : letter)), (busy.truthy ? Js.get(words, Js.text("common.loading")) : label)]))
  }

  private static func writingAbout(_ state: Value) -> Value {
    let from102_ = state
    let words = Js.get(from102_, Js.text("words"))
    let about = Js.get(from102_, Js.text("about"))
    let wide = Js.get(from102_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.both(Js.get(about, Js.text("report")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("shell.reportIntro")))]), Js.list([])) }), writeBox(about, Js.get(words, (Js.get(about, Js.text("report")).truthy ? Js.text("shell.reportReason") : Js.text("render.editPostLabel"))), state), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([sendButton(about, (Js.get(about, Js.text("report")).truthy ? Js.get(ICONS(), Js.text("flag")) : Js.get(ICONS(), Js.text("check"))), Js.get(words, (Js.get(about, Js.text("report")).truthy ? Js.text("shell.reportSend") : Js.text("common.save"))), words), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.cancel"))]))])), Js.both(Js.get(about, Js.text("report")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openOutside")), ("with", Js.list([Js.get(about, Js.text("removal"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("shield"))), Js.el(Js.text("p"), Js.object([("class", Js.text("small grow")), ("text", Js.get(words, Js.text("shell.reportTakeItDown")))]), Js.list([]))])) }), Js.both(Js.both(Js.get(about, Js.text("report")), { Js.get(about, Js.text("illegal")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openOutside")), ("with", Js.list([Js.get(about, Js.text("illegal"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("scale"))), Js.el(Js.text("p"), Js.object([("class", Js.text("small grow")), ("text", Js.get(words, Js.text("dsaReports.reason")))]), Js.list([]))])) })]))
  }

  private static func ASKING() -> Value {
    return Js.object([("undo", Js.get(ICONS(), Js.text("undo"))), ("block", Js.get(ICONS(), Js.text("ban"))), ("delete", Js.get(ICONS(), Js.text("trash")))])
  }

  private static func question(_ given103_: Value) -> Value {
    let from104_ = given103_
    let words = Js.get(from104_, Js.text("words"))
    let asking = Js.get(from104_, Js.text("asking"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", Js.get(asking, Js.text("title")))]), Js.list([heading(Js.get(ICONS(), Js.text("warning")), Js.get(asking, Js.text("title")), Js.text("panel-title")), Js.both(Js.get(asking, Js.text("body")), { Js.el(Js.text("p"), Js.object([("text", Js.get(asking, Js.text("body")))]), Js.list([])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button danger")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("yes")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ASKING(), Js.get(asking, Js.text("kind")))), Js.get(asking, Js.text("yes"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.cancel"))]))]))]))]))
  }

  private static func questions(_ given105_: Value) -> Value {
    let from106_ = given105_
    let words = Js.get(from106_, Js.text("words"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("forums"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("facts.title")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("facts.lede")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openOutside")), ("with", Js.list([HOME()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("account.answerThere"))]))]))]))
  }

  private static func replyBox(_ state: Value) -> Value {
    let from107_ = state
    let words = Js.get(from107_, Js.text("words"))
    let thread = Js.get(from107_, Js.text("thread"))
    let asked = Js.get(from107_, Js.text("asked"))
    let from108_ = thread
    let write = Js.get(from108_, Js.text("write"))
    return Js.el(Js.text("section"), Js.object([("id", Js.text("write")), ("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("reply")), Js.get(words, Js.text("common.reply")), Js.text("panel-title")), Js.both(asked, { questions(state) }), Js.both(Js.both(Js.not(asked), { Js.get(write, Js.text("to")) }), { Js.el(Js.text("div"), Js.object([("class", Js.text("answering"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("reply"))), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-name grow")), ("text", Js.get(write, Js.text("to")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("answer")), ("with", Js.list([Js.get(thread, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.cancel"))]))])) }), Js.both(Js.not(asked), { writeBox(write, Js.get(words, (Js.get(write, Js.text("to")).truthy ? Js.text("post.miniReplyPlaceholder") : Js.text("post.replyPlaceholder"))), state) }), Js.both(Js.get(write, Js.text("said")), { note(Js.get(ICONS(), Js.text("hourglass")), Js.get(write, Js.text("said")), Js.text("")) }), Js.both(Js.not(asked), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([sendButton(write, Js.get(ICONS(), Js.text("reply")), Js.get(words, Js.text("common.reply")), words)])) })]))
  }

  private static func suggested(_ given109_: Value) -> Value {
    let from110_ = given109_
    let words = Js.get(from110_, Js.text("words"))
    let thread = Js.get(from110_, Js.text("thread"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("suggestedTopics.title")), Js.text("panel-title")), Js.map(Js.get(thread, Js.text("suggested")), { (given111_: Value, unused1_: Value) -> Value in
      let from112_ = given111_
      let href = Js.get(from112_, Js.text("href"))
      let text = Js.get(from112_, Js.text("text"))
      let by = Js.get(from112_, Js.text("by"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("found")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("found-title")), ("text", text)]), Js.list([])), Js.both(by, { Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", by)]), Js.list([])) })]))]))
    })]))
  }

  private static func waitingReplies(_ given113_: Value) -> Value {
    let from114_ = given113_
    let words = Js.get(from114_, Js.text("words"))
    let thread = Js.get(from114_, Js.text("thread"))
    return Js.map(Js.get(thread, Js.text("waiting")), { (one: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide")), ("aria-label", Js.get(words, Js.text("offline.yourReply")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("marks"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("offline.yourReply")))]), Js.list([])), Js.both(Js.not(Js.get(one, Js.text("failed"))), { Js.el(Js.text("span"), Js.object([("class", Js.text("chip waiting-chip"))]), Js.list([countIcon((Js.get(one, Js.text("going")).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("hourglass")))), Js.get(one, Js.text("note"))])) })])), Js.both(Js.get(one, Js.text("failed")), { Js.el(Js.text("div"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("warning"))), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", Js.get(one, Js.text("note")))]), Js.list([]))])) }), Js.el(Js.text("p"), Js.object([("class", Js.text("words")), ("text", Js.get(one, Js.text("text")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("disabled", Js.get(one, Js.text("going"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("dropWaiting")), ("with", Js.list([Js.get(one, Js.text("key"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("offline.discard"))]))]))]))
    })
  }

  private static func pageTop(_ given115_: Value, _ letter: Value, _ title: Value) -> Value {
    let from116_ = given115_
    let words = Js.get(from116_, Js.text("words"))
    let room = Js.get(from116_, Js.text("room"))
    let deep = Js.get(from116_, Js.text("deep"))
    let rightToLeft = Js.get(from116_, Js.text("rightToLeft"))
    if Js.same(room, Js.text("phone")).truthy {
      return Js.nothing()
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("page-top"))]), Js.list([Js.both(Js.either(deep, { Js.same(room, Js.text("two")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("common.back"))), ("title", Js.get(words, Js.text("common.back"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("back")), ("with", Js.list([]))])]))]))]), Js.list([icon((rightToLeft.truthy ? Js.get(ICONS(), Js.text("forward")) : Js.get(ICONS(), Js.text("back"))))])) }), inRow(heading(letter, title, Js.text("page-heading"))), Js.both(Js.same(room, Js.text("three")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("common.close"))), ("title", Js.get(words, Js.text("common.close"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("closePosts")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("cross")))])) })]))
  }

  private static func page(_ state: Value) -> Value {
    let from117_ = state
    let words = Js.get(from117_, Js.text("words"))
    let thread = Js.get(from117_, Js.text("thread"))
    if Js.same(Js.get(thread, Js.text("status")), Js.text("loading")).truthy {
      return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
    }
    if Js.same(Js.get(thread, Js.text("status")), Js.text("gone")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", (Js.get(state, Js.text("wide")).truthy ? Js.text("code-404") : Js.text("code-404 code-404-narrow"))), ("aria-hidden", Js.text("true")), ("text", Js.text("404"))]), Js.list([])), Js.el(Js.text("h2"), Js.object([("class", Js.text("page-heading")), ("text", Js.get(words, Js.text("app.notFoundHeading")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("app.notFoundBody")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([HOME()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("home"))), Js.get(words, Js.text("app.notFoundHome"))]))]))]))
    }
    if Js.same(Js.get(thread, Js.text("status")), Js.text("failed")).truthy {
      return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", (Js.get(state, Js.text("copies")).truthy ? Js.get(words, Js.text("offline.notSaved")) : Js.get(thread, Js.text("message"))))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("post")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))])), Js.both(Js.different(Js.get(state, Js.text("room")), Js.text("three")), { savedCopies(state) })])
    }
    return Js.list([pageTop(state, Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("post.conversationTitle"))), Js.both(Js.get(thread, Js.text("copy")), { aside(Js.get(ICONS(), Js.text("history")), Js.get(thread, Js.text("copy")), Js.text(""), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("post")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))) }), card(Js.get(thread, Js.text("post")), Js.object([("index", Js.number(0.0)), ("toggle", Js.nothing()), ("opened", Js.no()), ("answers", Js.no()), ("fresh", Js.no())]), state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("tags.chipsLabel")))]), Js.list([Js.map(Js.get(thread, Js.text("tags")), { (given118_: Value, unused1_: Value) -> Value in
      let from119_ = given118_
      let label = Js.get(from119_, Js.text("label"))
      let href = Js.get(from119_, Js.text("href"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("post-tag")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("tag"))), label]))
    })])) }), conversation(state), waitingReplies(state), Js.both(Js.get(thread, Js.text("write")), { replyBox(state) }), Js.both(Js.more(Js.get(Js.get(thread, Js.text("suggested")), Js.text("length")), Js.number(0.0)), { suggested(state) })])
  }

  private static func postRow(_ post: Value, _ words: Value, _ pin: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("member-row"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("found grow")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("found-title two-lines")), ("text", Js.get(post, Js.text("text")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("marks"))]), Js.list([Js.both(Js.different(Js.get(post, Js.text("likes")), Js.nothing()), { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("thumbUp"))), Js.get(post, Js.text("likes"))])) }), Js.both(Js.get(post, Js.text("day")), { Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("text", Js.get(post, Js.text("day")))]), Js.list([])) })]))]))])), Js.both(pin, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pinPost")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("pin"))), Js.get(words, Js.text("profile.pinThread"))])) })]))
  }

  private static func memberButtons(_ given120_: Value) -> Value {
    let from121_ = given120_
    let words = Js.get(from121_, Js.text("words"))
    let profile = Js.get(from121_, Js.text("profile"))
    return Js.list([Js.both(Js.get(profile, Js.text("follow")), { Js.el(Js.text("button"), Js.object([("class", (Js.get(Js.get(profile, Js.text("follow")), Js.text("on")).truthy ? Js.text("button quiet chosen") : Js.text("button primary"))), ("disabled", Js.get(Js.get(profile, Js.text("follow")), Js.text("busy"))), ("aria-pressed", Js.get(Js.get(profile, Js.text("follow")), Js.text("on"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("followMember")), ("with", Js.list([Js.not(Js.get(Js.get(profile, Js.text("follow")), Js.text("on")))]))])]))]))]), Js.list([countIcon((Js.get(Js.get(profile, Js.text("follow")), Js.text("busy")).truthy ? Js.get(ICONS(), Js.text("loader")) : (Js.get(Js.get(profile, Js.text("follow")), Js.text("on")).truthy ? Js.get(ICONS(), Js.text("followed")) : Js.get(ICONS(), Js.text("newPerson"))))), Js.get(words, (Js.get(Js.get(profile, Js.text("follow")), Js.text("on")).truthy ? Js.text("follow.following") : Js.text("follow.follow")))])) }), Js.both(Js.get(profile, Js.text("blocks")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("blockMember")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("ban"))), Js.get(words, Js.text("common.block"))])) }), Js.both(Js.get(profile, Js.text("reports")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reportMember")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("flag"))), Js.get(words, Js.text("profile.reportProfile"))])) }), Js.both(Js.get(profile, Js.text("own")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openOutside")), ("with", Js.list([Js.text("/?settings")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("profileEditor.title"))])) })])
  }

  private static func memberTop(_ state: Value) -> Value {
    let from122_ = state
    let words = Js.get(from122_, Js.text("words"))
    let profile = Js.get(from122_, Js.text("profile"))
    let wide = Js.get(from122_, Js.text("wide"))
    let from123_ = profile
    let member = Js.get(from123_, Js.text("member"))
    let banner = Js.get(from123_, Js.text("banner"))
    let mood = Js.get(from123_, Js.text("mood"))
    let next = Js.get(from123_, Js.text("next"))
    let accent = Js.get(from123_, Js.text("accent"))
    return Js.el(Js.text("section"), Js.object([("class", (wide.truthy ? Js.text("member") : Js.text("member member-narrow"))), ("style", (accent.truthy ? Js.object([("borderColor", accent)]) : Js.nothing()))]), Js.list([tape(), Js.both(banner, { Js.el(Js.text("div"), Js.object([("class", Js.text("member-banner")), ("style", (Js.get(banner, Js.text("color")).truthy ? Js.object([("background", Js.get(banner, Js.text("color")))]) : Js.nothing()))]), Js.list([Js.both(Js.get(banner, Js.text("text")), { Js.el(Js.text("p"), Js.object([("class", Js.text("member-banner-text")), ("text", Js.get(banner, Js.text("text")))]), Js.list([])) })])) }), Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("member-head") : Js.text("member-head member-head-narrow")))]), Js.list([Js.el(Js.text("div"), Js.object([]), Js.list([avatar(member, Js.text("avatar-big")), Js.both(Js.get(member, Js.text("crowned")), { Js.el(Js.text("img"), Js.object([("class", Js.text("crown crown-big")), ("src", CROWN()), ("alt", Js.text(""))]), Js.list([])) })])), Js.el(Js.text("div"), Js.object([("class", Js.text("member-lines grow"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("marks"))]), Js.list([Js.el(Js.text("h1"), Js.object([("class", (wide.truthy ? Js.text("member-name") : Js.text("member-name member-name-narrow"))), ("text", Js.get(profile, Js.text("name")))]), Js.list([])), Js.both(Js.get(profile, Js.text("pronouns")), { Js.el(Js.text("span"), Js.object([("class", Js.text("muted")), ("text", Js.get(profile, Js.text("pronouns")))]), Js.list([])) })])), Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([chipsOf(Js.get(profile, Js.text("chips")))])), Js.both(mood, { Js.el(Js.text("p"), Js.object([("class", Js.text("words")), ("text", (Js.both(Js.get(mood, Js.text("emoji")), { Js.get(mood, Js.text("text")) }).truthy ? Js.glue(Js.list([Js.get(mood, Js.text("emoji")), Js.text(" "), Js.get(mood, Js.text("text"))])) : Js.either(Js.get(mood, Js.text("emoji")), { Js.get(mood, Js.text("text")) })))]), Js.list([])) })]))])), Js.both(Js.get(profile, Js.text("awaiting")), { note(Js.get(ICONS(), Js.text("hourglass")), Js.get(words, Js.text("profile.avatarAwaitingReview")), Js.text("")) }), Js.el(Js.text("p"), Js.object([("class", (Js.get(profile, Js.text("bio")).truthy ? Js.text("words body") : Js.text("muted"))), ("text", Js.either(Js.get(profile, Js.text("bio")), { Js.get(words, Js.text("profile.noBio")) }))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("poll-foot"))]), Js.list([Js.both(Js.get(profile, Js.text("counts")), { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chats"))), Js.get(profile, Js.text("counts"))])) }), Js.both(Js.get(profile, Js.text("joined")), { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("calendar"))), Js.get(profile, Js.text("joined"))])) })])), Js.both(next, { Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([(Js.get(Js.get(state, Js.text("fun")), Js.text("gold")).truthy ? Js.el(Js.text("span"), Js.object([("class", Js.text("icon in-button gold")), ("text", Js.get(ICONS(), Js.text("award")))]), Js.list([])) : countIcon(Js.get(ICONS(), Js.text("award")))), Js.get(next, Js.text("text"))])), Js.both(Js.get(next, Js.text("share")), { Js.el(Js.text("div"), Js.object([("class", Js.text("next-bar"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-fill")), ("style", Js.object([("width", Js.get(next, Js.text("share")))]))]), Js.list([]))])) })])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([memberButtons(state)]))]))
  }

  private static func social(_ given124_: Value) -> Value {
    let from125_ = given124_
    let name = Js.get(from125_, Js.text("name"))
    let handle = Js.get(from125_, Js.text("handle"))
    let href = Js.get(from125_, Js.text("href"))
    return (href.truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("social")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("link"))), Js.el(Js.text("span"), Js.object([("class", Js.text("muted")), ("text", name)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("text-link")), ("text", handle)]), Js.list([]))])) : Js.el(Js.text("div"), Js.object([("class", Js.text("social"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("person"))), Js.el(Js.text("span"), Js.object([("class", Js.text("muted")), ("text", name)]), Js.list([])), Js.el(Js.text("span"), Js.object([("text", handle)]), Js.list([]))])))
  }

  private static func memberLinks(_ given126_: Value) -> Value {
    let from127_ = given126_
    let title = Js.get(from127_, Js.text("title"))
    let open_ = Js.get(from127_, Js.text("open"))
    let all = Js.get(from127_, Js.text("all"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("fold")), ("aria-expanded", open_), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleLinks")), ("with", Js.list([Js.not(open_)]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("globe"))), Js.el(Js.text("span"), Js.object([("class", Js.text("grow bold")), ("text", title)]), Js.list([])), icon((open_.truthy ? Js.get(ICONS(), Js.text("up")) : Js.get(ICONS(), Js.text("down"))))])), Js.both(open_, { Js.el(Js.text("div"), Js.object([("class", Js.text("socials"))]), Js.list([Js.map(all, { (item0_: Value, item1_: Value) -> Value in
      return social(item0_)
    })])) })]))
  }

  private static func memberSummary(_ given128_: Value) -> Value {
    let from129_ = given128_
    let words = Js.get(from129_, Js.text("words"))
    let from130_ = Js.get(from129_, Js.text("profile"))
    let summary = Js.get(from130_, Js.text("summary"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("chart")), Js.get(words, Js.text("userSummary.title")), Js.text("panel-title")), Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(Js.get(summary, Js.text("stats")), { (given131_: Value, unused1_: Value) -> Value in
      let from132_ = given131_
      let label = Js.get(from132_, Js.text("label"))
      let count = Js.get(from132_, Js.text("count"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("stat"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("stat-count")), ("text", count)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", label)]), Js.list([]))]))
    })])), Js.map(Js.get(summary, Js.text("lists")), { (given133_: Value, unused1_: Value) -> Value in
      let from134_ = given133_
      let title = Js.get(from134_, Js.text("title"))
      let rows = Js.get(from134_, Js.text("rows"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("h3"), Js.object([("class", Js.text("bold")), ("text", title)]), Js.list([])), (Js.more(Js.get(rows, Js.text("length")), Js.number(0.0)).truthy ? Js.map(rows, { (row: Value, unused1_: Value) -> Value in
        return postRow(row, words, Js.no())
      }) : Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("userSummary.empty")))]), Js.list([])))]))
    }), Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("h3"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("userSummary.topBoards")))]), Js.list([])), Js.both(Js.same(Js.get(Js.get(summary, Js.text("boards")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("userSummary.empty")))]), Js.list([])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(Js.get(summary, Js.text("boards")), { (given135_: Value, unused1_: Value) -> Value in
      let from136_ = given135_
      let id = Js.get(from136_, Js.text("id"))
      let label = Js.get(from136_, Js.text("label"))
      let count = Js.get(from136_, Js.text("count"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("post-tag")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openBoard")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(boardIcon(id)), Js.glue(Js.list([label, Js.text(" ("), count, Js.text(")")]))]))
    })]))]))]))
  }

  private static func memberYear(_ given137_: Value) -> Value {
    let from138_ = given137_
    let words = Js.get(from138_, Js.text("words"))
    let from139_ = Js.get(from138_, Js.text("profile"))
    let year = Js.get(from139_, Js.text("year"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("calendar")), Js.get(year, Js.text("title")), Js.text("panel-title")), Js.both(Js.more(Js.get(Js.get(year, Js.text("years")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("rewind.yearsLabel")))]), Js.list([Js.map(Js.get(year, Js.text("years")), { (given140_: Value, unused1_: Value) -> Value in
      let from141_ = given140_
      let one = Js.get(from141_, Js.text("year"))
      let picked = Js.get(from141_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("view picked") : Js.text("view"))), ("aria-pressed", picked), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pickYear")), ("with", Js.list([one]))])]))]))]), Js.list([countIcon((picked.truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("calendar")))), Js.glue(Js.list([one]))]))
    })])) }), (Js.get(year, Js.text("empty")).truthy ? nothing(Js.get(ICONS(), Js.text("calendar")), Js.get(year, Js.text("empty"))) : Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(Js.get(year, Js.text("stats")), { (given142_: Value, unused1_: Value) -> Value in
      let from143_ = given142_
      let label = Js.get(from143_, Js.text("label"))
      let count = Js.get(from143_, Js.text("count"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("stat"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("stat-count")), ("text", count)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", label)]), Js.list([]))]))
    })])), Js.map(Js.get(year, Js.text("lines")), { (text: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("p"), Js.object([("text", text)]), Js.list([]))
    }), Js.both(Js.get(year, Js.text("best")), { Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("h3"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("rewind.topPost")))]), Js.list([])), postRow(Js.get(year, Js.text("best")), words, Js.no())])) })]))]))
  }

  private static func memberPosts(_ given144_: Value) -> Value {
    let from145_ = given144_
    let words = Js.get(from145_, Js.text("words"))
    let profile = Js.get(from145_, Js.text("profile"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("profile.threadsTitle")), Js.text("panel-title")), Js.both(Js.same(Js.get(profile, Js.text("postsStatus")), Js.text("loading")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("common.loading")))]), Js.list([])) }), Js.both(Js.same(Js.get(profile, Js.text("postsStatus")), Js.text("failed")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("profile.threadsLoadFailed")), Js.text("note-red")) }), Js.both(Js.both(Js.same(Js.get(profile, Js.text("postsStatus")), Js.text("ready")), { Js.same(Js.get(Js.get(profile, Js.text("posts")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("profile.threadsEmpty")))]), Js.list([])) }), Js.map(Js.get(profile, Js.text("posts")), { (post: Value, unused1_: Value) -> Value in
      return postRow(post, words, Js.get(post, Js.text("pins")))
    })]))
  }

  private static func wallNote(_ one: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", (Js.get(one, Js.text("pinned")).truthy ? Js.text("wall-note wall-pinned") : Js.text("wall-note")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("marks"))]), Js.list([Js.both(Js.get(one, Js.text("author")), { Js.el(Js.text("button"), Js.object([("class", Js.text("name name-link")), ("text", Js.get(Js.get(one, Js.text("author")), Js.text("name"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openMember")), ("with", Js.list([Js.get(Js.get(one, Js.text("author")), Js.text("name"))]))])]))]))]), Js.list([])) }), chipsOf(Js.get(one, Js.text("chips"))), Js.both(Js.get(one, Js.text("pinned")), { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon pinned")), ("text", Js.get(ICONS(), Js.text("pin")))]), Js.list([])), Js.get(words, Js.text("wall.pinned"))])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("title", Js.get(one, Js.text("full"))), ("text", Js.get(one, Js.text("ago")))]), Js.list([]))])), written(one, words), Js.both(Js.either(Js.get(one, Js.text("replies")), { Js.get(one, Js.text("pins")) }), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.both(Js.both(Js.get(one, Js.text("replies")), { Js.get(one, Js.text("author")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("wallReply")), ("with", Js.list([Js.get(Js.get(one, Js.text("author")), Js.text("name"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("reply"))), Js.get(words, Js.text("wall.reply"))])) }), Js.both(Js.get(one, Js.text("pins")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("wallPin")), ("with", Js.list([Js.get(one, Js.text("note")), Js.not(Js.get(one, Js.text("pinned")))]))])]))]))]), Js.list([countIcon((Js.get(one, Js.text("pinned")).truthy ? Js.get(ICONS(), Js.text("unpin")) : Js.get(ICONS(), Js.text("pin")))), Js.get(words, (Js.get(one, Js.text("pinned")).truthy ? Js.text("wall.unpin") : Js.text("wall.pin")))])) })])) })]))
  }

  private static func memberWall(_ state: Value) -> Value {
    let from146_ = state
    let words = Js.get(from146_, Js.text("words"))
    let profile = Js.get(from146_, Js.text("profile"))
    let asked = Js.get(from146_, Js.text("asked"))
    let from147_ = Js.get(profile, Js.text("wall"))
    let status = Js.get(from147_, Js.text("status"))
    let notes = Js.get(from147_, Js.text("notes"))
    let empty = Js.get(from147_, Js.text("empty"))
    let write = Js.get(from147_, Js.text("write"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("wall.title")), Js.text("panel-title")), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("wall.intro")))]), Js.list([])), Js.both(Js.both(write, { asked }), { questions(state) }), Js.both(Js.both(write, { Js.not(asked) }), { writeBox(write, Js.get(words, Js.text("wall.postLabel")), state) }), Js.both(Js.both(write, { Js.not(asked) }), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([sendButton(write, Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("wall.postButton")), words)])) }), Js.both(Js.same(status, Js.text("loading")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("common.loading")))]), Js.list([])) }), Js.both(Js.same(status, Js.text("failed")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("wall.loadFailed")), Js.text("note-red")) }), Js.both(Js.both(Js.same(status, Js.text("ready")), { Js.same(Js.get(notes, Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", empty)]), Js.list([])) }), Js.map(notes, { (one: Value, unused1_: Value) -> Value in
      return wallNote(one, words)
    })]))
  }

  private static func memberPage(_ state: Value) -> Value {
    let from148_ = state
    let words = Js.get(from148_, Js.text("words"))
    let profile = Js.get(from148_, Js.text("profile"))
    let from149_ = profile
    let status = Js.get(from149_, Js.text("status"))
    let closed = Js.get(from149_, Js.text("closed"))
    let pinned = Js.get(from149_, Js.text("pinned"))
    let banned = Js.get(from149_, Js.text("banned"))
    let links = Js.get(from149_, Js.text("links"))
    let summary = Js.get(from149_, Js.text("summary"))
    let fields = Js.get(from149_, Js.text("fields"))
    let title = pageTop(state, Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("common.profile")))
    if Js.same(status, Js.text("loading")).truthy {
      return Js.list([title, nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))])
    }
    if Js.same(status, Js.text("failed")).truthy {
      return Js.list([title, Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(profile, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("post")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))]))])
    }
    if closed.truthy {
      return Js.list([title, Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("lock")))]), Js.list([])), Js.el(Js.text("h2"), Js.object([("class", Js.text("heading")), ("text", Js.get(closed, Js.text("title")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(closed, Js.text("text")))]), Js.list([]))]))])
    }
    return Js.list([title, memberTop(state), Js.both(pinned, { Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("pin")), Js.get(words, Js.text("profile.pinnedTitle")), Js.text("panel-title")), postRow(pinned, words, Js.no()), Js.both(Js.get(profile, Js.text("pins")), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pinPost")), ("with", Js.list([Js.nothing()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("unpin"))), Js.get(words, Js.text("profile.unpinThread"))]))])) })])) }), Js.both(banned, { note(Js.get(ICONS(), Js.text("ban")), banned, Js.text("note-red")) }), Js.both(links, { memberLinks(links) }), Js.both(summary, { memberSummary(state) }), Js.both(Js.get(profile, Js.text("year")), { memberYear(state) }), Js.both(Js.more(Js.get(fields, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("userFields.profileTitle")), Js.text("panel-title")), Js.map(fields, { (given150_: Value, unused1_: Value) -> Value in
      let from151_ = given150_
      let label = Js.get(from151_, Js.text("label"))
      let value = Js.get(from151_, Js.text("value"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("found-text"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", label)]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("words")), ("text", value)]), Js.list([]))]))
    })])) }), memberPosts(state), Js.both(Js.get(profile, Js.text("wall")), { memberWall(state) })])
  }

  private static func memberCard(_ given152_: Value) -> Value {
    let from153_ = given152_
    let words = Js.get(from153_, Js.text("words"))
    let from154_ = Js.get(from153_, Js.text("card"))
    let status = Js.get(from154_, Js.text("status"))
    let member = Js.get(from154_, Js.text("member"))
    let chips = Js.get(from154_, Js.text("chips"))
    let why = Js.get(from154_, Js.text("note"))
    let bio = Js.get(from154_, Js.text("bio"))
    let joined = Js.get(from154_, Js.text("joined"))
    let count = Js.get(from154_, Js.text("posts"))
    let href = Js.get(from154_, Js.text("href"))
    let wide = Js.get(from153_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums card-window") : Js.text("forums")))]), Js.list([Js.both(Js.same(status, Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.different(status, Js.text("loading")), { Js.el(Js.text("div"), Js.object([("class", Js.text("marks"))]), Js.list([Js.both(member, { Js.el(Js.text("div"), Js.object([]), Js.list([avatar(member, Js.text("")), Js.both(Js.get(member, Js.text("crowned")), { Js.el(Js.text("img"), Js.object([("class", Js.text("crown")), ("src", CROWN()), ("alt", Js.text(""))]), Js.list([])) })])) }), chipsOf(chips)])) }), Js.both(why, { note(Js.get(ICONS(), Js.text("lock")), why, Js.text("")) }), Js.both(bio, { Js.el(Js.text("p"), Js.object([("class", Js.text("words")), ("text", bio)]), Js.list([])) }), Js.both(Js.either(joined, { count }), { Js.el(Js.text("div"), Js.object([("class", Js.text("poll-foot"))]), Js.list([Js.both(joined, { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("calendar"))), joined])) }), Js.both(count, { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chat"))), count])) })])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.both(Js.both(Js.same(status, Js.text("ready")), { Js.not(why) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("person"))), Js.get(words, Js.text("userCard.viewProfile"))])) }), closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func marked(_ part: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", (Js.get(part, Js.text("hit")).truthy ? Js.text("hit") : Js.text(""))), ("text", Js.get(part, Js.text("text")))]), Js.list([]))
  }

  private static func choices(_ given155_: Value) -> Value {
    let from156_ = given155_
    let kind = Js.get(from156_, Js.text("kind"))
    let label = Js.get(from156_, Js.text("label"))
    let all = Js.get(from156_, Js.text("all"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", label)]), Js.list([icon((Js.same(kind, Js.text("since")).truthy ? Js.get(ICONS(), Js.text("calendar")) : Js.get(ICONS(), Js.text("sort")))), Js.map(all, { (given157_: Value, unused1_: Value) -> Value in
      let from158_ = given157_
      let text = Js.get(from158_, Js.text("text"))
      let href = Js.get(from158_, Js.text("href"))
      let picked = Js.get(from158_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("view picked") : Js.text("view"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.both(picked, { countIcon(Js.get(ICONS(), Js.text("check"))) }), text]))
    })]))
  }

  private static func findBox(_ given159_: Value) -> Value {
    let from160_ = given159_
    let words = Js.get(from160_, Js.text("words"))
    let wanted = Js.get(from160_, Js.text("wanted"))
    let wide = Js.get(from160_, Js.text("wide"))
    let recent = Js.get(from160_, Js.text("recent"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("search")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("shell.searchLabel"))), ("placeholder", Js.get(words, Js.text("shell.searchPlaceholder"))), ("maxlength", Js.number(100.0)), ("value", wanted), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("search")]))])])), ("enter", Js.list([Js.object([("do", Js.text("search")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.both(Js.both(Js.both(wide, { recent }), { Js.not(Js.get(recent, Js.text("open"))) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button box-button")), ("aria-label", Js.get(words, Js.text("search.recentTitle"))), ("title", Js.get(words, Js.text("search.recentTitle"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("recent")]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("history")))])) }), Js.both(Js.not(wide), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary icon-button box-button")), ("aria-label", Js.get(words, Js.text("shell.search"))), ("title", Js.get(words, Js.text("shell.search"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("search")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("magnifier")))])) })]))
  }

  private static func lately(_ given161_: Value) -> Value {
    let from162_ = given161_
    let words = Js.get(from162_, Js.text("words"))
    let recent = Js.get(from162_, Js.text("recent"))
    return Js.both(Js.both(recent, { Js.get(recent, Js.text("open")) }), { Js.el(Js.text("section"), Js.object([("class", Js.text("names")), ("aria-label", Js.get(words, Js.text("search.recentTitle")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, Js.text("search.recentTitle"))])), Js.map(Js.get(recent, Js.text("all")), { (text: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("searchAgain")), ("with", Js.list([text]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("magnifier"))), Js.el(Js.text("span"), Js.object([("class", Js.text("grow recent-text")), ("text", text)]), Js.list([]))]))
    }), Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("forgetSearches")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("search.recentClear"))]))])) })
  }

  private static func found(_ letter: Value, _ title: Value, _ about: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("found"))]), Js.list([icon(letter), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([title, about]))]))
  }

  private static func foundReply(_ given163_: Value, _ words: Value) -> Value {
    let from164_ = given163_
    let where_ = Js.get(from164_, Js.text("where"))
    let parts = Js.get(from164_, Js.text("parts"))
    let href = Js.get(from164_, Js.text("href"))
    return Js.el(Js.text("article"), Js.object([("class", Js.text("panel"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("reply"))), where_])), Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("feed.openThread"))]))]))
  }

  private static func foundPerson(_ given165_: Value) -> Value {
    let from166_ = given165_
    let parts = Js.get(from166_, Js.text("parts"))
    let href = Js.get(from166_, Js.text("href"))
    let bio = Js.get(from166_, Js.text("bio"))
    return found(Js.get(ICONS(), Js.text("person")), Js.el(Js.text("button"), Js.object([("class", Js.text("found-title")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })]))])), Js.both(bio, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", bio)]), Js.list([])) }))
  }

  private static func foundPost(_ given167_: Value) -> Value {
    let from168_ = given167_
    let parts = Js.get(from168_, Js.text("parts"))
    let href = Js.get(from168_, Js.text("href"))
    let about = Js.get(from168_, Js.text("line"))
    return found(Js.get(ICONS(), Js.text("newspaper")), Js.el(Js.text("button"), Js.object([("class", Js.text("found-title")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", about)]), Js.list([])))
  }

  private static func everyWord(_ given169_: Value) -> Value {
    let from170_ = given169_
    let words = Js.get(from170_, Js.text("words"))
    let search = Js.get(from170_, Js.text("search"))
    return Js.list([Js.both(Js.not(Js.get(search, Js.text("asked"))), { note(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("search.fullHint")), Js.text("")) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.same(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, Js.text("search.fullEmpty"))) }), Js.both(Js.more(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([Js.map(Js.get(search, Js.text("found")), { (item0_: Value, item1_: Value) -> Value in
      return foundPost(item0_)
    })])) }), Js.both(Js.get(search, Js.text("hasMore")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("disabled", Js.get(search, Js.text("loadingMore"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadMore")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, (Js.get(search, Js.text("loadingMore")).truthy ? Js.text("common.loading") : Js.text("longPost.showMore")))])) })])
  }

  private static func quickly(_ state: Value) -> Value {
    let from171_ = state
    let words = Js.get(from171_, Js.text("words"))
    let search = Js.get(from171_, Js.text("search"))
    let foundPosts = Js.get(from171_, Js.text("foundPosts"))
    return Js.list([Js.both(Js.get(search, Js.text("replies")), { heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("feed.repliesTitle")), Js.text("heading")) }), Js.both(Js.get(search, Js.text("replies")), { (Js.get(Js.get(search, Js.text("replies")), Js.text("length")).truthy ? Js.map(Js.get(search, Js.text("replies")), { (one: Value, unused1_: Value) -> Value in
      return foundReply(one, words)
    }) : nothing(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("feed.noReplyMatches")))) }), Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([heading(Js.get(ICONS(), Js.text("people")), Js.get(words, Js.text("feed.peopleTitle")), Js.text("panel-title")), (Js.get(Js.get(search, Js.text("people")), Js.text("length")).truthy ? Js.map(Js.get(search, Js.text("people")), { (item0_: Value, item1_: Value) -> Value in
      return foundPerson(item0_)
    }) : Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("feed.noUserMatches")))]), Js.list([])))])), heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("feed.postsTitle")), Js.text("heading")), (Js.get(foundPosts, Js.text("length")).truthy ? Js.map(foundPosts, { (post: Value, index: Value) -> Value in
      return inList(post, index, state)
    }) : nothing(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("render.noPosts"))))])
  }

  private static func results(_ state: Value) -> Value {
    let from172_ = state
    let words = Js.get(from172_, Js.text("words"))
    let search = Js.get(from172_, Js.text("search"))
    return Js.list([Js.both(Js.get(state, Js.text("wide")), { Js.el(Js.text("div"), Js.object([("class", Js.text("page-top"))]), Js.list([inRow(heading(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, (Js.get(search, Js.text("full")).truthy ? Js.text("modules.label.search") : Js.text("feed.searchResults"))), Js.text("heading"))), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("common.close"))), ("title", Js.get(words, Js.text("common.close"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("closeSearch")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("cross")))]))])) }), Js.both(Js.get(search, Js.text("asked")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(search, Js.text("title")))]), Js.list([])) }), Js.both(Js.get(search, Js.text("asked")), { Js.map(Js.get(search, Js.text("choices")), { (item0_: Value, item1_: Value) -> Value in
      return choices(item0_)
    }) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.get(search, Js.text("full")) }), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(search, Js.text("classic"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("magnifier"))), Js.get(words, Js.text("search.fullClassic"))]))])) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(search, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("list")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))])) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("ready")), { (Js.get(search, Js.text("full")).truthy ? everyWord(state) : Js.both(Js.get(search, Js.text("asked")), { quickly(state) })) })])
  }

  private static func listedPost(_ given173_: Value, _ index: Value, _ words: Value) -> Value {
    let from174_ = given173_
    let id = Js.get(from174_, Js.text("id"))
    let text = Js.get(from174_, Js.text("text"))
    let board = Js.get(from174_, Js.text("board"))
    let boardLabel = Js.get(from174_, Js.text("boardLabel"))
    let boardIndex = Js.get(from174_, Js.text("boardIndex"))
    let by = Js.get(from174_, Js.text("by"))
    let answers = Js.get(from174_, Js.text("replies"))
    let likes = Js.get(from174_, Js.text("likes"))
    let day = Js.get(from174_, Js.text("day"))
    return Js.el(Js.text("article"), Js.object([("id", Js.glue(Js.list([Js.text("slip-"), id]))), ("class", Js.glue(Js.list([Js.text("slip "), Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pick")), ("with", Js.list([id]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("slip-top"))]), Js.list([scrap(board, boardIndex), Js.el(Js.text("span"), Js.object([("class", Js.text("slip-name")), ("text", Js.fallback(by, { Js.get(words, Js.text("render.removedAccount")) }))]), Js.list([])), Js.both(day, { Js.el(Js.text("span"), Js.object([("class", Js.text("slip-time")), ("text", day)]), Js.list([])) })])), Js.el(Js.text("p"), Js.object([("class", Js.text("slip-text")), ("text", text)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("slip-marks"))]), Js.list([Js.el(Js.text("span"), Js.object([("text", boardLabel)]), Js.list([])), Js.both(Js.different(likes, Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), likes) }), Js.both(Js.different(answers, Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("render.replies")), answers) })]))]))
  }

  private static func STAT_ICONS() -> Value {
    return Js.object([("threads", Js.get(ICONS(), Js.text("newspaper"))), ("posts", Js.get(ICONS(), Js.text("newspaper"))), ("replies", Js.get(ICONS(), Js.text("chats"))), ("reactionsReceived", Js.get(ICONS(), Js.text("smile"))), ("likesReceived", Js.get(ICONS(), Js.text("thumbUp"))), ("likesGiven", Js.get(ICONS(), Js.text("thumbUp")))])
  }

  private static func PLACE_LOOKS() -> Value {
    return Js.list([Js.text("place place-first"), Js.text("place place-second"), Js.text("place place-third")])
  }

  private static func listedPerson(_ given175_: Value) -> Value {
    let from176_ = given175_
    let name = Js.get(from176_, Js.text("name"))
    let href = Js.get(from176_, Js.text("href"))
    let rank = Js.get(from176_, Js.text("rank"))
    let stats = Js.get(from176_, Js.text("stats"))
    let score = Js.get(from176_, Js.text("score"))
    let joined = Js.get(from176_, Js.text("joined"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("slip person-row")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([(rank.truthy ? Js.el(Js.text("span"), Js.object([("class", Js.fallback(Js.get(PLACE_LOOKS(), Js.subtract(rank, Js.number(1.0))), { Js.text("place") })), ("text", Js.glue(Js.list([Js.text("#"), rank])))]), Js.list([])) : icon(Js.get(ICONS(), Js.text("person")))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("person-name")), ("text", name)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("slip-marks"))]), Js.list([Js.map(stats, { (stat: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("span"), Js.object([("class", Js.text("slip-count"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", Js.get(STAT_ICONS(), Js.get(stat, Js.text("name"))))]), Js.list([])), Js.el(Js.text("span"), Js.object([("text", Js.glue(Js.list([Js.get(stat, Js.text("count")), Js.text(" "), Js.get(stat, Js.text("label"))])))]), Js.list([]))]))
    })])), Js.both(joined, { Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("text", joined)]), Js.list([])) })])), Js.both(score, { Js.el(Js.text("div"), Js.object([("class", Js.text("score"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("stat-count")), ("text", Js.get(score, Js.text("count")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("text", Js.get(score, Js.text("label")))]), Js.list([]))])) })]))
  }

  private static func listBox(_ given177_: Value) -> Value {
    let from178_ = given177_
    let label = Js.get(from178_, Js.text("label"))
    let button = Js.get(from178_, Js.text("button"))
    let text = Js.get(from178_, Js.text("text"))
    let most = Js.get(from178_, Js.text("most"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("in-list")), ("type", Js.text("search")), ("aria-label", label), ("placeholder", label), ("maxlength", most), ("value", text), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("in-list")]))])])), ("enter", Js.list([Js.object([("do", Js.text("findInList")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary icon-button box-button")), ("aria-label", button), ("title", button), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("findInList")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("magnifier")))]))]))
  }

  private static func listRows(_ given179_: Value) -> Value {
    let from180_ = given179_
    let words = Js.get(from180_, Js.text("words"))
    let listed = Js.get(from180_, Js.text("listed"))
    return Js.list([Js.both(Js.get(listed, Js.text("empty")), { nothing(Js.get(LIST_ICONS(), Js.get(listed, Js.text("kind"))), Js.get(listed, Js.text("empty"))) }), Js.both(Js.more(Js.get(Js.get(listed, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(Js.get(listed, Js.text("tags")), { (given181_: Value, unused1_: Value) -> Value in
      let from182_ = given181_
      let label = Js.get(from182_, Js.text("label"))
      let href = Js.get(from182_, Js.text("href"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("post-tag post-tag-big")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("tag"))), label]))
    })])) }), Js.map(Js.get(listed, Js.text("posts")), { (one: Value, index: Value) -> Value in
      return listedPost(one, index, words)
    }), Js.map(Js.get(listed, Js.text("people")), { (one: Value, unused1_: Value) -> Value in
      return listedPerson(one)
    }), Js.both(Js.get(listed, Js.text("hasMore")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("disabled", Js.get(listed, Js.text("loadingMore"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadMore")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, (Js.get(listed, Js.text("loadingMore")).truthy ? Js.text("common.loading") : Js.text("longPost.showMore")))])) })])
  }

  private static func readingPage(_ text: Value, _ words: Value) -> Value {
    return Js.el(Js.text("article"), Js.object([("class", Js.text("card reading"))]), Js.list([Js.both(Js.get(text, Js.text("note")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(text, Js.text("note")), Js.text("")) }), Js.both(Js.get(text, Js.text("updated")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(text, Js.text("updated")))]), Js.list([])) }), Js.map(Js.get(text, Js.text("blocks")), { (one: Value, unused1_: Value) -> Value in
      return block(text, one, words)
    }), Js.both(Js.get(text, Js.text("post")), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(text, Js.text("post"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chat"))), Js.get(words, Js.text("publishedPage.discussion"))]))])) })]))
  }

  private static func readerPage(_ state: Value) -> Value {
    let from183_ = state
    let words = Js.get(from183_, Js.text("words"))
    let reader = Js.get(from183_, Js.text("reader"))
    return Js.list([pageTop(state, Js.get(LIST_ICONS(), Js.get(reader, Js.text("kind"))), Js.get(reader, Js.text("title"))), Js.both(Js.same(Js.get(reader, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(reader, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(reader, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("post")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))])) }), (Js.get(reader, Js.text("empty")).truthy ? nothing(Js.get(LIST_ICONS(), Js.get(reader, Js.text("kind"))), Js.get(reader, Js.text("empty"))) : Js.both(Js.get(reader, Js.text("text")), { readingPage(Js.get(reader, Js.text("text")), words) }))])
  }

  private static func listing(_ state: Value) -> Value {
    let from184_ = state
    let words = Js.get(from184_, Js.text("words"))
    let listed = Js.get(from184_, Js.text("listed"))
    return Js.list([Js.both(Js.get(state, Js.text("wide")), { Js.el(Js.text("div"), Js.object([("class", Js.text("page-top"))]), Js.list([inRow(heading(Js.get(LIST_ICONS(), Js.get(listed, Js.text("kind"))), Js.get(listed, Js.text("title")), Js.text("heading"))), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("common.close"))), ("title", Js.get(words, Js.text("common.close"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("closeList")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("cross")))]))])) }), Js.both(Js.get(listed, Js.text("find")), { listBox(Js.get(listed, Js.text("find"))) }), Js.both(Js.get(listed, Js.text("syntax")), { Js.el(Js.text("div"), Js.object([("class", Js.text("found-text"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("filter.help")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("code")), ("dir", Js.text("ltr")), ("text", Js.get(listed, Js.text("syntax")))]), Js.list([]))])) }), Js.map(Js.get(listed, Js.text("choices")), { (item0_: Value, item1_: Value) -> Value in
      return choices(item0_)
    }), Js.both(Js.get(listed, Js.text("points")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(listed, Js.text("points")))]), Js.list([])) }), Js.both(Js.get(listed, Js.text("ignored")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(listed, Js.text("ignored")), Js.text("")) }), Js.both(Js.same(Js.get(listed, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(listed, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(listed, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("list")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))])) }), Js.both(Js.same(Js.get(listed, Js.text("status")), Js.text("ready")), { listRows(state) }), Js.both(Js.get(listed, Js.text("members")), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.text("/users")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("people"))), Js.get(words, Js.text("userDirectory.allMembers"))]))])) })])
  }

  private static func savedTools(_ given185_: Value) -> Value {
    let from186_ = given185_
    let words = Js.get(from186_, Js.text("words"))
    let savedList = Js.get(from186_, Js.text("savedList"))
    return Js.both(savedList, { Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("feed.savedPrivate")))]), Js.list([])), Js.both(Js.get(savedList, Js.text("makes")), { Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("folders.filterLabel")))]), Js.list([Js.el(Js.text("button"), Js.object([("class", (Js.same(Js.get(savedList, Js.text("folder")), Js.nothing()).truthy ? Js.text("view picked") : Js.text("view"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SAVED()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("bookmarks"))), Js.get(words, Js.text("folders.allSaved"))])), Js.map(Js.get(savedList, Js.text("folders")), { (given187_: Value, unused1_: Value) -> Value in
      let from188_ = given187_
      let name = Js.get(from188_, Js.text("name"))
      let href = Js.get(from188_, Js.text("href"))
      let picked = Js.get(from188_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("view picked") : Js.text("view"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("folder"))), name]))
    }), Js.el(Js.text("button"), Js.object([("class", Js.text("view")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("newFolder")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("plus"))), Js.get(words, Js.text("folders.new"))]))])) }), Js.both(Js.get(savedList, Js.text("name")), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("renameFolder")), ("with", Js.list([Js.get(savedList, Js.text("folder"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("folders.rename"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("deleteFolder")), ("with", Js.list([Js.get(savedList, Js.text("folder"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("folders.delete"))]))])) }), Js.both(Js.different(Js.get(savedList, Js.text("find")), Js.nothing()), { Js.el(Js.text("input"), Js.object([("class", Js.text("box")), ("name", Js.text("in-saved")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("feed.savedSearchLabel"))), ("placeholder", Js.get(words, Js.text("feed.savedSearchLabel"))), ("maxlength", Js.number(100.0)), ("value", Js.get(savedList, Js.text("find"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("in-saved")]))])]))]))]), Js.list([])) })]) })
  }

  private static func folderWindow(_ given189_: Value) -> Value {
    let from190_ = given189_
    let words = Js.get(from190_, Js.text("words"))
    let naming = Js.get(from190_, Js.text("naming"))
    let wide = Js.get(from190_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("folders.namePrompt")))]), Js.list([])), Js.el(Js.text("input"), Js.object([("class", Js.text("box")), ("name", Js.text("folder")), ("type", Js.text("text")), ("aria-label", Js.get(words, Js.text("folders.namePrompt"))), ("maxlength", Js.number(40.0)), ("value", Js.get(naming, Js.text("text"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("folder")]))])])), ("enter", Js.list([Js.object([("do", Js.text("saveFolder")), ("with", Js.list([]))])]))]))]), Js.list([]))])), Js.both(Js.get(naming, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(naming, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.either(Js.get(naming, Js.text("busy")), { Js.not(Js.get(naming, Js.text("fits"))) })), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("saveFolder")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(naming, Js.text("busy")).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("check")))), Js.get(words, (Js.get(naming, Js.text("busy")).truthy ? Js.text("common.loading") : Js.text("common.save")))])), closeButton(Js.get(words, Js.text("common.cancel")))]))]))
  }

  private static func shelfWindow(_ given191_: Value) -> Value {
    let from192_ = given191_
    let words = Js.get(from192_, Js.text("words"))
    let shelf = Js.get(from192_, Js.text("shelf"))
    let wide = Js.get(from192_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.map(shelf, { (given193_: Value, unused1_: Value) -> Value in
      let from194_ = given193_
      let id = Js.get(from194_, Js.text("id"))
      let name = Js.get(from194_, Js.text("name"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("shelve")), ("with", Js.list([id]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("folder"))), name]))
    })])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([closeButton(Js.get(words, Js.text("common.cancel")))]))]))
  }

  private static func notice(_ given195_: Value, _ words: Value) -> Value {
    let from196_ = given195_
    let id = Js.get(from196_, Js.text("id"))
    let day = Js.get(from196_, Js.text("day"))
    let text = Js.get(from196_, Js.text("text"))
    let kind = Js.get(from196_, Js.text("kind"))
    let unread = Js.get(from196_, Js.text("unread"))
    let ago = Js.get(from196_, Js.text("ago"))
    let full = Js.get(from196_, Js.text("full"))
    return Js.list([Js.both(day, { Js.el(Js.text("h3"), Js.object([("class", Js.text("day")), ("text", day)]), Js.list([])) }), Js.el(Js.text("button"), Js.object([("class", (unread.truthy ? Js.text("notice notice-new") : Js.text("notice"))), ("aria-label", (unread.truthy ? Js.glue(Js.list([Js.get(words, Js.text("bell.unreadTag")), Js.text(", "), text])) : text)), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openNotice")), ("with", Js.list([id]))])]))]))]), Js.list([icon((Js.same(kind, Js.text("reply")).truthy ? Js.get(ICONS(), Js.text("reply")) : Js.get(ICONS(), Js.text("megaphone")))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", (unread.truthy ? Js.text("words bold") : Js.text("words"))), ("text", text)]), Js.list([])), Js.both(ago, { Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("title", full), ("text", ago)]), Js.list([])) })]))]))])
  }

  private static func notices(_ state: Value) -> Value {
    let from197_ = state
    let words = Js.get(from197_, Js.text("words"))
    let bell = Js.get(from197_, Js.text("bell"))
    if Js.same(Js.get(bell, Js.text("status")), Js.text("loading")).truthy {
      return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
    }
    if Js.same(Js.get(bell, Js.text("status")), Js.text("failed")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(bell, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("list")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))]))
    }
    if Js.not(Js.get(bell, Js.text("any"))).truthy {
      return nothing(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("bell.empty")))
    }
    return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("check")), ("aria-pressed", Js.get(bell, Js.text("unreadOnly"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchUnread")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (Js.get(bell, Js.text("unreadOnly")).truthy ? Js.text("check-box check-on") : Js.text("check-box")))]), Js.list([Js.both(Js.get(bell, Js.text("unreadOnly")), { icon(Js.get(ICONS(), Js.text("check"))) })])), Js.get(words, Js.text("bell.unreadOnly"))])), Js.both(Js.get(state, Js.text("unread")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("readAll")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("readAll"))), Js.get(words, Js.text("bell.markAllRead"))])) })])), Js.both(Js.same(Js.get(Js.get(bell, Js.text("rows")), Js.text("length")), Js.number(0.0)), { nothing(Js.get(ICONS(), Js.text("check")), Js.get(words, Js.text("bell.noUnread"))) }), Js.map(Js.get(bell, Js.text("rows")), { (row: Value, unused1_: Value) -> Value in
      return notice(row, words)
    })])
  }

  private static func bellTitle(_ given198_: Value, _ look: Value) -> Value {
    let from199_ = given198_
    let words = Js.get(from199_, Js.text("words"))
    return heading(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("bell.label")), look)
  }

  private static func settingButton(_ given200_: Value, _ busy: Value) -> Value {
    let from201_ = given200_
    let id = Js.get(from201_, Js.text("id"))
    let label = Js.get(from201_, Js.text("label"))
    let name = Js.get(from201_, Js.text("icon"))
    let look = Js.get(from201_, Js.text("look"))
    return Js.el(Js.text("button"), Js.object([("class", (Js.same(look, Js.text("primary")).truthy ? Js.text("button primary") : (Js.same(look, Js.text("danger")).truthy ? Js.text("button danger") : Js.text("button quiet")))), ("disabled", busy), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pressSetting")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), name)), label]))
  }

  private static func settingLine(_ given202_: Value) -> Value {
    let from203_ = given202_
    let kind = Js.get(from203_, Js.text("kind"))
    let name = Js.get(from203_, Js.text("name"))
    let label = Js.get(from203_, Js.text("label"))
    let help = Js.get(from203_, Js.text("help"))
    let most = Js.get(from203_, Js.text("most"))
    let value = Js.get(from203_, Js.text("value"))
    let sends = Js.get(from203_, Js.text("sends"))
    let placeholder = Js.get(from203_, Js.text("placeholder"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", label)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.both(Js.both(Js.same(kind, Js.text("color")), { value }), { Js.el(Js.text("div"), Js.object([("class", Js.text("swatch")), ("style", Js.object([("background", value)]))]), Js.list([])) }), Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", name), ("type", (Js.same(kind, Js.text("password")).truthy ? Js.text("password") : Js.text("text"))), ("aria-label", label), ("placeholder", Js.fallback(placeholder, { Js.text("") })), ("maxlength", most), ("value", value), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([name]))])])), ("enter", Js.list([Js.object([("do", Js.text("pressSetting")), ("with", Js.list([sends]))])]))]))]), Js.list([]))])), Js.both(help, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", help)]), Js.list([])) })]))
  }

  private static func settingText(_ given204_: Value) -> Value {
    let from205_ = given204_
    let kind = Js.get(from205_, Js.text("kind"))
    let name = Js.get(from205_, Js.text("name"))
    let label = Js.get(from205_, Js.text("label"))
    let help = Js.get(from205_, Js.text("help"))
    let value = Js.get(from205_, Js.text("value"))
    let placeholder = Js.get(from205_, Js.text("placeholder"))
    let bare = Js.get(from205_, Js.text("bare"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.both(Js.not(bare), { Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", label)]), Js.list([])) }), Js.el(Js.text("textarea"), Js.object([("class", (Js.same(kind, Js.text("code")).truthy ? Js.text("box write-box code") : Js.text("box write-box"))), ("name", name), ("aria-label", label), ("placeholder", Js.fallback(placeholder, { Js.text("") })), ("value", value), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([name]))])]))]))]), Js.list([])), Js.both(help, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", help)]), Js.list([])) })]))
  }

  private static func settingSwitch(_ given206_: Value, _ busy: Value) -> Value {
    let from207_ = given206_
    let id = Js.get(from207_, Js.text("id"))
    let label = Js.get(from207_, Js.text("label"))
    let on = Js.get(from207_, Js.text("on"))
    let help = Js.get(from207_, Js.text("help"))
    let off = Js.get(from207_, Js.text("off"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("check")), ("aria-pressed", on), ("disabled", Js.either(busy, { off })), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("flipSetting")), ("with", Js.list([id, Js.not(on)]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (on.truthy ? Js.text("check-box check-on") : Js.text("check-box")))]), Js.list([Js.both(on, { icon(Js.get(ICONS(), Js.text("check"))) })])), Js.el(Js.text("span"), Js.object([("class", Js.text("grow start")), ("text", label)]), Js.list([]))])), Js.both(help, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", help)]), Js.list([])) })]))
  }

  private static func settingChoice(_ given208_: Value, _ busy: Value) -> Value {
    let from209_ = given208_
    let id = Js.get(from209_, Js.text("id"))
    let label = Js.get(from209_, Js.text("label"))
    let options = Js.get(from209_, Js.text("options"))
    let help = Js.get(from209_, Js.text("help"))
    let adds = Js.get(from209_, Js.text("adds"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.both(label, { Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", label)]), Js.list([])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("views")), ("aria-label", Js.fallback(label, { Js.text("") }))]), Js.list([Js.map(options, { (given210_: Value, unused1_: Value) -> Value in
      let from211_ = given210_
      let value = Js.get(from211_, Js.text("value"))
      let name = Js.get(from211_, Js.text("label"))
      let picked = Js.get(from211_, Js.text("picked"))
      let color = Js.get(from211_, Js.text("color"))
      let letter = Js.get(from211_, Js.text("icon"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("view picked") : Js.text("view"))), ("aria-pressed", picked), ("disabled", busy), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("chooseSetting")), ("with", Js.list([id, value]))])]))]))]), Js.list([(color.truthy ? Js.el(Js.text("div"), Js.object([("class", Js.text("swatch swatch-small")), ("style", Js.object([("background", color)]))]), Js.list([])) : countIcon((letter.truthy ? Js.get(ICONS(), letter) : (picked.truthy ? Js.get(ICONS(), Js.text("check")) : (adds.truthy ? Js.get(ICONS(), Js.text("plus")) : Js.get(ICONS(), Js.text("box"))))))), name]))
    })])), Js.both(help, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", help)]), Js.list([])) })]))
  }

  private static func settingRow(_ given212_: Value, _ busy: Value) -> Value {
    let from213_ = given212_
    let name = Js.get(from213_, Js.text("icon"))
    let picture = Js.get(from213_, Js.text("picture"))
    let title = Js.get(from213_, Js.text("title"))
    let about = Js.get(from213_, Js.text("about"))
    let help = Js.get(from213_, Js.text("help"))
    let href = Js.get(from213_, Js.text("href"))
    let all = Js.get(from213_, Js.text("buttons"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("setting-row"))]), Js.list([(picture.truthy ? Js.el(Js.text("img"), Js.object([("class", Js.text("setting-picture")), ("src", picture), ("alt", Js.text(""))]), Js.list([])) : icon(Js.get(ICONS(), name))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([(href.truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("found-title")), ("text", title), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([])) : Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", title)]), Js.list([]))), Js.both(about, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", about)]), Js.list([])) }), Js.both(help, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", help)]), Js.list([])) })])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.map(all, { (one: Value, unused1_: Value) -> Value in
      return settingButton(one, busy)
    })]))]))
  }

  private static func settingItem(_ item: Value, _ busy: Value, _ given214_: Value) -> Value {
    let from215_ = given214_
    let words = Js.get(from215_, Js.text("words"))
    let me = Js.get(from215_, Js.text("me"))
    let from216_ = item
    let kind = Js.get(from216_, Js.text("kind"))
    let text = Js.get(from216_, Js.text("text"))
    let label = Js.get(from216_, Js.text("label"))
    if Js.same(kind, Js.text("text")).truthy {
      return Js.el(Js.text("p"), Js.object([("class", Js.fallback(Js.get(item, Js.text("look")), { Js.text("") })), ("text", text)]), Js.list([]))
    }
    if Js.same(kind, Js.text("title")).truthy {
      return Js.el(Js.text("h3"), Js.object([("class", Js.text("bold")), ("text", text)]), Js.list([]))
    }
    if Js.same(kind, Js.text("loading")).truthy {
      return Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("common.loading")))]), Js.list([]))
    }
    if Js.same(kind, Js.text("failed")).truthy {
      return aside(Js.get(ICONS(), Js.text("warning")), text, Js.text("note-red"), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("post")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))])))
    }
    if Js.same(kind, Js.text("warning")).truthy {
      return aside(Js.get(ICONS(), Js.text("warning")), text, Js.text(""), Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("swatch")), ("style", Js.object([("background", Js.get(item, Js.text("color")))]))]), Js.list([])), settingButton(Js.get(item, Js.text("button")), busy)])))
    }
    if Js.same(kind, Js.text("step")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", (Js.get(item, Js.text("done")).truthy ? Js.text("icon agreed") : Js.text("icon muted"))), ("text", (Js.get(item, Js.text("done")).truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("box"))))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", (Js.get(item, Js.text("done")).truthy ? Js.text("grow") : Js.text("grow muted"))), ("text", text)]), Js.list([]))]))
    }
    if Js.same(kind, Js.text("quote")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("quote"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("quote-strip"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("quote-text"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words")), ("text", text)]), Js.list([]))]))]))
    }
    if Js.same(kind, Js.text("switch")).truthy {
      return settingSwitch(item, busy)
    }
    if Js.same(kind, Js.text("choice")).truthy {
      return settingChoice(item, busy)
    }
    if Js.either(Js.same(kind, Js.text("text-box")), { Js.same(kind, Js.text("code")) }).truthy {
      return settingText(item)
    }
    if Js.same(kind, Js.text("buttons")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.map(Js.get(item, Js.text("buttons")), { (one: Value, unused1_: Value) -> Value in
        return settingButton(one, busy)
      })]))
    }
    if Js.same(kind, Js.text("row")).truthy {
      return settingRow(item, busy)
    }
    if Js.same(kind, Js.text("face")).truthy {
      return Js.both(me, { Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([avatar(me, Js.text("avatar-big")), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small grow")), ("text", text)]), Js.list([]))])) })
    }
    if Js.same(kind, Js.text("code-to-scan")).truthy {
      return Js.el(Js.text("img"), Js.object([("class", Js.text("to-scan")), ("src", Js.get(item, Js.text("address"))), ("alt", label)]), Js.list([]))
    }
    if Js.same(kind, Js.text("outside")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("title", Js.get(words, Js.text("account.answerThere"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openOutside")), ("with", Js.list([Js.get(item, Js.text("href"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("open"))), label]))]))
    }
    if Js.same(kind, Js.text("copy")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", label)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("code-block"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words code")), ("dir", Js.text("ltr")), ("text", text)]), Js.list([]))])), Js.both(Js.not(Js.get(item, Js.text("bare"))), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copySetting")), ("with", Js.list([text]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("copy"))), Js.get(words, Js.text("render.copyCode"))]))])) })]))
    }
    return settingLine(item)
  }

  private static func settingPanel(_ given217_: Value, _ state: Value) -> Value {
    let from218_ = given217_
    let name = Js.get(from218_, Js.text("icon"))
    let title = Js.get(from218_, Js.text("title"))
    let about = Js.get(from218_, Js.text("note"))
    let items = Js.get(from218_, Js.text("items"))
    let busy = Js.get(from218_, Js.text("busy"))
    let said = Js.get(from218_, Js.text("said"))
    let good = Js.get(from218_, Js.text("good"))
    return Js.el(Js.text("section"), Js.object([("class", (Js.get(state, Js.text("wide")).truthy ? Js.text("panel panel-wide") : Js.text("panel panel-wide panel-narrow"))), ("aria-label", title)]), Js.list([heading(Js.get(ICONS(), name), title, Js.text("panel-title")), Js.both(about, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", about)]), Js.list([])) }), Js.map(items, { (item: Value, unused1_: Value) -> Value in
      return settingItem(item, busy, state)
    }), Js.both(busy, { Js.el(Js.text("p"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("loader"))), Js.get(Js.get(state, Js.text("words")), Js.text("common.loading"))])) }), Js.both(said, { note((good.truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("warning"))), said, (good.truthy ? Js.text("") : Js.text("note-red"))) })]))
  }

  private static func modNotices(_ state: Value) -> Value {
    return Js.map(Js.get(state, Js.text("notices")), { (panel: Value, unused1_: Value) -> Value in
      return settingPanel(panel, state)
    })
  }

  private static func settingsPage(_ state: Value) -> Value {
    return Js.list([pageTop(state, Js.get(ICONS(), Js.get(Js.get(state, Js.text("group")), Js.text("icon"))), Js.get(Js.get(state, Js.text("group")), Js.text("title"))), Js.map(Js.get(Js.get(state, Js.text("group")), Js.text("panels")), { (panel: Value, unused1_: Value) -> Value in
      return settingPanel(panel, state)
    })])
  }

  private static func settingGroups(_ state: Value) -> Value {
    let from219_ = state
    let words = Js.get(from219_, Js.text("words"))
    let from220_ = Js.get(from219_, Js.text("settings"))
    let find = Js.get(from220_, Js.text("find"))
    let groups = Js.get(from220_, Js.text("groups"))
    let hits = Js.get(from220_, Js.text("found"))
    return Js.list([Js.both(Js.get(state, Js.text("wide")), { Js.el(Js.text("div"), Js.object([("class", Js.text("page-top"))]), Js.list([inRow(heading(Js.get(ICONS(), Js.text("sliders")), Js.get(words, Js.text("common.settings")), (Js.same(Js.get(state, Js.text("room")), Js.text("three")).truthy ? Js.text("pile-title") : Js.text("heading")))), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("common.close"))), ("title", Js.get(words, Js.text("common.close"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("back")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("cross")))]))])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([icon(Js.get(ICONS(), Js.text("magnifier"))), Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("find-setting")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("settings.filterLabel"))), ("placeholder", Js.get(words, Js.text("settings.filterLabel"))), ("maxlength", Js.number(60.0)), ("value", find), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("find-setting")]))])]))]))]), Js.list([]))])), Js.both(Js.both(hits, { Js.same(Js.get(hits, Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, Js.text("settings.filterEmpty"))) }), (hits.truthy ? Js.map(hits, { (given221_: Value, unused1_: Value) -> Value in
      let from222_ = given221_
      let group = Js.get(from222_, Js.text("group"))
      let name = Js.get(from222_, Js.text("icon"))
      let title = Js.get(from222_, Js.text("title"))
      let about = Js.get(from222_, Js.text("about"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("slip person-row")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openGroup")), ("with", Js.list([group]))])]))]))]), Js.list([icon(Js.get(ICONS(), name)), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold start")), ("text", title)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", about)]), Js.list([]))]))]))
    }) : Js.map(groups, { (given223_: Value, unused1_: Value) -> Value in
      let from224_ = given223_
      let key = Js.get(from224_, Js.text("key"))
      let name = Js.get(from224_, Js.text("icon"))
      let title = Js.get(from224_, Js.text("title"))
      let picked = Js.get(from224_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("slip person-row slip-open") : Js.text("slip person-row"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openGroup")), ("with", Js.list([key]))])]))]))]), Js.list([icon(Js.get(ICONS(), name)), Js.el(Js.text("span"), Js.object([("class", Js.text("grow bold start")), ("text", title)]), Js.list([])), icon((Js.get(state, Js.text("rightToLeft")).truthy ? Js.get(ICONS(), Js.text("back")) : Js.get(ICONS(), Js.text("forward"))))]))
    }))])
  }

  private static func online(_ given225_: Value) -> Value {
    let from226_ = given225_
    let words = Js.get(from226_, Js.text("words"))
    let here = Js.get(from226_, Js.text("online"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("online"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("online-title"))]), Js.list([icon(Js.get(ICONS(), Js.text("people"))), Js.el(Js.text("h2"), Js.object([("class", Js.text("bold grow")), ("text", Js.get(words, Js.text("online.heading")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("online-count")), ("text", Js.get(here, Js.text("count")))]), Js.list([]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("online-note")), ("text", Js.get(words, Js.text("online.note")))]), Js.list([])), Js.map(Js.get(here, Js.text("groups")), { (given227_: Value, unused1_: Value) -> Value in
      let from228_ = given227_
      let heading = Js.get(from228_, Js.text("heading"))
      let names = Js.get(from228_, Js.text("names"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("online-group"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", heading)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("online-names"))]), Js.list([Js.map(names, { (name: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("button"), Js.object([("class", Js.text("online-name")), ("text", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openMember")), ("with", Js.list([name]))])]))]))]), Js.list([]))
      })]))]))
    }), Js.both(Js.get(here, Js.text("more")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(here, Js.text("more")))]), Js.list([])) })]))
  }

  private static func footer(_ given229_: Value) -> Value {
    let from230_ = given229_
    let words = Js.get(from230_, Js.text("words"))
    let can = Js.get(from230_, Js.text("can"))
    let links = Js.get(from230_, Js.text("links"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("footer"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(words, Js.text("shell.footer")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("footer-links"))]), Js.list([Js.map(links, { (given231_: Value, unused1_: Value) -> Value in
      let from232_ = given231_
      let name = Js.get(from232_, Js.text("name"))
      let href = Js.get(from232_, Js.text("href"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("footer-link")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(FOOTER_ICONS(), name)), Js.el(Js.text("span"), Js.object([("class", Js.text("footer-word")), ("text", Js.get(words, Js.get(FOOTER_WORDS(), name)))]), Js.list([]))]))
    }), Js.both(Js.get(can, Js.text("feed")), { Js.el(Js.text("button"), Js.object([("class", Js.text("footer-link")), ("title", Js.get(words, Js.text("render.copyLink"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyFeed")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("rss"))), Js.el(Js.text("span"), Js.object([("class", Js.text("footer-word")), ("text", Js.text("RSS"))]), Js.list([]))])) })]))]))
  }

  private static func boardOf(_ given233_: Value) -> Value {
    let from234_ = given233_
    let boards = Js.get(from234_, Js.text("boards"))
    let board = Js.get(from234_, Js.text("board"))
    return Js.find(boards, { (given235_: Value, unused1_: Value) -> Value in
      let from236_ = given235_
      let id = Js.get(from236_, Js.text("id"))
      return Js.same(id, board)
    })
  }

  private static func newPost(_ given237_: Value, _ look: Value) -> Value {
    let from238_ = given237_
    let words = Js.get(from238_, Js.text("words"))
    let me = Js.get(from238_, Js.text("me"))
    let board = Js.get(from238_, Js.text("board"))
    return Js.both(me, { Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("button primary "), look]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("startPost")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.same(board, Js.text("suggestions")).truthy ? Js.get(ICONS(), Js.text("lightbulb")) : Js.get(ICONS(), Js.text("pen")))), Js.get(words, (Js.same(board, Js.text("suggestions")).truthy ? Js.text("composer.shareSuggestion") : Js.text("composer.startConversation")))])) })
  }

  private static func happened(_ state: Value) -> Value {
    return Js.list([modNotices(state), Js.both(Js.get(state, Js.text("said")), { note(Js.get(ICONS(), Js.text("check")), Js.get(state, Js.text("said")), Js.text("")) }), Js.both(Js.get(state, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(state, Js.text("trouble")), Js.text("note-red")) })])
  }

  private static func listName(_ state: Value) -> Value {
    let here = boardOf(state)
    if here.truthy {
      return Js.object([("letter", boardIcon(Js.get(here, Js.text("id")))), ("label", Js.get(here, Js.text("label")))])
    }
    if Js.get(state, Js.text("saved")).truthy {
      return Js.object([("letter", Js.get(ICONS(), Js.text("bookmarks"))), ("label", Js.get(Js.get(state, Js.text("words")), Js.text("nav.savedPosts")))])
    }
    return (Js.get(state, Js.text("mine")).truthy ? Js.object([("letter", Js.get(ICONS(), Js.text("list"))), ("label", Js.get(Js.get(state, Js.text("words")), Js.text("feed.myPosts")))]) : Js.object([("letter", Js.get(ICONS(), Js.text("activity"))), ("label", Js.get(Js.get(state, Js.text("words")), Js.text("feed.recentActivity")))]))
  }

  private static func LEVEL_ICONS() -> Value {
    return Js.object([("normal", Js.get(ICONS(), Js.text("bell"))), ("first", Js.get(ICONS(), Js.text("newspaper"))), ("watch", Js.get(ICONS(), Js.text("chats"))), ("mute", Js.get(ICONS(), Js.text("quietBell")))])
  }

  private static func watching(_ given239_: Value) -> Value {
    let from240_ = given239_
    let onBoard = Js.get(from240_, Js.text("onBoard"))
    let words = Js.get(from240_, Js.text("words"))
    let wide = Js.get(from240_, Js.text("wide"))
    let watch = Js.both(onBoard, { Js.get(onBoard, Js.text("watching")) })
    if Js.not(watch).truthy {
      return Js.nothing()
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("watching"))]), Js.list([Js.both(Js.get(watch, Js.text("level")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("aria-expanded", (Js.get(watch, Js.text("open")).truthy ? Js.text("true") : Js.text("false"))), ("disabled", Js.get(watch, Js.text("busy"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openWatching")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(watch, Js.text("busy")).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(LEVEL_ICONS(), Js.get(watch, Js.text("level"))))), Js.el(Js.text("span"), Js.object([("text", Js.glue(Js.list([Js.get(words, Js.text("boardWatch.label")), Js.text(" "), Js.get(watch, Js.text("name"))])))]), Js.list([])), countIcon((Js.get(watch, Js.text("open")).truthy ? Js.get(ICONS(), Js.text("up")) : Js.get(ICONS(), Js.text("down"))))])) }), Js.both(Js.get(watch, Js.text("open")), { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(Js.get(watch, Js.text("choices")), { (given241_: Value, unused1_: Value) -> Value in
      let from242_ = given241_
      let id = Js.get(from242_, Js.text("id"))
      let label = Js.get(from242_, Js.text("label"))
      let picked = Js.get(from242_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("view "), (picked.truthy ? Js.text("picked") : Js.text("")), Js.text(" "), (wide.truthy ? Js.text("") : Js.text("view-narrow"))]))), ("aria-pressed", (picked.truthy ? Js.text("true") : Js.text("false"))), ("disabled", Js.get(watch, Js.text("busy"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("watchBoard")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(Js.get(LEVEL_ICONS(), id)), label]))
    })])) }), Js.both(Js.get(watch, Js.text("said")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("role", Js.text("status")), ("text", Js.get(watch, Js.text("said")))]), Js.list([])) })]))
  }

  private static func tile(_ given243_: Value) -> Value {
    let from244_ = given243_
    let href = Js.get(from244_, Js.text("href"))
    let src = Js.get(from244_, Js.text("src"))
    let title = Js.get(from244_, Js.text("title"))
    let about = Js.get(from244_, Js.text("about"))
    let author = Js.get(from244_, Js.text("author"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("tile")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("tile-picture")), ("src", src), ("alt", about)]), Js.list([])), Js.both(title, { Js.el(Js.text("span"), Js.object([("class", Js.text("tile-title")), ("text", title)]), Js.list([])) }), Js.both(author, { Js.el(Js.text("span"), Js.object([("class", Js.text("tile-author")), ("text", author)]), Js.list([])) })]))
  }

  private static func showcase(_ given245_: Value) -> Value {
    let from246_ = given245_
    let onBoard = Js.get(from246_, Js.text("onBoard"))
    let words = Js.get(from246_, Js.text("words"))
    let gallery = Js.both(onBoard, { Js.get(onBoard, Js.text("gallery")) })
    if Js.not(gallery).truthy {
      return Js.nothing()
    }
    let from247_ = gallery
    let status = Js.get(from247_, Js.text("status"))
    let items = Js.get(from247_, Js.text("items"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("images")), Js.get(words, Js.text("traditions.galleryTitle")), Js.text("panel-title")), (Js.get(items, Js.text("length")).truthy ? Js.el(Js.text("div"), Js.object([("class", Js.text("tiles"))]), Js.list([Js.map(items, { (item: Value, unused1_: Value) -> Value in
      return tile(item)
    })])) : Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, (Js.same(status, Js.text("loading")).truthy ? Js.text("common.loading") : (Js.same(status, Js.text("failed")).truthy ? Js.text("traditions.galleryLoadFailed") : Js.text("traditions.galleryEmpty")))))]), Js.list([])))]))
  }

  private static func quietIdeas(_ given248_: Value) -> Value {
    let from249_ = given248_
    let onBoard = Js.get(from249_, Js.text("onBoard"))
    let words = Js.get(from249_, Js.text("words"))
    return Js.both(Js.both(onBoard, { Js.get(onBoard, Js.text("ideas")) }), { Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-wide"))]), Js.list([heading(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("quietBoard.title")), Js.text("bold")), Js.map(Js.get(onBoard, Js.text("ideas")), { (idea: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("div"), Js.object([("class", Js.text("list-item"))]), Js.list([Js.el(Js.text("span"), Js.object([("text", Js.text("•"))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", idea)]), Js.list([]))]))
    })])) })
  }

  private static func content(_ state: Value) -> Value {
    let from250_ = state
    let board = Js.get(from250_, Js.text("board"))
    let wide = Js.get(from250_, Js.text("wide"))
    if Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("profile")) }).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), (Js.get(state, Js.text("profile")).truthy ? memberPage(state) : page(state)), footer(state)]))
    }
    if Js.get(state, Js.text("reader")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), readerPage(state), footer(state)]))
    }
    if Js.get(state, Js.text("group")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), settingsPage(state), footer(state)]))
    }
    if Js.get(state, Js.text("settings")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), settingGroups(state), footer(state)]))
    }
    if Js.get(state, Js.text("search")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), Js.both(Js.not(wide), { Js.list([findBox(state), lately(state)]) }), results(state), footer(state)]))
    }
    if Js.get(state, Js.text("listed")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), listing(state), footer(state)]))
    }
    if Js.get(state, Js.text("bell")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), Js.both(wide, { bellTitle(state, Js.text("heading")) }), notices(state), footer(state)]))
    }
    let here = boardOf(state)
    let from251_ = listName(state)
    let letter = Js.get(from251_, Js.text("letter"))
    let label = Js.get(from251_, Js.text("label"))
    let own = Js.either(Js.get(state, Js.text("mine")), { Js.get(state, Js.text("saved")) })
    return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), Js.both(here, { note(boardIcon(Js.get(here, Js.text("id"))), Js.get(here, Js.text("blurb")), Js.text("")) }), watching(state), Js.both(Js.both(Js.not(here), { Js.not(own) }), { Js.el(Js.text("div"), Js.object([("class", Js.text("opening"))]), Js.list([hello(state), introduction(state), Js.both(wide, { door(state) }), greeting(state)])) }), Js.both(Js.not(wide), { newPost(state, Js.text("")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("list-top"))]), Js.list([inRow(heading(letter, label, (wide.truthy ? Js.text("heading") : Js.text("pile-title")))), Js.both(Js.both(Js.not(own), { Js.different(board, Js.text("suggestions")) }), { views(state) })])), showcase(state), savedTools(state), posts_(state), quietIdeas(state), footer(state)]))
  }

  private static func sideItem(_ letter: Value, _ label: Value, _ picked: Value, _ href: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("side-item side-picked") : Js.text("side-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon side-icon")), ("text", letter)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", label)]), Js.list([]))]))
  }

  private static func sideBell(_ given252_: Value, _ picked: Value) -> Value {
    let from253_ = given252_
    let words = Js.get(from253_, Js.text("words"))
    let unread = Js.get(from253_, Js.text("unread"))
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("side-item side-picked") : Js.text("side-item"))), ("aria-label", (unread.truthy ? Js.get(unread, Js.text("label")) : Js.get(words, Js.text("bell.label")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([BELL()]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon side-icon")), ("text", Js.get(ICONS(), Js.text("bell")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", Js.get(words, Js.text("shell.alertsShort")))]), Js.list([])), Js.both(unread, { Js.el(Js.text("span"), Js.object([("class", Js.text("badge")), ("text", Js.get(unread, Js.text("count")))]), Js.list([])) })]))
  }

  private static func scrap(_ id: Value, _ index: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.glue(Js.list([Js.text("scrap "), Js.get(SCRAPS(), Js.remainder(index, Js.get(SCRAPS(), Js.text("length"))))])))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon scrap-icon")), ("text", boardIcon(id))]), Js.list([]))]))
  }

  private static func sideBoard(_ given254_: Value, _ index: Value, _ picked: Value) -> Value {
    let from255_ = given254_
    let id = Js.get(from255_, Js.text("id"))
    let label = Js.get(from255_, Js.text("label"))
    let blurb = Js.get(from255_, Js.text("blurb"))
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("side-item side-picked") : Js.text("side-item"))), ("title", blurb), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openBoard")), ("with", Js.list([id]))])]))]))]), Js.list([scrap(id, index), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", label)]), Js.list([]))]))
  }

  private static func brand(_ given256_: Value) -> Value {
    let from257_ = given256_
    let words = Js.get(from257_, Js.text("words"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("brand")), ("aria-label", Js.glue(Js.list([Js.get(words, Js.text("shell.brand")), Js.text(", "), Js.get(words, Js.text("forums.title"))]))), ("title", Js.get(words, Js.text("forums.title"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("showForums")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("brand-mark"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("brand-letter")), ("text", Js.get(ICONS(), Js.text("mark")))]), Js.list([]))])), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", Js.get(words, Js.text("shell.brand")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon muted")), ("text", Js.get(ICONS(), Js.text("down")))]), Js.list([]))]))
  }

  private static func theme(_ given258_: Value) -> Value {
    let from259_ = given258_
    let words = Js.get(from259_, Js.text("words"))
    let dark = Js.get(from259_, Js.text("dark"))
    let name = Js.get(words, (dark.truthy ? Js.text("theme.switchToLight") : Js.text("theme.switchToDark")))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary icon-button")), ("aria-label", name), ("title", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchTheme")), ("with", Js.list([]))])]))]))]), Js.list([icon((dark.truthy ? Js.get(ICONS(), Js.text("moon")) : Js.get(ICONS(), Js.text("sun"))))]))
  }

  private static func sidebar(_ state: Value) -> Value {
    let from260_ = state
    let words = Js.get(from260_, Js.text("words"))
    let boards = Js.get(from260_, Js.text("boards"))
    let board = Js.get(from260_, Js.text("board"))
    let search = Js.get(from260_, Js.text("search"))
    let room = Js.get(from260_, Js.text("room"))
    let can = Js.get(from260_, Js.text("can"))
    let mine = Js.get(from260_, Js.text("mine"))
    let saved = Js.get(from260_, Js.text("saved"))
    let me = Js.get(from260_, Js.text("me"))
    let menu = Js.get(from260_, Js.text("menu"))
    let bell = Js.get(from260_, Js.text("bell"))
    let listed = Js.get(from260_, Js.text("listed"))
    let reader = Js.get(from260_, Js.text("reader"))
    let group = Js.get(from260_, Js.text("group"))
    let list = Js.both(Js.not(reader), { Js.either(Js.same(room, Js.text("three")), { Js.not(Js.either(Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("profile")) }), { group })) }) })
    let inFront = Js.both(Js.both(Js.both(Js.both(Js.not(search), { Js.not(bell) }), { Js.not(listed) }), { Js.not(Js.get(state, Js.text("settings"))) }), { list })
    return Js.el(Js.text("div"), Js.object([("class", Js.text("side"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("side-top"))]), Js.list([brand(state), findBox(state), lately(state), newPost(state, Js.text(""))])), Js.el(Js.text("nav"), Js.object([("class", Js.text("side-list")), ("aria-label", Js.get(words, Js.text("nav.browse")))]), Js.list([sideItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("feed.recentActivity")), Js.both(Js.both(Js.both(inFront, { Js.same(board, Js.nothing()) }), { Js.not(mine) }), { Js.not(saved) }), HOME()), Js.both(Js.get(can, Js.text("mine")), { sideItem(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.both(inFront, { mine }), Js.text("/mine")) }), Js.both(Js.both(me, { Js.get(can, Js.text("saved")) }), { sideItem(Js.get(ICONS(), Js.text("bookmarks")), Js.get(words, Js.text("nav.savedPosts")), Js.both(inFront, { saved }), SAVED()) }), Js.both(Js.get(can, Js.text("alerts")), { sideBell(state, Js.both(bell, { list })) }), Js.both(Js.more(Js.get(boards, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.object([("class", Js.text("side-title")), ("text", Js.get(words, Js.text("nav.boards")))]), Js.list([])) }), Js.map(boards, { (one: Value, index: Value) -> Value in
      return sideBoard(one, index, Js.both(inFront, { Js.same(board, Js.get(one, Js.text("id"))) }))
    }), Js.both(Js.more(Js.get(places(state), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.object([("class", Js.text("side-title")), ("text", Js.get(words, Js.text("nav.browse")))]), Js.list([])) }), Js.map(places(state), { (given261_: Value, unused1_: Value) -> Value in
      let from262_ = given261_
      let letter = Js.get(from262_, Js.text("icon"))
      let word = Js.get(from262_, Js.text("word"))
      let href = Js.get(from262_, Js.text("href"))
      let kind = Js.get(from262_, Js.text("kind"))
      return sideItem(letter, Js.get(words, word), (reader.truthy ? Js.same(Js.get(reader, Js.text("kind")), kind) : Js.isTruthy(Js.both(Js.both(listed, { list }), { Js.same(Js.get(listed, Js.text("kind")), kind) }))), href)
    }), Js.map(Js.get(state, Js.text("menuLinks")), { (given263_: Value, unused1_: Value) -> Value in
      let from264_ = given263_
      let label = Js.get(from264_, Js.text("label"))
      let href = Js.get(from264_, Js.text("href"))
      return sideItem(Js.get(ICONS(), Js.text("link")), label, Js.no(), href)
    }), Js.el(Js.text("button"), Js.object([("class", (Js.either(Js.get(state, Js.text("settings")), { group }).truthy ? Js.text("side-item side-picked") : Js.text("side-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openSettings")), ("with", Js.list([Js.text("")]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon side-icon")), ("text", Js.get(ICONS(), Js.text("sliders")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", Js.get(words, Js.text("common.settings")))]), Js.list([]))])), Js.both(Js.get(state, Js.text("online")), { Js.el(Js.text("div"), Js.object([("class", Js.text("side-online"))]), Js.list([online(state)])) })])), Js.el(Js.text("div"), Js.object([("class", Js.text("side-foot"))]), Js.list([(me.truthy ? Js.el(Js.text("button"), Js.object([("class", (Js.same(menu, Js.text("me")).truthy ? Js.text("side-item side-picked grow") : Js.text("side-item grow"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("me")]))])]))]))]), Js.list([avatar(me, Js.text("avatar-slip")), Js.el(Js.text("span"), Js.object([("class", Js.text("slip-name")), ("text", Js.get(me, Js.text("name")))]), Js.list([])), icon(Js.get(ICONS(), Js.text("up")))])) : Js.el(Js.text("button"), Js.object([("class", Js.text("button primary grow")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn"))]))), Js.both(Js.not(me), { theme(state) }), Js.both(Js.not(me), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("language.label"))), ("title", Js.get(words, Js.text("language.label"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("language")]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("languages")))])) })]))]))
  }

  private static func pile(_ state: Value) -> Value {
    let from265_ = state
    let board = Js.get(from265_, Js.text("board"))
    let search = Js.get(from265_, Js.text("search"))
    let here = boardOf(state)
    let from266_ = listName(state)
    let letter = Js.get(from266_, Js.text("letter"))
    let label = Js.get(from266_, Js.text("label"))
    if search.truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("pile"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("pile-list")), ("data-place", Js.get(state, Js.text("listPlace")))]), Js.list([results(state)]))]))
    }
    if Js.get(state, Js.text("listed")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("pile"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("pile-list")), ("data-place", Js.get(state, Js.text("listPlace")))]), Js.list([listing(state)]))]))
    }
    if Js.get(state, Js.text("settings")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("pile"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("pile-list")), ("data-place", Js.get(state, Js.text("listPlace")))]), Js.list([settingGroups(state)]))]))
    }
    if Js.get(state, Js.text("bell")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("pile"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("pile-top"))]), Js.list([bellTitle(state, Js.text("pile-title"))])), Js.el(Js.text("div"), Js.object([("class", Js.text("pile-list")), ("data-place", Js.get(state, Js.text("listPlace")))]), Js.list([notices(state)]))]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("pile"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("pile-top"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("list-top"))]), Js.list([inRow(heading(letter, label, Js.text("pile-title"))), Js.both(Js.both(Js.both(Js.not(Js.get(state, Js.text("mine"))), { Js.not(Js.get(state, Js.text("saved"))) }), { Js.different(board, Js.text("suggestions")) }), { views(state) })])), Js.both(here, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(here, Js.text("blurb")))]), Js.list([])) }), watching(state)])), Js.el(Js.text("div"), Js.object([("class", Js.text("pile-list")), ("data-place", Js.get(state, Js.text("listPlace")))]), Js.list([savedTools(state), posts_(state), quietIdeas(state)]))]))
  }

  private static func desk(_ state: Value) -> Value {
    let from267_ = state
    let room = Js.get(from267_, Js.text("room"))
    let profile = Js.get(from267_, Js.text("profile"))
    let reader = Js.get(from267_, Js.text("reader"))
    let thread = Js.either(Js.either(Js.either(Js.get(state, Js.text("thread")), { profile }), { reader }), { Js.get(state, Js.text("group")) })
    if Js.same(room, Js.text("two")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("desk"))]), Js.list([sidebar(state), Js.el(Js.text("main"), Js.object([("class", Js.text("page")), ("data-place", (thread.truthy ? Js.get(state, Js.text("pagePlace")) : Js.get(state, Js.text("listPlace"))))]), Js.list([content(state)]))]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("desk"))]), Js.list([sidebar(state), pile(state), Js.el(Js.text("main"), Js.object([("class", Js.text("page")), ("data-place", (thread.truthy ? Js.get(state, Js.text("pagePlace")) : Js.text("welcome")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([happened(state), (reader.truthy ? readerPage(state) : (Js.get(state, Js.text("group")).truthy ? settingsPage(state) : (profile.truthy ? memberPage(state) : (thread.truthy ? page(state) : Js.el(Js.text("div"), Js.object([("class", Js.text("opening"))]), Js.list([showcase(state), hello(state), introduction(state), door(state), greeting(state)])))))), footer(state)]))]))]))
  }

  private static func phoneTop(_ state: Value) -> Value {
    let from268_ = state
    let words = Js.get(from268_, Js.text("words"))
    let thread = Js.get(from268_, Js.text("thread"))
    let search = Js.get(from268_, Js.text("search"))
    let rightToLeft = Js.get(from268_, Js.text("rightToLeft"))
    let bell = Js.get(from268_, Js.text("bell"))
    let profile = Js.get(from268_, Js.text("profile"))
    let listed = Js.get(from268_, Js.text("listed"))
    let reader = Js.get(from268_, Js.text("reader"))
    let group = Js.get(from268_, Js.text("group"))
    if Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.not(thread), { Js.not(profile) }), { Js.not(reader) }), { Js.not(search) }), { Js.not(bell) }), { Js.not(listed) }), { Js.not(group) }), { Js.not(Js.get(state, Js.text("settings"))) }).truthy {
      return Js.el(Js.text("header"), Js.object([("class", Js.text("phone-top"))]), Js.list([brand(state), Js.el(Js.text("div"), Js.object([("class", Js.text("grow"))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("top-button")), ("aria-label", Js.get(words, Js.text("shell.search"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("startSearch")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon top-icon")), ("text", Js.get(ICONS(), Js.text("magnifier")))]), Js.list([]))]))]))
    }
    return Js.el(Js.text("header"), Js.object([("class", Js.text("phone-top"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("top-button")), ("aria-label", Js.get(words, Js.text("common.back"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("back")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon top-icon")), ("text", (rightToLeft.truthy ? Js.get(ICONS(), Js.text("forward")) : Js.get(ICONS(), Js.text("back"))))]), Js.list([]))])), Js.el(Js.text("h2"), Js.object([("class", Js.text("phone-title grow")), ("text", (reader.truthy ? Js.get(reader, Js.text("title")) : (group.truthy ? Js.get(group, Js.text("title")) : (Js.get(state, Js.text("settings")).truthy ? Js.get(words, Js.text("common.settings")) : (Js.both(Js.both(listed, { Js.not(thread) }), { Js.not(profile) }).truthy ? Js.get(listed, Js.text("title")) : Js.get(words, (profile.truthy ? Js.text("common.profile") : (thread.truthy ? Js.text("post.conversationTitle") : (bell.truthy ? Js.text("bell.label") : Js.text("shell.search"))))))))))]), Js.list([])), Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("top-button")), ("aria-label", Js.get(words, Js.text("threadActions.more"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(Js.get(thread, Js.text("post")), Js.text("id"))]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon top-icon")), ("text", Js.get(ICONS(), Js.text("dots")))]), Js.list([]))])) })]))
  }

  private static func chip(_ letter: Value, _ label: Value, _ picked: Value, _ id: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("tab picked") : Js.text("tab"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openBoard")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(letter), label]))
  }

  private static func strip(_ given269_: Value) -> Value {
    let from270_ = given269_
    let words = Js.get(from270_, Js.text("words"))
    let boards = Js.get(from270_, Js.text("boards"))
    let board = Js.get(from270_, Js.text("board"))
    let mine = Js.get(from270_, Js.text("mine"))
    let saved = Js.get(from270_, Js.text("saved"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("strip")), ("data-place", Js.text("boards")), ("aria-label", Js.get(words, Js.text("nav.boards")))]), Js.list([chip(Js.get(ICONS(), Js.text("activity")), Js.get(words, Js.text("feed.recentActivity")), Js.both(Js.both(Js.same(board, Js.nothing()), { Js.not(mine) }), { Js.not(saved) }), Js.nothing()), Js.map(boards, { (given271_: Value, unused1_: Value) -> Value in
      let from272_ = given271_
      let id = Js.get(from272_, Js.text("id"))
      let label = Js.get(from272_, Js.text("label"))
      return chip(boardIcon(id), label, Js.same(id, board), id)
    })]))
  }

  private static func barItem(_ letter: Value, _ label: Value, _ picked: Value, _ href: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("bar-item bar-picked") : Js.text("bar-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (picked.truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", letter)]), Js.list([])), label]))
  }

  private static func barMenu(_ letter: Value, _ label: Value, _ open_: Value, _ name: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("bar-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([name]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (open_.truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", letter)]), Js.list([])), label]))
  }

  private static func barBell(_ given273_: Value, _ picked: Value) -> Value {
    let from274_ = given273_
    let words = Js.get(from274_, Js.text("words"))
    let unread = Js.get(from274_, Js.text("unread"))
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("bar-item bar-picked") : Js.text("bar-item"))), ("aria-label", (unread.truthy ? Js.get(unread, Js.text("label")) : Js.get(words, Js.text("bell.label")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([BELL()]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (picked.truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("bar-bell"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", Js.get(ICONS(), Js.text("bell")))]), Js.list([])), Js.both(unread, { Js.el(Js.text("span"), Js.object([("class", Js.text("badge")), ("text", Js.get(unread, Js.text("count")))]), Js.list([])) })])), Js.get(words, Js.text("shell.alertsShort"))]))
  }

  private static func bar(_ state: Value) -> Value {
    let from275_ = state
    let words = Js.get(from275_, Js.text("words"))
    let board = Js.get(from275_, Js.text("board"))
    let search = Js.get(from275_, Js.text("search"))
    let menu = Js.get(from275_, Js.text("menu"))
    let can = Js.get(from275_, Js.text("can"))
    let me = Js.get(from275_, Js.text("me"))
    let mine = Js.get(from275_, Js.text("mine"))
    let saved = Js.get(from275_, Js.text("saved"))
    let bell = Js.get(from275_, Js.text("bell"))
    let list = Js.not(Js.either(Js.either(Js.either(Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("profile")) }), { Js.get(state, Js.text("reader")) }), { Js.get(state, Js.text("group")) }), { Js.get(state, Js.text("settings")) }))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("bar")), ("aria-label", Js.get(words, Js.text("shell.mobileNav")))]), Js.list([barItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("shell.home")), Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.same(board, Js.nothing()), { Js.not(mine) }), { Js.not(saved) }), { list }), { Js.not(search) }), { Js.not(bell) }), { Js.not(Js.get(state, Js.text("listed"))) }), HOME()), Js.el(Js.text("button"), Js.object([("class", (search.truthy ? Js.text("bar-item bar-picked") : Js.text("bar-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("startSearch")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (search.truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", Js.get(ICONS(), Js.text("magnifier")))]), Js.list([])), Js.get(words, Js.text("shell.search"))])), Js.both(Js.get(can, Js.text("alerts")), { barBell(state, Js.both(bell, { list })) }), (me.truthy ? barMenu(Js.get(ICONS(), Js.text("person")), Js.el(Js.text("span"), Js.object([("class", Js.text("bar-name")), ("text", Js.get(me, Js.text("name")))]), Js.list([])), Js.same(menu, Js.text("me")), Js.text("me")) : barItem(Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("shell.signIn")), Js.no(), SIGN_IN())), barMenu(Js.get(ICONS(), Js.text("dots")), Js.get(words, Js.text("nav.more")), Js.same(menu, Js.text("more")), Js.text("more"))]))
  }

  private static func phone(_ state: Value) -> Value {
    return Js.list([phoneTop(state), Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.both(Js.not(Js.get(state, Js.text("thread"))), { Js.not(Js.get(state, Js.text("profile"))) }), { Js.not(Js.get(state, Js.text("reader"))) }), { Js.not(Js.get(state, Js.text("search"))) }), { Js.not(Js.get(state, Js.text("bell"))) }), { Js.not(Js.get(state, Js.text("listed"))) }), { Js.not(Js.get(state, Js.text("settings"))) }), { Js.not(Js.get(state, Js.text("group"))) }), { Js.more(Js.get(Js.get(state, Js.text("boards")), Js.text("length")), Js.number(0.0)) }), { strip(state) }), Js.el(Js.text("main"), Js.object([("class", Js.text("page page-narrow")), ("data-place", (Js.either(Js.either(Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("profile")) }), { Js.get(state, Js.text("reader")) }), { Js.get(state, Js.text("group")) }).truthy ? Js.get(state, Js.text("pagePlace")) : Js.get(state, Js.text("listPlace"))))]), Js.list([content(state)])), bar(state)])
  }

  private static func menuLink(_ letter: Value, _ label: Value, _ href: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([icon(letter), label]))
  }

  private static func heldMark(_ held: Value, _ letter: Value, _ label: Value, _ name: Value, _ on: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("mark")), ("with", Js.list([Js.get(held, Js.text("id")), name, Js.not(on)]))])]))]))]), Js.list([icon(letter), label]))
  }

  private static func heldForm(_ held: Value, _ letter: Value, _ label: Value, _ kind: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openMore")), ("with", Js.list([kind, Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(letter), label]))
  }

  private static func heldItems(_ given276_: Value) -> Value {
    let from277_ = given276_
    let words = Js.get(from277_, Js.text("words"))
    let held = Js.get(from277_, Js.text("held"))
    let room = Js.get(from277_, Js.text("room"))
    return Js.list([Js.both(Js.not(Js.get(held, Js.text("open"))), { (Js.both(Js.same(room, Js.text("three")), { Js.not(Js.get(held, Js.text("reply"))) }).truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pick")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("render.openPost"))])) : menuLink(Js.get(ICONS(), Js.text("open")), Js.get(words, Js.text("render.openPost")), Js.get(held, Js.text("href")))) }), Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyLink")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("link"))), Js.get(words, (Js.get(held, Js.text("reply")).truthy ? Js.text("render.copyReplyLink") : Js.text("render.copyLink")))])), Js.both(Js.get(held, Js.text("share")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("share")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("share"))), Js.get(words, Js.text("share.button"))])) }), Js.both(Js.get(held, Js.text("card")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openQuoteCard")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("images"))), Js.get(words, Js.text("quotecard.action"))])) }), Js.both(Js.get(held, Js.text("quotes")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("quote")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("quoting"))), Js.get(words, Js.text("render.quote"))])) }), Js.both(Js.get(held, Js.text("words")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openPart")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("marker"))), Js.get(words, Js.text("part.title"))])) }), Js.both(Js.different(Js.get(held, Js.text("saved")), Js.nothing()), { heldMark(held, (Js.get(held, Js.text("saved")).truthy ? Js.get(ICONS(), Js.text("bookmarks")) : Js.get(ICONS(), Js.text("bookmark"))), Js.get(words, (Js.get(held, Js.text("saved")).truthy ? Js.text("render.unsavePost") : Js.text("render.savePost"))), Js.text("save"), Js.get(held, Js.text("saved"))) }), Js.both(Js.same(Js.get(held, Js.text("shelf")), Js.text("in")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openShelf")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("folder"))), Js.get(words, Js.text("folders.addTo"))])) }), Js.both(Js.same(Js.get(held, Js.text("shelf")), Js.text("out")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("unshelve")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("folder"))), Js.get(words, Js.text("folders.removeFrom"))])) }), Js.both(Js.different(Js.get(held, Js.text("follows")), Js.nothing()), { heldMark(held, (Js.get(held, Js.text("follows")).truthy ? Js.get(ICONS(), Js.text("quietBell")) : Js.get(ICONS(), Js.text("bell"))), Js.get(words, (Js.get(held, Js.text("follows")).truthy ? Js.text("render.unsubscribe") : Js.text("render.subscribe"))), Js.text("follow"), Js.get(held, Js.text("follows"))) }), Js.both(Js.different(Js.get(held, Js.text("muted")), Js.nothing()), { heldMark(held, Js.get(ICONS(), Js.text("mute")), Js.get(words, (Js.get(held, Js.text("muted")).truthy ? Js.text("render.unmuteThread") : Js.text("render.muteThread"))), Js.text("mute"), Js.get(held, Js.text("muted"))) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("reminds")), { heldForm(held, Js.get(ICONS(), Js.text("clock")), Js.get(words, Js.text("bookmarkReminder.label")), Js.text("remind")) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("unpins")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("unpinForMe")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("unpin"))), Js.get(words, Js.text("pinOptions.clear"))])) }), Js.both(Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("wikiEdits")), { Js.not(Js.get(held, Js.text("edits"))) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("edit")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("wiki.edit"))])) }), Js.both(Js.different(Js.get(Js.get(held, Js.text("more")), Js.text("wiki")), Js.nothing()), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("makeWiki")), ("with", Js.list([Js.get(held, Js.text("id")), Js.not(Js.get(Js.get(held, Js.text("more")), Js.text("wiki")))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("people"))), Js.get(words, (Js.get(Js.get(held, Js.text("more")), Js.text("wiki")).truthy ? Js.text("wiki.unmake") : Js.text("wiki.make")))])) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("tags")), { heldForm(held, Js.get(ICONS(), Js.text("tag")), Js.get(words, Js.text("tags.chipsLabel")), Js.text("tags")) }), Js.both(Js.different(Js.get(Js.get(held, Js.text("more")), Js.text("link")), Js.nothing()), { heldForm(held, Js.get(ICONS(), Js.text("globe")), Js.get(words, (Js.get(Js.get(held, Js.text("more")), Js.text("link")).truthy ? Js.text("featuredLink.change") : Js.text("featuredLink.add"))), Js.text("link")) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("makesPolicy")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("changePolicy")), ("with", Js.list([Js.text("start"), Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("scroll"))), Js.get(words, Js.text("policy.make"))])) }), Js.both(Js.get(Js.get(held, Js.text("more")), Js.text("publishes")), { heldForm(held, Js.get(ICONS(), Js.text("page")), Js.get(words, Js.text("publishedPage.publish")), Js.text("slug")) }), Js.both(Js.get(held, Js.text("edits")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("edit")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("render.editPost"))])) }), Js.both(Js.get(held, Js.text("deletes")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("delete")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, (Js.get(held, Js.text("reply")).truthy ? Js.text("render.deleteReply") : Js.text("render.deleteThread")))])) }), Js.both(Js.get(held, Js.text("reports")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("report")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("flag"))), Js.get(words, Js.text("render.reportPost"))])) }), Js.both(Js.get(held, Js.text("profile")), { menuLink(Js.get(ICONS(), Js.text("person")), Js.glue(Js.list([Js.get(words, Js.text("userCard.viewProfile")), Js.text(" ("), Js.get(held, Js.text("name")), Js.text(")")])), Js.get(held, Js.text("profile"))) })])
  }

  private static func languages(_ given278_: Value) -> Value {
    let from279_ = given278_
    let all = Js.get(from279_, Js.text("languages"))
    let language = Js.get(from279_, Js.text("language"))
    return Js.map(all, { (given280_: Value, unused1_: Value) -> Value in
      let from281_ = given280_
      let code = Js.get(from281_, Js.text("code"))
      let name = Js.get(from281_, Js.text("name"))
      return Js.el(Js.text("button"), Js.object([("class", (Js.same(code, language).truthy ? Js.text("menu-item picked") : Js.text("menu-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("setLanguage")), ("with", Js.list([code]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon side-icon")), ("text", (Js.same(code, language).truthy ? Js.get(ICONS(), Js.text("check")) : Js.text("")))]), Js.list([])), name]))
    })
  }

  private static func settings(_ given282_: Value) -> Value {
    let from283_ = given282_
    let words = Js.get(from283_, Js.text("words"))
    let dark = Js.get(from283_, Js.text("dark"))
    return Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openSettings")), ("with", Js.list([Js.text("")]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("sliders"))), Js.get(words, Js.text("common.settings"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchTheme")), ("with", Js.list([]))])]))]))]), Js.list([icon((dark.truthy ? Js.get(ICONS(), Js.text("moon")) : Js.get(ICONS(), Js.text("sun")))), Js.get(words, (dark.truthy ? Js.text("theme.switchToLight") : Js.text("theme.switchToDark")))])), Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("language")]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("languages"))), Js.get(words, Js.text("language.label"))]))])
  }

  private static func more(_ state: Value) -> Value {
    let from284_ = state
    let words = Js.get(from284_, Js.text("words"))
    let can = Js.get(from284_, Js.text("can"))
    return Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("showForums")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("globe"))), Js.get(words, Js.text("forums.title"))])), Js.both(Js.get(can, Js.text("mine")), { menuLink(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.text("/mine")) }), Js.both(Js.both(Js.get(state, Js.text("me")), { Js.get(can, Js.text("saved")) }), { menuLink(Js.get(ICONS(), Js.text("bookmarks")), Js.get(words, Js.text("nav.savedPosts")), SAVED()) }), Js.map(places(state), { (given285_: Value, unused1_: Value) -> Value in
      let from286_ = given285_
      let letter = Js.get(from286_, Js.text("icon"))
      let word = Js.get(from286_, Js.text("word"))
      let href = Js.get(from286_, Js.text("href"))
      return menuLink(letter, Js.get(words, word), href)
    }), Js.map(Js.get(state, Js.text("menuLinks")), { (given287_: Value, unused1_: Value) -> Value in
      let from288_ = given287_
      let label = Js.get(from288_, Js.text("label"))
      let href = Js.get(from288_, Js.text("href"))
      return menuLink(Js.get(ICONS(), Js.text("link")), label, href)
    }), settings(state), Js.both(Js.get(state, Js.text("online")), { online(state) })])
  }

  private static func own(_ given289_: Value) -> Value {
    let from290_ = given289_
    let words = Js.get(from290_, Js.text("words"))
    let me = Js.get(from290_, Js.text("me"))
    let can = Js.get(from290_, Js.text("can"))
    let wide = Js.get(from290_, Js.text("wide"))
    let dark = Js.get(from290_, Js.text("dark"))
    return Js.list([menuLink(Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("userCard.viewProfile")), Js.get(me, Js.text("href"))), Js.both(Js.get(can, Js.text("mine")), { menuLink(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.text("/mine")) }), Js.both(Js.get(can, Js.text("saved")), { menuLink(Js.get(ICONS(), Js.text("bookmarks")), Js.get(words, Js.text("nav.savedPosts")), SAVED()) }), Js.both(wide, { settings(Js.object([("words", words), ("dark", dark)])) }), Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("signOut")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("logout"))), Js.get(words, Js.text("common.signOut"))]))])
  }

  private static func sheet(_ letter: Value, _ title: Value, _ items: Value) -> Value {
    return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("dim")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("section"), Js.object([("class", Js.text("sheet")), ("aria-label", title), ("data-enter", Js.text("rise"))]), Js.list([tape(), heading(letter, title, Js.text("sheet-title")), Js.el(Js.text("div"), Js.object([("class", Js.text("sheet-list"))]), Js.list([items]))]))])
  }

  private static func sideMenu(_ title: Value, _ items: Value) -> Value {
    return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("veil")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])])), ("contextmenu", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("menu menu-side")), ("aria-label", title)]), Js.list([items]))])
  }

  private static func menus(_ state: Value) -> Value {
    let from291_ = state
    let words = Js.get(from291_, Js.text("words"))
    let menu = Js.get(from291_, Js.text("menu"))
    let held = Js.get(from291_, Js.text("held"))
    let wide = Js.get(from291_, Js.text("wide"))
    let me = Js.get(from291_, Js.text("me"))
    if Js.not(wide).truthy {
      if held.truthy {
        return sheet(Js.get(ICONS(), Js.text("dots")), Js.fallback(Js.get(held, Js.text("name")), { Js.get(words, Js.text("threadActions.more")) }), heldItems(state))
      }
      if Js.both(Js.same(menu, Js.text("me")), { me }).truthy {
        return sheet(Js.get(ICONS(), Js.text("person")), Js.get(me, Js.text("name")), own(state))
      }
      if Js.same(menu, Js.text("more")).truthy {
        return sheet(Js.get(ICONS(), Js.text("dots")), Js.get(words, Js.text("nav.more")), more(state))
      }
      return Js.both(Js.same(menu, Js.text("language")), { sheet(Js.get(ICONS(), Js.text("languages")), Js.get(words, Js.text("language.label")), languages(state)) })
    }
    if held.truthy {
      return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("veil")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])])), ("contextmenu", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("menu")), ("data-at", Js.text("mouse"))]), Js.list([heldItems(state)]))])
    }
    if Js.both(Js.same(menu, Js.text("me")), { me }).truthy {
      return sideMenu(Js.get(me, Js.text("name")), own(state))
    }
    return Js.both(Js.same(menu, Js.text("language")), { sideMenu(Js.get(words, Js.text("language.label")), languages(state)) })
  }

  private static func warning(_ given292_: Value) -> Value {
    let from293_ = given292_
    let words = Js.get(from293_, Js.text("words"))
    let leaving = Js.get(from293_, Js.text("leaving"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", Js.get(words, Js.text("safety.linkWarningTitle")))]), Js.list([heading(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("safety.linkWarningTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.object([("text", Js.get(words, Js.text("safety.linkWarningBody")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("code-block"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("code bold")), ("text", leaving)]), Js.list([]))])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("back"))), Js.get(words, Js.text("safety.linkWarningBack"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button danger")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goOn")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("warning"))), Js.get(words, Js.text("safety.linkWarningContinue"))]))]))]))]))
  }

  private static func lightbox(_ given294_: Value) -> Value {
    let from295_ = given294_
    let words = Js.get(from295_, Js.text("words"))
    let picture = Js.get(from295_, Js.text("picture"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("cover-picture")), ("src", picture), ("alt", Js.get(words, Js.text("shell.lightbox"))), ("data-fit", Js.text("whole")), ("data-gif", Js.get(words, Js.text("chat.gifAlt")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))]))]))
  }

  private static func MORE_KEYS() -> Value {
    return Js.list([Js.object([("keys", Js.list([Js.text("Ctrl / ⌘"), Js.text("1 – 8")])), ("word", Js.text("nav.boards"))]), Js.object([("keys", Js.list([Js.text("↑"), Js.text("↓")])), ("word", Js.text("feed.postsTitle"))]), Js.object([("keys", Js.list([Js.text("Ctrl / ⌘"), Js.text("N")])), ("word", Js.text("composer.startConversation"))]), Js.object([("keys", Js.list([Js.text("Ctrl / ⌘"), Js.text("F")])), ("word", Js.text("shell.search"))]), Js.object([("keys", Js.list([Js.text("F5")])), ("word", Js.text("app.reload"))]), Js.object([("keys", Js.list([Js.text("Alt"), Js.text("←")])), ("word", Js.text("common.back"))]), Js.object([("keys", Js.list([Js.text("Ctrl / ⌘"), Js.text("W")])), ("word", Js.text("common.close"))])])
  }

  private static func shortcuts(_ given296_: Value) -> Value {
    let from297_ = given296_
    let words = Js.get(from297_, Js.text("words"))
    let help = Js.get(from297_, Js.text("help"))
    let keysOn = Js.get(from297_, Js.text("keysOn"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", Js.get(words, Js.text("shortcuts.title")))]), Js.list([heading(Js.get(ICONS(), Js.text("keyboard")), Js.get(words, Js.text("shortcuts.title")), Js.text("panel-title")), Js.map(help, { (given298_: Value, unused1_: Value) -> Value in
      let from299_ = given298_
      let key = Js.get(from299_, Js.text("key"))
      let text = Js.get(from299_, Js.text("text"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.both(key, { Js.el(Js.text("span"), Js.object([("class", Js.text("key")), ("text", key)]), Js.list([])) }), Js.el(Js.text("span"), Js.object([("text", text)]), Js.list([]))]))
    }), Js.map(MORE_KEYS(), { (given300_: Value, unused1_: Value) -> Value in
      let from301_ = given300_
      let keys = Js.get(from301_, Js.text("keys"))
      let word = Js.get(from301_, Js.text("word"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(keys, { (key: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("span"), Js.object([("class", Js.text("key")), ("text", key)]), Js.list([]))
      }), Js.el(Js.text("span"), Js.object([("text", Js.get(words, word))]), Js.list([]))]))
    }), Js.el(Js.text("button"), Js.object([("class", Js.text("check")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchKeys")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (keysOn.truthy ? Js.text("check-box check-on") : Js.text("check-box")))]), Js.list([Js.both(keysOn, { icon(Js.get(ICONS(), Js.text("check"))) })])), Js.get(words, Js.text("ux.keysToggle"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))]))]))]))
  }

  private static func forum(_ given302_: Value, _ words: Value) -> Value {
    let from303_ = given302_
    let origin = Js.get(from303_, Js.text("origin"))
    let name = Js.get(from303_, Js.text("name"))
    let about = Js.get(from303_, Js.text("about"))
    let open_ = Js.get(from303_, Js.text("open"))
    let removable = Js.get(from303_, Js.text("removable"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("forum-row"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", (open_.truthy ? Js.text("menu-item picked grow") : Js.text("menu-item grow"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openForum")), ("with", Js.list([origin]))])]))]))]), Js.list([icon((open_.truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("globe")))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", name)]), Js.list([])), Js.both(about, { Js.el(Js.text("span"), Js.object([("class", Js.text("forum-about")), ("text", about)]), Js.list([])) })]))])), Js.both(removable, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("removeForum")), ("with", Js.list([origin]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("forums.remove"))])) })]))
  }

  private static func forumList(_ given304_: Value) -> Value {
    let from305_ = given304_
    let words = Js.get(from305_, Js.text("words"))
    let forums = Js.get(from305_, Js.text("forums"))
    let wide = Js.get(from305_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.map(Js.get(forums, Js.text("all")), { (one: Value, unused1_: Value) -> Value in
      return forum(one, words)
    }), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("forums.about")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("address")), ("type", Js.text("text")), ("aria-label", Js.get(words, Js.text("forums.address"))), ("placeholder", Js.get(words, Js.text("forums.address"))), ("maxlength", Js.number(200.0)), ("value", Js.get(forums, Js.text("address"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("address")]))])])), ("enter", Js.list([Js.object([("do", Js.text("addForum")), ("with", Js.list([]))])]))]))]), Js.list([]))])), Js.both(Js.get(forums, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(forums, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.get(forums, Js.text("checking"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("addForum")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(forums, Js.text("checking")).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("globe")))), Js.get(words, (Js.get(forums, Js.text("checking")).truthy ? Js.text("common.loading") : Js.text("forums.add")))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))]))]))]))
  }

  private static func onTop(_ letter: Value, _ title: Value, _ inside: Value, _ given306_: Value) -> Value {
    let from307_ = given306_
    let wide = Js.get(from307_, Js.text("wide"))
    return (wide.truthy ? Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", title)]), Js.list([heading(letter, title, Js.text("panel-title")), inside]))])) : sheet(letter, title, inside))
  }

  private static func closeButton(_ label: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), label]))
  }

  private static func field(_ name: Value, _ label: Value, _ type: Value, _ value: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", label)]), Js.list([])), Js.el(Js.text("input"), Js.object([("class", Js.text("box")), ("name", name), ("type", type), ("aria-label", label), ("maxlength", Js.number(200.0)), ("value", value), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([name]))])])), ("enter", Js.list([Js.object([("do", Js.text("signIn")), ("with", Js.list([]))])]))]))]), Js.list([]))]))
  }

  private static func signingIn(_ given308_: Value) -> Value {
    let from309_ = given308_
    let words = Js.get(from309_, Js.text("words"))
    let from310_ = Js.get(from309_, Js.text("door"))
    let code = Js.get(from310_, Js.text("code"))
    let typed = Js.get(from310_, Js.text("typed"))
    let busy = Js.get(from310_, Js.text("busy"))
    let trouble = Js.get(from310_, Js.text("trouble"))
    let way = Js.get(from310_, Js.text("way"))
    let waiting = Js.get(from310_, Js.text("waiting"))
    return (Js.same(way, Js.text("")).truthy ? Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("common.loading")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([closeButton(Js.get(words, Js.text("common.close")))]))]) : (Js.same(way, Js.text("browser")).truthy ? Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("door.browserNote")))]), Js.list([])), Js.both(trouble, { note(Js.get(ICONS(), Js.text("warning")), trouble, Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", busy), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("signIn")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.either(busy, { waiting }).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("signIn")))), Js.get(words, (busy.truthy ? Js.text("common.loading") : Js.text("door.inBrowser")))])), Js.both(waiting, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copySignIn")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("link"))), Js.get(words, Js.text("render.copyLink"))])) }), closeButton(Js.get(words, Js.text("common.close")))]))]) : Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, (code.truthy ? Js.text("errors.codeRequired") : Js.text("auth.signInBody"))))]), Js.list([])), Js.both(Js.not(code), { field(Js.text("username"), Js.get(words, Js.text("auth.username")), Js.text("text"), Js.get(typed, Js.text("username"))) }), Js.both(Js.not(code), { field(Js.text("password"), Js.get(words, Js.text("auth.password")), Js.text("password"), Js.get(typed, Js.text("password"))) }), Js.both(code, { field(Js.text("code"), Js.get(words, Js.text("twofa.codeOrBackup")), Js.text("text"), Js.get(typed, Js.text("code"))) }), Js.both(trouble, { note(Js.get(ICONS(), Js.text("warning")), trouble, Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", busy), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("signIn")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((busy.truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("signIn")))), Js.get(words, (busy.truthy ? Js.text("common.loading") : Js.text("common.signIn")))])), closeButton(Js.get(words, Js.text("common.close")))])), Js.both(Js.not(code), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openOutside")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("newPerson"))), Js.get(words, Js.text("auth.signUpTitle"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openOutside")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("key"))), Js.get(words, Js.text("auth.forgotLink"))]))])) })])))
  }

  private static func bannedWindow(_ given311_: Value) -> Value {
    let from312_ = given311_
    let words = Js.get(from312_, Js.text("words"))
    let from313_ = Js.get(from312_, Js.text("door"))
    let ban = Js.get(from313_, Js.text("ban"))
    let typed = Js.get(from313_, Js.text("typed"))
    let busy = Js.get(from313_, Js.text("busy"))
    let trouble = Js.get(from313_, Js.text("trouble"))
    let wide = Js.get(from312_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("p"), Js.object([("text", Js.get(ban, Js.text("reason")))]), Js.list([])), Js.both(Js.get(ban, Js.text("case")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(ban, Js.text("case")))]), Js.list([])) }), note(Js.get(ICONS(), Js.text("hourglass")), Js.get(ban, Js.text("until")), Js.text("")), (Js.get(ban, Js.text("sent")).truthy ? note(Js.get(ICONS(), Js.text("check")), Js.get(words, Js.text("appeals.received")), Js.text("")) : Js.both(Js.get(ban, Js.text("can")), { Js.el(Js.text("div"), Js.object([("class", Js.text("forums"))]), Js.list([field(Js.text("username"), Js.get(words, Js.text("banned.username")), Js.text("text"), Js.get(typed, Js.text("username"))), field(Js.text("password"), Js.get(words, Js.text("banned.password")), Js.text("password"), Js.get(typed, Js.text("password"))), Js.both(Js.get(ban, Js.text("wantsCode")), { field(Js.text("code"), Js.get(words, Js.text("twofa.codeOrBackup")), Js.text("text"), Js.get(typed, Js.text("code"))) }), Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("banned.appealBody")))]), Js.list([])), Js.el(Js.text("textarea"), Js.object([("class", Js.text("box write-box")), ("name", Js.text("appeal")), ("aria-label", Js.get(words, Js.text("banned.appealBody"))), ("maxlength", Js.number(1000.0)), ("value", Js.get(ban, Js.text("text"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("appeal")]))])]))]))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(ban, Js.text("count")))]), Js.list([]))]))])) })), Js.both(trouble, { note(Js.get(ICONS(), Js.text("warning")), trouble, Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.both(Js.both(Js.get(ban, Js.text("can")), { Js.not(Js.get(ban, Js.text("sent"))) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.either(busy, { Js.not(Js.get(ban, Js.text("ready"))) })), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("sendAppeal")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((busy.truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("send")))), Js.get(words, (busy.truthy ? Js.text("common.loading") : Js.text("banned.appealButton")))])) }), closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func writingPost(_ state: Value) -> Value {
    let from314_ = state
    let words = Js.get(from314_, Js.text("words"))
    let writing = Js.get(from314_, Js.text("writing"))
    let wide = Js.get(from314_, Js.text("wide"))
    let asked = Js.get(from314_, Js.text("asked"))
    if asked.truthy {
      return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([questions(state), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([closeButton(Js.get(words, Js.text("common.close")))]))]))
    }
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums writer") : Js.text("forums")))]), Js.list([Js.both(Js.more(Js.get(Js.get(writing, Js.text("boards")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("composer.category")))]), Js.list([])), Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("composer.category")))]), Js.list([Js.map(Js.get(writing, Js.text("boards")), { (given315_: Value, unused1_: Value) -> Value in
      let from316_ = given315_
      let id = Js.get(from316_, Js.text("id"))
      let label = Js.get(from316_, Js.text("label"))
      let picked = Js.get(from316_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("view picked") : Js.text("view"))), ("aria-pressed", picked), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pickBoard")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(boardIcon(id)), label]))
    })]))])) }), writeBox(writing, Js.get(words, Js.text("feed.composerLabel")), state), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([sendButton(writing, Js.get(ICONS(), Js.text("pen")), Js.get(words, Js.text("feed.postMessage")), words), closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func writer(_ letter: Value, _ title: Value, _ state: Value) -> Value {
    return (Js.get(state, Js.text("wide")).truthy ? Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel writer-panel")), ("aria-label", title)]), Js.list([heading(letter, title, Js.text("panel-title")), writingPost(state)]))])) : onTop(letter, title, writingPost(state), state))
  }

  private static func pollLine(_ name: Value, _ label: Value, _ value: Value, _ most: Value) -> Value {
    return Js.el(Js.text("input"), Js.object([("class", Js.text("box")), ("name", name), ("type", Js.text("text")), ("aria-label", label), ("placeholder", label), ("maxlength", most), ("value", value), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([name]))])])), ("enter", Js.list([Js.object([("do", Js.text("addPoll")), ("with", Js.list([]))])]))]))]), Js.list([]))
  }

  private static func pollWindow(_ given317_: Value) -> Value {
    let from318_ = given317_
    let words = Js.get(from318_, Js.text("words"))
    let form = Js.get(from318_, Js.text("pollForm"))
    let wide = Js.get(from318_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("shell.pollIntro")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("shell.pollQuestion")))]), Js.list([])), pollLine(Js.text("poll-question"), Js.get(words, Js.text("shell.pollPlaceholder")), Js.get(form, Js.text("question")), Js.number(200.0))])), Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.map(Js.get(form, Js.text("options")), { (one: Value, index: Value) -> Value in
      return pollLine(Js.get(one, Js.text("name")), Js.get(words, Js.get(POLL_OPTIONS(), index)), Js.get(one, Js.text("text")), Js.number(80.0))
    }), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("shell.pollOptionsNote")))]), Js.list([]))])), Js.both(Js.get(form, Js.text("twice")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("composer.pollDuplicate")), Js.text("note-red")) }), Js.both(Js.get(form, Js.text("deadline")), { Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("polls.deadlineLabel")))]), Js.list([])), Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("polls.deadlineLabel")))]), Js.list([Js.map(DEADLINES(), { (given319_: Value, unused1_: Value) -> Value in
      let from320_ = given319_
      let seconds = Js.get(from320_, Js.text("seconds"))
      let word = Js.get(from320_, Js.text("word"))
      return Js.el(Js.text("button"), Js.object([("class", (Js.same(Js.get(form, Js.text("closes")), seconds).truthy ? Js.text("view picked") : Js.text("view"))), ("aria-pressed", Js.same(Js.get(form, Js.text("closes")), seconds)), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pollCloses")), ("with", Js.list([seconds]))])]))]))]), Js.list([countIcon((Js.same(seconds, Js.number(0.0)).truthy ? Js.get(ICONS(), Js.text("cross")) : Js.get(ICONS(), Js.text("clock")))), Js.get(words, word)]))
    })]))])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("composer.pollPreview")))]), Js.list([])), (Js.both(Js.same(Js.get(Js.get(form, Js.text("preview")), Js.text("question")), Js.text("")), { Js.same(Js.get(Js.get(Js.get(form, Js.text("preview")), Js.text("options")), Js.text("length")), Js.number(0.0)) }).truthy ? Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("composer.pollPreviewEmpty")))]), Js.list([])) : pollPreview(Js.get(form, Js.text("preview"))))])), Js.both(Js.both(Js.get(form, Js.text("trouble")), { Js.not(Js.get(form, Js.text("twice"))) }), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.get(form, Js.text("trouble"))), Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("addPoll")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("poll"))), Js.get(words, Js.text("shell.pollAdd"))])), closeButton(Js.get(words, Js.text("common.cancel")))]))]))
  }

  private static func gif(_ given321_: Value, _ words: Value) -> Value {
    let from322_ = given321_
    let id = Js.get(from322_, Js.text("id"))
    let src = Js.get(from322_, Js.text("src"))
    let picked = Js.get(from322_, Js.text("picked"))
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("gif gif-picked") : Js.text("gif"))), ("aria-pressed", picked), ("aria-label", Js.get(words, Js.text("composer.libraryImage"))), ("title", Js.get(words, Js.text("composer.useImage"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pickGif")), ("with", Js.list([id]))])]))]))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("gif-picture")), ("src", src), ("alt", Js.text(""))]), Js.list([])), Js.both(picked, { Js.el(Js.text("div"), Js.object([("class", Js.text("check-box check-on gif-check"))]), Js.list([icon(Js.get(ICONS(), Js.text("check")))])) })]))
  }

  private static func gifs(_ all: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("thumbs"))]), Js.list([Js.map(all, { (one: Value, unused1_: Value) -> Value in
      return gif(one, words)
    })]))
  }

  private static func galleryPictures(_ given323_: Value) -> Value {
    let from324_ = given323_
    let words = Js.get(from324_, Js.text("words"))
    let gallery = Js.get(from324_, Js.text("gallery"))
    return Js.list([Js.both(Js.more(Js.get(Js.get(gallery, Js.text("recent")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, Js.text("shell.galleryRecent"))])), gifs(Js.get(gallery, Js.text("recent")), words)])) }), Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("shell.gallerySort")))]), Js.list([Js.el(Js.text("button"), Js.object([("class", (Js.get(gallery, Js.text("popular")).truthy ? Js.text("view") : Js.text("view picked"))), ("aria-pressed", Js.not(Js.get(gallery, Js.text("popular")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("sortGallery")), ("with", Js.list([Js.text("newest")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("clock"))), Js.get(words, Js.text("shell.gallerySortNewest"))])), Js.el(Js.text("button"), Js.object([("class", (Js.get(gallery, Js.text("popular")).truthy ? Js.text("view picked") : Js.text("view"))), ("aria-pressed", Js.get(gallery, Js.text("popular"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("sortGallery")), ("with", Js.list([Js.text("popular")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("people"))), Js.get(words, Js.text("shell.gallerySortPopular"))]))])), gifs(Js.get(gallery, Js.text("rest")), words), Js.both(Js.get(gallery, Js.text("more")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("moreGifs")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, Js.text("longPost.showMore"))])) })])
  }

  private static func galleryWindow(_ state: Value) -> Value {
    let from325_ = state
    let words = Js.get(from325_, Js.text("words"))
    let gallery = Js.get(from325_, Js.text("gallery"))
    let wide = Js.get(from325_, Js.text("wide"))
    let empty = Js.both(Js.same(Js.get(Js.get(gallery, Js.text("recent")), Js.text("length")), Js.number(0.0)), { Js.same(Js.get(Js.get(gallery, Js.text("rest")), Js.text("length")), Js.number(0.0)) })
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("shell.galleryNote")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("disabled", Js.get(gallery, Js.text("sending"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("addToGallery")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(gallery, Js.text("sending")).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("upload")))), Js.get(words, Js.text("shell.galleryUpload"))])), Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("shell.galleryFormats")))]), Js.list([]))])), Js.both(Js.get(gallery, Js.text("said")), { note(Js.get(ICONS(), Js.text("check")), Js.get(gallery, Js.text("said")), Js.text("")) }), Js.both(Js.same(Js.get(gallery, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(gallery, Js.text("status")), Js.text("failed")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(gallery, Js.text("message")), Js.text("note-red")) }), Js.both(Js.same(Js.get(gallery, Js.text("status")), Js.text("ready")), { (empty.truthy ? nothing(Js.get(ICONS(), Js.text("images")), Js.get(words, Js.text("traditions.galleryEmpty"))) : galleryPictures(state)) }), Js.both(Js.get(gallery, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(gallery, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.not(Js.get(gallery, Js.text("any")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("insertGifs")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("shell.galleryInsert"))])), closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func emojiWindow(_ given326_: Value) -> Value {
    let from327_ = given326_
    let words = Js.get(from327_, Js.text("words"))
    let picker = Js.get(from327_, Js.text("picker"))
    let wide = Js.get(from327_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box")), ("name", Js.text("emoji")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("emojiPicker.search"))), ("placeholder", Js.get(words, Js.text("emojiPicker.search"))), ("maxlength", Js.number(100.0)), ("value", Js.get(picker, Js.text("wanted"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("emoji")]))])])), ("enter", Js.list([Js.object([("do", Js.text("pickEmoji")), ("with", Js.list([(Js.more(Js.get(Js.get(picker, Js.text("emoji")), Js.text("length")), Js.number(0.0)).truthy ? Js.get(Js.get(Js.get(picker, Js.text("emoji")), Js.number(0.0)), Js.text("id")) : Js.text(""))]))])]))]))]), Js.list([])), Js.el(Js.text("nav"), Js.object([("class", Js.text("emoji-row")), ("aria-label", Js.get(words, Js.text("emojiPicker.title")))]), Js.list([Js.map(Js.get(picker, Js.text("groups")), { (given328_: Value, unused1_: Value) -> Value in
      let from329_ = given328_
      let id = Js.get(from329_, Js.text("id"))
      let sign = Js.get(from329_, Js.text("sign"))
      let picked = Js.get(from329_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("emoji picked") : Js.text("emoji"))), ("aria-pressed", picked), ("aria-label", Js.get(words, Js.get(EMOJI_GROUPS(), id))), ("title", Js.get(words, Js.get(EMOJI_GROUPS(), id))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("emojiGroup")), ("with", Js.list([id]))])]))]))]), Js.list([Js.fallback(sign, { icon(Js.get(ICONS(), Js.text("history"))) })]))
    })])), Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([Js.get(words, Js.get(EMOJI_GROUPS(), Js.get(picker, Js.text("group"))))])), Js.both(Js.get(picker, Js.text("searching")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(picker, Js.text("found")))]), Js.list([])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("emoji-row"))]), Js.list([Js.map(Js.get(picker, Js.text("emoji")), { (given330_: Value, unused1_: Value) -> Value in
      let from331_ = given330_
      let id = Js.get(from331_, Js.text("id"))
      let text = Js.get(from331_, Js.text("text"))
      let name = Js.get(from331_, Js.text("name"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("emoji")), ("aria-label", name), ("title", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pickEmoji")), ("with", Js.list([id]))])]))]))]), Js.list([text]))
    })])), Js.both(Js.get(picker, Js.text("more")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("moreEmoji")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, Js.text("longPost.showMore"))])) }), Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("emojiPicker.tone")))]), Js.list([])), Js.el(Js.text("nav"), Js.object([("class", Js.text("emoji-row")), ("aria-label", Js.get(words, Js.text("emojiPicker.tone")))]), Js.list([Js.map(Js.get(picker, Js.text("tones")), { (given332_: Value, unused1_: Value) -> Value in
      let from333_ = given332_
      let id = Js.get(from333_, Js.text("id"))
      let text = Js.get(from333_, Js.text("text"))
      let picked = Js.get(from333_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("emoji picked") : Js.text("emoji"))), ("aria-pressed", picked), ("aria-label", (Js.same(id, Js.number(0.0)).truthy ? Js.get(words, Js.text("emojiPicker.toneDefault")) : Js.glue(Js.list([Js.get(words, Js.text("emojiPicker.tone")), Js.text(" "), id])))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("skinTone")), ("with", Js.list([id]))])]))]))]), Js.list([text]))
    })]))])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func savedWindow(_ given334_: Value) -> Value {
    let from335_ = given334_
    let words = Js.get(from335_, Js.text("words"))
    let saved = Js.get(from335_, Js.text("savedReplies"))
    let wide = Js.get(from335_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box")), ("name", Js.text("saved")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("cannedReplies.search"))), ("placeholder", Js.get(words, Js.text("cannedReplies.search"))), ("maxlength", Js.number(100.0)), ("value", Js.get(saved, Js.text("wanted"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("saved")]))])]))]))]), Js.list([])), Js.both(Js.same(Js.get(saved, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(saved, Js.text("status")), Js.text("failed")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(saved, Js.text("message")), Js.text("note-red")) }), Js.both(Js.same(Js.get(saved, Js.text("status")), Js.text("ready")), { (Js.more(Js.get(Js.get(saved, Js.text("replies")), Js.text("length")), Js.number(0.0)).truthy ? Js.map(Js.get(saved, Js.text("replies")), { (given336_: Value, unused1_: Value) -> Value in
      let from337_ = given336_
      let id = Js.get(from337_, Js.text("id"))
      let title = Js.get(from337_, Js.text("title"))
      let text = Js.get(from337_, Js.text("text"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("found")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pickSaved")), ("with", Js.list([id]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("clipboard"))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("found-title")), ("text", title)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", text)]), Js.list([]))]))]))
    }) : nothing(Js.get(ICONS(), Js.text("clipboard")), Js.get(saved, Js.text("nothing")))) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func pollTimes(_ given338_: Value) -> Value {
    let from339_ = given338_
    let words = Js.get(from339_, Js.text("words"))
    let wide = Js.get(from339_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.map(DEADLINES(), { (given340_: Value, unused1_: Value) -> Value in
      let from341_ = given340_
      let seconds = Js.get(from341_, Js.text("seconds"))
      let word = Js.get(from341_, Js.text("word"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pollTime")), ("with", Js.list([seconds]))])]))]))]), Js.list([icon((Js.same(seconds, Js.number(0.0)).truthy ? Js.get(ICONS(), Js.text("cross")) : Js.get(ICONS(), Js.text("clock")))), Js.get(words, word)]))
    })])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([closeButton(Js.get(words, Js.text("common.cancel")))]))]))
  }

  private static func changePart(_ given342_: Value) -> Value {
    let from343_ = given342_
    let words = Js.get(from343_, Js.text("words"))
    let part = Js.get(from343_, Js.text("part"))
    let wide = Js.get(from343_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("fastEdit.prompt")))]), Js.list([])), Js.el(Js.text("textarea"), Js.object([("class", Js.text("box write-box")), ("name", Js.text("part-new")), ("aria-label", Js.get(words, Js.text("fastEdit.prompt"))), ("value", Js.get(part, Js.text("instead"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("part-new")]))])])), ("enter", Js.list([Js.object([("do", Js.text("savePart")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("savePart")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("common.save"))])), closeButton(Js.get(words, Js.text("common.cancel")))]))]))
  }

  private static func partWindow(_ given344_: Value) -> Value {
    let from345_ = given344_
    let words = Js.get(from345_, Js.text("words"))
    let part = Js.get(from345_, Js.text("part"))
    let wide = Js.get(from345_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("part.note")))]), Js.list([])), Js.el(Js.text("textarea"), Js.object([("class", Js.text("box write-box")), ("name", Js.text("part")), ("readonly", Js.yes()), ("aria-label", Js.get(words, Js.text("part.title"))), ("value", Js.get(part, Js.text("text"))), ("on", Js.object([("select", Js.list([Js.object([("do", Js.text("pickedPart")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.both(Js.get(part, Js.text("quotes")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.not(Js.get(part, Js.text("any")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("quotePart")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("quoting"))), Js.get(words, Js.text("render.quote"))])) }), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyPart")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(part, Js.text("copied")).truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("copy")))), Js.get(words, (Js.get(part, Js.text("copied")).truthy ? Js.text("takeItDown.packetCopied") : Js.text("takeItDown.packetCopy")))])), Js.both(Js.get(part, Js.text("edits")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("disabled", Js.not(Js.get(part, Js.text("any")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("editPart")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("pen"))), Js.get(words, Js.text("common.edit"))])) }), closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func shareWindow(_ given346_: Value) -> Value {
    let from347_ = given346_
    let words = Js.get(from347_, Js.text("words"))
    let sharing = Js.get(from347_, Js.text("sharing"))
    let copied = Js.get(from347_, Js.text("copied"))
    let wide = Js.get(from347_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyLink")), ("with", Js.list([Js.get(sharing, Js.text("id"))]))])]))]))]), Js.list([icon((Js.same(copied, Js.get(sharing, Js.text("id"))).truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("link")))), Js.get(words, (Js.same(copied, Js.get(sharing, Js.text("id"))).truthy ? Js.text("render.linkCopied") : Js.text("render.copyLink")))])), Js.map(Js.get(sharing, Js.text("services")), { (one: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("shareOn")), ("with", Js.list([Js.get(one, Js.text("name"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("open"))), Js.get(one, Js.text("label"))]))
    })])), Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("share.mastodonInstance")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("mastodon")), ("type", Js.text("text")), ("aria-label", Js.get(words, Js.text("share.mastodonInstance"))), ("placeholder", Js.text("mastodon.social")), ("maxlength", Js.number(253.0)), ("value", Js.get(sharing, Js.text("mastodon"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("mastodon")]))])])), ("enter", Js.list([Js.object([("do", Js.text("saveMastodon")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("saveMastodon")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("share.mastodonSave"))]))])), Js.both(Js.get(sharing, Js.text("wrong")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("share.mastodonInvalid")), Js.text("note-red")) })])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func quoteWindow(_ given348_: Value) -> Value {
    let from349_ = given348_
    let words = Js.get(from349_, Js.text("words"))
    let card = Js.get(from349_, Js.text("quoteCard"))
    let wide = Js.get(from349_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.both(Js.get(card, Js.text("picture")), { Js.el(Js.text("img"), Js.object([("class", (wide.truthy ? Js.text("quote-picture") : Js.text("quote-picture quote-picture-small"))), ("src", Js.get(card, Js.text("picture"))), ("alt", Js.get(card, Js.text("text"))), ("data-fit", Js.text("whole"))]), Js.list([])) }), Js.both(Js.get(card, Js.text("said")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("role", Js.text("status")), ("text", Js.get(card, Js.text("said")))]), Js.list([])) }), Js.both(Js.get(card, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(card, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("aria-pressed", Js.get(card, Js.text("light"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("turnQuoteCard")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(card, Js.text("light")).truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("sun")))), Js.get(words, Js.text("quotecard.lightTheme"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.not(Js.get(card, Js.text("ready")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("saveQuoteCard")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("download"))), Js.get(words, Js.text("quotecard.download"))])), Js.both(Js.get(card, Js.text("copies")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("disabled", Js.not(Js.get(card, Js.text("ready")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyQuoteCard")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("copy"))), Js.get(words, Js.text("quotecard.copy"))])) }), closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func TOUR_ICONS() -> Value {
    return Js.object([("account", Js.get(ICONS(), Js.text("person"))), ("search", Js.get(ICONS(), Js.text("magnifier"))), ("theme", Js.get(ICONS(), Js.text("sun")))])
  }

  private static func tourWindow(_ given350_: Value) -> Value {
    let from351_ = given350_
    let words = Js.get(from351_, Js.text("words"))
    let tour = Js.get(from351_, Js.text("tour"))
    let wide = Js.get(from351_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums card-window") : Js.text("forums")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(TOUR_ICONS(), Js.get(tour, Js.text("place"))))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", Js.get(tour, Js.text("text")))]), Js.list([]))])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("tourOn")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(tour, Js.text("last")).truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("forward")))), Js.get(words, (Js.get(tour, Js.text("last")).truthy ? Js.text("common.done") : Js.text("common.next")))])), Js.both(Js.not(Js.get(tour, Js.text("first"))), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("tourBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("back"))), Js.get(words, Js.text("common.back"))])) }), Js.both(Js.not(Js.get(tour, Js.text("last"))), { closeButton(Js.get(words, Js.text("common.close"))) })]))]))
  }

  private static func REMINDERS() -> Value {
    return Js.list([Js.object([("when", Js.text("later")), ("word", Js.text("bookmarkReminder.later"))]), Js.object([("when", Js.text("tomorrow")), ("word", Js.text("bookmarkReminder.tomorrow"))]), Js.object([("when", Js.text("nextWeek")), ("word", Js.text("bookmarkReminder.nextWeek"))])])
  }

  private static func reminderChoices(_ given352_: Value) -> Value {
    let from353_ = given352_
    let words = Js.get(from353_, Js.text("words"))
    let form = Js.get(from353_, Js.text("form"))
    return Js.list([Js.map(REMINDERS(), { (given354_: Value, unused1_: Value) -> Value in
      let from355_ = given354_
      let when = Js.get(from355_, Js.text("when"))
      let word = Js.get(from355_, Js.text("word"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("disabled", Js.get(form, Js.text("busy"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("remind")), ("with", Js.list([when]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("clock"))), Js.get(words, word)]))
    }), Js.both(Js.get(form, Js.text("there")), { Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("disabled", Js.get(form, Js.text("busy"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("remind")), ("with", Js.list([Js.text("clear")]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("bookmarkReminder.clear"))])) })])
  }

  private static func tagChoices(_ given356_: Value) -> Value {
    let from357_ = given356_
    let words = Js.get(from357_, Js.text("words"))
    let form = Js.get(from357_, Js.text("form"))
    return Js.list([Js.both(Js.get(form, Js.text("waiting")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("common.loading")))]), Js.list([])) }), Js.both(Js.both(Js.both(Js.not(Js.get(form, Js.text("waiting"))), { Js.not(Js.get(form, Js.text("trouble"))) }), { Js.same(Js.get(Js.get(form, Js.text("choices")), Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(ICONS(), Js.text("tag")), Js.get(words, Js.text("tags.none"))) }), Js.map(Js.get(form, Js.text("choices")), { (given358_: Value, unused1_: Value) -> Value in
      let from359_ = given358_
      let id = Js.get(from359_, Js.text("id"))
      let label = Js.get(from359_, Js.text("label"))
      let picked = Js.get(from359_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("check")), ("aria-pressed", picked), ("disabled", Js.both(Js.get(form, Js.text("full")), { Js.not(picked) })), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pickTag")), ("with", Js.list([id]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (picked.truthy ? Js.text("check-box check-on") : Js.text("check-box")))]), Js.list([Js.both(picked, { icon(Js.get(ICONS(), Js.text("check"))) })])), label]))
    })])
  }

  private static func moreLine(_ given360_: Value) -> Value {
    let from361_ = given360_
    let words = Js.get(from361_, Js.text("words"))
    let form = Js.get(from361_, Js.text("form"))
    return Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, (Js.same(Js.get(form, Js.text("kind")), Js.text("link")).truthy ? Js.text("featuredLink.prompt") : Js.text("publishedPage.badSlug"))))]), Js.list([])), Js.el(Js.text("input"), Js.object([("class", Js.text("box")), ("name", Js.text("more")), ("type", Js.text("text")), ("aria-label", Js.get(words, (Js.same(Js.get(form, Js.text("kind")), Js.text("link")).truthy ? Js.text("featuredLink.add") : Js.text("publishedPage.slugLabel")))), ("maxlength", Js.get(form, Js.text("most"))), ("value", Js.get(form, Js.text("text"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("more")]))])])), ("enter", Js.list([Js.object([("do", Js.text("saveMore")), ("with", Js.list([]))])]))]))]), Js.list([]))])
  }

  private static func formTitle(_ given362_: Value) -> Value {
    let from363_ = given362_
    let words = Js.get(from363_, Js.text("words"))
    let form = Js.get(from363_, Js.text("form"))
    return (Js.same(Js.get(form, Js.text("kind")), Js.text("remind")).truthy ? Js.get(words, Js.text("bookmarkReminder.label")) : (Js.same(Js.get(form, Js.text("kind")), Js.text("tags")).truthy ? Js.get(form, Js.text("tagsLabel")) : (Js.same(Js.get(form, Js.text("kind")), Js.text("link")).truthy ? Js.get(words, (Js.get(form, Js.text("there")).truthy ? Js.text("featuredLink.change") : Js.text("featuredLink.add"))) : Js.get(words, Js.text("publishedPage.slugLabel")))))
  }

  private static func FORM_ICONS() -> Value {
    return Js.object([("remind", Js.get(ICONS(), Js.text("clock"))), ("tags", Js.get(ICONS(), Js.text("tag"))), ("link", Js.get(ICONS(), Js.text("globe"))), ("slug", Js.get(ICONS(), Js.text("page")))])
  }

  private static func moreWindow(_ state: Value) -> Value {
    let from364_ = state
    let words = Js.get(from364_, Js.text("words"))
    let form = Js.get(from364_, Js.text("form"))
    let wide = Js.get(from364_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([(Js.same(Js.get(form, Js.text("kind")), Js.text("remind")).truthy ? reminderChoices(state) : (Js.same(Js.get(form, Js.text("kind")), Js.text("tags")).truthy ? tagChoices(state) : moreLine(state)))])), Js.both(Js.get(form, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(form, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.both(Js.different(Js.get(form, Js.text("kind")), Js.text("remind")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.either(Js.get(form, Js.text("busy")), { Js.get(form, Js.text("waiting")) })), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("saveMore")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(form, Js.text("busy")).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("check")))), Js.get(words, (Js.get(form, Js.text("busy")).truthy ? Js.text("common.loading") : (Js.same(Js.get(form, Js.text("kind")), Js.text("slug")).truthy ? (Js.get(form, Js.text("there")).truthy ? Js.text("publishedPage.update") : Js.text("publishedPage.publish")) : Js.text("common.save"))))])) }), Js.both(Js.both(Js.same(Js.get(form, Js.text("kind")), Js.text("slug")), { Js.get(form, Js.text("there")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("disabled", Js.get(form, Js.text("busy"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("takeOff")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("trash"))), Js.get(words, Js.text("publishedPage.unpublish"))])) }), closeButton(Js.get(words, Js.text("common.cancel")))]))]))
  }

  private static func toyWindow(_ given365_: Value) -> Value {
    let from366_ = given365_
    let words = Js.get(from366_, Js.text("words"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("forums"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("toy")), ("data-enter", Js.text("balls")), ("data-colors", Js.text("#e8a33d #5b8def #e25d7a #4fb39a #9a6fd8"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([closeButton(Js.get(words, Js.text("common.close")))]))]))
  }

  private static func topBanner(_ given367_: Value) -> Value {
    let from368_ = given367_
    let words = Js.get(from368_, Js.text("words"))
    let banner = Js.get(from368_, Js.text("banner"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("top-banner")), ("aria-label", Js.get(words, Js.text("banner.label")))]), Js.list([icon(Js.get(ICONS(), Js.text("megaphone"))), Js.el(Js.text("p"), Js.object([("class", Js.text("two-lines grow")), ("text", Js.get(banner, Js.text("text")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(banner, Js.text("href"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("banner.readIt"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("hideBanner")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("banner.dismiss"))]))]))
  }

  public static func posts(_ state: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("screen")), ("dir", (Js.get(state, Js.text("rightToLeft")).truthy ? Js.text("rtl") : Js.text("ltr")))]), Js.list([Js.both(Js.get(state, Js.text("beta")), { Js.el(Js.text("p"), Js.object([("class", Js.text("beta-strip")), ("text", Js.get(Js.get(state, Js.text("words")), Js.text("app.betaBanner")))]), Js.list([])) }), Js.both(Js.get(state, Js.text("announcement")), { Js.el(Js.text("p"), Js.object([("class", Js.text("announcement")), ("text", Js.get(state, Js.text("announcement")))]), Js.list([])) }), Js.both(Js.get(state, Js.text("banner")), { topBanner(state) }), (Js.get(state, Js.text("wide")).truthy ? desk(state) : phone(state)), menus(state), Js.both(Js.get(state, Js.text("leaving")), { warning(state) }), Js.both(Js.get(state, Js.text("forums")), { onTop(Js.get(ICONS(), Js.text("globe")), Js.get(Js.get(state, Js.text("words")), Js.text("forums.title")), forumList(state), state) }), Js.both(Js.get(state, Js.text("writing")), { writer((Js.get(Js.get(state, Js.text("writing")), Js.text("idea")).truthy ? Js.get(ICONS(), Js.text("lightbulb")) : Js.get(ICONS(), Js.text("pen"))), Js.get(Js.get(state, Js.text("words")), (Js.get(Js.get(state, Js.text("writing")), Js.text("idea")).truthy ? Js.text("composer.shareSuggestion") : Js.text("composer.startConversation"))), state) }), Js.both(Js.get(state, Js.text("about")), { onTop((Js.get(Js.get(state, Js.text("about")), Js.text("report")).truthy ? Js.get(ICONS(), Js.text("flag")) : Js.get(ICONS(), Js.text("pen"))), Js.get(Js.get(state, Js.text("words")), (Js.get(Js.get(state, Js.text("about")), Js.text("member")).truthy ? Js.text("reports.titleProfile") : (Js.get(Js.get(state, Js.text("about")), Js.text("report")).truthy ? Js.text("reports.titlePost") : Js.text("render.editPost")))), writingAbout(state), state) }), Js.both(Js.get(state, Js.text("card")), { onTop(Js.get(ICONS(), Js.text("person")), Js.glue(Js.list([Js.text("@"), Js.get(Js.get(Js.get(state, Js.text("card")), Js.text("member")), Js.text("name"))])), memberCard(state), state) }), Js.both(Js.get(state, Js.text("pollForm")), { onTop(Js.get(ICONS(), Js.text("poll")), Js.get(Js.get(state, Js.text("words")), Js.text("shell.pollTitle")), pollWindow(state), state) }), Js.both(Js.get(state, Js.text("gallery")), { onTop(Js.get(ICONS(), Js.text("images")), Js.get(Js.get(state, Js.text("words")), Js.text("shell.galleryTitle")), galleryWindow(state), state) }), Js.both(Js.get(state, Js.text("sharing")), { onTop(Js.get(ICONS(), Js.text("share")), Js.get(Js.get(state, Js.text("words")), Js.text("share.menuLabel")), shareWindow(state), state) }), Js.both(Js.get(state, Js.text("quoteCard")), { onTop(Js.get(ICONS(), Js.text("images")), Js.get(Js.get(state, Js.text("words")), Js.text("quotecard.title")), quoteWindow(state), state) }), Js.both(Js.get(state, Js.text("picker")), { onTop(Js.get(ICONS(), Js.text("smile")), Js.get(Js.get(state, Js.text("words")), Js.text("emojiPicker.title")), emojiWindow(state), state) }), Js.both(Js.get(state, Js.text("savedReplies")), { onTop(Js.get(ICONS(), Js.text("clipboard")), Js.get(Js.get(state, Js.text("words")), Js.text("modules.label.cannedReplies")), savedWindow(state), state) }), Js.both(Js.get(state, Js.text("pollTime")), { onTop(Js.get(ICONS(), Js.text("clock")), Js.get(Js.get(state, Js.text("words")), Js.text("polls.deadlineLabel")), pollTimes(state), state) }), Js.both(Js.get(state, Js.text("part")), { (Js.same(Js.get(Js.get(state, Js.text("part")), Js.text("instead")), Js.nothing()).truthy ? onTop(Js.get(ICONS(), Js.text("marker")), Js.get(Js.get(state, Js.text("words")), Js.text("part.title")), partWindow(state), state) : onTop(Js.get(ICONS(), Js.text("pen")), Js.get(Js.get(state, Js.text("words")), Js.text("render.editPost")), changePart(state), state)) }), Js.both(Js.get(state, Js.text("naming")), { onTop(Js.get(ICONS(), Js.text("folder")), Js.get(Js.get(state, Js.text("words")), (Js.get(Js.get(state, Js.text("naming")), Js.text("new")).truthy ? Js.text("folders.new") : Js.text("folders.rename"))), folderWindow(state), state) }), Js.both(Js.get(state, Js.text("shelf")), { onTop(Js.get(ICONS(), Js.text("folder")), Js.get(Js.get(state, Js.text("words")), Js.text("folders.addTo")), shelfWindow(state), state) }), Js.both(Js.get(state, Js.text("form")), { onTop(Js.get(FORM_ICONS(), Js.get(Js.get(state, Js.text("form")), Js.text("kind"))), formTitle(state), moreWindow(state), state) }), Js.both(Js.get(state, Js.text("tour")), { onTop(Js.get(ICONS(), Js.text("compass")), Js.get(Js.get(state, Js.text("words")), Js.text("newcomer.tourStart")), tourWindow(state), state) }), Js.both(Js.get(state, Js.text("asking")), { question(state) }), Js.both(Js.both(Js.get(state, Js.text("door")), { Js.get(Js.get(state, Js.text("door")), Js.text("ban")) }), { onTop(Js.get(ICONS(), Js.text("gavel")), Js.get(Js.get(state, Js.text("words")), Js.text("banned.heading")), bannedWindow(state), state) }), Js.both(Js.both(Js.get(state, Js.text("door")), { Js.not(Js.get(Js.get(state, Js.text("door")), Js.text("ban"))) }), { onTop(Js.get(ICONS(), Js.text("signIn")), Js.get(Js.get(state, Js.text("words")), (Js.get(Js.get(state, Js.text("door")), Js.text("code")).truthy ? Js.text("auth.totpTitle") : Js.text("common.signIn"))), Js.el(Js.text("div"), Js.object([("class", (Js.get(state, Js.text("wide")).truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([signingIn(state)])), state) }), Js.both(Js.get(state, Js.text("help")), { shortcuts(state) }), Js.both(Js.get(state, Js.text("picture")), { lightbox(state) }), Js.both(Js.get(Js.get(state, Js.text("fun")), Js.text("toy")), { onTop(Js.get(ICONS(), Js.text("sparkles")), Js.get(Js.get(state, Js.text("words")), Js.text("fun.toyTitle")), toyWindow(state), state) }), Js.both(Js.get(Js.get(state, Js.text("fun")), Js.text("party")), { Js.el(Js.text("div"), Js.object([("class", Js.text("confetti")), ("data-enter", Js.text("confetti")), ("data-colors", Js.text("#26ccff #a25afd #ff5e7e #88ff5a #fcff42 #ffa62d #ff36ff"))]), Js.list([])) })]))
  }

  public static let styles: [Rule] = [
    Rule("screen", "", Style(row: false, grow: 1, background: (0xf7efdcff, 0x131b27ff), color: (0x24364aff, 0xe8e4d8ff), fontSize: 16, lineHeight: 1.6, dotGap: 12, dotSize: 1.2, dotColor: (0xcfbf9cff, 0x26344aff))),
    Rule("page", "", Style(row: false, scroll: true, paddingTop: 25.6, paddingRight: 20, paddingBottom: 48, paddingLeft: 20, grow: 1)),
    Rule("page-narrow", "", Style(paddingTop: 23.2, paddingRight: 10, paddingBottom: 40, paddingLeft: 10)),
    Rule("column", "", Style(row: false, centered: true, gap: 16, maxWidth: 780)),
    Rule("grow", "", Style(grow: 1)),
    Rule("icon", "", Style(fontSize: 18, lineHeight: 1.1, weight: 400, font: "Wempos Forum Icons")),
    Rule("heading-row", "", Style(row: true, gap: 8.8, align: "center")),
    Rule("heading-icon", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 23.2)),
    Rule("muted", "", Style(color: (0x52606fff, 0xa4aebaff))),
    Rule("small", "", Style(fontSize: 13.6)),
    Rule("bold", "", Style(weight: 700)),
    Rule("center", "", Style(textAlign: "center")),
    Rule("heading", "", Style(fontSize: 24, weight: 700)),
    Rule("page-heading", "", Style(fontSize: 37.6, lineHeight: 1.2, weight: 700, letterSpacing: -0.035)),
    Rule("code-404", "", Style(color: (0xc65343ff, 0xc45744ff), fontSize: 120, lineHeight: 1, weight: 700, letterSpacing: 0.04)),
    Rule("code-404-narrow", "", Style(fontSize: 75.2)),
    Rule("button", "", Style(row: true, gap: 5.6, paddingTop: 6.4, paddingRight: 14.4, paddingBottom: 6.4, paddingLeft: 14.4, minHeight: 44, align: "center", justify: "center", borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), lineHeight: 1.2, weight: 700, shadowBlur: 0, dashed: false)),
    Rule("button", "hover", Style(tilt: -0.3, lift: -1)),
    Rule("button", "active", Style(shadowX: 1, shadowY: 2, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0)),
    Rule("button", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("primary", "", Style(background: (0x397357ff, 0x378255ff), color: (0xffffffff, 0xffffffff))),
    Rule("primary", "hover", Style(background: (0x28583fff, 0x2d6543ff))),
    Rule("secondary", "", Style(background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff))),
    Rule("secondary", "hover", Style(background: (0xe9d9a7ff, 0xd8b74aff))),
    Rule("danger", "", Style(background: (0xc65343ff, 0xc45744ff), color: (0xffffffff, 0xffffffff))),
    Rule("quiet", "", Style(minHeight: 38.4, background: (0xfffdf8ff, 0x232f40ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x87917eff, 0x87917eff), borderWidth: 2, dashed: false)),
    Rule("danger", "hover", Style(background: (0x9c4035ff, 0xa03d2cff))),
    Rule("quiet", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("chosen", "", Style(background: (0xe7efd9ff, 0x253c30ff), color: (0x2d573fff, 0xd7ecd9ff), borderColor: (0x397357ff, 0x378255ff), borderWidth: 2, dashed: false)),
    Rule("count-button", "", Style(paddingTop: 6.4, paddingRight: 11.2, paddingBottom: 6.4, paddingLeft: 11.2)),
    Rule("icon-button", "", Style(paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, width: 40, minHeight: 40)),
    Rule("button-open", "", Style(borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, dashed: false)),
    Rule("small-button", "", Style(fontSize: 14.4)),
    Rule("search", "", Style(row: true, gap: 8, align: "center")),
    Rule("box-button", "", Style(width: 44.8, minHeight: 44.8)),
    Rule("box", "", Style(row: false, paddingTop: 6.4, paddingRight: 12.8, paddingBottom: 6.4, paddingLeft: 12.8, minHeight: 44.8, justify: "center", background: (0xfffdf8ff, 0x232f40ff), color: (0x24364aff, 0xe8e4d8ff), borderColor: (0x9a9d82ff, 0x4e5e74ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 7.2, radiusBottomRight: 7.2, radiusBottomLeft: 7.2, lineHeight: 1.4, dashed: false)),
    Rule("filter", "", Style(row: false, gap: 5.6)),
    Rule("brand", "", Style(row: true, gap: 9.6, align: "center", fontSize: 17.92, weight: 700)),
    Rule("brand-mark", "", Style(row: true, width: 34.4, height: 34.4, align: "center", justify: "center", background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), borderColor: (0x24364aff, 0x33240dff), borderWidth: 2, radiusTopLeft: 15.2, radiusTopRight: 19.2, radiusBottomRight: 17.6, radiusBottomLeft: 16.8, tilt: -5, dashed: false)),
    Rule("brand-letter", "", Style(fontSize: 19.2, lineHeight: 1, weight: 400, font: "Wempos Forum Icons")),
    Rule("beta-strip", "", Style(paddingTop: 7.2, paddingRight: 14.4, paddingBottom: 7.2, paddingLeft: 14.4, background: (0xb3261eff, 0xb3261eff), color: (0xffffffff, 0xffffffff), fontSize: 15.2, weight: 700, textAlign: "center", edge: "bottom", edgeWidth: 2, edgeColor: (0x5c0000ff, 0x5c0000ff), edgeDashed: false)),
    Rule("top-banner", "", Style(row: true, gap: 9.6, paddingTop: 7.2, paddingRight: 16, paddingBottom: 7.2, paddingLeft: 16, align: "center", background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), edge: "bottom", edgeWidth: 2, edgeColor: (0xcbbd9fff, 0x3d4d61ff), edgeDashed: false)),
    Rule("translation", "", Style(row: true, wrap: true, gap: 6.4, align: "center", color: (0x52606fff, 0xa4aebaff))),
    Rule("announcement", "", Style(paddingTop: 8, paddingRight: 20, paddingBottom: 8, paddingLeft: 20, background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), weight: 700, textAlign: "center")),
    Rule("veil", "", Style(floats: true, top: 0, right: 0, bottom: 0, left: 0)),
    Rule("menu", "", Style(row: false, paddingTop: 5.6, paddingRight: 5.6, paddingBottom: 5.6, paddingLeft: 5.6, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 12.8, radiusBottomRight: 8, radiusBottomLeft: 11.2, shadowX: 3, shadowY: 4, shadowColor: (0x00000033, 0x00000033), shadowBlur: 0, dashed: false)),
    Rule("menu-side", "", Style(scroll: true, width: 240, maxHeight: 384, floats: true, bottom: 73.6, left: 12.8)),
    Rule("menu-item", "", Style(row: true, gap: 8.8, paddingTop: 0, paddingRight: 12, paddingBottom: 0, paddingLeft: 12, minHeight: 40, align: "center", color: (0x334a3aff, 0xc9e4cdff), radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, weight: 700)),
    Rule("menu-item", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("bar", "", Style(row: true, background: (0xfffaf0ff, 0x1d2836ff), edge: "top", edgeWidth: 2, edgeColor: (0x24364aff, 0xe8e4d8ff), edgeDashed: false)),
    Rule("bar-item", "", Style(row: false, gap: 4, paddingTop: 0, paddingRight: 0, paddingBottom: 6.4, paddingLeft: 0, minHeight: 57.6, grow: 1, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 11.52, lineHeight: 1.3, weight: 700)),
    Rule("bar-picked", "", Style(color: (0x2d573fff, 0xd7ecd9ff))),
    Rule("bar-mark", "", Style(width: 30.4, height: 3.2)),
    Rule("bar-mark-picked", "", Style(background: (0x397357ff, 0x378255ff))),
    Rule("bar-name", "", Style(maxWidth: 72, clamp: 1)),
    Rule("bar-icon", "", Style(fontSize: 24)),
    Rule("opening", "", Style(row: false, gap: 25.6)),
    Rule("list-top", "", Style(row: true, wrap: true, gap: 9.6, align: "center")),
    Rule("intro", "", Style(row: false, gap: 16, paddingTop: 27.2, paddingRight: 27.2, paddingBottom: 27.2, paddingLeft: 27.2, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0x687f5fff, 0x687f5fff), borderWidth: 2, radiusTopLeft: 18.4, radiusTopRight: 12, radiusBottomRight: 16, radiusBottomLeft: 9.6, shadowX: 5, shadowY: 6, shadowColor: (0xe5d7bcff, 0x0c1219ff), tilt: -0.25, shadowBlur: 0, dashed: false, ruleGap: 31.68, ruleWidth: 0.64, ruleColor: (0x5b7c5b1f, 0x5b7c5b1f))),
    Rule("intro-narrow", "", Style(paddingTop: 18.4, paddingRight: 18.4, paddingBottom: 18.4, paddingLeft: 18.4, tilt: -0.15)),
    Rule("tape", "", Style(row: true, width: 88, height: 21.6, justify: "between", background: (0xf3cf67b8, 0xf3cf67b8), floats: true, top: -12.8, left: 22.4, tilt: -3)),
    Rule("tape-end", "", Style(width: 1, background: (0xd3a954ff, 0xd3a954ff))),
    Rule("intro-title", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 44, lineHeight: 1.15, weight: 700, letterSpacing: -0.045)),
    Rule("intro-title-narrow", "", Style(paddingTop: 0, paddingRight: 28.8, paddingBottom: 0, paddingLeft: 0, fontSize: 32)),
    Rule("intro-text", "", Style(color: (0x334a3aff, 0xc9e4cdff), fontSize: 17.28, lineHeight: 1.85)),
    Rule("tags", "", Style(row: true, wrap: true, gap: 8.8, paddingTop: 0, paddingRight: 48, paddingBottom: 0, paddingLeft: 0)),
    Rule("tag", "", Style(row: true, gap: 6.4, paddingTop: 4, paddingRight: 11.2, paddingBottom: 4, paddingLeft: 11.2, align: "center", background: (0xe7efd9ff, 0x253c30ff), color: (0x2d573fff, 0xd7ecd9ff), borderColor: (0x667c61ff, 0x667c61ff), borderWidth: 1, radiusTopLeft: 7.2, radiusTopRight: 12, radiusBottomRight: 6.4, radiusBottomLeft: 11.2, fontSize: 14.4, weight: 700, dashed: false)),
    Rule("tag-red", "", Style(background: (0xf5d5c5ff, 0x41201fff), color: (0x842f27ff, 0xf4b0a4ff), borderColor: (0x9d5749ff, 0x9d5749ff), borderWidth: 1, tilt: 1.4, dashed: false)),
    Rule("tag-yellow", "", Style(background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), tilt: -1)),
    Rule("doodle", "", Style(color: (0xc65343ff, 0xc45744ff), fontSize: 23.2, weight: 700, floats: true, tilt: 8)),
    Rule("doodle-wide", "", Style(right: 19.2, bottom: 16)),
    Rule("doodle-narrow", "", Style(top: 11.2, right: 16)),
    Rule("panel", "", Style(row: false, gap: 18.4, paddingTop: 23.2, paddingRight: 23.2, paddingBottom: 23.2, paddingLeft: 23.2, align: "start", background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0, dashed: false)),
    Rule("panel-narrow", "", Style(gap: 16, paddingTop: 16.8, paddingRight: 16.8, paddingBottom: 16.8, paddingLeft: 16.8)),
    Rule("panel-wide", "", Style(gap: 12.8, align: "stretch")),
    Rule("tools", "", Style(row: true, wrap: true, gap: 4.8)),
    Rule("tools-touch", "", Style(row: true, gap: 8, paddingTop: 0, paddingRight: 4.8, paddingBottom: 5.6, paddingLeft: 0, swipe: true)),
    Rule("tool", "", Style(paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, width: 36.8, minHeight: 36.8)),
    Rule("tool-touch", "", Style(width: 44, minHeight: 44)),
    Rule("tool-words", "", Style(paddingTop: 0, paddingRight: 11.2, paddingBottom: 0, paddingLeft: 11.2, minHeight: 36.8, fontSize: 14.4)),
    Rule("tool-words-touch", "", Style(minHeight: 44)),
    Rule("format-help", "", Style(row: false, gap: 4.8, paddingTop: 9.6, paddingRight: 12.8, paddingBottom: 9.6, paddingLeft: 12.8, background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x87917eff, 0x87917eff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, lineHeight: 1.45, dashed: false)),
    Rule("format-line", "", Style(row: true, gap: 12, align: "center")),
    Rule("format-typed", "", Style(width: 136, fontSize: 14.4, font: "monospace")),
    Rule("names", "", Style(row: false, paddingTop: 5.6, paddingRight: 5.6, paddingBottom: 5.6, paddingLeft: 5.6, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x87917eff, 0x87917eff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("thumbs", "", Style(row: true, wrap: true, gap: 9.6, align: "start")),
    Rule("thumb", "", Style(row: false, gap: 5.6, align: "center")),
    Rule("thumb-button", "", Style(width: 96, height: 96, radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8)),
    Rule("thumb-button", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("thumb-picture", "", Style(width: 96, height: 96, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, dashed: false)),
    Rule("watching", "", Style(row: false, gap: 8, align: "start")),
    Rule("tiles", "", Style(row: true, wrap: true, gap: 11.2, align: "start")),
    Rule("tile", "", Style(row: false, gap: 3.2, width: 137.6, align: "start", textAlign: "start")),
    Rule("tile", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("tile-picture", "", Style(width: 137.6, height: 112, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 9.6, radiusTopRight: 12.8, radiusBottomRight: 8, radiusBottomLeft: 11.2, dashed: false)),
    Rule("tile-title", "", Style(fontSize: 14.4, lineHeight: 1.3, weight: 700, clamp: 2)),
    Rule("tile-author", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 13.6, lineHeight: 1.3)),
    Rule("gif", "", Style(width: 102.4, height: 102.4, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 3, radiusTopLeft: 9.6, radiusTopRight: 9.6, radiusBottomRight: 9.6, radiusBottomLeft: 9.6, dashed: false)),
    Rule("gif-picked", "", Style(borderColor: (0x397357ff, 0x378255ff), borderWidth: 3, dashed: false)),
    Rule("gif", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("gif-picture", "", Style(width: 96, height: 96, radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4)),
    Rule("gif-check", "", Style(floats: true, top: 4, right: 4)),
    Rule("emoji-row", "", Style(row: true, wrap: true, gap: 3.2)),
    Rule("emoji", "", Style(row: true, width: 44, height: 44, align: "center", justify: "center", radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, fontSize: 24, lineHeight: 1)),
    Rule("emoji", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("emoji", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("aside", "", Style(row: false, gap: 8, align: "start")),
    Rule("behind", "", Style(row: false, gap: 4, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, align: "start", background: (0xfffdf8ff, 0x232f40ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("player", "", Style(row: false, gap: 8, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("behind", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("behind", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("write-box", "", Style(minHeight: 112, justify: "start")),
    Rule("too-long", "", Style(color: (0x842f27ff, 0xf4b0a4ff), weight: 700)),
    Rule("answering", "", Style(row: true, gap: 8, align: "center")),
    Rule("panel-title", "", Style(fontSize: 24, weight: 700, letterSpacing: -0.025)),
    Rule("panel-button", "", Style(minHeight: 44)),
    Rule("tab", "", Style(row: true, gap: 6.4, paddingTop: 7.2, paddingRight: 14.4, paddingBottom: 7.2, paddingLeft: 14.4, align: "center", color: (0x52606fff, 0xa4aebaff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, weight: 700, dashed: false)),
    Rule("views", "", Style(row: true, wrap: true, gap: 6.4, align: "center")),
    Rule("view", "", Style(row: true, gap: 5.6, paddingTop: 4, paddingRight: 11.2, paddingBottom: 4, paddingLeft: 11.2, align: "center", color: (0x52606fff, 0xa4aebaff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 19.2, radiusTopRight: 19.2, radiusBottomRight: 19.2, radiusBottomLeft: 19.2, fontSize: 14.4, weight: 700, dashed: false)),
    Rule("view-narrow", "", Style(minHeight: 46.4)),
    Rule("picked", "", Style(background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, dashed: false)),
    Rule("hit", "", Style(background: (0xe7efd9ff, 0x253c30ff), color: (0x24364aff, 0xe8e4d8ff), weight: 700)),
    Rule("found", "", Style(row: true, gap: 9.6, align: "start", color: (0x52606fff, 0xa4aebaff))),
    Rule("found-text", "", Style(row: false, align: "start")),
    Rule("found-title", "", Style(color: (0x245f49ff, 0x7fd0a2ff), weight: 700)),
    Rule("forums", "", Style(row: false, gap: 16)),
    Rule("forums-wide", "", Style(width: 480)),
    Rule("quote-picture", "", Style(width: 480, height: 252)),
    Rule("quote-picture-small", "", Style(width: 328, height: 172.8)),
    Rule("writer", "", Style(width: 704)),
    Rule("writer-panel", "", Style(scroll: true, maxWidth: 768)),
    Rule("forum-row", "", Style(row: true, gap: 8, align: "center")),
    Rule("forum-about", "", Style(fontSize: 13.6, weight: 400)),
    Rule("key", "", Style(paddingTop: 0, paddingRight: 8, paddingBottom: 0, paddingLeft: 8, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 5.6, radiusTopRight: 5.6, radiusBottomRight: 5.6, radiusBottomLeft: 5.6, shadowX: 1, shadowY: 2, shadowColor: (0xe5d7bcff, 0x0c1219ff), fontSize: 13.6, weight: 700, shadowBlur: 0, dashed: false)),
    Rule("check", "", Style(row: true, gap: 9.6, align: "center")),
    Rule("check-box", "", Style(row: true, width: 24, height: 24, align: "center", justify: "center", background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 4.8, radiusTopRight: 4.8, radiusBottomRight: 4.8, radiusBottomLeft: 4.8, lineHeight: 1, dashed: false)),
    Rule("check-on", "", Style(background: (0x397357ff, 0x378255ff), color: (0xffffffff, 0xffffffff))),
    Rule("empty", "", Style(row: false, gap: 12.8, paddingTop: 32, paddingRight: 16, paddingBottom: 32, paddingLeft: 16, align: "center", color: (0x52606fff, 0xa4aebaff), borderColor: (0xa79a7aff, 0xa79a7aff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, textAlign: "center", dashed: true)),
    Rule("empty-icon", "", Style(color: (0x397357ff, 0x378255ff), fontSize: 32)),
    Rule("note", "", Style(row: true, gap: 9.6, paddingTop: 8, paddingRight: 12.8, paddingBottom: 8, paddingLeft: 12.8, align: "start", background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x87917eff, 0x87917eff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, fontSize: 14.72, lineHeight: 1.45, dashed: false)),
    Rule("hello", "", Style(align: "center")),
    Rule("note-red", "", Style(background: (0xf5d5c5ff, 0x41201fff), color: (0x842f27ff, 0xf4b0a4ff), borderColor: (0xc65343ff, 0xc45744ff), borderWidth: 1.5, dashed: false)),
    Rule("said", "", Style(row: true, gap: 5.6, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 14.4)),
    Rule("box-title", "", Style(row: true, gap: 6.4, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 13.6, weight: 700)),
    Rule("older", "", Style(centered: true, maxWidth: 320)),
    Rule("end", "", Style(row: true, wrap: true, gap: 16, paddingTop: 8, paddingRight: 0, paddingBottom: 8, paddingLeft: 0, align: "center", justify: "center", color: (0x52606fff, 0xa4aebaff))),
    Rule("card", "", Style(row: false, gap: 16, paddingTop: 21.6, paddingRight: 21.6, paddingBottom: 21.6, paddingLeft: 21.6, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0, dashed: false, edge: "left", edgeWidth: 6, edgeColor: (0x7d9b66ff, 0x7d9b66ff), edgeDashed: false)),
    Rule("card-hidden", "", Style(background: (0xe5d7bcff, 0x0c1219ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, dashed: true)),
    Rule("strip-new", "", Style(edge: "left", edgeWidth: 6, edgeColor: (0xc65343ff, 0xc45744ff), edgeDashed: false)),
    Rule("strip-green", "", Style(edge: "left", edgeWidth: 6, edgeColor: (0x7d9b66ff, 0x7d9b66ff), edgeDashed: false)),
    Rule("strip-orange", "", Style(edge: "left", edgeWidth: 6, edgeColor: (0xd48764ff, 0xd48764ff), edgeDashed: false)),
    Rule("strip-blue", "", Style(edge: "left", edgeWidth: 6, edgeColor: (0x6d9ba4ff, 0x6d9ba4ff), edgeDashed: false)),
    Rule("card-here", "", Style(borderColor: (0xc65343ff, 0xc45744ff), borderWidth: 2, dashed: false, edge: "left", edgeWidth: 6, edgeColor: (0xc65343ff, 0xc45744ff), edgeDashed: false)),
    Rule("card-tap", "active", Style(background: (0xfffdf8ff, 0x232f40ff))),
    Rule("card-narrow", "", Style(paddingTop: 16.8, paddingRight: 16.8, paddingBottom: 16.8, paddingLeft: 16.8)),
    Rule("top-line", "", Style(row: true, gap: 16, align: "center")),
    Rule("top-line-narrow", "", Style(row: false, gap: 3.2, align: "stretch")),
    Rule("author", "", Style(row: true, wrap: true, gap: 9.6, grow: 1, align: "center")),
    Rule("card-answer", "", Style(borderColor: (0x334a3aff, 0xc9e4cdff), borderWidth: 2, dashed: false, edge: "left", edgeWidth: 6, edgeColor: (0x334a3aff, 0xc9e4cdff), edgeDashed: false)),
    Rule("answer-chip", "", Style(background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x334a3aff, 0xc9e4cdff), borderWidth: 1, dashed: false)),
    Rule("marks", "", Style(row: true, wrap: true, gap: 9.6, align: "center")),
    Rule("rank", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 13.6, weight: 800)),
    Rule("avatar", "", Style(clip: true, width: 40, height: 40, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x738467ff, 0x738467ff), borderWidth: 2, radiusTopLeft: 20, radiusTopRight: 20, radiusBottomRight: 20, radiusBottomLeft: 20, dashed: false)),
    Rule("avatar-drawn", "", Style(row: false, paddingTop: 6.75, paddingRight: 6.75, paddingBottom: 6.75, paddingLeft: 6.75)),
    Rule("avatar-row", "", Style(row: true)),
    Rule("avatar-square", "", Style(width: 4.5, height: 4.5)),
    Rule("avatar-small", "", Style(width: 24, height: 24, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 12, radiusTopRight: 12, radiusBottomRight: 12, radiusBottomLeft: 12, dashed: false)),
    Rule("avatar-big", "", Style(width: 80, height: 80, radiusTopLeft: 40, radiusTopRight: 40, radiusBottomRight: 40, radiusBottomLeft: 40)),
    Rule("avatar-drawn-big", "", Style(paddingTop: 15.5, paddingRight: 15.5, paddingBottom: 15.5, paddingLeft: 15.5)),
    Rule("avatar-square-big", "", Style(width: 9, height: 9)),
    Rule("crown", "", Style(width: 23.4, height: 20.9, floats: true, top: -12, left: 8.32)),
    Rule("name", "", Style(weight: 700)),
    Rule("name-link", "", Style(lineHeight: 1.3, edge: "bottom", edgeWidth: 2, edgeColor: (0x397357ff, 0x378255ff), edgeDashed: false)),
    Rule("chip", "", Style(paddingTop: 0.8, paddingRight: 7.2, paddingBottom: 0.8, paddingLeft: 7.2, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1, radiusTopLeft: 12.8, radiusTopRight: 12.8, radiusBottomRight: 12.8, radiusBottomLeft: 12.8, fontSize: 11.52, weight: 700, letterSpacing: 0.04, dashed: false)),
    Rule("waiting-chip", "", Style(row: true, gap: 5.6, align: "center")),
    Rule("chip-owner", "", Style(color: (0x8d690fff, 0xf0c674ff), borderColor: (0x8d690fff, 0xf0c674ff), borderWidth: 1, dashed: false)),
    Rule("chip-admin", "", Style(color: (0x334a3aff, 0xc9e4cdff))),
    Rule("chip-flair", "", Style(borderColor: (0x397357ff, 0x378255ff), borderWidth: 1, letterSpacing: 0, dashed: false)),
    Rule("featured", "", Style(maxWidth: 256, color: (0x52606fff, 0xa4aebaff), weight: 400, clamp: 1)),
    Rule("decided-resolved", "", Style(color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x334a3aff, 0xc9e4cdff), borderWidth: 1, dashed: false)),
    Rule("decided-declined", "", Style(color: (0xb3261eff, 0xb3261eff), borderColor: (0xb3261eff, 0xb3261eff), borderWidth: 1, dashed: false)),
    Rule("time", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 13.12)),
    Rule("time-link", "", Style(decoration: "underline")),
    Rule("in-button", "", Style(fontSize: 16)),
    Rule("pinned", "", Style(color: (0x8d690fff, 0xf0c674ff))),
    Rule("written", "", Style(row: false, gap: 11.2)),
    Rule("folded", "", Style(clip: true, maxHeight: 288)),
    Rule("words", "", Style(flow: true)),
    Rule("body", "", Style(lineHeight: 1.75)),
    Rule("math-lines", "", Style(row: false, gap: 3.2, grow: 1)),
    Rule("math-row", "", Style(row: true, wrap: true, gap: 4.48, align: "center")),
    Rule("math-own", "", Style(row: true, paddingTop: 6.4, paddingRight: 0, paddingBottom: 6.4, paddingLeft: 0, justify: "center")),
    Rule("math-word", "", Style(row: true, align: "center")),
    Rule("heading-1", "", Style(fontSize: 21.6, weight: 700)),
    Rule("heading-2", "", Style(fontSize: 18.4, weight: 700)),
    Rule("heading-3", "", Style(weight: 700)),
    Rule("text-strong", "", Style(weight: 700)),
    Rule("text-em", "", Style(italic: true)),
    Rule("text-del", "", Style(decoration: "through")),
    Rule("text-code", "", Style(background: (0xe7efd9ff, 0x253c30ff), font: "monospace")),
    Rule("text-link", "", Style(color: (0x245f49ff, 0x7fd0a2ff), decoration: "underline")),
    Rule("text-mention", "", Style(color: (0x245f49ff, 0x7fd0a2ff), weight: 700)),
    Rule("spoiler", "", Style(background: (0x24364aff, 0xe8e4d8ff), color: (0x24364aff, 0xe8e4d8ff))),
    Rule("text-spoiler", "", Style(background: (0xe7efd9ff, 0x253c30ff))),
    Rule("code-block", "", Style(row: false, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("code", "", Style(fontSize: 14.4, font: "monospace")),
    Rule("code-top", "", Style(row: true, gap: 8, align: "center")),
    Rule("code-name", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 12.8, weight: 700)),
    Rule("code-line", "", Style(row: true, gap: 9.6)),
    Rule("line-number", "", Style(width: 35.2, color: (0x52606fff, 0xa4aebaff), fontSize: 14.4, textAlign: "end", font: "monospace")),
    Rule("line-prompt", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 14.4, weight: 700, font: "monospace")),
    Rule("code-comment", "", Style(italic: true, color: (0x5c6670ff, 0xa4aebaff))),
    Rule("code-punctuation", "", Style(color: (0x4a5560ff, 0xc8ccd4ff))),
    Rule("code-keyword", "", Style(color: (0x86378bff, 0xe3a6f0ff))),
    Rule("code-string", "", Style(color: (0x2c6a2cff, 0xa8dc8fff))),
    Rule("code-number", "", Style(color: (0x985000ff, 0xf5b77aff))),
    Rule("code-function", "", Style(color: (0x1d5d9bff, 0x8cc4ffff))),
    Rule("code-class", "", Style(color: (0x7a5200ff, 0xf0d080ff))),
    Rule("code-operator", "", Style(color: (0x7a4a2aff, 0xe0c0a0ff))),
    Rule("code-regex", "", Style(color: (0xa8321fff, 0xff9e8aff))),
    Rule("code-deleted", "", Style(background: (0xfbe3e1ff, 0x4a2a30ff), color: (0xa3282bff, 0xff9a9aff))),
    Rule("code-inserted", "", Style(background: (0xe3f2e3ff, 0x24432eff), color: (0x22672eff, 0x9fe0a8ff))),
    Rule("tree-row", "", Style(row: true, gap: 4.8, align: "center", radiusTopLeft: 4.8, radiusTopRight: 4.8, radiusBottomRight: 4.8, radiusBottomLeft: 4.8)),
    Rule("tree-row", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("tree-row", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("tree-leaf", "", Style(paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 22.4)),
    Rule("reading", "", Style(row: false, gap: 11.2)),
    Rule("details", "", Style(row: false, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("details-head", "", Style(row: true, gap: 8, paddingTop: 5.6, paddingRight: 13.6, paddingBottom: 5.6, paddingLeft: 13.6, minHeight: 44, align: "center", weight: 700, textAlign: "start")),
    Rule("details-head", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("details-head", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("details-inside", "", Style(row: false, gap: 11.2, paddingTop: 3.2, paddingRight: 13.6, paddingBottom: 12, paddingLeft: 13.6)),
    Rule("notes", "", Style(row: false, gap: 3.2, paddingTop: 8, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, color: (0x52606fff, 0xa4aebaff), edge: "top", edgeWidth: 1, edgeColor: (0xcbbd9fff, 0x3d4d61ff), edgeDashed: false)),
    Rule("text-note", "", Style(background: (0xe7efd9ff, 0x253c30ff), color: (0x245f49ff, 0x7fd0a2ff), fontSize: 12.8, weight: 700)),
    Rule("text-aside", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 14.72)),
    Rule("text-date", "", Style(decoration: "underline")),
    Rule("tick", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 20, weight: 400, font: "Wempos Forum Icons")),
    Rule("tick-fixed", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 20, weight: 400, font: "Wempos Forum Icons")),
    Rule("list", "", Style(row: false, gap: 3.2, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 12.8)),
    Rule("list-item", "", Style(row: true, gap: 9.6)),
    Rule("quote", "", Style(row: true, background: (0xe7efd9ff, 0x253c30ff), radiusTopLeft: 0, radiusTopRight: 8.8, radiusBottomRight: 8.8, radiusBottomLeft: 0)),
    Rule("quote-strip", "", Style(width: 4, background: (0xcbbd9fff, 0x3d4d61ff))),
    Rule("quote-text", "", Style(row: false, paddingTop: 5.6, paddingRight: 14.4, paddingBottom: 5.6, paddingLeft: 14.4, grow: 1)),
    Rule("pictures", "", Style(row: true, wrap: true, gap: 8, align: "start")),
    Rule("picture-button", "", Style(minHeight: 48, maxHeight: 352)),
    Rule("picture", "", Style(maxHeight: 352, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, dashed: false)),
    Rule("replies", "", Style(row: false, gap: 5.6, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("reply", "", Style(row: true, gap: 8, align: "center", fontSize: 14.4)),
    Rule("reply-name", "", Style(color: (0x2d573fff, 0xd7ecd9ff), weight: 700)),
    Rule("reply-text", "", Style(grow: 1, clamp: 1)),
    Rule("reply-time", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 12.48)),
    Rule("votes", "", Style(row: true, gap: 4, align: "center")),
    Rule("vote-score", "", Style(width: 32, weight: 700, textAlign: "center")),
    Rule("emoji-face", "", Style(fontSize: 16.8, lineHeight: 1, weight: 400)),
    Rule("emoji-reactions", "", Style(row: true, wrap: true, gap: 5.6, align: "center")),
    Rule("emoji-reaction", "", Style(paddingTop: 4, paddingRight: 9.6, paddingBottom: 4, paddingLeft: 9.6, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 16, radiusTopRight: 16, radiusBottomRight: 16, radiusBottomLeft: 16, dashed: false)),
    Rule("emoji-choice", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("emoji-choice", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("emoji-mine", "", Style(background: (0xe7efd9ff, 0x253c30ff), color: (0x2d573fff, 0xd7ecd9ff), borderColor: (0x397357ff, 0x378255ff), borderWidth: 1.5, dashed: false)),
    Rule("emoji-old", "", Style(opacity: 0.6)),
    Rule("agreed", "", Style(color: (0x334a3aff, 0xc9e4cdff), weight: 700)),
    Rule("poll", "", Style(row: false, gap: 4.8, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("poll-question", "", Style(row: true, gap: 8, align: "center", color: (0x2d573fff, 0xd7ecd9ff), weight: 700)),
    Rule("poll-foot", "", Style(row: true, wrap: true, gap: 14.4)),
    Rule("poll-row", "", Style(row: true, gap: 8, align: "center")),
    Rule("poll-choice", "", Style(paddingTop: 0, paddingRight: 6.4, paddingBottom: 0, paddingLeft: 6.4, minHeight: 38.4, radiusTopLeft: 7.2, radiusTopRight: 7.2, radiusBottomRight: 7.2, radiusBottomLeft: 7.2)),
    Rule("poll-choice", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("poll-choice", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("poll-mark", "", Style(row: true, width: 21.6, height: 21.6, align: "center", justify: "center", background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x9a9d82ff, 0x4e5e74ff), borderWidth: 2, radiusTopLeft: 11.2, radiusTopRight: 11.2, radiusBottomRight: 11.2, radiusBottomLeft: 11.2, dashed: false)),
    Rule("poll-mine", "", Style(background: (0x397357ff, 0x378255ff), color: (0xffffffff, 0xffffffff), borderColor: (0x397357ff, 0x378255ff), borderWidth: 2, dashed: false)),
    Rule("poll-label", "", Style(maxWidth: 224)),
    Rule("poll-bar", "", Style(clip: true, height: 10.4, grow: 1, background: (0xc8e2e9ff, 0x2a3d52ff), radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4)),
    Rule("poll-fill", "", Style(height: 10.4, background: (0x397357ff, 0x378255ff), radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4)),
    Rule("poll-share", "", Style(width: 51.2, color: (0x52606fff, 0xa4aebaff), textAlign: "end")),
    Rule("history", "", Style(row: false, gap: 8, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("history-version", "", Style(row: false)),
    Rule("new-chip", "", Style(paddingTop: 1, paddingRight: 8, paddingBottom: 1, paddingLeft: 8, background: (0xc65343ff, 0xc45744ff), color: (0xffffffff, 0xffffffff), radiusTopLeft: 12.8, radiusTopRight: 12.8, radiusBottomRight: 12.8, radiusBottomLeft: 12.8, fontSize: 12, weight: 700)),
    Rule("in-reply-to", "", Style(row: true, gap: 9.6, paddingTop: 8, paddingRight: 12.8, paddingBottom: 8, paddingLeft: 12.8, align: "start", background: (0xfffdf8ff, 0x232f40ff), color: (0x245f49ff, 0x7fd0a2ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, fontSize: 14.4, lineHeight: 1.45, dashed: false)),
    Rule("in-reply-to", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("two-lines", "", Style(clamp: 2)),
    Rule("glance", "", Style(row: true, wrap: true, gap: 9.6, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 14.4)),
    Rule("jumps", "", Style(row: false, gap: 8, align: "start")),
    Rule("entries", "", Style(row: false, scroll: true, paddingTop: 8, paddingRight: 8, paddingBottom: 8, paddingLeft: 8, maxHeight: 288, align: "start", background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("entry", "", Style(row: true, wrap: true, gap: 6.4, paddingTop: 0, paddingRight: 9.6, paddingBottom: 0, paddingLeft: 9.6, minHeight: 32, align: "center", radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4)),
    Rule("entry-here", "", Style(background: (0xe7efd9ff, 0x253c30ff))),
    Rule("news", "", Style(row: true, gap: 9.6, align: "center", color: (0xc65343ff, 0xc45744ff), fontSize: 13.6, weight: 700)),
    Rule("news-line", "", Style(height: 2, grow: 1, background: (0xc65343ff, 0xc45744ff))),
    Rule("under", "", Style(row: true, gap: 9.6, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 22.4)),
    Rule("under-line", "", Style(width: 3, background: (0xcbbd9fff, 0x3d4d61ff))),
    Rule("under-replies", "", Style(row: false, gap: 11.2, grow: 1)),
    Rule("post-tag", "", Style(row: true, gap: 5.6, paddingTop: 2.4, paddingRight: 11.2, paddingBottom: 2.4, paddingLeft: 11.2, align: "center", background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 12.8, radiusTopRight: 12.8, radiusBottomRight: 12.8, radiusBottomLeft: 12.8, fontSize: 13.6, dashed: false)),
    Rule("buttons", "", Style(row: true, wrap: true, gap: 8.8, align: "center")),
    Rule("heat-low", "", Style(color: (0x7a5200ff, 0xf0c674ff))),
    Rule("heat-medium", "", Style(color: (0x9a4313ff, 0xf6a26bff), weight: 700)),
    Rule("heat-high", "", Style(color: (0xa11d1dff, 0xff8f86ff), weight: 800)),
    Rule("online", "", Style(row: false, gap: 3.2, paddingTop: 12, paddingRight: 13.6, paddingBottom: 12, paddingLeft: 13.6, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 12.8, radiusBottomRight: 8, radiusBottomLeft: 11.2, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), fontSize: 13.6, shadowBlur: 0, dashed: false)),
    Rule("online-title", "", Style(row: true, gap: 8, align: "center", fontSize: 15.2)),
    Rule("online-count", "", Style(paddingTop: 0, paddingRight: 8.8, paddingBottom: 0, paddingLeft: 8.8, background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x397357ff, 0x378255ff), borderWidth: 1.5, radiusTopLeft: 12.8, radiusTopRight: 12.8, radiusBottomRight: 12.8, radiusBottomLeft: 12.8, fontSize: 13.6, weight: 700, dashed: false)),
    Rule("online-note", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 12)),
    Rule("online-group", "", Style(row: false)),
    Rule("online-names", "", Style(row: true, wrap: true, gap: 6.4)),
    Rule("online-name", "", Style(color: (0x245f49ff, 0x7fd0a2ff), weight: 700)),
    Rule("online-name", "hover", Style(decoration: "underline")),
    Rule("footer", "", Style(row: false, gap: 6.4, paddingTop: 24, paddingRight: 0, paddingBottom: 24, paddingLeft: 0, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 13.6)),
    Rule("footer-links", "", Style(row: true, wrap: true, gap: 14.4, justify: "center")),
    Rule("footer-link", "", Style(row: true, gap: 5.6, align: "center", color: (0x245f49ff, 0x7fd0a2ff))),
    Rule("footer-word", "", Style(decoration: "underline")),
    Rule("cover", "", Style(row: false, gap: 16, paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24, align: "center", justify: "center", background: (0x0c1219e6, 0x0c1219e6), floats: true, top: 0, right: 0, bottom: 0, left: 0)),
    Rule("warning", "", Style(scroll: true, maxWidth: 544)),
    Rule("cover-picture", "", Style(grow: 1)),
    Rule("desk", "", Style(row: true, minHeight: 0, grow: 1)),
    Rule("side", "", Style(row: false, width: 256, background: (0xfffaf0ff, 0x1d2836ff), edge: "right", edgeWidth: 3, edgeColor: (0xa79a7aff, 0xa79a7aff), edgeDashed: true)),
    Rule("side-top", "", Style(row: false, gap: 14.4, paddingTop: 16, paddingRight: 16, paddingBottom: 12.8, paddingLeft: 14.4)),
    Rule("side-list", "", Style(row: false, scroll: true, gap: 2.4, paddingTop: 3.2, paddingRight: 14.4, paddingBottom: 16, paddingLeft: 12.8, grow: 1)),
    Rule("side-title", "", Style(paddingTop: 14.4, paddingRight: 9.6, paddingBottom: 3.2, paddingLeft: 9.6, color: (0x52606fff, 0xa4aebaff), fontSize: 12.8, weight: 700)),
    Rule("side-item", "", Style(row: true, gap: 9.6, paddingTop: 1.6, paddingRight: 9.6, paddingBottom: 1.6, paddingLeft: 9.6, minHeight: 36, align: "center", borderColor: (0x00000000, 0x00000000), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, lineHeight: 1.3, weight: 700, dashed: false)),
    Rule("side-item", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("side-item", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("side-picked", "", Style(background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, shadowX: 2, shadowY: 3, shadowColor: (0xe5d7bcff, 0x0c1219ff), tilt: -0.6, shadowBlur: 0, dashed: false)),
    Rule("side-picked", "hover", Style(background: (0xe9d9a7ff, 0xd8b74aff))),
    Rule("side-icon", "", Style(width: 25.6, fontSize: 19.2, textAlign: "center")),
    Rule("scrap", "", Style(row: true, width: 25.6, height: 25.6, align: "center", justify: "center", color: (0x24190aff, 0x24190aff), borderColor: (0x24364aff, 0x33240dff), borderWidth: 1.5, radiusTopLeft: 4.8, radiusTopRight: 8, radiusBottomRight: 5.6, radiusBottomLeft: 8.8, tilt: -4, dashed: false)),
    Rule("scrap-icon", "", Style(fontSize: 16)),
    Rule("scrap-green", "", Style(background: (0x7d9b66ff, 0x7d9b66ff))),
    Rule("scrap-orange", "", Style(background: (0xd48764ff, 0xd48764ff), tilt: 5)),
    Rule("scrap-blue", "", Style(background: (0x6d9ba4ff, 0x6d9ba4ff))),
    Rule("scrap-yellow", "", Style(background: (0xf3cf67ff, 0xf3cf67ff), tilt: 3)),
    Rule("scrap-red", "", Style(background: (0xe08a7bff, 0xe08a7bff), tilt: -6)),
    Rule("side-online", "", Style(row: false, paddingTop: 17.6, paddingRight: 0, paddingBottom: 0, paddingLeft: 0)),
    Rule("side-foot", "", Style(row: true, gap: 8, paddingTop: 11.2, paddingRight: 16, paddingBottom: 14.4, paddingLeft: 12.8, align: "center", edge: "top", edgeWidth: 2, edgeColor: (0xcbbd9fff, 0x3d4d61ff), edgeDashed: false)),
    Rule("pile", "", Style(row: false, width: 408, edge: "right", edgeWidth: 2, edgeColor: (0xcbbd9fff, 0x3d4d61ff), edgeDashed: false)),
    Rule("pile-top", "", Style(row: false, gap: 4.8, paddingTop: 16, paddingRight: 16, paddingBottom: 9.6, paddingLeft: 16)),
    Rule("pile-title", "", Style(fontSize: 19.2, weight: 700, letterSpacing: -0.02)),
    Rule("pile-list", "", Style(row: false, scroll: true, gap: 11.2, paddingTop: 8, paddingRight: 16, paddingBottom: 32, paddingLeft: 16, grow: 1)),
    Rule("slip", "", Style(row: false, gap: 3.2, paddingTop: 9.6, paddingRight: 12, paddingBottom: 9.6, paddingLeft: 12, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 12.8, radiusBottomRight: 8, radiusBottomLeft: 11.2, shadowX: 2, shadowY: 3, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0, dashed: false)),
    Rule("slip", "hover", Style(tilt: -0.3, lift: -1)),
    Rule("slip", "active", Style(shadowX: 1, shadowY: 1, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0)),
    Rule("slip", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("slip-open", "", Style(background: (0xe7efd9ff, 0x253c30ff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, dashed: false, edge: "left", edgeWidth: 6, edgeColor: (0xc65343ff, 0xc45744ff), edgeDashed: false)),
    Rule("slip-top", "", Style(row: true, gap: 8, align: "center")),
    Rule("avatar-slip", "", Style(width: 30.4, height: 30.4, radiusTopLeft: 15.2, radiusTopRight: 15.2, radiusBottomRight: 15.2, radiusBottomLeft: 15.2)),
    Rule("crown-slip", "", Style(width: 18.7, height: 16.7, top: -9.6, left: 5.6)),
    Rule("slip-name", "", Style(grow: 1, weight: 700, clamp: 1)),
    Rule("slip-time", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 12.48)),
    Rule("slip-text", "", Style(lineHeight: 1.45, clamp: 2)),
    Rule("slip-marks", "", Style(row: true, wrap: true, gap: 11.2, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 13.12)),
    Rule("slip-icon", "", Style(fontSize: 15.2)),
    Rule("slip-count", "", Style(row: true, gap: 4, align: "center")),
    Rule("page-top", "", Style(row: true, gap: 12.8, align: "center")),
    Rule("phone-top", "", Style(row: true, gap: 4.8, paddingTop: 5.6, paddingRight: 8, paddingBottom: 5.6, paddingLeft: 8, minHeight: 56, align: "center", background: (0xfffaf0ff, 0x1d2836ff), edge: "bottom", edgeWidth: 3, edgeColor: (0xa79a7aff, 0xa79a7aff), edgeDashed: true)),
    Rule("phone-title", "", Style(fontSize: 20, weight: 700, letterSpacing: -0.02)),
    Rule("top-button", "", Style(row: true, width: 46.4, height: 46.4, align: "center", justify: "center", color: (0x24364aff, 0xe8e4d8ff), radiusTopLeft: 23.2, radiusTopRight: 23.2, radiusBottomRight: 23.2, radiusBottomLeft: 23.2)),
    Rule("top-button", "active", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("top-icon", "", Style(fontSize: 24)),
    Rule("strip", "", Style(row: true, gap: 7.2, paddingTop: 9.6, paddingRight: 10, paddingBottom: 8, paddingLeft: 10, swipe: true)),
    Rule("dim", "", Style(background: (0x0c1219a6, 0x0c1219a6), floats: true, top: 0, right: 0, bottom: 0, left: 0)),
    Rule("sheet", "", Style(row: false, paddingTop: 24, paddingRight: 12.8, paddingBottom: 19.2, paddingLeft: 12.8, maxHeight: 544, background: (0xfffaf0ff, 0x1d2836ff), radiusTopLeft: 25.6, radiusTopRight: 19.2, radiusBottomRight: 0, radiusBottomLeft: 0, floats: true, right: 0, bottom: 0, left: 0, edge: "top", edgeWidth: 2, edgeColor: (0x24364aff, 0xe8e4d8ff), edgeDashed: false)),
    Rule("sheet-title", "", Style(paddingTop: 0, paddingRight: 0, paddingBottom: 8, paddingLeft: 0, fontSize: 19.2, weight: 700)),
    Rule("sheet-list", "", Style(row: false, scroll: true)),
    Rule("day", "", Style(paddingTop: 8, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, color: (0x52606fff, 0xa4aebaff), fontSize: 15.2, weight: 700)),
    Rule("notice", "", Style(row: true, gap: 9.6, paddingTop: 8, paddingRight: 11.2, paddingBottom: 8, paddingLeft: 11.2, minHeight: 44, align: "center", borderColor: (0x87917eff, 0x87917eff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, textAlign: "start", dashed: false)),
    Rule("notice", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("notice", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("notice-new", "", Style(background: (0xe7efd9ff, 0x253c30ff), borderColor: (0x397357ff, 0x378255ff), borderWidth: 1.5, dashed: false)),
    Rule("badge", "", Style(paddingTop: 0, paddingRight: 7.2, paddingBottom: 0, paddingLeft: 7.2, background: (0x9c4035ff, 0xa03d2cff), color: (0xffffffff, 0xffffffff), radiusTopLeft: 9.6, radiusTopRight: 9.6, radiusBottomRight: 9.6, radiusBottomLeft: 9.6, fontSize: 12.8, weight: 700, textAlign: "center")),
    Rule("bar-bell", "", Style(row: true, gap: 3.2, align: "center")),
    Rule("member", "", Style(row: false, gap: 14.4, paddingTop: 27.2, paddingRight: 23.2, paddingBottom: 23.2, paddingLeft: 23.2, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0x397357ff, 0x378255ff), borderWidth: 2, radiusTopLeft: 18.4, radiusTopRight: 12, radiusBottomRight: 16, radiusBottomLeft: 9.6, shadowX: 5, shadowY: 6, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0, dashed: false)),
    Rule("member-narrow", "", Style(paddingTop: 23.2, paddingRight: 16.8, paddingBottom: 16.8, paddingLeft: 16.8)),
    Rule("member-banner", "", Style(paddingTop: 9.6, paddingRight: 12.8, paddingBottom: 9.6, paddingLeft: 12.8, minHeight: 5.6, background: (0x397357ff, 0x378255ff), radiusTopLeft: 8.8, radiusTopRight: 8.8, radiusBottomRight: 8.8, radiusBottomLeft: 8.8)),
    Rule("member-banner-text", "", Style(color: (0xffffffff, 0xffffffff), weight: 700)),
    Rule("member-head", "", Style(row: true, gap: 17.6, align: "center")),
    Rule("member-head-narrow", "", Style(gap: 12.8)),
    Rule("member-lines", "", Style(row: false, gap: 5.6)),
    Rule("member-name", "", Style(fontSize: 33.6, lineHeight: 1.15, weight: 700, letterSpacing: -0.035)),
    Rule("member-name-narrow", "", Style(fontSize: 24)),
    Rule("chip-badge", "", Style(background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), letterSpacing: 0)),
    Rule("crown-big", "", Style(width: 38, height: 34, top: -17.6, left: 21.6)),
    Rule("next-bar", "", Style(clip: true, width: 224, height: 10.4, background: (0xc8e2e9ff, 0x2a3d52ff), radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4)),
    Rule("member-row", "", Style(row: true, gap: 9.6, align: "center")),
    Rule("fold", "", Style(row: true, gap: 9.6, minHeight: 38.4, align: "center")),
    Rule("fold", "focus", Style(outlineWidth: 3, outlineColor: (0x0758c9ff, 0x8ab6ffff))),
    Rule("socials", "", Style(row: true, wrap: true, gap: 11.2)),
    Rule("social", "", Style(row: true, gap: 5.6, minHeight: 32, align: "center")),
    Rule("stat", "", Style(row: false, paddingTop: 6.4, paddingRight: 14.4, paddingBottom: 6.4, paddingLeft: 14.4, align: "center", borderColor: (0x87917eff, 0x87917eff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("stat-count", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 21.6, lineHeight: 1.2, weight: 700)),
    Rule("wall-note", "", Style(row: false, gap: 8, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("wall-pinned", "", Style(borderColor: (0x397357ff, 0x378255ff), borderWidth: 2, dashed: false)),
    Rule("card-window", "", Style(width: 352)),
    Rule("swatch", "", Style(width: 30.4, height: 30.4, borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("swatch-small", "", Style(width: 16, height: 16, borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 1.5, radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, dashed: false)),
    Rule("start", "", Style(textAlign: "start")),
    Rule("setting-row", "", Style(row: true, gap: 9.6, paddingTop: 8, paddingRight: 11.2, paddingBottom: 8, paddingLeft: 11.2, align: "center", background: (0xfffdf8ff, 0x232f40ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("setting-picture", "", Style(width: 35.2, height: 35.2, radiusTopLeft: 4.8, radiusTopRight: 4.8, radiusBottomRight: 4.8, radiusBottomLeft: 4.8)),
    Rule("to-scan", "", Style(width: 224, height: 224, background: (0xffffffff, 0xffffffff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, dashed: false)),
    Rule("person-row", "", Style(row: true, gap: 12.8, align: "center")),
    Rule("person-name", "", Style(weight: 700, clamp: 1, textAlign: "start")),
    Rule("recent-text", "", Style(clamp: 1, textAlign: "start")),
    Rule("place", "", Style(row: true, width: 41.6, height: 35.2, align: "center", justify: "center", color: (0x52606fff, 0xa4aebaff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 6.4, radiusTopRight: 9.6, radiusBottomRight: 7.2, radiusBottomLeft: 10.4, weight: 700, dashed: false)),
    Rule("place-first", "", Style(background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24190aff, 0x24190aff), tilt: -4)),
    Rule("place-second", "", Style(background: (0x6d9ba4ff, 0x6d9ba4ff), color: (0x24190aff, 0x24190aff), tilt: 3)),
    Rule("place-third", "", Style(background: (0xd48764ff, 0xd48764ff), color: (0x24190aff, 0x24190aff), tilt: -2)),
    Rule("score", "", Style(row: false, align: "center")),
    Rule("post-tag-big", "", Style(paddingTop: 4.8, paddingRight: 16, paddingBottom: 4.8, paddingLeft: 16, minHeight: 40, fontSize: 16)),
    Rule("toy", "", Style(clip: true, width: 360, height: 300, background: (0xe7efd9ff, 0x253c30ff), borderColor: (0x87917eff, 0x87917eff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("confetti", "", Style(floats: true, top: 0, right: 0, bottom: 0, left: 0)),
    Rule("gold", "", Style(color: (0xe8a33dff, 0xe8a33dff))),
  ]

  public static let strong: [(Int, Style)] = [
    (0, Style(background: (0xffffffff, 0x000000ff), color: (0x000000ff, 0xffffffff), dotColor: (0xffffffff, 0x000000ff))),
    (7, Style(color: (0x0c2618ff, 0xffffffff))),
    (8, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (14, Style(color: (0x8f2416ff, 0x8f2416ff))),
    (16, Style(borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (18, Style(shadowColor: (0x000000ff, 0xffffffff))),
    (19, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (20, Style(background: (0x1f4d36ff, 0x1f4d36ff))),
    (21, Style(background: (0x0c2618ff, 0x0c2618ff))),
    (22, Style(color: (0x000000ff, 0x000000ff))),
    (23, Style(background: (0xf3cf67ff, 0xf3cf67ff))),
    (24, Style(background: (0x8f2416ff, 0x8f2416ff))),
    (25, Style(background: (0xffffffff, 0x000000ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x000000ff, 0xffffffff))),
    (26, Style(background: (0x6b1a12ff, 0x8f2416ff))),
    (27, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (28, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (31, Style(borderColor: (0x000000ff, 0xffffffff))),
    (35, Style(background: (0xffffffff, 0x000000ff), color: (0x000000ff, 0xffffffff), borderColor: (0x000000ff, 0xffffffff))),
    (38, Style(color: (0x000000ff, 0x000000ff), borderColor: (0x000000ff, 0x000000ff))),
    (41, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), edgeColor: (0x000000ff, 0xffffffff))),
    (42, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (43, Style(color: (0x000000ff, 0x000000ff))),
    (45, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (47, Style(color: (0x0c2618ff, 0xffffffff))),
    (48, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (49, Style(background: (0xffffffff, 0x000000ff), edgeColor: (0x000000ff, 0xffffffff))),
    (50, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (51, Style(color: (0x0c2618ff, 0xffffffff))),
    (53, Style(background: (0x1f4d36ff, 0x1f4d36ff))),
    (58, Style(background: (0xffffffff, 0x000000ff), shadowColor: (0x000000ff, 0xffffffff))),
    (62, Style(color: (0x0c2618ff, 0xffffffff))),
    (64, Style(color: (0x0c2618ff, 0xffffffff))),
    (66, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff))),
    (67, Style(background: (0xffffffff, 0x000000ff), color: (0x6b1a12ff, 0xffc9c0ff))),
    (68, Style(color: (0x000000ff, 0x000000ff))),
    (69, Style(color: (0x8f2416ff, 0x8f2416ff))),
    (72, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (81, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x000000ff, 0xffffffff))),
    (84, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (88, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (89, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (93, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (94, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (96, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (97, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (98, Style(borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (99, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (104, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (105, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (107, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (108, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (109, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (110, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (112, Style(color: (0x6b1a12ff, 0xffc9c0ff))),
    (116, Style(color: (0x333333ff, 0xd6d6d6ff), borderColor: (0x000000ff, 0xffffffff))),
    (118, Style(color: (0x333333ff, 0xd6d6d6ff), borderColor: (0x000000ff, 0xffffffff))),
    (120, Style(color: (0x000000ff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (121, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x000000ff, 0xffffffff))),
    (122, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (124, Style(color: (0x00502fff, 0x8ff0b8ff))),
    (133, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (135, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (136, Style(background: (0x1f4d36ff, 0x1f4d36ff))),
    (137, Style(color: (0x333333ff, 0xd6d6d6ff), borderColor: (0x000000ff, 0xffffffff))),
    (138, Style(color: (0x1f4d36ff, 0x1f4d36ff))),
    (139, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x000000ff, 0xffffffff))),
    (141, Style(background: (0xffffffff, 0x000000ff), color: (0x6b1a12ff, 0xffc9c0ff), borderColor: (0x8f2416ff, 0x8f2416ff))),
    (142, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (143, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (145, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (146, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (147, Style(background: (0x000000ff, 0xffffffff), borderColor: (0x000000ff, 0xffffffff))),
    (148, Style(edgeColor: (0x8f2416ff, 0x8f2416ff))),
    (152, Style(borderColor: (0x8f2416ff, 0x8f2416ff), edgeColor: (0x8f2416ff, 0x8f2416ff))),
    (153, Style(background: (0xffffffff, 0x000000ff))),
    (158, Style(borderColor: (0x0c2618ff, 0xffffffff), edgeColor: (0x0c2618ff, 0xffffffff))),
    (159, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x0c2618ff, 0xffffffff))),
    (161, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (162, Style(background: (0xffffffff, 0x000000ff))),
    (166, Style(borderColor: (0x000000ff, 0xffffffff))),
    (172, Style(edgeColor: (0x1f4d36ff, 0x1f4d36ff))),
    (173, Style(borderColor: (0x000000ff, 0xffffffff))),
    (175, Style(color: (0x5a4000ff, 0xf3cf67ff), borderColor: (0x5a4000ff, 0xf3cf67ff))),
    (176, Style(color: (0x0c2618ff, 0xffffffff))),
    (177, Style(borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (178, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (179, Style(color: (0x0c2618ff, 0xffffffff), borderColor: (0x0c2618ff, 0xffffffff))),
    (181, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (184, Style(color: (0x5a4000ff, 0xf3cf67ff))),
    (199, Style(background: (0xe2efd0ff, 0x0c2618ff))),
    (200, Style(color: (0x00502fff, 0x8ff0b8ff))),
    (201, Style(color: (0x00502fff, 0x8ff0b8ff))),
    (202, Style(background: (0x000000ff, 0xffffffff), color: (0x000000ff, 0xffffffff))),
    (203, Style(background: (0xe2efd0ff, 0x0c2618ff))),
    (204, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (207, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (209, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (210, Style(color: (0x0c2618ff, 0xffffffff))),
    (223, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (224, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (227, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (229, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (230, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (232, Style(color: (0x333333ff, 0xd6d6d6ff), edgeColor: (0x000000ff, 0xffffffff))),
    (233, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x00502fff, 0x8ff0b8ff))),
    (234, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (236, Style(color: (0x0c2618ff, 0xffffffff))),
    (237, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (240, Style(background: (0xe2efd0ff, 0x0c2618ff))),
    (241, Style(background: (0x000000ff, 0xffffffff))),
    (245, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (246, Style(borderColor: (0x000000ff, 0xffffffff))),
    (248, Style(color: (0x0c2618ff, 0xffffffff))),
    (250, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (255, Style(borderColor: (0x000000ff, 0xffffffff))),
    (256, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (257, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (258, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (260, Style(color: (0x0c2618ff, 0xffffffff))),
    (261, Style(borderColor: (0x000000ff, 0xffffffff))),
    (262, Style(color: (0x0c2618ff, 0xffffffff))),
    (266, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (267, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (268, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (269, Style(background: (0x1f4d36ff, 0x1f4d36ff), borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (271, Style(background: (0xe2efd0ff, 0x0a1a2aff))),
    (272, Style(background: (0x1f4d36ff, 0x1f4d36ff))),
    (273, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (274, Style(borderColor: (0x000000ff, 0xffffffff))),
    (276, Style(background: (0x8f2416ff, 0x8f2416ff))),
    (277, Style(background: (0xffffffff, 0x000000ff), color: (0x00502fff, 0x8ff0b8ff), borderColor: (0x000000ff, 0xffffffff))),
    (278, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (280, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (282, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (284, Style(background: (0xe2efd0ff, 0x0c2618ff))),
    (285, Style(color: (0x8f2416ff, 0x8f2416ff))),
    (286, Style(background: (0x8f2416ff, 0x8f2416ff))),
    (288, Style(background: (0x000000ff, 0xffffffff))),
    (290, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x000000ff, 0xffffffff))),
    (295, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (297, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (298, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (301, Style(color: (0x00502fff, 0x8ff0b8ff))),
    (303, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (305, Style(color: (0x00502fff, 0x8ff0b8ff))),
    (311, Style(background: (0xffffffff, 0x000000ff), edgeColor: (0x000000ff, 0xffffffff))),
    (314, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (316, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (317, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (318, Style(color: (0x000000ff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (319, Style(background: (0xf3cf67ff, 0xf3cf67ff))),
    (321, Style(borderColor: (0x000000ff, 0x000000ff))),
    (329, Style(edgeColor: (0x000000ff, 0xffffffff))),
    (330, Style(edgeColor: (0x000000ff, 0xffffffff))),
    (334, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (336, Style(shadowColor: (0x000000ff, 0xffffffff))),
    (337, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (338, Style(background: (0xe2efd0ff, 0x0c2618ff), borderColor: (0x000000ff, 0xffffffff), edgeColor: (0x8f2416ff, 0x8f2416ff))),
    (343, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (345, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (349, Style(background: (0xffffffff, 0x000000ff), edgeColor: (0x000000ff, 0xffffffff))),
    (351, Style(color: (0x000000ff, 0xffffffff))),
    (352, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (356, Style(background: (0xffffffff, 0x000000ff), edgeColor: (0x000000ff, 0xffffffff))),
    (359, Style(color: (0x333333ff, 0xd6d6d6ff))),
    (360, Style(borderColor: (0x000000ff, 0xffffffff))),
    (361, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (362, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (363, Style(background: (0xe2efd0ff, 0x0c2618ff), borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (364, Style(background: (0x6b1a12ff, 0x8f2416ff))),
    (366, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x1f4d36ff, 0x1f4d36ff), shadowColor: (0x000000ff, 0xffffffff))),
    (368, Style(background: (0x1f4d36ff, 0x1f4d36ff))),
    (375, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff))),
    (377, Style(background: (0xe2efd0ff, 0x0a1a2aff))),
    (380, Style(outlineColor: (0x0040b0ff, 0xffd84dff))),
    (383, Style(borderColor: (0x000000ff, 0xffffffff))),
    (384, Style(color: (0x0c2618ff, 0xffffffff))),
    (385, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (386, Style(borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (388, Style(borderColor: (0x000000ff, 0xffffffff))),
    (389, Style(borderColor: (0x000000ff, 0xffffffff))),
    (391, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff))),
    (393, Style(borderColor: (0x000000ff, 0xffffffff))),
    (397, Style(color: (0x333333ff, 0xd6d6d6ff), borderColor: (0x000000ff, 0xffffffff))),
    (403, Style(background: (0xe2efd0ff, 0x0c2618ff), borderColor: (0x000000ff, 0xffffffff))),
  ]
}
