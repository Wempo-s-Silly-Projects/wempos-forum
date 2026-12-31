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
    return Js.object([("home", Js.text("")), ("list", Js.text("")), ("bell", Js.text("")), ("logout", Js.text("")), ("dots", Js.text("")), ("sun", Js.text("")), ("moon", Js.text("")), ("magnifier", Js.text("")), ("mark", Js.text("")), ("lightbulb", Js.text("")), ("trophy", Js.text("")), ("scroll", Js.text("")), ("tag", Js.text("")), ("thumbUp", Js.text("")), ("thumbDown", Js.text("")), ("eye", Js.text("")), ("chat", Js.text("")), ("open", Js.text("")), ("link", Js.text("")), ("pin", Js.text("")), ("image", Js.text("")), ("lock", Js.text("")), ("languages", Js.text("")), ("poll", Js.text("")), ("person", Js.text("")), ("back", Js.text("")), ("forward", Js.text("")), ("cross", Js.text("")), ("flag", Js.text("")), ("reply", Js.text("")), ("quote", Js.text("")), ("shield", Js.text("")), ("share", Js.text("")), ("signIn", Js.text("")), ("refresh", Js.text("")), ("up", Js.text("")), ("down", Js.text("")), ("history", Js.text("")), ("arrowUp", Js.text("")), ("arrowDown", Js.text("")), ("compass", Js.text("")), ("personRound", Js.text("")), ("award", Js.text("")), ("check", Js.text("")), ("activity", Js.text("")), ("clock", Js.text("")), ("calendar", Js.text("")), ("sort", Js.text("")), ("chats", Js.text("")), ("people", Js.text("")), ("newspaper", Js.text("")), ("hourglass", Js.text("")), ("warning", Js.text("")), ("inbox", Js.text("")), ("loader", Js.text("")), ("puzzle", Js.text("")), ("palette", Js.text("")), ("question", Js.text("")), ("megaphone", Js.text("")), ("hash", Js.text("")), ("code", Js.text("")), ("page", Js.text("")), ("scale", Js.text("")), ("globe", Js.text("")), ("sparkles", Js.text("")), ("keyboard", Js.text("")), ("funnel", Js.text(""))])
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

  private static func PLACES() -> Value {
    return Js.list([Js.object([("icon", Js.get(ICONS(), Js.text("trophy"))), ("word", Js.text("nav.leaderboard")), ("href", Js.text("/leaderboard")), ("needs", Js.text("leaderboard"))]), Js.object([("icon", Js.get(ICONS(), Js.text("scroll"))), ("word", Js.text("nav.rules")), ("href", Js.text("/rules")), ("needs", Js.text("rules"))]), Js.object([("icon", Js.get(ICONS(), Js.text("tag"))), ("word", Js.text("nav.tags")), ("href", Js.text("/tags")), ("needs", Js.text("tags"))])])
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

  private static func FOOTER() -> Value {
    return Js.list([Js.object([("icon", Js.get(ICONS(), Js.text("code"))), ("word", Js.text("shell.sourceCode")), ("href", Js.text("https://github.com/Wempo-s-Silly-Projects/wempos-forum"))]), Js.object([("icon", Js.get(ICONS(), Js.text("page"))), ("word", Js.text("shell.terms")), ("href", Js.text("/terms"))]), Js.object([("icon", Js.get(ICONS(), Js.text("shield"))), ("word", Js.text("shell.privacy")), ("href", Js.text("/privacy"))]), Js.object([("icon", Js.get(ICONS(), Js.text("scale"))), ("word", Js.text("shell.copyright")), ("href", Js.text("/copyright"))]), Js.object([("icon", Js.get(ICONS(), Js.text("flag"))), ("word", Js.text("shell.takeItDown")), ("href", Js.text("/take-it-down"))])])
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
    return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("text-"), Js.get(part, Js.text("type"))]))), ("text", Js.get(part, Js.text("text")))]), Js.list([]))
  }

  private static func line(_ post: Value, _ parts: Value, _ look: Value) -> Value {
    return Js.el(Js.text("p"), Js.object([("class", Js.glue(Js.list([Js.text("words "), look])))]), Js.list([Js.map(parts, { (part: Value, unused1_: Value) -> Value in
      return piece(post, part)
    })]))
  }

  private static func block(_ post: Value, _ given5_: Value) -> Value {
    let from6_ = given5_
    let kind = Js.get(from6_, Js.text("kind"))
    let level = Js.get(from6_, Js.text("level"))
    let text = Js.get(from6_, Js.text("text"))
    let lines = Js.get(from6_, Js.text("lines"))
    if Js.same(kind, Js.text("code")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("code-block"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words code"))]), Js.list([text]))]))
    }
    if Js.same(kind, Js.text("heading")).truthy {
      return Js.el(Js.text("h3"), Js.object([("class", Js.glue(Js.list([Js.text("words heading-"), (Js.more(level, Js.number(2.0)).truthy ? Js.number(3.0) : level)])))]), Js.list([Js.map(Js.get(lines, Js.number(0.0)), { (part: Value, unused1_: Value) -> Value in
        return piece(post, part)
      })]))
    }
    if Js.same(kind, Js.text("list")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("list"))]), Js.list([Js.map(lines, { (parts: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("div"), Js.object([("class", Js.text("list-item"))]), Js.list([Js.el(Js.text("span"), Js.object([("text", Js.text("•"))]), Js.list([])), line(post, parts, Js.text("grow"))]))
      })]))
    }
    if Js.same(kind, Js.text("quote")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("quote"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("quote-strip"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("quote-text"))]), Js.list([Js.map(lines, { (parts: Value, unused1_: Value) -> Value in
        return line(post, parts, Js.text(""))
      })]))]))
    }
    return line(post, Js.get(lines, Js.number(0.0)), Js.text("body"))
  }

  private static func written(_ post: Value, _ words: Value) -> Value {
    let blocks = Js.map(Js.get(post, Js.text("blocks")), { (one: Value, unused1_: Value) -> Value in
      return block(post, one)
    })
    if Js.not(Js.get(post, Js.text("long"))).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("written"))]), Js.list([blocks]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("written"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (Js.get(post, Js.text("unfolded")).truthy ? Js.text("written") : Js.text("written folded")))]), Js.list([blocks])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleFold")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon((Js.get(post, Js.text("unfolded")).truthy ? Js.get(ICONS(), Js.text("up")) : Js.get(ICONS(), Js.text("down")))), Js.get(words, (Js.get(post, Js.text("unfolded")).truthy ? Js.text("longPost.showLess") : Js.text("longPost.showMore")))]))]))
  }

  private static func avatar(_ given7_: Value, _ look: Value) -> Value {
    let from8_ = given7_
    let picture = Js.get(from8_, Js.text("picture"))
    let drawing = Js.get(from8_, Js.text("drawing"))
    let about = Js.get(from8_, Js.text("about"))
    if picture.truthy {
      return Js.el(Js.text("img"), Js.object([("class", Js.glue(Js.list([Js.text("avatar "), look]))), ("src", picture), ("alt", about)]), Js.list([]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.glue(Js.list([Js.text("avatar avatar-drawn "), look]))), ("aria-label", about)]), Js.list([Js.map(Js.get(drawing, Js.text("rows")), { (row: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("div"), Js.object([("class", Js.text("avatar-row"))]), Js.list([Js.map(row, { (filled: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("div"), Js.object([("class", Js.text("avatar-square")), ("style", (filled.truthy ? Js.object([("background", Js.get(drawing, Js.text("color")))]) : Js.nothing()))]), Js.list([]))
      })]))
    })]))
  }

  private static func byline(_ post: Value, _ words: Value) -> Value {
    let from9_ = post
    let author = Js.get(from9_, Js.text("author"))
    let rank = Js.get(from9_, Js.text("rank"))
    let place = Js.both(rank, { Js.el(Js.text("span"), Js.object([("class", Js.text("rank")), ("text", Js.glue(Js.list([Js.text("#"), rank])))]), Js.list([])) })
    if Js.not(author).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("author"))]), Js.list([place, Js.el(Js.text("span"), Js.object([("class", Js.text("name")), ("text", Js.get(words, Js.text("render.removedAccount")))]), Js.list([]))]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("author"))]), Js.list([place, Js.el(Js.text("div"), Js.object([]), Js.list([avatar(author, Js.text("")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.object([("class", Js.text("crown")), ("src", CROWN()), ("alt", Js.text(""))]), Js.list([])) })])), Js.el(Js.text("button"), Js.object([("class", Js.text("name name-link")), ("text", Js.get(author, Js.text("name"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(author, Js.text("href"))]))])]))]))]), Js.list([])), Js.map(Js.get(author, Js.text("chips")), { (given10_: Value, unused1_: Value) -> Value in
      let from11_ = given10_
      let kind = Js.get(from11_, Js.text("kind"))
      let text = Js.get(from11_, Js.text("text"))
      let title = Js.get(from11_, Js.text("title"))
      return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("chip chip-"), kind]))), ("title", title), ("text", (Js.same(kind, Js.text("flair")).truthy ? text : Js.upper(text)))]), Js.list([]))
    })]))
  }

  private static func marks(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("marks"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("title", Js.get(post, Js.text("full"))), ("text", Js.get(post, Js.text("ago")))]), Js.list([])), Js.both(Js.get(post, Js.text("edited")), { Js.el(Js.text("button"), Js.object([("class", Js.text("time time-link")), ("text", Js.glue(Js.list([Js.get(words, Js.text("render.edited")), Js.text(" "), Js.get(words, Js.text("render.history"))]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleHistory")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([])) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon pinned")), ("text", Js.get(ICONS(), Js.text("pin"))), ("aria-label", Js.get(words, Js.text("render.pinned"))), ("title", Js.get(words, Js.text("render.pinned")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("featured")), { (Js.get(Js.get(post, Js.text("featured")), Js.text("href")).truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("chip featured")), ("text", Js.get(Js.get(post, Js.text("featured")), Js.text("host"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(Js.get(post, Js.text("featured")), Js.text("href"))]))])]))]))]), Js.list([])) : Js.el(Js.text("span"), Js.object([("class", Js.text("chip featured")), ("title", Js.get(words, Js.text("render.newMemberTitle"))), ("text", Js.get(Js.get(post, Js.text("featured")), Js.text("host")))]), Js.list([]))) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon muted")), ("text", Js.get(ICONS(), Js.text("lock"))), ("aria-label", Js.get(words, Js.text("threadLock.note"))), ("title", Js.get(words, Js.text("threadLock.note")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("chip decided-"), Js.get(post, Js.text("decided"))]))), ("text", Js.get(words, (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy ? Js.text("render.resolved") : Js.text("render.declined"))))]), Js.list([])) })]))
  }

  private static func pictures(_ post: Value, _ words: Value) -> Value {
    let all = Js.get(post, Js.text("pictures"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("pictures"))]), Js.list([Js.map(all, { (given12_: Value, index: Value) -> Value in
      let from13_ = given12_
      let src = Js.get(from13_, Js.text("src"))
      let awaiting = Js.get(from13_, Js.text("awaiting"))
      return Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("picture-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openPicture")), ("with", Js.list([src]))])]))])), ("aria-label", (Js.more(Js.get(all, Js.text("length")), Js.number(1.0)).truthy ? Js.join(Js.split(Js.join(Js.split(Js.get(words, Js.text("render.viewFullImageOf")), Js.text("{index}")), Js.add(index, Js.number(1.0))), Js.text("{total}")), Js.get(all, Js.text("length"))) : Js.get(words, Js.text("render.viewFullImage"))))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("picture")), ("src", src), ("alt", Js.text(""))]), Js.list([]))])), Js.both(awaiting, { note(Js.get(ICONS(), Js.text("image")), Js.get(words, Js.text("render.imageAwaitingReview")), Js.text("")) })])
    })]))
  }

  private static func reply(_ post: Value, _ given14_: Value) -> Value {
    let from15_ = given14_
    let name = Js.get(from15_, Js.text("name"))
    let picture = Js.get(from15_, Js.text("picture"))
    let text = Js.get(from15_, Js.text("text"))
    let ago = Js.get(from15_, Js.text("ago"))
    let full = Js.get(from15_, Js.text("full"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("reply")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([Js.both(picture, { Js.el(Js.text("img"), Js.object([("class", Js.text("avatar avatar-small")), ("src", picture), ("alt", Js.text(""))]), Js.list([])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-name")), ("text", name)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-text")), ("text", text)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-time")), ("title", full), ("text", ago)]), Js.list([]))]))
  }

  private static func replies(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("replies"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chats"))), Js.get(words, Js.text("render.repliesCaption"))])), Js.map(Js.get(post, Js.text("latestReplies")), { (one: Value, unused1_: Value) -> Value in
      return reply(post, one)
    })]))
  }

  private static func poll(_ given16_: Value) -> Value {
    let from17_ = given16_
    let question = Js.get(from17_, Js.text("question"))
    let options = Js.get(from17_, Js.text("options"))
    let total = Js.get(from17_, Js.text("total"))
    let when = Js.get(from17_, Js.text("note"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("poll"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-question"))]), Js.list([icon(Js.get(ICONS(), Js.text("poll"))), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", question)]), Js.list([]))])), Js.map(options, { (given18_: Value, unused1_: Value) -> Value in
      let from19_ = given18_
      let label = Js.get(from19_, Js.text("label"))
      let count = Js.get(from19_, Js.text("count"))
      let share = Js.get(from19_, Js.text("share"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("poll-row"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("poll-label")), ("text", label)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("poll-bar"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-fill")), ("style", Js.object([("width", share)]))]), Js.list([]))])), Js.el(Js.text("span"), Js.object([("class", Js.text("muted")), ("text", count)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("poll-share")), ("text", share)]), Js.list([]))]))
    }), Js.el(Js.text("div"), Js.object([("class", Js.text("poll-foot"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("people"))), total])), Js.both(when, { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("clock"))), when])) })]))]))
  }

  private static func history(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("history"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, Js.text("render.earlierVersions"))])), Js.both(Js.same(Js.get(Js.get(post, Js.text("history")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("render.noEarlierVersions")))]), Js.list([])) }), Js.map(Js.get(post, Js.text("history")), { (given20_: Value, unused1_: Value) -> Value in
      let from21_ = given20_
      let ago = Js.get(from21_, Js.text("ago"))
      let full = Js.get(from21_, Js.text("full"))
      let text = Js.get(from21_, Js.text("text"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("history-version"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("title", full), ("text", ago)]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([text]))]))
    })]))
  }

  private static func openButton(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("title", Js.get(words, Js.text("render.openPost"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("feed.openThread"))]))
  }

  private static func reaction(_ letter: Value, _ label: Value, _ count: Value, _ heat: Value) -> Value {
    let name = (Js.same(count, Js.nothing()).truthy ? label : Js.glue(Js.list([label, Js.text(" ("), count, Js.text(")")])))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("disabled", Js.yes()), ("aria-label", name), ("title", name)]), Js.list([countIcon(letter), Js.both(Js.different(count, Js.nothing()), { Js.el(Js.text("span"), Js.object([("class", (heat.truthy ? Js.glue(Js.list([Js.text("heat-"), heat])) : Js.text(""))), ("text", count)]), Js.list([])) })]))
  }

  private static func buttons(_ post: Value, _ given22_: Value, _ given24_: Value) -> Value {
    let from23_ = given22_
    let toggle = Js.get(from23_, Js.text("toggle"))
    let opened = Js.get(from23_, Js.text("opened"))
    let from25_ = given24_
    let words = Js.get(from25_, Js.text("words"))
    let room = Js.get(from25_, Js.text("room"))
    let copied = Js.get(from25_, Js.text("copied"))
    let thread = Js.get(from25_, Js.text("thread"))
    let starts = Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.same(Js.get(Js.get(thread, Js.text("post")), Js.text("id")), Js.get(post, Js.text("id"))) })
    let opens = Js.both(Js.not(starts), { Js.either(Js.different(room, Js.text("phone")), { thread }) })
    return Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([reaction(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes")), Js.get(post, Js.text("likeHeat"))), reaction(Js.get(ICONS(), Js.text("thumbDown")), Js.get(words, Js.text("render.dislike")), Js.get(post, Js.text("dislikes")), Js.nothing()), Js.both(Js.different(Js.get(post, Js.text("views")), Js.nothing()), { Js.el(Js.text("div"), Js.object([("class", Js.text("button quiet")), ("aria-label", Js.glue(Js.list([Js.get(words, Js.text("render.views")), Js.text(" ("), Js.get(post, Js.text("views")), Js.text(")")]))), ("title", Js.get(words, Js.text("render.views")))]), Js.list([countIcon(Js.get(ICONS(), Js.text("eye"))), Js.el(Js.text("span"), Js.object([("class", (Js.get(post, Js.text("viewHeat")).truthy ? Js.glue(Js.list([Js.text("heat-"), Js.get(post, Js.text("viewHeat"))])) : Js.text(""))), ("text", Js.get(post, Js.text("views")))]), Js.list([]))])) }), Js.both(Js.more(Js.get(post, Js.text("replies")), Js.number(0.0)), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("aria-label", Js.glue(Js.list([Js.get(words, Js.text("render.replies")), Js.text(" ("), Js.get(post, Js.text("replies")), Js.text(")")]))), ("title", Js.get(words, Js.text("render.replies"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chat"))), Js.get(post, Js.text("replies"))])) }), Js.both(starts, { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyLink")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("share"))), Js.get(words, Js.text("share.button"))])) }), Js.both(opens, { openButton(post, words) }), Js.both(toggle, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleReplies")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([countIcon((opened.truthy ? Js.get(ICONS(), Js.text("up")) : Js.get(ICONS(), Js.text("down")))), toggle])) }), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("threadActions.more"))), ("title", Js.get(words, Js.text("threadActions.more"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("dots")))])), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("render.linkCopied"))])) })]))
  }

  private static func card(_ post: Value, _ about: Value, _ state: Value) -> Value {
    let from26_ = about
    let index = Js.get(from26_, Js.text("index"))
    let fresh = Js.get(from26_, Js.text("fresh"))
    let from27_ = state
    let words = Js.get(from27_, Js.text("words"))
    let wide = Js.get(from27_, Js.text("wide"))
    let thread = Js.get(from27_, Js.text("thread"))
    let here = Js.both(thread, { Js.same(Js.get(thread, Js.text("at")), Js.get(post, Js.text("id"))) })
    let look = Js.glue(Js.list([Js.text("card "), (wide.truthy ? Js.text("") : Js.text("card-narrow")), Js.text(" "), (Js.get(post, Js.text("hidden")).truthy ? Js.text("card-hidden") : Js.text("")), Js.text(" "), (fresh.truthy ? Js.text("strip-new") : Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))), Js.text(" "), (here.truthy ? Js.text("card-here") : Js.text(""))]))
    let inside = Js.list([Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("top-line") : Js.text("top-line top-line-narrow")))]), Js.list([byline(post, words), marks(post, words), Js.both(fresh, { Js.el(Js.text("span"), Js.object([("class", Js.text("new-chip")), ("text", Js.get(words, Js.text("catchUp.newChip")))]), Js.list([])) })])), Js.both(Js.get(post, Js.text("notice")), { note(Js.get(ICONS(), Js.text("hourglass")), Js.get(post, Js.text("notice")), Js.text("note-red")) }), written(post, words), Js.both(Js.get(post, Js.text("inReplyTo")), { Js.el(Js.text("button"), Js.object([("class", Js.text("in-reply-to")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("href"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("reply"))), Js.el(Js.text("span"), Js.object([("class", Js.text("two-lines grow")), ("text", Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("text")))]), Js.list([]))])) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { pictures(post, words) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("latestReplies")), Js.text("length")), Js.number(0.0)), { replies(post, words) }), Js.both(Js.get(post, Js.text("poll")), { poll(Js.get(post, Js.text("poll"))) }), buttons(post, about, state), Js.both(Js.get(post, Js.text("history")), { history(post, words) })])
    if Js.either(wide, { thread }).truthy {
      return Js.el(Js.text("article"), Js.object([("id", Js.glue(Js.list([Js.text("post-"), Js.get(post, Js.text("id"))]))), ("class", look), ("on", Js.object([("contextmenu", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([inside]))
    }
    return Js.el(Js.text("article"), Js.object([("id", Js.glue(Js.list([Js.text("post-"), Js.get(post, Js.text("id"))]))), ("class", Js.glue(Js.list([look, Js.text(" card-tap")]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])])), ("contextmenu", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([inside]))
  }

  private static func slipCount(_ letter: Value, _ label: Value, _ count: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", Js.text("slip-count")), ("aria-label", Js.glue(Js.list([label, Js.text(" ("), count, Js.text(")")])))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", letter)]), Js.list([])), Js.el(Js.text("span"), Js.object([("text", count)]), Js.list([]))]))
  }

  private static func slip(_ post: Value, _ index: Value, _ given28_: Value) -> Value {
    let from29_ = given28_
    let words = Js.get(from29_, Js.text("words"))
    let thread = Js.get(from29_, Js.text("thread"))
    let copied = Js.get(from29_, Js.text("copied"))
    let from30_ = post
    let author = Js.get(from30_, Js.text("author"))
    let open_ = Js.both(thread, { Js.same(Js.get(thread, Js.text("id")), Js.get(post, Js.text("id"))) })
    return Js.el(Js.text("article"), Js.object([("id", Js.glue(Js.list([Js.text("slip-"), Js.get(post, Js.text("id"))]))), ("class", Js.glue(Js.list([Js.text("slip "), (Js.get(post, Js.text("hidden")).truthy ? Js.text("card-hidden") : Js.text("")), Js.text(" "), (open_.truthy ? Js.text("slip-open") : Js.get(STRIPS(), Js.remainder(index, Js.number(3.0))))]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pick")), ("with", Js.list([Js.get(post, Js.text("id"))]))])])), ("contextmenu", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("slip-top"))]), Js.list([Js.both(author, { Js.el(Js.text("div"), Js.object([]), Js.list([avatar(author, Js.text("avatar-slip")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.object([("class", Js.text("crown crown-slip")), ("src", CROWN()), ("alt", Js.text(""))]), Js.list([])) })])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("slip-name")), ("text", (author.truthy ? Js.get(author, Js.text("name")) : Js.get(words, Js.text("render.removedAccount"))))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("slip-time")), ("title", Js.get(post, Js.text("full"))), ("text", Js.get(post, Js.text("ago")))]), Js.list([]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("slip-text")), ("text", Js.get(post, Js.text("gist")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("slip-marks"))]), Js.list([Js.both(Js.get(post, Js.text("rank")), { Js.el(Js.text("span"), Js.object([("class", Js.text("rank")), ("text", Js.glue(Js.list([Js.text("#"), Js.get(post, Js.text("rank"))])))]), Js.list([])) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon pinned")), ("text", Js.get(ICONS(), Js.text("pin"))), ("aria-label", Js.get(words, Js.text("render.pinned")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", Js.get(ICONS(), Js.text("lock"))), ("aria-label", Js.get(words, Js.text("threadLock.note")))]), Js.list([])) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", Js.get(ICONS(), Js.text("image")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("poll")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon slip-icon")), ("text", Js.get(ICONS(), Js.text("poll")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("chip decided-"), Js.get(post, Js.text("decided"))]))), ("text", Js.get(words, (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy ? Js.text("render.resolved") : Js.text("render.declined"))))]), Js.list([])) }), Js.both(Js.different(Js.get(post, Js.text("likes")), Js.nothing()), { slipCount(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes"))) }), slipCount(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("render.replies")), Js.get(post, Js.text("replies"))), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("check"))), Js.get(words, Js.text("render.linkCopied"))])) })]))]))
  }

  private static func inList(_ post: Value, _ index: Value, _ state: Value) -> Value {
    return (Js.same(Js.get(state, Js.text("room")), Js.text("three")).truthy ? slip(post, index, state) : card(post, Js.object([("index", index), ("toggle", Js.nothing()), ("fresh", Js.no())]), state))
  }

  private static func tape() -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("tape"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("tape-end"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("tape-end"))]), Js.list([]))]))
  }

  private static func introduction(_ given31_: Value) -> Value {
    let from32_ = given31_
    let words = Js.get(from32_, Js.text("words"))
    let wide = Js.get(from32_, Js.text("wide"))
    let lively = Js.get(from32_, Js.text("lively"))
    return Js.el(Js.text("section"), Js.object([("class", (wide.truthy ? Js.text("intro") : Js.text("intro intro-narrow")))]), Js.list([tape(), Js.el(Js.text("h1"), Js.object([("class", (wide.truthy ? Js.text("intro-title") : Js.text("intro-title intro-title-narrow"))), ("data-enter", Js.both(lively, { Js.text("type") })), ("text", Js.get(words, Js.text("feed.introTitle")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("intro-text")), ("text", Js.get(words, Js.text("intro.welcome")))]), Js.list([])), Js.both(wide, { Js.el(Js.text("div"), Js.object([("class", Js.text("tags"))]), Js.list([Js.map(Js.list([Js.text("intro.interestOnline"), Js.text("intro.interestThemes"), Js.text("intro.interestFlairs"), Js.text("intro.interestBanners"), Js.text("intro.interestMore")]), { (word: Value, index: Value) -> Value in
      return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("tag "), Js.fallback(Js.get(TAG_LOOKS(), index), { Js.text("") })])))]), Js.list([countIcon(Js.get(TAG_ICONS(), index)), Js.get(words, word)]))
    })])) }), Js.both(Js.not(wide), { Js.el(Js.text("button"), Js.object([("class", Js.text("button primary panel-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn"))])) }), Js.el(Js.text("span"), Js.object([("class", (wide.truthy ? Js.text("doodle doodle-wide") : Js.text("doodle doodle-narrow"))), ("text", Js.text(":3"))]), Js.list([]))]))
  }

  private static func door(_ given33_: Value) -> Value {
    let from34_ = given33_
    let words = Js.get(from34_, Js.text("words"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([heading(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("auth.doorTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("auth.signInBody")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button primary panel-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn"))]))]))
  }

  private static func view(_ letter: Value, _ label: Value, _ picked: Value, _ id: Value, _ wide: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("view "), (picked.truthy ? Js.text("picked") : Js.text("")), Js.text(" "), (wide.truthy ? Js.text("") : Js.text("view-narrow"))]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openView")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(letter), label]))
  }

  private static func views(_ given35_: Value) -> Value {
    let from36_ = given35_
    let words = Js.get(from36_, Js.text("words"))
    let newest = Js.get(from36_, Js.text("newest"))
    let wide = Js.get(from36_, Js.text("wide"))
    let can = Js.get(from36_, Js.text("can"))
    return Js.both(Js.get(can, Js.text("sort")), { Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("feed.viewLabel")))]), Js.list([view(Js.get(ICONS(), Js.text("activity")), Js.get(words, Js.text("feed.viewActive")), Js.not(newest), Js.text("latest"), wide), view(Js.get(ICONS(), Js.text("clock")), Js.get(words, Js.text("feed.viewNewest")), newest, Js.text("new"), wide)])) })
  }

  private static func posts_(_ state: Value) -> Value {
    let from37_ = state
    let words = Js.get(from37_, Js.text("words"))
    let status = Js.get(from37_, Js.text("status"))
    let message = Js.get(from37_, Js.text("message"))
    let posts = Js.get(from37_, Js.text("posts"))
    let board = Js.get(from37_, Js.text("board"))
    let hasMore = Js.get(from37_, Js.text("hasMore"))
    let loadingMore = Js.get(from37_, Js.text("loadingMore"))
    let ended = Js.get(from37_, Js.text("ended"))
    if Js.same(status, Js.text("loading")).truthy {
      return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
    }
    if Js.same(status, Js.text("failed")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", message)]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("list")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))]))
    }
    if Js.not(Js.get(posts, Js.text("length"))).truthy {
      return nothing(Js.get(ICONS(), Js.text("inbox")), Js.get(state, Js.text("empty")))
    }
    let older = Js.get(words, (Js.same(board, Js.text("suggestions")).truthy ? Js.text("feed.loadOlderSuggestions") : Js.text("feed.loadOlderPosts")))
    return Js.list([Js.map(posts, { (post: Value, index: Value) -> Value in
      return inList(post, index, state)
    }), Js.both(hasMore, { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("disabled", loadingMore), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadMore")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), (loadingMore.truthy ? Js.get(words, Js.text("common.loading")) : older)])) }), Js.both(ended, { Js.el(Js.text("div"), Js.object([("class", Js.text("end"))]), Js.list([Js.el(Js.text("p"), Js.object([("text", Js.get(words, Js.text("feed.endOfFeed")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toTop")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("arrowUp"))), Js.get(words, Js.text("feed.backToTop"))]))])) })])
  }

  private static func glance(_ given38_: Value) -> Value {
    let from39_ = given38_
    let words = Js.get(from39_, Js.text("words"))
    let thread = Js.get(from39_, Js.text("thread"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("glance")), ("aria-label", Js.get(words, Js.text("glance.label")))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("said"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("people"))), Js.get(thread, Js.text("people"))])), Js.both(Js.get(thread, Js.text("top")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([Js.get(Js.get(thread, Js.text("top")), Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("award"))), Js.get(Js.get(thread, Js.text("top")), Js.text("label"))])) })]))
  }

  private static func ways(_ given40_: Value) -> Value {
    let from41_ = given40_
    let words = Js.get(from41_, Js.text("words"))
    let thread = Js.get(from41_, Js.text("thread"))
    let from42_ = thread
    let enough = Js.get(from42_, Js.text("enough"))
    let byAuthor = Js.get(from42_, Js.text("byAuthor"))
    let listed = Js.get(from42_, Js.text("listed"))
    let jumping = Js.get(from42_, Js.text("jumping"))
    let entries = Js.get(from42_, Js.text("entries"))
    return Js.list([Js.both(Js.either(Js.either(enough, { byAuthor }), { listed }), { Js.el(Js.text("nav"), Js.object([("class", Js.text("jumps")), ("aria-label", Js.get(words, Js.text("outline.label")))]), Js.list([Js.el(Js.text("button"), Js.object([("class", (jumping.truthy ? Js.text("button quiet small-button button-open") : Js.text("button quiet small-button"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleJumps")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("compass"))), Js.get(words, Js.text("outline.toggle"))])), Js.both(jumping, { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.both(enough, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToLatest")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("arrowDown"))), Js.get(words, Js.text("post.latestReply"))])) }), Js.both(byAuthor, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToAuthor")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("personRound"))), Js.get(words, Js.text("post.nextAuthorReply"))])) }), Js.both(enough, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([Js.get(Js.get(thread, Js.text("post")), Js.text("id"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("arrowUp"))), Js.get(words, Js.text("post.firstPost"))])) })])) }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("entries"))]), Js.list([Js.map(entries, { (given43_: Value, unused1_: Value) -> Value in
      let from44_ = given43_
      let id = Js.get(from44_, Js.text("id"))
      let name = Js.get(from44_, Js.text("name"))
      let ago = Js.get(from44_, Js.text("ago"))
      return Js.el(Js.text("button"), Js.object([("class", (Js.same(Js.get(thread, Js.text("at")), id).truthy ? Js.text("entry entry-here") : Js.text("entry"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-name")), ("text", name)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("text", ago)]), Js.list([]))]))
    })])) })])) })])
  }

  private static func filterBox(_ given45_: Value) -> Value {
    let from46_ = given45_
    let words = Js.get(from46_, Js.text("words"))
    let thread = Js.get(from46_, Js.text("thread"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter")), ("aria-label", Js.get(words, Js.text("replyFilter.label")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("filter")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("replyFilter.label"))), ("placeholder", Js.get(words, Js.text("replyFilter.placeholder"))), ("value", Js.get(Js.get(thread, Js.text("filter")), Js.text("text"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("filter")]))])]))]))]), Js.list([])), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("clearFilter")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("replyFilter.clear"))])) })])), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")))]), Js.list([])) })]))
  }

  private static func answer(_ one: Value, _ index: Value, _ state: Value) -> Value {
    return Js.list([Js.both(Js.get(one, Js.text("firstNew")), { Js.el(Js.text("div"), Js.object([("id", Js.text("new")), ("class", Js.text("news"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("news-line"))]), Js.list([])), Js.el(Js.text("span"), Js.object([("text", Js.get(Js.get(state, Js.text("words")), Js.text("catchUp.divider")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("news-line"))]), Js.list([]))])) }), card(Js.get(one, Js.text("card")), Js.object([("index", index), ("toggle", Js.get(one, Js.text("toggle"))), ("opened", Js.different(Js.get(one, Js.text("under")), Js.nothing())), ("fresh", Js.get(one, Js.text("new")))]), state), Js.both(Js.get(one, Js.text("under")), { Js.el(Js.text("div"), Js.object([("class", Js.text("under"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("under-line"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("under-replies"))]), Js.list([Js.both(Js.get(one, Js.text("waiting")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(Js.get(state, Js.text("words")), Js.text("common.loading")))]), Js.list([])) }), Js.both(Js.both(Js.not(Js.get(one, Js.text("waiting"))), { Js.same(Js.get(Js.get(one, Js.text("under")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(Js.get(state, Js.text("words")), Js.text("render.noReplies")))]), Js.list([])) }), Js.map(Js.get(one, Js.text("under")), { (reply: Value, place: Value) -> Value in
      return card(reply, Js.object([("index", place), ("toggle", Js.nothing()), ("fresh", Js.no())]), state)
    })]))])) })])
  }

  private static func conversation(_ state: Value) -> Value {
    let from47_ = state
    let words = Js.get(from47_, Js.text("words"))
    let thread = Js.get(from47_, Js.text("thread"))
    let wide = Js.get(from47_, Js.text("wide"))
    let from48_ = thread
    let slow = Js.get(from48_, Js.text("slow"))
    let locked = Js.get(from48_, Js.text("locked"))
    let any = Js.get(from48_, Js.text("any"))
    let filter = Js.get(from48_, Js.text("filter"))
    let all = Js.get(from48_, Js.text("replies"))
    let news = Js.get(from48_, Js.text("news"))
    let hasOlder = Js.get(from48_, Js.text("hasOlder"))
    let loadingOlder = Js.get(from48_, Js.text("loadingOlder"))
    if Js.not(any).truthy {
      return Js.list([Js.both(locked, { note(Js.get(ICONS(), Js.text("lock")), Js.get(words, Js.text("threadLock.note")), Js.text("")) }), heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.repliesTitle")), Js.text("heading")), nothing(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.noReplies")))])
    }
    return Js.list([glance(state), Js.both(slow, { note(Js.get(ICONS(), Js.text("hourglass")), slow, Js.text("")) }), Js.both(locked, { note(Js.get(ICONS(), Js.text("lock")), Js.get(words, Js.text("threadLock.note")), Js.text("")) }), heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("post.repliesTitle")), Js.text("heading")), Js.both(wide, { note(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("post.keysHint")), Js.text("")) }), ways(state), Js.both(filter, { filterBox(state) }), Js.both(news, { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToNew")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("arrowDown"))), news]))])) }), Js.map(all, { (one: Value, index: Value) -> Value in
      return answer(one, index, state)
    }), Js.both(hasOlder, { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("disabled", loadingOlder), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadOlder")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("history"))), Js.get(words, (loadingOlder.truthy ? Js.text("common.loading") : Js.text("post.loadOlderReplies")))])) })])
  }

  private static func suggested(_ given49_: Value) -> Value {
    let from50_ = given49_
    let words = Js.get(from50_, Js.text("words"))
    let thread = Js.get(from50_, Js.text("thread"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("suggestedTopics.title")), Js.text("panel-title")), Js.map(Js.get(thread, Js.text("suggested")), { (given51_: Value, unused1_: Value) -> Value in
      let from52_ = given51_
      let href = Js.get(from52_, Js.text("href"))
      let text = Js.get(from52_, Js.text("text"))
      let by = Js.get(from52_, Js.text("by"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("found")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("chat"))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("found-title")), ("text", text)]), Js.list([])), Js.both(by, { Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", by)]), Js.list([])) })]))]))
    })]))
  }

  private static func pageTop(_ given53_: Value) -> Value {
    let from54_ = given53_
    let words = Js.get(from54_, Js.text("words"))
    let room = Js.get(from54_, Js.text("room"))
    let deep = Js.get(from54_, Js.text("deep"))
    let rightToLeft = Js.get(from54_, Js.text("rightToLeft"))
    if Js.same(room, Js.text("phone")).truthy {
      return Js.nothing()
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("page-top"))]), Js.list([Js.both(Js.either(deep, { Js.same(room, Js.text("two")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("common.back"))), ("title", Js.get(words, Js.text("common.back"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("back")), ("with", Js.list([]))])]))]))]), Js.list([icon((rightToLeft.truthy ? Js.get(ICONS(), Js.text("forward")) : Js.get(ICONS(), Js.text("back"))))])) }), inRow(heading(Js.get(ICONS(), Js.text("chat")), Js.get(words, Js.text("post.conversationTitle")), Js.text("page-heading"))), Js.both(Js.same(room, Js.text("three")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("common.close"))), ("title", Js.get(words, Js.text("common.close"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("closePosts")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("cross")))])) })]))
  }

  private static func page(_ state: Value) -> Value {
    let from55_ = state
    let words = Js.get(from55_, Js.text("words"))
    let thread = Js.get(from55_, Js.text("thread"))
    if Js.same(Js.get(thread, Js.text("status")), Js.text("loading")).truthy {
      return nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading")))
    }
    if Js.same(Js.get(thread, Js.text("status")), Js.text("gone")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", (Js.get(state, Js.text("wide")).truthy ? Js.text("code-404") : Js.text("code-404 code-404-narrow"))), ("aria-hidden", Js.text("true")), ("text", Js.text("404"))]), Js.list([])), Js.el(Js.text("h2"), Js.object([("class", Js.text("page-heading")), ("text", Js.get(words, Js.text("app.notFoundHeading")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("app.notFoundBody")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([HOME()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("home"))), Js.get(words, Js.text("app.notFoundHome"))]))]))]))
    }
    if Js.same(Js.get(thread, Js.text("status")), Js.text("failed")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(thread, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("post")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))]))
    }
    return Js.list([pageTop(state), card(Js.get(thread, Js.text("post")), Js.object([("index", Js.number(0.0)), ("toggle", Js.nothing()), ("fresh", Js.no())]), state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("tags.chipsLabel")))]), Js.list([Js.map(Js.get(thread, Js.text("tags")), { (given56_: Value, unused1_: Value) -> Value in
      let from57_ = given56_
      let label = Js.get(from57_, Js.text("label"))
      let href = Js.get(from57_, Js.text("href"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("post-tag")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("tag"))), label]))
    })])) }), conversation(state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("suggested")), Js.text("length")), Js.number(0.0)), { suggested(state) })])
  }

  private static func marked(_ part: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", (Js.get(part, Js.text("hit")).truthy ? Js.text("hit") : Js.text(""))), ("text", Js.get(part, Js.text("text")))]), Js.list([]))
  }

  private static func choices(_ given58_: Value) -> Value {
    let from59_ = given58_
    let kind = Js.get(from59_, Js.text("kind"))
    let label = Js.get(from59_, Js.text("label"))
    let all = Js.get(from59_, Js.text("all"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", label)]), Js.list([icon((Js.same(kind, Js.text("since")).truthy ? Js.get(ICONS(), Js.text("calendar")) : Js.get(ICONS(), Js.text("sort")))), Js.map(all, { (given60_: Value, unused1_: Value) -> Value in
      let from61_ = given60_
      let text = Js.get(from61_, Js.text("text"))
      let href = Js.get(from61_, Js.text("href"))
      let picked = Js.get(from61_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("view picked") : Js.text("view"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.both(picked, { countIcon(Js.get(ICONS(), Js.text("check"))) }), text]))
    })]))
  }

  private static func findBox(_ given62_: Value) -> Value {
    let from63_ = given62_
    let words = Js.get(from63_, Js.text("words"))
    let wanted = Js.get(from63_, Js.text("wanted"))
    let wide = Js.get(from63_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("search")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("shell.searchLabel"))), ("placeholder", Js.get(words, Js.text("shell.searchPlaceholder"))), ("maxlength", Js.number(100.0)), ("value", wanted), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("search")]))])])), ("enter", Js.list([Js.object([("do", Js.text("search")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.both(Js.not(wide), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary icon-button box-button")), ("aria-label", Js.get(words, Js.text("shell.search"))), ("title", Js.get(words, Js.text("shell.search"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("search")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("magnifier")))])) })]))
  }

  private static func found(_ letter: Value, _ title: Value, _ about: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("found"))]), Js.list([icon(letter), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text grow"))]), Js.list([title, about]))]))
  }

  private static func foundReply(_ given64_: Value, _ words: Value) -> Value {
    let from65_ = given64_
    let where_ = Js.get(from65_, Js.text("where"))
    let parts = Js.get(from65_, Js.text("parts"))
    let href = Js.get(from65_, Js.text("href"))
    return Js.el(Js.text("article"), Js.object([("class", Js.text("panel"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("box-title"))]), Js.list([countIcon(Js.get(ICONS(), Js.text("reply"))), where_])), Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("feed.openThread"))]))]))
  }

  private static func foundPerson(_ given66_: Value) -> Value {
    let from67_ = given66_
    let parts = Js.get(from67_, Js.text("parts"))
    let href = Js.get(from67_, Js.text("href"))
    let bio = Js.get(from67_, Js.text("bio"))
    return found(Js.get(ICONS(), Js.text("person")), Js.el(Js.text("button"), Js.object([("class", Js.text("found-title")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })]))])), Js.both(bio, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", bio)]), Js.list([])) }))
  }

  private static func foundPost(_ given68_: Value) -> Value {
    let from69_ = given68_
    let parts = Js.get(from69_, Js.text("parts"))
    let href = Js.get(from69_, Js.text("href"))
    let about = Js.get(from69_, Js.text("line"))
    return found(Js.get(ICONS(), Js.text("newspaper")), Js.el(Js.text("button"), Js.object([("class", Js.text("found-title")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", about)]), Js.list([])))
  }

  private static func everyWord(_ given70_: Value) -> Value {
    let from71_ = given70_
    let words = Js.get(from71_, Js.text("words"))
    let search = Js.get(from71_, Js.text("search"))
    return Js.list([Js.both(Js.not(Js.get(search, Js.text("asked"))), { note(Js.get(ICONS(), Js.text("lightbulb")), Js.get(words, Js.text("search.fullHint")), Js.text("")) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.same(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, Js.text("search.fullEmpty"))) }), Js.both(Js.more(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([Js.map(Js.get(search, Js.text("found")), { (item0_: Value, item1_: Value) -> Value in
      return foundPost(item0_)
    })])) }), Js.both(Js.get(search, Js.text("hasMore")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("disabled", Js.get(search, Js.text("loadingMore"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadMore")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("down"))), Js.get(words, (Js.get(search, Js.text("loadingMore")).truthy ? Js.text("common.loading") : Js.text("longPost.showMore")))])) })])
  }

  private static func quickly(_ state: Value) -> Value {
    let from72_ = state
    let words = Js.get(from72_, Js.text("words"))
    let search = Js.get(from72_, Js.text("search"))
    let foundPosts = Js.get(from72_, Js.text("foundPosts"))
    return Js.list([Js.both(Js.get(search, Js.text("replies")), { heading(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("feed.repliesTitle")), Js.text("heading")) }), Js.both(Js.get(search, Js.text("replies")), { (Js.get(Js.get(search, Js.text("replies")), Js.text("length")).truthy ? Js.map(Js.get(search, Js.text("replies")), { (one: Value, unused1_: Value) -> Value in
      return foundReply(one, words)
    }) : nothing(Js.get(ICONS(), Js.text("chats")), Js.get(words, Js.text("feed.noReplyMatches")))) }), Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([heading(Js.get(ICONS(), Js.text("people")), Js.get(words, Js.text("feed.peopleTitle")), Js.text("panel-title")), (Js.get(Js.get(search, Js.text("people")), Js.text("length")).truthy ? Js.map(Js.get(search, Js.text("people")), { (item0_: Value, item1_: Value) -> Value in
      return foundPerson(item0_)
    }) : Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("feed.noUserMatches")))]), Js.list([])))])), heading(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("feed.postsTitle")), Js.text("heading")), (Js.get(foundPosts, Js.text("length")).truthy ? Js.map(foundPosts, { (post: Value, index: Value) -> Value in
      return inList(post, index, state)
    }) : nothing(Js.get(ICONS(), Js.text("newspaper")), Js.get(words, Js.text("render.noPosts"))))])
  }

  private static func results(_ state: Value) -> Value {
    let from73_ = state
    let words = Js.get(from73_, Js.text("words"))
    let search = Js.get(from73_, Js.text("search"))
    return Js.list([Js.both(Js.get(state, Js.text("wide")), { Js.el(Js.text("div"), Js.object([("class", Js.text("page-top"))]), Js.list([inRow(heading(Js.get(ICONS(), Js.text("magnifier")), Js.get(words, (Js.get(search, Js.text("full")).truthy ? Js.text("modules.label.search") : Js.text("feed.searchResults"))), Js.text("heading"))), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("common.close"))), ("title", Js.get(words, Js.text("common.close"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("closeSearch")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("cross")))]))])) }), Js.both(Js.get(search, Js.text("asked")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(search, Js.text("title")))]), Js.list([])) }), Js.both(Js.get(search, Js.text("asked")), { Js.map(Js.get(search, Js.text("choices")), { (item0_: Value, item1_: Value) -> Value in
      return choices(item0_)
    }) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.get(search, Js.text("full")) }), { Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(search, Js.text("classic"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("magnifier"))), Js.get(words, Js.text("search.fullClassic"))]))])) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("loading")), { nothing(Js.get(ICONS(), Js.text("loader")), Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon empty-icon")), ("text", Js.get(ICONS(), Js.text("warning")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(search, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([Js.text("list")]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("refresh"))), Js.get(words, Js.text("common.retry"))]))])) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("ready")), { (Js.get(search, Js.text("full")).truthy ? everyWord(state) : Js.both(Js.get(search, Js.text("asked")), { quickly(state) })) })])
  }

  private static func online(_ given74_: Value) -> Value {
    let from75_ = given74_
    let words = Js.get(from75_, Js.text("words"))
    let here = Js.get(from75_, Js.text("online"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("online"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("online-title"))]), Js.list([icon(Js.get(ICONS(), Js.text("people"))), Js.el(Js.text("h2"), Js.object([("class", Js.text("bold grow")), ("text", Js.get(words, Js.text("online.heading")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("online-count")), ("text", Js.get(here, Js.text("count")))]), Js.list([]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("online-note")), ("text", Js.get(words, Js.text("online.note")))]), Js.list([])), Js.map(Js.get(here, Js.text("groups")), { (given76_: Value, unused1_: Value) -> Value in
      let from77_ = given76_
      let heading = Js.get(from77_, Js.text("heading"))
      let names = Js.get(from77_, Js.text("names"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("online-group"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", heading)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("online-names"))]), Js.list([Js.map(names, { (name: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("button"), Js.object([("class", Js.text("online-name")), ("text", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.glue(Js.list([Js.text("/users/"), name]))]))])]))]))]), Js.list([]))
      })]))]))
    }), Js.both(Js.get(here, Js.text("more")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(here, Js.text("more")))]), Js.list([])) })]))
  }

  private static func footer(_ given78_: Value) -> Value {
    let from79_ = given78_
    let words = Js.get(from79_, Js.text("words"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("footer"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(words, Js.text("shell.footer")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("footer-links"))]), Js.list([Js.map(FOOTER(), { (given80_: Value, unused1_: Value) -> Value in
      let from81_ = given80_
      let letter = Js.get(from81_, Js.text("icon"))
      let word = Js.get(from81_, Js.text("word"))
      let href = Js.get(from81_, Js.text("href"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("footer-link")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([countIcon(letter), Js.el(Js.text("span"), Js.object([("class", Js.text("footer-word")), ("text", Js.get(words, word))]), Js.list([]))]))
    })]))]))
  }

  private static func boardOf(_ given82_: Value) -> Value {
    let from83_ = given82_
    let boards = Js.get(from83_, Js.text("boards"))
    let board = Js.get(from83_, Js.text("board"))
    return Js.find(boards, { (given84_: Value, unused1_: Value) -> Value in
      let from85_ = given84_
      let id = Js.get(from85_, Js.text("id"))
      return Js.same(id, board)
    })
  }

  private static func trouble(_ state: Value) -> Value {
    return Js.both(Js.get(state, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(state, Js.text("trouble")), Js.text("note-red")) })
  }

  private static func content(_ state: Value) -> Value {
    let from86_ = state
    let words = Js.get(from86_, Js.text("words"))
    let board = Js.get(from86_, Js.text("board"))
    let wide = Js.get(from86_, Js.text("wide"))
    if Js.get(state, Js.text("thread")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([trouble(state), page(state), footer(state)]))
    }
    if Js.get(state, Js.text("search")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([trouble(state), Js.both(Js.not(wide), { findBox(state) }), results(state), footer(state)]))
    }
    let here = boardOf(state)
    return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([trouble(state), (here.truthy ? note(boardIcon(Js.get(here, Js.text("id"))), Js.get(here, Js.text("blurb")), Js.text("")) : Js.el(Js.text("div"), Js.object([("class", Js.text("opening"))]), Js.list([introduction(state), Js.both(wide, { door(state) })]))), Js.el(Js.text("div"), Js.object([("class", Js.text("list-top"))]), Js.list([inRow(heading((here.truthy ? boardIcon(Js.get(here, Js.text("id"))) : Js.get(ICONS(), Js.text("activity"))), (here.truthy ? Js.get(here, Js.text("label")) : Js.get(words, Js.text("feed.recentActivity"))), (wide.truthy ? Js.text("heading") : Js.text("pile-title")))), Js.both(Js.different(board, Js.text("suggestions")), { views(state) })])), posts_(state), footer(state)]))
  }

  private static func sideItem(_ letter: Value, _ label: Value, _ picked: Value, _ href: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("side-item side-picked") : Js.text("side-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon side-icon")), ("text", letter)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", label)]), Js.list([]))]))
  }

  private static func scrap(_ id: Value, _ index: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.glue(Js.list([Js.text("scrap "), Js.get(SCRAPS(), Js.remainder(index, Js.get(SCRAPS(), Js.text("length"))))])))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon scrap-icon")), ("text", boardIcon(id))]), Js.list([]))]))
  }

  private static func sideBoard(_ given87_: Value, _ index: Value, _ picked: Value) -> Value {
    let from88_ = given87_
    let id = Js.get(from88_, Js.text("id"))
    let label = Js.get(from88_, Js.text("label"))
    let blurb = Js.get(from88_, Js.text("blurb"))
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("side-item side-picked") : Js.text("side-item"))), ("title", blurb), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openBoard")), ("with", Js.list([id]))])]))]))]), Js.list([scrap(id, index), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", label)]), Js.list([]))]))
  }

  private static func brand(_ given89_: Value) -> Value {
    let from90_ = given89_
    let words = Js.get(from90_, Js.text("words"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("brand")), ("aria-label", Js.glue(Js.list([Js.get(words, Js.text("shell.brand")), Js.text(", "), Js.get(words, Js.text("forums.title"))]))), ("title", Js.get(words, Js.text("forums.title"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("showForums")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("brand-mark"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("brand-letter")), ("text", Js.get(ICONS(), Js.text("mark")))]), Js.list([]))])), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", Js.get(words, Js.text("shell.brand")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon muted")), ("text", Js.get(ICONS(), Js.text("down")))]), Js.list([]))]))
  }

  private static func theme(_ given91_: Value) -> Value {
    let from92_ = given91_
    let words = Js.get(from92_, Js.text("words"))
    let dark = Js.get(from92_, Js.text("dark"))
    let name = Js.get(words, (dark.truthy ? Js.text("theme.switchToLight") : Js.text("theme.switchToDark")))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary icon-button")), ("aria-label", name), ("title", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchTheme")), ("with", Js.list([]))])]))]))]), Js.list([icon((dark.truthy ? Js.get(ICONS(), Js.text("moon")) : Js.get(ICONS(), Js.text("sun"))))]))
  }

  private static func sidebar(_ state: Value) -> Value {
    let from93_ = state
    let words = Js.get(from93_, Js.text("words"))
    let boards = Js.get(from93_, Js.text("boards"))
    let board = Js.get(from93_, Js.text("board"))
    let search = Js.get(from93_, Js.text("search"))
    let thread = Js.get(from93_, Js.text("thread"))
    let room = Js.get(from93_, Js.text("room"))
    let can = Js.get(from93_, Js.text("can"))
    let inFront = Js.both(Js.not(search), { Js.either(Js.same(room, Js.text("three")), { Js.not(thread) }) })
    return Js.el(Js.text("div"), Js.object([("class", Js.text("side"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("side-top"))]), Js.list([brand(state), findBox(state)])), Js.el(Js.text("nav"), Js.object([("class", Js.text("side-list")), ("aria-label", Js.get(words, Js.text("nav.browse")))]), Js.list([sideItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("feed.recentActivity")), Js.both(inFront, { Js.same(board, Js.nothing()) }), HOME()), Js.both(Js.get(can, Js.text("mine")), { sideItem(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.no(), Js.text("/mine")) }), Js.both(Js.get(can, Js.text("alerts")), { sideItem(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("shell.alertsShort")), Js.no(), Js.text("/notifications")) }), Js.both(Js.more(Js.get(boards, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.object([("class", Js.text("side-title")), ("text", Js.get(words, Js.text("nav.boards")))]), Js.list([])) }), Js.map(boards, { (one: Value, index: Value) -> Value in
      return sideBoard(one, index, Js.both(inFront, { Js.same(board, Js.get(one, Js.text("id"))) }))
    }), Js.both(Js.more(Js.get(places(state), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.object([("class", Js.text("side-title")), ("text", Js.get(words, Js.text("nav.browse")))]), Js.list([])) }), Js.map(places(state), { (given94_: Value, unused1_: Value) -> Value in
      let from95_ = given94_
      let letter = Js.get(from95_, Js.text("icon"))
      let word = Js.get(from95_, Js.text("word"))
      let href = Js.get(from95_, Js.text("href"))
      return sideItem(letter, Js.get(words, word), Js.no(), href)
    }), Js.both(Js.get(state, Js.text("online")), { Js.el(Js.text("div"), Js.object([("class", Js.text("side-online"))]), Js.list([online(state)])) })])), Js.el(Js.text("div"), Js.object([("class", Js.text("side-foot"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary grow")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("signIn"))), Js.get(words, Js.text("common.signIn"))])), theme(state), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("language.label"))), ("title", Js.get(words, Js.text("language.label"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("language")]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("languages")))]))]))]))
  }

  private static func pile(_ state: Value) -> Value {
    let from96_ = state
    let words = Js.get(from96_, Js.text("words"))
    let board = Js.get(from96_, Js.text("board"))
    let search = Js.get(from96_, Js.text("search"))
    let here = boardOf(state)
    if search.truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("pile"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("pile-list")), ("data-place", Js.get(state, Js.text("listPlace")))]), Js.list([results(state)]))]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("pile"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("pile-top"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("list-top"))]), Js.list([inRow(heading((here.truthy ? boardIcon(Js.get(here, Js.text("id"))) : Js.get(ICONS(), Js.text("activity"))), (here.truthy ? Js.get(here, Js.text("label")) : Js.get(words, Js.text("feed.recentActivity"))), Js.text("pile-title"))), Js.both(Js.different(board, Js.text("suggestions")), { views(state) })])), Js.both(here, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(here, Js.text("blurb")))]), Js.list([])) })])), Js.el(Js.text("div"), Js.object([("class", Js.text("pile-list")), ("data-place", Js.get(state, Js.text("listPlace")))]), Js.list([posts_(state)]))]))
  }

  private static func desk(_ state: Value) -> Value {
    let from97_ = state
    let thread = Js.get(from97_, Js.text("thread"))
    let room = Js.get(from97_, Js.text("room"))
    if Js.same(room, Js.text("two")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("desk"))]), Js.list([sidebar(state), Js.el(Js.text("main"), Js.object([("class", Js.text("page")), ("data-place", (thread.truthy ? Js.get(state, Js.text("pagePlace")) : Js.get(state, Js.text("listPlace"))))]), Js.list([content(state)]))]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("desk"))]), Js.list([sidebar(state), pile(state), Js.el(Js.text("main"), Js.object([("class", Js.text("page")), ("data-place", (thread.truthy ? Js.get(state, Js.text("pagePlace")) : Js.text("welcome")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([trouble(state), (thread.truthy ? page(state) : Js.el(Js.text("div"), Js.object([("class", Js.text("opening"))]), Js.list([introduction(state), door(state)]))), footer(state)]))]))]))
  }

  private static func phoneTop(_ state: Value) -> Value {
    let from98_ = state
    let words = Js.get(from98_, Js.text("words"))
    let thread = Js.get(from98_, Js.text("thread"))
    let search = Js.get(from98_, Js.text("search"))
    let rightToLeft = Js.get(from98_, Js.text("rightToLeft"))
    if Js.both(Js.not(thread), { Js.not(search) }).truthy {
      return Js.el(Js.text("header"), Js.object([("class", Js.text("phone-top"))]), Js.list([brand(state), Js.el(Js.text("div"), Js.object([("class", Js.text("grow"))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("top-button")), ("aria-label", Js.get(words, Js.text("shell.search"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("startSearch")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon top-icon")), ("text", Js.get(ICONS(), Js.text("magnifier")))]), Js.list([]))]))]))
    }
    return Js.el(Js.text("header"), Js.object([("class", Js.text("phone-top"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("top-button")), ("aria-label", Js.get(words, Js.text("common.back"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("back")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon top-icon")), ("text", (rightToLeft.truthy ? Js.get(ICONS(), Js.text("forward")) : Js.get(ICONS(), Js.text("back"))))]), Js.list([]))])), Js.el(Js.text("h2"), Js.object([("class", Js.text("phone-title grow")), ("text", Js.get(words, (thread.truthy ? Js.text("post.conversationTitle") : Js.text("shell.search"))))]), Js.list([])), Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("top-button")), ("aria-label", Js.get(words, Js.text("threadActions.more"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openMenu")), ("with", Js.list([Js.get(Js.get(thread, Js.text("post")), Js.text("id"))]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon top-icon")), ("text", Js.get(ICONS(), Js.text("dots")))]), Js.list([]))])) })]))
  }

  private static func chip(_ letter: Value, _ label: Value, _ picked: Value, _ id: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("tab picked") : Js.text("tab"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openBoard")), ("with", Js.list([id]))])]))]))]), Js.list([countIcon(letter), label]))
  }

  private static func strip(_ given99_: Value) -> Value {
    let from100_ = given99_
    let words = Js.get(from100_, Js.text("words"))
    let boards = Js.get(from100_, Js.text("boards"))
    let board = Js.get(from100_, Js.text("board"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("strip")), ("data-place", Js.text("boards")), ("aria-label", Js.get(words, Js.text("nav.boards")))]), Js.list([chip(Js.get(ICONS(), Js.text("activity")), Js.get(words, Js.text("feed.recentActivity")), Js.same(board, Js.nothing()), Js.nothing()), Js.map(boards, { (given101_: Value, unused1_: Value) -> Value in
      let from102_ = given101_
      let id = Js.get(from102_, Js.text("id"))
      let label = Js.get(from102_, Js.text("label"))
      return chip(boardIcon(id), label, Js.same(id, board), id)
    })]))
  }

  private static func barItem(_ letter: Value, _ label: Value, _ picked: Value, _ href: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("bar-item bar-picked") : Js.text("bar-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (picked.truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", letter)]), Js.list([])), label]))
  }

  private static func bar(_ given103_: Value) -> Value {
    let from104_ = given103_
    let words = Js.get(from104_, Js.text("words"))
    let board = Js.get(from104_, Js.text("board"))
    let thread = Js.get(from104_, Js.text("thread"))
    let search = Js.get(from104_, Js.text("search"))
    let menu = Js.get(from104_, Js.text("menu"))
    let can = Js.get(from104_, Js.text("can"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("bar")), ("aria-label", Js.get(words, Js.text("shell.mobileNav")))]), Js.list([barItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("shell.home")), Js.both(Js.both(Js.same(board, Js.nothing()), { Js.not(thread) }), { Js.not(search) }), HOME()), Js.el(Js.text("button"), Js.object([("class", (search.truthy ? Js.text("bar-item bar-picked") : Js.text("bar-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("startSearch")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (search.truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", Js.get(ICONS(), Js.text("magnifier")))]), Js.list([])), Js.get(words, Js.text("shell.search"))])), Js.both(Js.get(can, Js.text("alerts")), { barItem(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("shell.alertsShort")), Js.no(), Js.text("/notifications")) }), barItem(Js.get(ICONS(), Js.text("person")), Js.get(words, Js.text("shell.signIn")), Js.no(), SIGN_IN()), Js.el(Js.text("button"), Js.object([("class", Js.text("bar-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("more")]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (Js.same(menu, Js.text("more")).truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", Js.get(ICONS(), Js.text("dots")))]), Js.list([])), Js.get(words, Js.text("nav.more"))]))]))
  }

  private static func phone(_ state: Value) -> Value {
    return Js.list([phoneTop(state), Js.both(Js.both(Js.both(Js.not(Js.get(state, Js.text("thread"))), { Js.not(Js.get(state, Js.text("search"))) }), { Js.more(Js.get(Js.get(state, Js.text("boards")), Js.text("length")), Js.number(0.0)) }), { strip(state) }), Js.el(Js.text("main"), Js.object([("class", Js.text("page page-narrow")), ("data-place", (Js.get(state, Js.text("thread")).truthy ? Js.get(state, Js.text("pagePlace")) : Js.get(state, Js.text("listPlace"))))]), Js.list([content(state)])), bar(state)])
  }

  private static func menuLink(_ letter: Value, _ label: Value, _ href: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([icon(letter), label]))
  }

  private static func heldItems(_ given105_: Value) -> Value {
    let from106_ = given105_
    let words = Js.get(from106_, Js.text("words"))
    let held = Js.get(from106_, Js.text("held"))
    let room = Js.get(from106_, Js.text("room"))
    return Js.list([Js.both(Js.not(Js.get(held, Js.text("open"))), { (Js.both(Js.same(room, Js.text("three")), { Js.not(Js.get(held, Js.text("reply"))) }).truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("pick")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("open"))), Js.get(words, Js.text("render.openPost"))])) : menuLink(Js.get(ICONS(), Js.text("open")), Js.get(words, Js.text("render.openPost")), Js.get(held, Js.text("href")))) }), Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyLink")), ("with", Js.list([Js.get(held, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("link"))), Js.get(words, (Js.get(held, Js.text("reply")).truthy ? Js.text("render.copyReplyLink") : Js.text("render.copyLink")))])), Js.both(Js.get(held, Js.text("profile")), { menuLink(Js.get(ICONS(), Js.text("person")), Js.glue(Js.list([Js.get(words, Js.text("userCard.viewProfile")), Js.text(" ("), Js.get(held, Js.text("name")), Js.text(")")])), Js.get(held, Js.text("profile"))) })])
  }

  private static func languages(_ given107_: Value) -> Value {
    let from108_ = given107_
    let all = Js.get(from108_, Js.text("languages"))
    let language = Js.get(from108_, Js.text("language"))
    return Js.map(all, { (given109_: Value, unused1_: Value) -> Value in
      let from110_ = given109_
      let code = Js.get(from110_, Js.text("code"))
      let name = Js.get(from110_, Js.text("name"))
      return Js.el(Js.text("button"), Js.object([("class", (Js.same(code, language).truthy ? Js.text("menu-item picked") : Js.text("menu-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("setLanguage")), ("with", Js.list([code]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("icon side-icon")), ("text", (Js.same(code, language).truthy ? Js.get(ICONS(), Js.text("check")) : Js.text("")))]), Js.list([])), name]))
    })
  }

  private static func more(_ state: Value) -> Value {
    let from111_ = state
    let words = Js.get(from111_, Js.text("words"))
    let dark = Js.get(from111_, Js.text("dark"))
    let can = Js.get(from111_, Js.text("can"))
    return Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("showForums")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("globe"))), Js.get(words, Js.text("forums.title"))])), Js.both(Js.get(can, Js.text("mine")), { menuLink(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.text("/mine")) }), Js.map(places(state), { (given112_: Value, unused1_: Value) -> Value in
      let from113_ = given112_
      let letter = Js.get(from113_, Js.text("icon"))
      let word = Js.get(from113_, Js.text("word"))
      let href = Js.get(from113_, Js.text("href"))
      return menuLink(letter, Js.get(words, word), href)
    }), Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchTheme")), ("with", Js.list([]))])]))]))]), Js.list([icon((dark.truthy ? Js.get(ICONS(), Js.text("moon")) : Js.get(ICONS(), Js.text("sun")))), Js.get(words, (dark.truthy ? Js.text("theme.switchToLight") : Js.text("theme.switchToDark")))])), Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("language")]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("languages"))), Js.get(words, Js.text("language.label"))])), Js.both(Js.get(state, Js.text("online")), { online(state) })])
  }

  private static func sheet(_ title: Value, _ items: Value) -> Value {
    return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("dim")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("section"), Js.object([("class", Js.text("sheet")), ("aria-label", title), ("data-enter", Js.text("rise"))]), Js.list([tape(), Js.el(Js.text("p"), Js.object([("class", Js.text("sheet-title")), ("text", title)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("sheet-list"))]), Js.list([items]))]))])
  }

  private static func menus(_ state: Value) -> Value {
    let from114_ = state
    let words = Js.get(from114_, Js.text("words"))
    let menu = Js.get(from114_, Js.text("menu"))
    let held = Js.get(from114_, Js.text("held"))
    let wide = Js.get(from114_, Js.text("wide"))
    if Js.not(wide).truthy {
      if held.truthy {
        return sheet(Js.fallback(Js.get(held, Js.text("name")), { Js.get(words, Js.text("threadActions.more")) }), heldItems(state))
      }
      if Js.same(menu, Js.text("more")).truthy {
        return sheet(Js.get(words, Js.text("nav.more")), more(state))
      }
      return Js.both(Js.same(menu, Js.text("language")), { sheet(Js.get(words, Js.text("language.label")), languages(state)) })
    }
    if held.truthy {
      return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("veil")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])])), ("contextmenu", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("menu")), ("data-at", Js.text("mouse"))]), Js.list([heldItems(state)]))])
    }
    return Js.both(Js.same(menu, Js.text("language")), { Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("veil")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])])), ("contextmenu", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("menu menu-side")), ("aria-label", Js.get(words, Js.text("language.label")))]), Js.list([languages(state)]))]) })
  }

  private static func warning(_ given115_: Value) -> Value {
    let from116_ = given115_
    let words = Js.get(from116_, Js.text("words"))
    let leaving = Js.get(from116_, Js.text("leaving"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", Js.get(words, Js.text("safety.linkWarningTitle")))]), Js.list([heading(Js.get(ICONS(), Js.text("warning")), Js.get(words, Js.text("safety.linkWarningTitle")), Js.text("panel-title")), Js.el(Js.text("p"), Js.object([("text", Js.get(words, Js.text("safety.linkWarningBody")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("code-block"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("code bold")), ("text", leaving)]), Js.list([]))])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("back"))), Js.get(words, Js.text("safety.linkWarningBack"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button danger")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goOn")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("warning"))), Js.get(words, Js.text("safety.linkWarningContinue"))]))]))]))]))
  }

  private static func lightbox(_ given117_: Value) -> Value {
    let from118_ = given117_
    let words = Js.get(from118_, Js.text("words"))
    let picture = Js.get(from118_, Js.text("picture"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("cover-picture")), ("src", picture), ("alt", Js.get(words, Js.text("shell.lightbox"))), ("data-fit", Js.text("whole"))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))]))]))
  }

  private static func MORE_KEYS() -> Value {
    return Js.list([Js.object([("keys", Js.list([Js.text("Ctrl / ⌘"), Js.text("1 – 8")])), ("word", Js.text("nav.boards"))]), Js.object([("keys", Js.list([Js.text("↑"), Js.text("↓")])), ("word", Js.text("feed.postsTitle"))]), Js.object([("keys", Js.list([Js.text("Ctrl / ⌘"), Js.text("F")])), ("word", Js.text("shell.search"))]), Js.object([("keys", Js.list([Js.text("F5")])), ("word", Js.text("app.reload"))]), Js.object([("keys", Js.list([Js.text("Alt"), Js.text("←")])), ("word", Js.text("common.back"))]), Js.object([("keys", Js.list([Js.text("Ctrl / ⌘"), Js.text("W")])), ("word", Js.text("common.close"))])])
  }

  private static func shortcuts(_ given119_: Value) -> Value {
    let from120_ = given119_
    let words = Js.get(from120_, Js.text("words"))
    let help = Js.get(from120_, Js.text("help"))
    let keysOn = Js.get(from120_, Js.text("keysOn"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", Js.get(words, Js.text("shortcuts.title")))]), Js.list([heading(Js.get(ICONS(), Js.text("keyboard")), Js.get(words, Js.text("shortcuts.title")), Js.text("panel-title")), Js.map(help, { (given121_: Value, unused1_: Value) -> Value in
      let from122_ = given121_
      let key = Js.get(from122_, Js.text("key"))
      let text = Js.get(from122_, Js.text("text"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.both(key, { Js.el(Js.text("span"), Js.object([("class", Js.text("key")), ("text", key)]), Js.list([])) }), Js.el(Js.text("span"), Js.object([("text", text)]), Js.list([]))]))
    }), Js.map(MORE_KEYS(), { (given123_: Value, unused1_: Value) -> Value in
      let from124_ = given123_
      let keys = Js.get(from124_, Js.text("keys"))
      let word = Js.get(from124_, Js.text("word"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(keys, { (key: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("span"), Js.object([("class", Js.text("key")), ("text", key)]), Js.list([]))
      }), Js.el(Js.text("span"), Js.object([("text", Js.get(words, word))]), Js.list([]))]))
    }), Js.el(Js.text("button"), Js.object([("class", Js.text("check")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchKeys")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (keysOn.truthy ? Js.text("check-box check-on") : Js.text("check-box")))]), Js.list([Js.both(keysOn, { icon(Js.get(ICONS(), Js.text("check"))) })])), Js.get(words, Js.text("ux.keysToggle"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))]))]))]))
  }

  private static func forum(_ given125_: Value, _ words: Value) -> Value {
    let from126_ = given125_
    let origin = Js.get(from126_, Js.text("origin"))
    let name = Js.get(from126_, Js.text("name"))
    let about = Js.get(from126_, Js.text("about"))
    let open_ = Js.get(from126_, Js.text("open"))
    let removable = Js.get(from126_, Js.text("removable"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("forum-row"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", (open_.truthy ? Js.text("menu-item picked grow") : Js.text("menu-item grow"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openForum")), ("with", Js.list([origin]))])]))]))]), Js.list([icon((open_.truthy ? Js.get(ICONS(), Js.text("check")) : Js.get(ICONS(), Js.text("globe")))), Js.el(Js.text("div"), Js.object([("class", Js.text("found-text"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold")), ("text", name)]), Js.list([])), Js.both(about, { Js.el(Js.text("span"), Js.object([("class", Js.text("forum-about")), ("text", about)]), Js.list([])) })]))])), Js.both(removable, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("removeForum")), ("with", Js.list([origin]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("forums.remove"))])) })]))
  }

  private static func forumList(_ given127_: Value) -> Value {
    let from128_ = given127_
    let words = Js.get(from128_, Js.text("words"))
    let forums = Js.get(from128_, Js.text("forums"))
    let wide = Js.get(from128_, Js.text("wide"))
    return Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("forums forums-wide") : Js.text("forums")))]), Js.list([Js.map(Js.get(forums, Js.text("all")), { (one: Value, unused1_: Value) -> Value in
      return forum(one, words)
    }), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("forums.about")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("address")), ("type", Js.text("text")), ("aria-label", Js.get(words, Js.text("forums.address"))), ("placeholder", Js.get(words, Js.text("forums.address"))), ("maxlength", Js.number(200.0)), ("value", Js.get(forums, Js.text("address"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("address")]))])])), ("enter", Js.list([Js.object([("do", Js.text("addForum")), ("with", Js.list([]))])]))]))]), Js.list([]))])), Js.both(Js.get(forums, Js.text("trouble")), { note(Js.get(ICONS(), Js.text("warning")), Js.get(forums, Js.text("trouble")), Js.text("note-red")) }), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("disabled", Js.get(forums, Js.text("checking"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("addForum")), ("with", Js.list([]))])]))]))]), Js.list([countIcon((Js.get(forums, Js.text("checking")).truthy ? Js.get(ICONS(), Js.text("loader")) : Js.get(ICONS(), Js.text("globe")))), Js.get(words, (Js.get(forums, Js.text("checking")).truthy ? Js.text("common.loading") : Js.text("forums.add")))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("cross"))), Js.get(words, Js.text("common.close"))]))]))]))
  }

  private static func forumsOnTop(_ state: Value) -> Value {
    let title = Js.get(Js.get(state, Js.text("words")), Js.text("forums.title"))
    if Js.not(Js.get(state, Js.text("wide"))).truthy {
      return sheet(title, forumList(state))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", title)]), Js.list([heading(Js.get(ICONS(), Js.text("globe")), title, Js.text("panel-title")), forumList(state)]))]))
  }

  public static func posts(_ state: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("screen")), ("dir", (Js.get(state, Js.text("rightToLeft")).truthy ? Js.text("rtl") : Js.text("ltr")))]), Js.list([Js.both(Js.get(state, Js.text("announcement")), { Js.el(Js.text("p"), Js.object([("class", Js.text("announcement")), ("text", Js.get(state, Js.text("announcement")))]), Js.list([])) }), (Js.get(state, Js.text("wide")).truthy ? desk(state) : phone(state)), menus(state), Js.both(Js.get(state, Js.text("leaving")), { warning(state) }), Js.both(Js.get(state, Js.text("forums")), { forumsOnTop(state) }), Js.both(Js.get(state, Js.text("help")), { shortcuts(state) }), Js.both(Js.get(state, Js.text("picture")), { lightbox(state) })]))
  }

  public static let styles: [Rule] = [
    Rule("screen", "", Style(row: false, grow: 1, background: (0xf7efdcff, 0x131b27ff), color: (0x24364aff, 0xe8e4d8ff), fontSize: 16, lineHeight: 1.6, dotGap: 12, dotSize: 1.2, dotColor: (0xcfbf9cff, 0x26344aff))),
    Rule("page", "", Style(row: false, scroll: true, paddingTop: 25.6, paddingRight: 20, paddingBottom: 48, paddingLeft: 20, grow: 1)),
    Rule("page-narrow", "", Style(paddingTop: 23.2, paddingRight: 10, paddingBottom: 40, paddingLeft: 10)),
    Rule("column", "", Style(row: false, centered: true, gap: 16, maxWidth: 780)),
    Rule("grow", "", Style(grow: 1)),
    Rule("icon", "", Style(fontSize: 18, lineHeight: 1.1, weight: 400, font: "Wempos Forum Icons")),
    Rule("heading-row", "", Style(row: true, gap: 8.8, align: "center")),
    Rule("heading-icon", "", Style(color: (0x397357ff, 0x378255ff), fontSize: 23.2)),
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
    Rule("bar-icon", "", Style(fontSize: 24)),
    Rule("opening", "", Style(row: false, gap: 25.6)),
    Rule("list-top", "", Style(row: true, wrap: true, gap: 9.6, align: "center")),
    Rule("intro", "", Style(row: false, gap: 16, paddingTop: 27.2, paddingRight: 27.2, paddingBottom: 27.2, paddingLeft: 27.2, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0x687f5fff, 0x687f5fff), borderWidth: 2, radiusTopLeft: 18.4, radiusTopRight: 12, radiusBottomRight: 16, radiusBottomLeft: 9.6, shadowX: 5, shadowY: 6, shadowColor: (0xe5d7bcff, 0x0c1219ff), tilt: -0.25, shadowBlur: 0, dashed: false, ruleGap: 31.68, ruleWidth: 0.64, ruleColor: (0x5b7c5b1f, 0x5b7c5b1f))),
    Rule("intro-narrow", "", Style(paddingTop: 18.4, paddingRight: 18.4, paddingBottom: 18.4, paddingLeft: 18.4, tilt: -0.15)),
    Rule("tape", "", Style(row: true, width: 88, height: 21.6, justify: "between", background: (0xf3cf67b8, 0xf3cf67b8), floats: true, top: -12.8, left: 22.4, tilt: -3)),
    Rule("tape-end", "", Style(width: 1, background: (0xd3a954ff, 0xd3a954ff))),
    Rule("intro-title", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 44, lineHeight: 1.15, weight: 700, letterSpacing: -0.045)),
    Rule("intro-title-narrow", "", Style(fontSize: 32)),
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
    Rule("forum-row", "", Style(row: true, gap: 8, align: "center")),
    Rule("forum-about", "", Style(fontSize: 13.6, weight: 400)),
    Rule("key", "", Style(paddingTop: 0, paddingRight: 8, paddingBottom: 0, paddingLeft: 8, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 5.6, radiusTopRight: 5.6, radiusBottomRight: 5.6, radiusBottomLeft: 5.6, shadowX: 1, shadowY: 2, shadowColor: (0xe5d7bcff, 0x0c1219ff), fontSize: 13.6, weight: 700, shadowBlur: 0, dashed: false)),
    Rule("check", "", Style(row: true, gap: 9.6, align: "center")),
    Rule("check-box", "", Style(row: true, width: 24, height: 24, align: "center", justify: "center", background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 4.8, radiusTopRight: 4.8, radiusBottomRight: 4.8, radiusBottomLeft: 4.8, lineHeight: 1, dashed: false)),
    Rule("check-on", "", Style(background: (0x397357ff, 0x378255ff), color: (0xffffffff, 0xffffffff))),
    Rule("empty", "", Style(row: false, gap: 12.8, paddingTop: 32, paddingRight: 16, paddingBottom: 32, paddingLeft: 16, align: "center", color: (0x52606fff, 0xa4aebaff), borderColor: (0xa79a7aff, 0xa79a7aff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, textAlign: "center", dashed: true)),
    Rule("empty-icon", "", Style(color: (0x397357ff, 0x378255ff), fontSize: 32)),
    Rule("note", "", Style(row: true, gap: 9.6, paddingTop: 8, paddingRight: 12.8, paddingBottom: 8, paddingLeft: 12.8, align: "start", background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x87917eff, 0x87917eff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, fontSize: 14.72, lineHeight: 1.45, dashed: false)),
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
    Rule("marks", "", Style(row: true, wrap: true, gap: 9.6, align: "center")),
    Rule("rank", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 13.6, weight: 800)),
    Rule("avatar", "", Style(clip: true, width: 40, height: 40, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x738467ff, 0x738467ff), borderWidth: 2, radiusTopLeft: 20, radiusTopRight: 20, radiusBottomRight: 20, radiusBottomLeft: 20, dashed: false)),
    Rule("avatar-drawn", "", Style(row: false, paddingTop: 6.75, paddingRight: 6.75, paddingBottom: 6.75, paddingLeft: 6.75)),
    Rule("avatar-row", "", Style(row: true)),
    Rule("avatar-square", "", Style(width: 4.5, height: 4.5)),
    Rule("avatar-small", "", Style(width: 24, height: 24, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 12, radiusTopRight: 12, radiusBottomRight: 12, radiusBottomLeft: 12, dashed: false)),
    Rule("crown", "", Style(width: 23.4, height: 20.9, floats: true, top: -12, left: 8.32)),
    Rule("name", "", Style(weight: 700)),
    Rule("name-link", "", Style(lineHeight: 1.3, edge: "bottom", edgeWidth: 2, edgeColor: (0x397357ff, 0x378255ff), edgeDashed: false)),
    Rule("chip", "", Style(paddingTop: 0.8, paddingRight: 7.2, paddingBottom: 0.8, paddingLeft: 7.2, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1, radiusTopLeft: 12.8, radiusTopRight: 12.8, radiusBottomRight: 12.8, radiusBottomLeft: 12.8, fontSize: 11.52, weight: 700, letterSpacing: 0.04, dashed: false)),
    Rule("chip-owner", "", Style(color: (0x8d690fff, 0x8d690fff), borderColor: (0x8d690fff, 0x8d690fff), borderWidth: 1, dashed: false)),
    Rule("chip-admin", "", Style(color: (0x334a3aff, 0xc9e4cdff))),
    Rule("chip-flair", "", Style(borderColor: (0x397357ff, 0x378255ff), borderWidth: 1, letterSpacing: 0, dashed: false)),
    Rule("featured", "", Style(maxWidth: 256, color: (0x52606fff, 0xa4aebaff), weight: 400, clamp: 1)),
    Rule("decided-resolved", "", Style(color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x334a3aff, 0xc9e4cdff), borderWidth: 1, dashed: false)),
    Rule("decided-declined", "", Style(color: (0xb3261eff, 0xb3261eff), borderColor: (0xb3261eff, 0xb3261eff), borderWidth: 1, dashed: false)),
    Rule("time", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 13.12)),
    Rule("time-link", "", Style(decoration: "underline")),
    Rule("in-button", "", Style(fontSize: 16)),
    Rule("pinned", "", Style(color: (0x8d690fff, 0xd8b74aff))),
    Rule("written", "", Style(row: false, gap: 11.2)),
    Rule("folded", "", Style(clip: true, maxHeight: 288)),
    Rule("words", "", Style(flow: true)),
    Rule("body", "", Style(lineHeight: 1.75)),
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
    Rule("code-block", "", Style(paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("code", "", Style(fontSize: 14.4, font: "monospace")),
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
    Rule("poll", "", Style(row: false, gap: 4.8, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("poll-question", "", Style(row: true, gap: 8, align: "center", color: (0x2d573fff, 0xd7ecd9ff), weight: 700)),
    Rule("poll-foot", "", Style(row: true, wrap: true, gap: 14.4)),
    Rule("poll-row", "", Style(row: true, gap: 8, align: "center")),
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
    Rule("pile-title", "", Style(fontSize: 20.8, weight: 700, letterSpacing: -0.02)),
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
    Rule("sheet-title", "", Style(paddingTop: 0, paddingRight: 12, paddingBottom: 8, paddingLeft: 12, fontSize: 19.2, weight: 700)),
    Rule("sheet-list", "", Style(row: false, scroll: true)),
  ]
}
