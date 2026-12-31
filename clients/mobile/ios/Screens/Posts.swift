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
public enum PostsScreen {
  private static func ICONS() -> Value {
    return Js.object([("home", Js.text("")), ("list", Js.text("")), ("bell", Js.text("")), ("logout", Js.text("")), ("dots", Js.text("")), ("sun", Js.text("")), ("moon", Js.text("")), ("magnifier", Js.text("")), ("mark", Js.text("")), ("lightbulb", Js.text("")), ("trophy", Js.text("")), ("scroll", Js.text("")), ("tag", Js.text("")), ("thumbUp", Js.text("")), ("thumbDown", Js.text("")), ("eye", Js.text("")), ("chat", Js.text("")), ("open", Js.text("")), ("link", Js.text("")), ("pin", Js.text("")), ("image", Js.text("")), ("lock", Js.text("")), ("languages", Js.text(""))])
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
    return Js.list([Js.object([("icon", Js.get(ICONS(), Js.text("lightbulb"))), ("word", Js.text("nav.suggestions")), ("href", Js.text("/suggestions"))]), Js.object([("icon", Js.get(ICONS(), Js.text("trophy"))), ("word", Js.text("nav.leaderboard")), ("href", Js.text("/leaderboard"))]), Js.object([("icon", Js.get(ICONS(), Js.text("scroll"))), ("word", Js.text("nav.rules")), ("href", Js.text("/rules"))]), Js.object([("icon", Js.get(ICONS(), Js.text("tag"))), ("word", Js.text("nav.tags")), ("href", Js.text("/tags"))])])
  }

  private static func FOOTER() -> Value {
    return Js.list([Js.object([("word", Js.text("shell.sourceCode")), ("href", Js.text("https://github.com/Wempo-s-Silly-Projects/wempos-forum"))]), Js.object([("word", Js.text("shell.terms")), ("href", Js.text("/terms"))]), Js.object([("word", Js.text("shell.privacy")), ("href", Js.text("/privacy"))]), Js.object([("word", Js.text("shell.copyright")), ("href", Js.text("/copyright"))]), Js.object([("word", Js.text("shell.takeItDown")), ("href", Js.text("/take-it-down"))])])
  }

  private static func icon(_ letter: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", Js.text("icon")), ("text", letter)]), Js.list([]))
  }

  private static func countIcon(_ letter: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", Js.text("icon in-button")), ("text", letter)]), Js.list([]))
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

  private static func block(_ post: Value, _ given1_: Value) -> Value {
    let from2_ = given1_
    let kind = Js.get(from2_, Js.text("kind"))
    let level = Js.get(from2_, Js.text("level"))
    let text = Js.get(from2_, Js.text("text"))
    let lines = Js.get(from2_, Js.text("lines"))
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
    return Js.el(Js.text("div"), Js.object([("class", Js.text("written"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (Js.get(post, Js.text("unfolded")).truthy ? Js.text("written") : Js.text("written folded")))]), Js.list([blocks])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("text", Js.get(words, (Js.get(post, Js.text("unfolded")).truthy ? Js.text("longPost.showLess") : Js.text("longPost.showMore")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleFold")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([]))]))
  }

  private static func avatar(_ given3_: Value, _ look: Value) -> Value {
    let from4_ = given3_
    let picture = Js.get(from4_, Js.text("picture"))
    let drawing = Js.get(from4_, Js.text("drawing"))
    let about = Js.get(from4_, Js.text("about"))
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
    let from5_ = post
    let author = Js.get(from5_, Js.text("author"))
    let rank = Js.get(from5_, Js.text("rank"))
    let place = Js.both(rank, { Js.el(Js.text("span"), Js.object([("class", Js.text("rank")), ("text", Js.glue(Js.list([Js.text("#"), rank])))]), Js.list([])) })
    if Js.not(author).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("author"))]), Js.list([place, Js.el(Js.text("span"), Js.object([("class", Js.text("name")), ("text", Js.get(words, Js.text("render.removedAccount")))]), Js.list([]))]))
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("author"))]), Js.list([place, Js.el(Js.text("div"), Js.object([]), Js.list([avatar(author, Js.text("")), Js.both(Js.get(author, Js.text("crowned")), { Js.el(Js.text("img"), Js.object([("class", Js.text("crown")), ("src", CROWN()), ("alt", Js.text(""))]), Js.list([])) })])), Js.el(Js.text("button"), Js.object([("class", Js.text("name name-link")), ("text", Js.get(author, Js.text("name"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(author, Js.text("href"))]))])]))]))]), Js.list([])), Js.map(Js.get(author, Js.text("chips")), { (given6_: Value, unused1_: Value) -> Value in
      let from7_ = given6_
      let kind = Js.get(from7_, Js.text("kind"))
      let text = Js.get(from7_, Js.text("text"))
      let title = Js.get(from7_, Js.text("title"))
      return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("chip chip-"), kind]))), ("title", title), ("text", (Js.same(kind, Js.text("flair")).truthy ? text : Js.upper(text)))]), Js.list([]))
    })]))
  }

  private static func marks(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("marks"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("title", Js.get(post, Js.text("full"))), ("text", Js.get(post, Js.text("ago")))]), Js.list([])), Js.both(Js.get(post, Js.text("edited")), { Js.el(Js.text("button"), Js.object([("class", Js.text("time time-link")), ("text", Js.glue(Js.list([Js.get(words, Js.text("render.edited")), Js.text(" "), Js.get(words, Js.text("render.history"))]))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleHistory")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([])) }), Js.both(Js.get(post, Js.text("pinned")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon pinned")), ("text", Js.get(ICONS(), Js.text("pin"))), ("aria-label", Js.get(words, Js.text("render.pinned"))), ("title", Js.get(words, Js.text("render.pinned")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("featured")), { (Js.get(Js.get(post, Js.text("featured")), Js.text("href")).truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("chip featured")), ("text", Js.get(Js.get(post, Js.text("featured")), Js.text("host"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(Js.get(post, Js.text("featured")), Js.text("href"))]))])]))]))]), Js.list([])) : Js.el(Js.text("span"), Js.object([("class", Js.text("chip featured")), ("title", Js.get(words, Js.text("render.newMemberTitle"))), ("text", Js.get(Js.get(post, Js.text("featured")), Js.text("host")))]), Js.list([]))) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.object([("class", Js.text("icon muted")), ("text", Js.get(ICONS(), Js.text("lock"))), ("aria-label", Js.get(words, Js.text("threadLock.note"))), ("title", Js.get(words, Js.text("threadLock.note")))]), Js.list([])) }), Js.both(Js.get(post, Js.text("decided")), { Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("chip decided-"), Js.get(post, Js.text("decided"))]))), ("text", Js.get(words, (Js.same(Js.get(post, Js.text("decided")), Js.text("resolved")).truthy ? Js.text("render.resolved") : Js.text("render.declined"))))]), Js.list([])) })]))
  }

  private static func pictures(_ post: Value, _ words: Value) -> Value {
    let all = Js.get(post, Js.text("pictures"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("pictures"))]), Js.list([Js.map(all, { (given8_: Value, index: Value) -> Value in
      let from9_ = given8_
      let src = Js.get(from9_, Js.text("src"))
      let awaiting = Js.get(from9_, Js.text("awaiting"))
      return Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("picture-button")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openPicture")), ("with", Js.list([src]))])]))])), ("aria-label", (Js.more(Js.get(all, Js.text("length")), Js.number(1.0)).truthy ? Js.join(Js.split(Js.join(Js.split(Js.get(words, Js.text("render.viewFullImageOf")), Js.text("{index}")), Js.add(index, Js.number(1.0))), Js.text("{total}")), Js.get(all, Js.text("length"))) : Js.get(words, Js.text("render.viewFullImage"))))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("picture")), ("src", src), ("alt", Js.text(""))]), Js.list([]))])), Js.both(awaiting, { Js.el(Js.text("p"), Js.object([("class", Js.text("waiting"))]), Js.list([icon(Js.get(ICONS(), Js.text("image"))), Js.get(words, Js.text("render.imageAwaitingReview"))])) })])
    })]))
  }

  private static func reply(_ post: Value, _ given10_: Value) -> Value {
    let from11_ = given10_
    let name = Js.get(from11_, Js.text("name"))
    let picture = Js.get(from11_, Js.text("picture"))
    let text = Js.get(from11_, Js.text("text"))
    let ago = Js.get(from11_, Js.text("ago"))
    let full = Js.get(from11_, Js.text("full"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("reply")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([Js.both(picture, { Js.el(Js.text("img"), Js.object([("class", Js.text("avatar avatar-small")), ("src", picture), ("alt", Js.text(""))]), Js.list([])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-name")), ("text", name)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-text")), ("text", text)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("reply-time")), ("title", full), ("text", ago)]), Js.list([]))]))
  }

  private static func replies(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("replies"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("replies-title")), ("text", Js.upper(Js.get(words, Js.text("render.repliesCaption"))))]), Js.list([])), Js.map(Js.get(post, Js.text("latestReplies")), { (one: Value, unused1_: Value) -> Value in
      return reply(post, one)
    })]))
  }

  private static func poll(_ given12_: Value) -> Value {
    let from13_ = given12_
    let question = Js.get(from13_, Js.text("question"))
    let options = Js.get(from13_, Js.text("options"))
    let total = Js.get(from13_, Js.text("total"))
    let note = Js.get(from13_, Js.text("note"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("poll"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("poll-question")), ("text", question)]), Js.list([])), Js.map(options, { (given14_: Value, unused1_: Value) -> Value in
      let from15_ = given14_
      let label = Js.get(from15_, Js.text("label"))
      let count = Js.get(from15_, Js.text("count"))
      let share = Js.get(from15_, Js.text("share"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("poll-row"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("poll-label")), ("text", label)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("poll-bar"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-fill")), ("style", Js.object([("width", share)]))]), Js.list([]))])), Js.el(Js.text("span"), Js.object([("class", Js.text("muted")), ("text", count)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("poll-share")), ("text", share)]), Js.list([]))]))
    }), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", total)]), Js.list([])), Js.both(note, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", note)]), Js.list([])) })]))
  }

  private static func history(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("history"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("render.earlierVersions")))]), Js.list([])), Js.both(Js.same(Js.get(Js.get(post, Js.text("history")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("render.noEarlierVersions")))]), Js.list([])) }), Js.map(Js.get(post, Js.text("history")), { (given16_: Value, unused1_: Value) -> Value in
      let from17_ = given16_
      let ago = Js.get(from17_, Js.text("ago"))
      let full = Js.get(from17_, Js.text("full"))
      let text = Js.get(from17_, Js.text("text"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("history-version"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("title", full), ("text", ago)]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([text]))]))
    })]))
  }

  private static func openButton(_ post: Value, _ words: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet icon-button")), ("aria-label", Js.get(words, Js.text("render.openPost"))), ("title", Js.get(words, Js.text("render.openPost"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("open")))]))
  }

  private static func reaction(_ letter: Value, _ label: Value, _ count: Value, _ heat: Value) -> Value {
    let name = (Js.same(count, Js.nothing()).truthy ? label : Js.glue(Js.list([label, Js.text(" ("), count, Js.text(")")])))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("disabled", Js.yes()), ("aria-label", name), ("title", name)]), Js.list([countIcon(letter), Js.both(Js.different(count, Js.nothing()), { Js.el(Js.text("span"), Js.object([("class", (heat.truthy ? Js.glue(Js.list([Js.text("heat-"), heat])) : Js.text(""))), ("text", count)]), Js.list([])) })]))
  }

  private static func buttons(_ post: Value, _ toggle: Value, _ given18_: Value) -> Value {
    let from19_ = given18_
    let words = Js.get(from19_, Js.text("words"))
    let menu = Js.get(from19_, Js.text("menu"))
    let copied = Js.get(from19_, Js.text("copied"))
    let thread = Js.get(from19_, Js.text("thread"))
    let more = Js.glue(Js.list([Js.text("post-"), Js.get(post, Js.text("id"))]))
    let open_ = Js.same(menu, more)
    let starts = Js.both(Js.both(thread, { Js.get(thread, Js.text("post")) }), { Js.same(Js.get(Js.get(thread, Js.text("post")), Js.text("id")), Js.get(post, Js.text("id"))) })
    return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([reaction(Js.get(ICONS(), Js.text("thumbUp")), Js.get(words, Js.text("render.like")), Js.get(post, Js.text("likes")), Js.get(post, Js.text("likeHeat"))), reaction(Js.get(ICONS(), Js.text("thumbDown")), Js.get(words, Js.text("render.dislike")), Js.get(post, Js.text("dislikes")), Js.nothing()), Js.both(Js.different(Js.get(post, Js.text("views")), Js.nothing()), { Js.el(Js.text("div"), Js.object([("class", Js.text("button quiet")), ("aria-label", Js.glue(Js.list([Js.get(words, Js.text("render.views")), Js.text(" ("), Js.get(post, Js.text("views")), Js.text(")")]))), ("title", Js.get(words, Js.text("render.views")))]), Js.list([countIcon(Js.get(ICONS(), Js.text("eye"))), Js.el(Js.text("span"), Js.object([("class", (Js.get(post, Js.text("viewHeat")).truthy ? Js.glue(Js.list([Js.text("heat-"), Js.get(post, Js.text("viewHeat"))])) : Js.text(""))), ("text", Js.get(post, Js.text("views")))]), Js.list([]))])) }), Js.both(Js.more(Js.get(post, Js.text("replies")), Js.number(0.0)), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("aria-label", Js.glue(Js.list([Js.get(words, Js.text("render.replies")), Js.text(" ("), Js.get(post, Js.text("replies")), Js.text(")")]))), ("title", Js.get(words, Js.text("render.replies"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(post, Js.text("href"))]))])]))]))]), Js.list([countIcon(Js.get(ICONS(), Js.text("chat"))), Js.get(post, Js.text("replies"))])) }), (starts.truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", Js.get(words, Js.text("share.button"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyLink")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([])) : openButton(post, words)), Js.both(toggle, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("text", toggle), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleReplies")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([])) }), Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("button quiet "), (starts.truthy ? Js.text("") : Js.text("icon-button")), Js.text(" "), (open_.truthy ? Js.text("button-open") : Js.text(""))]))), ("aria-label", Js.get(words, Js.text("threadActions.more"))), ("title", Js.get(words, Js.text("threadActions.more"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([more]))])]))]))]), Js.list([(starts.truthy ? Js.get(words, Js.text("threadActions.more")) : icon(Js.get(ICONS(), Js.text("dots"))))])), Js.both(Js.same(copied, Js.get(post, Js.text("id"))), { Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("render.linkCopied")))]), Js.list([])) })])), Js.both(open_, { Js.el(Js.text("div"), Js.object([("class", Js.text("menu"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("copyLink")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("link"))), Js.get(words, (Js.both(thread, { Js.get(post, Js.text("inReplyTo")) }).truthy ? Js.text("render.copyReplyLink") : Js.text("render.copyLink")))]))])) })])
  }

  private static func card(_ post: Value, _ given20_: Value, _ state: Value) -> Value {
    let from21_ = given20_
    let index = Js.get(from21_, Js.text("index"))
    let toggle = Js.get(from21_, Js.text("toggle"))
    let fresh = Js.get(from21_, Js.text("fresh"))
    let from22_ = state
    let words = Js.get(from22_, Js.text("words"))
    let wide = Js.get(from22_, Js.text("wide"))
    let thread = Js.get(from22_, Js.text("thread"))
    let here = Js.both(thread, { Js.same(Js.get(thread, Js.text("at")), Js.get(post, Js.text("id"))) })
    return Js.el(Js.text("article"), Js.object([("id", Js.glue(Js.list([Js.text("post-"), Js.get(post, Js.text("id"))]))), ("class", Js.glue(Js.list([Js.text("card "), (wide.truthy ? Js.text("") : Js.text("card-narrow")), Js.text(" "), (Js.get(post, Js.text("hidden")).truthy ? Js.text("card-hidden") : Js.text("")), Js.text(" "), (fresh.truthy ? Js.text("strip-new") : Js.get(STRIPS(), Js.remainder(index, Js.number(3.0)))), Js.text(" "), (here.truthy ? Js.text("card-here") : Js.text(""))])))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("top-line") : Js.text("top-line top-line-narrow")))]), Js.list([byline(post, words), marks(post, words), Js.both(fresh, { Js.el(Js.text("span"), Js.object([("class", Js.text("new-chip")), ("text", Js.get(words, Js.text("catchUp.newChip")))]), Js.list([])) })])), Js.both(Js.get(post, Js.text("notice")), { Js.el(Js.text("p"), Js.object([("class", Js.text("notice")), ("text", Js.get(post, Js.text("notice")))]), Js.list([])) }), written(post, words), Js.both(Js.get(post, Js.text("inReplyTo")), { Js.el(Js.text("button"), Js.object([("class", Js.text("in-reply-to")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("href"))]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("three-lines")), ("text", Js.get(Js.get(post, Js.text("inReplyTo")), Js.text("text")))]), Js.list([]))])) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("pictures")), Js.text("length")), Js.number(0.0)), { pictures(post, words) }), Js.both(Js.more(Js.get(Js.get(post, Js.text("latestReplies")), Js.text("length")), Js.number(0.0)), { replies(post, words) }), Js.both(Js.get(post, Js.text("poll")), { poll(Js.get(post, Js.text("poll"))) }), buttons(post, toggle, state), Js.both(Js.get(post, Js.text("history")), { history(post, words) })]))
  }

  private static func introduction(_ given23_: Value) -> Value {
    let from24_ = given23_
    let words = Js.get(from24_, Js.text("words"))
    let wide = Js.get(from24_, Js.text("wide"))
    let lively = Js.get(from24_, Js.text("lively"))
    return Js.el(Js.text("section"), Js.object([("class", (wide.truthy ? Js.text("intro") : Js.text("intro intro-narrow")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("tape"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("tape-end"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("tape-end"))]), Js.list([]))])), Js.el(Js.text("h1"), Js.object([("class", (wide.truthy ? Js.text("intro-title") : Js.text("intro-title intro-title-narrow"))), ("data-enter", Js.both(lively, { Js.text("type") })), ("text", Js.get(words, Js.text("feed.introTitle")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("intro-text")), ("text", Js.get(words, Js.text("intro.welcome")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("tags"))]), Js.list([Js.map(Js.list([Js.text("intro.interestOnline"), Js.text("intro.interestThemes"), Js.text("intro.interestFlairs"), Js.text("intro.interestBanners"), Js.text("intro.interestMore")]), { (word: Value, index: Value) -> Value in
      return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("tag "), Js.fallback(Js.get(TAG_LOOKS(), index), { Js.text("") })]))), ("text", Js.get(words, word))]), Js.list([]))
    })])), Js.el(Js.text("span"), Js.object([("class", Js.text("doodle")), ("text", Js.text(":3"))]), Js.list([]))]))
  }

  private static func door(_ given25_: Value) -> Value {
    let from26_ = given25_
    let words = Js.get(from26_, Js.text("words"))
    let wide = Js.get(from26_, Js.text("wide"))
    return Js.el(Js.text("section"), Js.object([("class", (wide.truthy ? Js.text("panel") : Js.text("panel panel-narrow")))]), Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("panel-title")), ("text", Js.get(words, Js.text("auth.doorTitle")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("auth.signInBody")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button primary panel-button")), ("text", Js.get(words, Js.text("common.signIn"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([]))]))
  }

  private static func tab(_ label: Value, _ title: Value, _ picked: Value, _ id: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("tab picked") : Js.text("tab"))), ("title", title), ("text", label), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openBoard")), ("with", Js.list([id]))])]))]))]), Js.list([]))
  }

  private static func tabs(_ given27_: Value) -> Value {
    let from28_ = given27_
    let words = Js.get(from28_, Js.text("words"))
    let boards = Js.get(from28_, Js.text("boards"))
    let board = Js.get(from28_, Js.text("board"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("tabs"))]), Js.list([tab(Js.get(words, Js.text("feed.recentActivity")), Js.nothing(), Js.no(), Js.nothing()), Js.map(boards, { (given29_: Value, unused1_: Value) -> Value in
      let from30_ = given29_
      let id = Js.get(from30_, Js.text("id"))
      let label = Js.get(from30_, Js.text("label"))
      let blurb = Js.get(from30_, Js.text("blurb"))
      return tab(label, blurb, Js.same(id, board), id)
    })]))
  }

  private static func view(_ label: Value, _ picked: Value, _ id: Value, _ wide: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("view "), (picked.truthy ? Js.text("picked") : Js.text("")), Js.text(" "), (wide.truthy ? Js.text("") : Js.text("view-narrow"))]))), ("text", label), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openView")), ("with", Js.list([id]))])]))]))]), Js.list([]))
  }

  private static func views(_ given31_: Value) -> Value {
    let from32_ = given31_
    let words = Js.get(from32_, Js.text("words"))
    let newest = Js.get(from32_, Js.text("newest"))
    let wide = Js.get(from32_, Js.text("wide"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("feed.viewLabel")))]), Js.list([view(Js.get(words, Js.text("feed.viewActive")), Js.not(newest), Js.text("latest"), wide), view(Js.get(words, Js.text("feed.viewNewest")), newest, Js.text("new"), wide)]))
  }

  private static func posts_(_ state: Value) -> Value {
    let from33_ = state
    let words = Js.get(from33_, Js.text("words"))
    let status = Js.get(from33_, Js.text("status"))
    let message = Js.get(from33_, Js.text("message"))
    let posts = Js.get(from33_, Js.text("posts"))
    let board = Js.get(from33_, Js.text("board"))
    let hasMore = Js.get(from33_, Js.text("hasMore"))
    let loadingMore = Js.get(from33_, Js.text("loadingMore"))
    let ended = Js.get(from33_, Js.text("ended"))
    if Js.same(status, Js.text("loading")).truthy {
      return Js.el(Js.text("p"), Js.object([("class", Js.text("empty")), ("text", Js.get(words, Js.text("common.loading")))]), Js.list([]))
    }
    if Js.same(status, Js.text("failed")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", message)]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", Js.get(words, Js.text("common.retry"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([]))])]))]))]), Js.list([]))]))
    }
    if Js.not(Js.get(posts, Js.text("length"))).truthy {
      return Js.el(Js.text("p"), Js.object([("class", Js.text("empty")), ("text", Js.get(state, Js.text("empty")))]), Js.list([]))
    }
    let older = Js.get(words, (Js.same(board, Js.text("suggestions")).truthy ? Js.text("feed.loadOlderSuggestions") : Js.text("feed.loadOlderPosts")))
    return Js.list([Js.map(posts, { (post: Value, index: Value) -> Value in
      return card(post, Js.object([("index", index), ("toggle", Js.nothing()), ("fresh", Js.no())]), state)
    }), Js.both(hasMore, { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("text", (loadingMore.truthy ? Js.get(words, Js.text("common.loading")) : older)), ("disabled", loadingMore), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadMore")), ("with", Js.list([]))])]))]))]), Js.list([])) }), Js.both(ended, { Js.el(Js.text("div"), Js.object([("class", Js.text("end"))]), Js.list([Js.el(Js.text("p"), Js.object([("text", Js.get(words, Js.text("feed.endOfFeed")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("text", Js.get(words, Js.text("feed.backToTop"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toTop")), ("with", Js.list([]))])]))]))]), Js.list([]))])) })])
  }

  private static func glance(_ given34_: Value) -> Value {
    let from35_ = given34_
    let words = Js.get(from35_, Js.text("words"))
    let thread = Js.get(from35_, Js.text("thread"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("glance")), ("aria-label", Js.get(words, Js.text("glance.label")))]), Js.list([Js.el(Js.text("span"), Js.object([("text", Js.get(thread, Js.text("people")))]), Js.list([])), Js.both(Js.get(thread, Js.text("top")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("text", Js.get(Js.get(thread, Js.text("top")), Js.text("label"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([Js.get(Js.get(thread, Js.text("top")), Js.text("id"))]))])]))]))]), Js.list([])) })]))
  }

  private static func ways(_ given36_: Value) -> Value {
    let from37_ = given36_
    let words = Js.get(from37_, Js.text("words"))
    let thread = Js.get(from37_, Js.text("thread"))
    let from38_ = thread
    let enough = Js.get(from38_, Js.text("enough"))
    let byAuthor = Js.get(from38_, Js.text("byAuthor"))
    let listed = Js.get(from38_, Js.text("listed"))
    let jumping = Js.get(from38_, Js.text("jumping"))
    let entries = Js.get(from38_, Js.text("entries"))
    return Js.list([Js.both(Js.either(Js.either(enough, { byAuthor }), { listed }), { Js.el(Js.text("nav"), Js.object([("class", Js.text("jumps")), ("aria-label", Js.get(words, Js.text("outline.label")))]), Js.list([Js.el(Js.text("button"), Js.object([("class", (jumping.truthy ? Js.text("button quiet small-button button-open") : Js.text("button quiet small-button"))), ("text", Js.get(words, Js.text("outline.toggle"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleJumps")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.both(jumping, { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.both(enough, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("text", Js.get(words, Js.text("post.latestReply"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToLatest")), ("with", Js.list([]))])]))]))]), Js.list([])) }), Js.both(byAuthor, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("text", Js.get(words, Js.text("post.nextAuthorReply"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToAuthor")), ("with", Js.list([]))])]))]))]), Js.list([])) }), Js.both(enough, { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet small-button")), ("text", Js.get(words, Js.text("post.firstPost"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([Js.get(Js.get(thread, Js.text("post")), Js.text("id"))]))])]))]))]), Js.list([])) })])) }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("entries"))]), Js.list([Js.map(entries, { (given39_: Value, unused1_: Value) -> Value in
      let from40_ = given39_
      let id = Js.get(from40_, Js.text("id"))
      let name = Js.get(from40_, Js.text("name"))
      let ago = Js.get(from40_, Js.text("ago"))
      return Js.el(Js.text("button"), Js.object([("class", (Js.same(Js.get(thread, Js.text("at")), id).truthy ? Js.text("entry entry-here") : Js.text("entry"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpTo")), ("with", Js.list([id]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("reply-name")), ("text", name)]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("time")), ("text", ago)]), Js.list([]))]))
    })])) })])) })])
  }

  private static func filterBox(_ given41_: Value) -> Value {
    let from42_ = given41_
    let words = Js.get(from42_, Js.text("words"))
    let thread = Js.get(from42_, Js.text("thread"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter")), ("aria-label", Js.get(words, Js.text("replyFilter.label")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("search"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("filter")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("replyFilter.label"))), ("placeholder", Js.get(words, Js.text("replyFilter.placeholder"))), ("value", Js.get(Js.get(thread, Js.text("filter")), Js.text("text"))), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("filter")]))])]))]))]), Js.list([])), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("text", Js.get(words, Js.text("replyFilter.clear"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("clearFilter")), ("with", Js.list([]))])]))]))]), Js.list([])) })])), Js.both(Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(Js.get(thread, Js.text("filter")), Js.text("matches")))]), Js.list([])) })]))
  }

  private static func answer(_ one: Value, _ index: Value, _ state: Value) -> Value {
    return Js.list([Js.both(Js.get(one, Js.text("firstNew")), { Js.el(Js.text("div"), Js.object([("id", Js.text("new")), ("class", Js.text("news"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("news-line"))]), Js.list([])), Js.el(Js.text("span"), Js.object([("text", Js.get(Js.get(state, Js.text("words")), Js.text("catchUp.divider")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("news-line"))]), Js.list([]))])) }), card(Js.get(one, Js.text("card")), Js.object([("index", index), ("toggle", Js.get(one, Js.text("toggle"))), ("fresh", Js.get(one, Js.text("new")))]), state), Js.both(Js.get(one, Js.text("under")), { Js.el(Js.text("div"), Js.object([("class", Js.text("under"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("under-line"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("under-replies"))]), Js.list([Js.both(Js.get(one, Js.text("waiting")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(Js.get(state, Js.text("words")), Js.text("common.loading")))]), Js.list([])) }), Js.both(Js.both(Js.not(Js.get(one, Js.text("waiting"))), { Js.same(Js.get(Js.get(one, Js.text("under")), Js.text("length")), Js.number(0.0)) }), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(Js.get(state, Js.text("words")), Js.text("render.noReplies")))]), Js.list([])) }), Js.map(Js.get(one, Js.text("under")), { (reply: Value, place: Value) -> Value in
      return card(reply, Js.object([("index", place), ("toggle", Js.nothing()), ("fresh", Js.no())]), state)
    })]))])) })])
  }

  private static func conversation(_ state: Value) -> Value {
    let from43_ = state
    let words = Js.get(from43_, Js.text("words"))
    let thread = Js.get(from43_, Js.text("thread"))
    let wide = Js.get(from43_, Js.text("wide"))
    let from44_ = thread
    let slow = Js.get(from44_, Js.text("slow"))
    let locked = Js.get(from44_, Js.text("locked"))
    let any = Js.get(from44_, Js.text("any"))
    let filter = Js.get(from44_, Js.text("filter"))
    let all = Js.get(from44_, Js.text("replies"))
    let news = Js.get(from44_, Js.text("news"))
    let hasOlder = Js.get(from44_, Js.text("hasOlder"))
    let loadingOlder = Js.get(from44_, Js.text("loadingOlder"))
    if Js.not(any).truthy {
      return Js.list([Js.both(locked, { Js.el(Js.text("p"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("threadLock.note")))]), Js.list([])) }), Js.el(Js.text("h2"), Js.object([("class", Js.text("heading")), ("text", Js.get(words, Js.text("post.repliesTitle")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("empty")), ("text", Js.get(words, Js.text("post.noReplies")))]), Js.list([]))])
    }
    return Js.list([glance(state), Js.both(slow, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", slow)]), Js.list([])) }), Js.both(locked, { Js.el(Js.text("p"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("threadLock.note")))]), Js.list([])) }), Js.el(Js.text("h2"), Js.object([("class", Js.text("heading")), ("text", Js.get(words, Js.text("post.repliesTitle")))]), Js.list([])), Js.both(wide, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(words, Js.text("post.keysHint")))]), Js.list([])) }), ways(state), Js.both(filter, { filterBox(state) }), Js.both(news, { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", news), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("jumpToNew")), ("with", Js.list([]))])]))]))]), Js.list([]))])) }), Js.map(all, { (one: Value, index: Value) -> Value in
      return answer(one, index, state)
    }), Js.both(hasOlder, { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("text", Js.get(words, (loadingOlder.truthy ? Js.text("common.loading") : Js.text("post.loadOlderReplies")))), ("disabled", loadingOlder), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadOlder")), ("with", Js.list([]))])]))]))]), Js.list([])) })])
  }

  private static func suggested(_ given45_: Value) -> Value {
    let from46_ = given45_
    let words = Js.get(from46_, Js.text("words"))
    let thread = Js.get(from46_, Js.text("thread"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("suggested"))]), Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("panel-title")), ("text", Js.get(words, Js.text("suggestedTopics.title")))]), Js.list([])), Js.map(Js.get(thread, Js.text("suggested")), { (given47_: Value, unused1_: Value) -> Value in
      let from48_ = given47_
      let href = Js.get(from48_, Js.text("href"))
      let text = Js.get(from48_, Js.text("text"))
      let by = Js.get(from48_, Js.text("by"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("suggested-post")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("text-link")), ("text", text)]), Js.list([])), Js.both(by, { Js.el(Js.text("span"), Js.object([("class", Js.text("muted small")), ("text", by)]), Js.list([])) })]))
    })]))
  }

  private static func page(_ state: Value) -> Value {
    let from49_ = state
    let words = Js.get(from49_, Js.text("words"))
    let thread = Js.get(from49_, Js.text("thread"))
    if Js.same(Js.get(thread, Js.text("status")), Js.text("loading")).truthy {
      return Js.el(Js.text("p"), Js.object([("class", Js.text("empty")), ("text", Js.get(words, Js.text("common.loading")))]), Js.list([]))
    }
    if Js.same(Js.get(thread, Js.text("status")), Js.text("gone")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", (Js.get(state, Js.text("wide")).truthy ? Js.text("code-404") : Js.text("code-404 code-404-narrow"))), ("aria-hidden", Js.text("true")), ("text", Js.text("404"))]), Js.list([])), Js.el(Js.text("h2"), Js.object([("class", Js.text("page-heading")), ("text", Js.get(words, Js.text("app.notFoundHeading")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("app.notFoundBody")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("home-link")), ("text", Js.get(words, Js.text("app.notFoundHome"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([HOME()]))])]))]))]), Js.list([]))]))
    }
    if Js.same(Js.get(thread, Js.text("status")), Js.text("failed")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(thread, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", Js.get(words, Js.text("common.retry"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([]))])]))]))]), Js.list([]))]))
    }
    return Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("page-heading")), ("text", Js.get(words, Js.text("post.conversationTitle")))]), Js.list([])), card(Js.get(thread, Js.text("post")), Js.object([("index", Js.number(0.0)), ("toggle", Js.nothing()), ("fresh", Js.no())]), state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("tags")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("views")), ("aria-label", Js.get(words, Js.text("tags.chipsLabel")))]), Js.list([Js.map(Js.get(thread, Js.text("tags")), { (given50_: Value, unused1_: Value) -> Value in
      let from51_ = given50_
      let label = Js.get(from51_, Js.text("label"))
      let href = Js.get(from51_, Js.text("href"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("post-tag")), ("text", label), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([]))
    })])) }), conversation(state), Js.both(Js.more(Js.get(Js.get(thread, Js.text("suggested")), Js.text("length")), Js.number(0.0)), { suggested(state) })])
  }

  private static func marked(_ part: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", (Js.get(part, Js.text("hit")).truthy ? Js.text("hit") : Js.text(""))), ("text", Js.get(part, Js.text("text")))]), Js.list([]))
  }

  private static func nothing(_ text: Value) -> Value {
    return Js.el(Js.text("p"), Js.object([("class", Js.text("empty")), ("text", text)]), Js.list([]))
  }

  private static func choices(_ given52_: Value) -> Value {
    let from53_ = given52_
    let label = Js.get(from53_, Js.text("label"))
    let all = Js.get(from53_, Js.text("all"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("views")), ("aria-label", label)]), Js.list([Js.map(all, { (given54_: Value, unused1_: Value) -> Value in
      let from55_ = given54_
      let text = Js.get(from55_, Js.text("text"))
      let href = Js.get(from55_, Js.text("href"))
      let picked = Js.get(from55_, Js.text("picked"))
      return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("view picked") : Js.text("view"))), ("text", text), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([]))
    })]))
  }

  private static func findBox(_ given56_: Value) -> Value {
    let from57_ = given56_
    let words = Js.get(from57_, Js.text("words"))
    let wanted = Js.get(from57_, Js.text("wanted"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("search grow"))]), Js.list([Js.el(Js.text("input"), Js.object([("class", Js.text("box grow")), ("name", Js.text("search")), ("type", Js.text("search")), ("aria-label", Js.get(words, Js.text("shell.searchLabel"))), ("placeholder", Js.get(words, Js.text("shell.searchPlaceholder"))), ("maxlength", Js.number(100.0)), ("value", wanted), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([Js.text("search")]))])])), ("enter", Js.list([Js.object([("do", Js.text("search")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary icon-button header-icon")), ("aria-label", Js.get(words, Js.text("shell.search"))), ("title", Js.get(words, Js.text("shell.search"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("search")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("magnifier")))]))]))
  }

  private static func foundReply(_ given58_: Value, _ words: Value) -> Value {
    let from59_ = given58_
    let where_ = Js.get(from59_, Js.text("where"))
    let parts = Js.get(from59_, Js.text("parts"))
    let href = Js.get(from59_, Js.text("href"))
    return Js.el(Js.text("article"), Js.object([("class", Js.text("panel"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", where_)]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("text", Js.get(words, Js.text("feed.openThread"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([]))]))
  }

  private static func foundPerson(_ given60_: Value) -> Value {
    let from61_ = given60_
    let parts = Js.get(from61_, Js.text("parts"))
    let href = Js.get(from61_, Js.text("href"))
    let bio = Js.get(from61_, Js.text("bio"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("found"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("found-title")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })]))])), Js.both(bio, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", bio)]), Js.list([])) })]))
  }

  private static func foundPost(_ given62_: Value) -> Value {
    let from63_ = given62_
    let parts = Js.get(from63_, Js.text("parts"))
    let href = Js.get(from63_, Js.text("href"))
    let about = Js.get(from63_, Js.text("line"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("found"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("found-title")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("words"))]), Js.list([Js.map(parts, { (item0_: Value, item1_: Value) -> Value in
      return marked(item0_)
    })]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", about)]), Js.list([]))]))
  }

  private static func everyWord(_ given64_: Value) -> Value {
    let from65_ = given64_
    let words = Js.get(from65_, Js.text("words"))
    let search = Js.get(from65_, Js.text("search"))
    return Js.list([Js.both(Js.not(Js.get(search, Js.text("asked"))), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("search.fullHint")))]), Js.list([])) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.same(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)) }), { nothing(Js.get(words, Js.text("search.fullEmpty"))) }), Js.both(Js.more(Js.get(Js.get(search, Js.text("found")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([Js.map(Js.get(search, Js.text("found")), { (item0_: Value, item1_: Value) -> Value in
      return foundPost(item0_)
    })])) }), Js.both(Js.get(search, Js.text("hasMore")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary older")), ("text", Js.get(words, (Js.get(search, Js.text("loadingMore")).truthy ? Js.text("common.loading") : Js.text("longPost.showMore")))), ("disabled", Js.get(search, Js.text("loadingMore"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadMore")), ("with", Js.list([]))])]))]))]), Js.list([])) })])
  }

  private static func quickly(_ state: Value) -> Value {
    let from66_ = state
    let words = Js.get(from66_, Js.text("words"))
    let search = Js.get(from66_, Js.text("search"))
    let foundPosts = Js.get(from66_, Js.text("foundPosts"))
    return Js.list([Js.both(Js.get(search, Js.text("replies")), { Js.el(Js.text("h2"), Js.object([("class", Js.text("heading")), ("text", Js.get(words, Js.text("feed.repliesTitle")))]), Js.list([])) }), Js.both(Js.get(search, Js.text("replies")), { (Js.get(Js.get(search, Js.text("replies")), Js.text("length")).truthy ? Js.map(Js.get(search, Js.text("replies")), { (one: Value, unused1_: Value) -> Value in
      return foundReply(one, words)
    }) : nothing(Js.get(words, Js.text("feed.noReplyMatches")))) }), Js.el(Js.text("section"), Js.object([("class", Js.text("panel"))]), Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("panel-title")), ("text", Js.get(words, Js.text("feed.peopleTitle")))]), Js.list([])), (Js.get(Js.get(search, Js.text("people")), Js.text("length")).truthy ? Js.map(Js.get(search, Js.text("people")), { (item0_: Value, item1_: Value) -> Value in
      return foundPerson(item0_)
    }) : Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(words, Js.text("feed.noUserMatches")))]), Js.list([])))])), Js.el(Js.text("h2"), Js.object([("class", Js.text("heading")), ("text", Js.get(words, Js.text("feed.postsTitle")))]), Js.list([])), (Js.get(foundPosts, Js.text("length")).truthy ? Js.map(foundPosts, { (post: Value, index: Value) -> Value in
      return card(post, Js.object([("index", index), ("toggle", Js.nothing()), ("fresh", Js.no())]), state)
    }) : nothing(Js.get(words, Js.text("render.noPosts"))))])
  }

  private static func results(_ state: Value) -> Value {
    let from67_ = state
    let words = Js.get(from67_, Js.text("words"))
    let search = Js.get(from67_, Js.text("search"))
    return Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("heading")), ("text", Js.get(words, (Js.get(search, Js.text("full")).truthy ? Js.text("modules.label.search") : Js.text("feed.searchResults"))))]), Js.list([])), Js.both(Js.get(search, Js.text("asked")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(search, Js.text("title")))]), Js.list([])) }), Js.both(Js.get(search, Js.text("asked")), { Js.map(Js.get(search, Js.text("choices")), { (item0_: Value, item1_: Value) -> Value in
      return choices(item0_)
    }) }), Js.both(Js.both(Js.get(search, Js.text("asked")), { Js.get(search, Js.text("full")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("found-title")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.get(search, Js.text("classic"))]))])]))]))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("text-link")), ("text", Js.get(words, Js.text("search.fullClassic")))]), Js.list([]))])) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("loading")), { nothing(Js.get(words, Js.text("common.loading"))) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("failed")), { Js.el(Js.text("div"), Js.object([("class", Js.text("empty"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(search, Js.text("message")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", Js.get(words, Js.text("common.retry"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([]))])]))]))]), Js.list([]))])) }), Js.both(Js.same(Js.get(search, Js.text("status")), Js.text("ready")), { (Js.get(search, Js.text("full")).truthy ? everyWord(state) : quickly(state)) })])
  }

  private static func online(_ given68_: Value) -> Value {
    let from69_ = given68_
    let words = Js.get(from69_, Js.text("words"))
    let here = Js.get(from69_, Js.text("online"))
    let wide = Js.get(from69_, Js.text("wide"))
    return Js.el(Js.text("section"), Js.object([("class", (wide.truthy ? Js.text("online online-corner") : Js.text("online")))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("online-title"))]), Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("bold")), ("text", Js.get(words, Js.text("online.heading")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("online-count")), ("text", Js.get(here, Js.text("count")))]), Js.list([]))])), Js.el(Js.text("p"), Js.object([("class", Js.text("online-note")), ("text", Js.get(words, Js.text("online.note")))]), Js.list([])), Js.map(Js.get(here, Js.text("groups")), { (given70_: Value, unused1_: Value) -> Value in
      let from71_ = given70_
      let heading = Js.get(from71_, Js.text("heading"))
      let names = Js.get(from71_, Js.text("names"))
      return Js.el(Js.text("div"), Js.object([("class", Js.text("online-group"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", heading)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("online-names"))]), Js.list([Js.map(names, { (name: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("button"), Js.object([("class", Js.text("online-name")), ("text", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([Js.glue(Js.list([Js.text("/users/"), name]))]))])]))]))]), Js.list([]))
      })]))]))
    }), Js.both(Js.get(here, Js.text("more")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(here, Js.text("more")))]), Js.list([])) })]))
  }

  private static func footer(_ given72_: Value) -> Value {
    let from73_ = given72_
    let words = Js.get(from73_, Js.text("words"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("footer"))]), Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(words, Js.text("shell.footer")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("footer-links"))]), Js.list([Js.map(FOOTER(), { (given74_: Value, unused1_: Value) -> Value in
      let from75_ = given74_
      let word = Js.get(from75_, Js.text("word"))
      let href = Js.get(from75_, Js.text("href"))
      return Js.el(Js.text("button"), Js.object([("class", Js.text("footer-link")), ("text", Js.get(words, word)), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([]))
    })]))]))
  }

  private static func content(_ state: Value) -> Value {
    let from76_ = state
    let words = Js.get(from76_, Js.text("words"))
    let board = Js.get(from76_, Js.text("board"))
    if Js.get(state, Js.text("thread")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([Js.both(Js.get(state, Js.text("trouble")), { Js.el(Js.text("p"), Js.object([("class", Js.text("trouble")), ("text", Js.get(state, Js.text("trouble")))]), Js.list([])) }), page(state), footer(state)]))
    }
    if Js.get(state, Js.text("search")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([Js.both(Js.get(state, Js.text("trouble")), { Js.el(Js.text("p"), Js.object([("class", Js.text("trouble")), ("text", Js.get(state, Js.text("trouble")))]), Js.list([])) }), results(state), footer(state)]))
    }
    let here = Js.find(Js.get(state, Js.text("boards")), { (given77_: Value, unused1_: Value) -> Value in
      let from78_ = given77_
      let id = Js.get(from78_, Js.text("id"))
      return Js.same(id, board)
    })
    return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([Js.both(Js.get(state, Js.text("trouble")), { Js.el(Js.text("p"), Js.object([("class", Js.text("trouble")), ("text", Js.get(state, Js.text("trouble")))]), Js.list([])) }), (here.truthy ? Js.list([tabs(state), Js.el(Js.text("h2"), Js.object([("class", Js.text("heading")), ("text", Js.get(here, Js.text("label")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(here, Js.text("blurb")))]), Js.list([])), Js.both(Js.different(board, Js.text("suggestions")), { views(state) })]) : Js.el(Js.text("div"), Js.object([("class", Js.text("opening"))]), Js.list([introduction(state), door(state), Js.el(Js.text("div"), Js.object([("class", Js.text("list-top"))]), Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("heading")), ("text", Js.get(words, Js.text("feed.recentActivity")))]), Js.list([])), views(state)]))]))), posts_(state), Js.both(Js.both(Js.not(Js.get(state, Js.text("wide"))), { Js.get(state, Js.text("online")) }), { online(state) }), footer(state)]))
  }

  private static func entry(_ letter: Value, _ label: Value, _ href: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.both(letter, { icon(letter) }), label]))
  }

  private static func places(_ given79_: Value) -> Value {
    let from80_ = given79_
    let words = Js.get(from80_, Js.text("words"))
    let boards = Js.get(from80_, Js.text("boards"))
    return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("menu-row"))]), Js.list([Js.map(PLACES(), { (given81_: Value, unused1_: Value) -> Value in
      let from82_ = given81_
      let letter = Js.get(from82_, Js.text("icon"))
      let word = Js.get(from82_, Js.text("word"))
      let href = Js.get(from82_, Js.text("href"))
      return entry(letter, Js.get(words, word), href)
    })])), Js.el(Js.text("p"), Js.object([("class", Js.text("menu-title")), ("text", Js.get(words, Js.text("nav.boards")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("menu-row"))]), Js.list([Js.map(boards, { (given83_: Value, unused1_: Value) -> Value in
      let from84_ = given83_
      let id = Js.get(from84_, Js.text("id"))
      let label = Js.get(from84_, Js.text("label"))
      return entry(Js.nothing(), label, Js.glue(Js.list([Js.text("/c/"), id])))
    })]))])
  }

  private static func languages(_ given85_: Value) -> Value {
    let from86_ = given85_
    let words = Js.get(from86_, Js.text("words"))
    let all = Js.get(from86_, Js.text("languages"))
    let language = Js.get(from86_, Js.text("language"))
    return Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("menu-title")), ("text", Js.get(words, Js.text("language.label")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("menu-row"))]), Js.list([Js.map(all, { (given87_: Value, unused1_: Value) -> Value in
      let from88_ = given87_
      let code = Js.get(from88_, Js.text("code"))
      let name = Js.get(from88_, Js.text("name"))
      return Js.el(Js.text("button"), Js.object([("class", (Js.same(code, language).truthy ? Js.text("menu-item picked") : Js.text("menu-item"))), ("text", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("setLanguage")), ("with", Js.list([code]))])]))]))]), Js.list([]))
    })]))])
  }

  private static func panel(_ state: Value) -> Value {
    let from89_ = state
    let menu = Js.get(from89_, Js.text("menu"))
    if Js.both(Js.both(Js.different(menu, Js.text("browse")), { Js.different(menu, Js.text("language")) }), { Js.different(menu, Js.text("more")) }).truthy {
      return Js.nothing()
    }
    return Js.el(Js.text("div"), Js.object([("class", Js.text("menu-panel"))]), Js.list([Js.both(Js.different(menu, Js.text("language")), { places(state) }), Js.both(Js.different(menu, Js.text("browse")), { languages(state) })]))
  }

  private static func brand(_ given90_: Value) -> Value {
    let from91_ = given90_
    let words = Js.get(from91_, Js.text("words"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("brand")), ("aria-label", Js.get(words, Js.text("shell.brandHome"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([HOME()]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("brand-mark"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("brand-letter")), ("text", Js.get(ICONS(), Js.text("mark")))]), Js.list([]))])), Js.el(Js.text("span"), Js.object([("text", Js.get(words, Js.text("shell.brand")))]), Js.list([]))]))
  }

  private static func theme(_ given92_: Value) -> Value {
    let from93_ = given92_
    let words = Js.get(from93_, Js.text("words"))
    let dark = Js.get(from93_, Js.text("dark"))
    let name = Js.get(words, (dark.truthy ? Js.text("theme.switchToLight") : Js.text("theme.switchToDark")))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary icon-button header-icon")), ("aria-label", name), ("title", name), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchTheme")), ("with", Js.list([]))])]))]))]), Js.list([icon((dark.truthy ? Js.get(ICONS(), Js.text("moon")) : Js.get(ICONS(), Js.text("sun"))))]))
  }

  private static func header(_ state: Value) -> Value {
    let from94_ = state
    let words = Js.get(from94_, Js.text("words"))
    let wide = Js.get(from94_, Js.text("wide"))
    return Js.el(Js.text("header"), Js.object([("class", Js.text("header"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (wide.truthy ? Js.text("header-row") : Js.text("header-row header-row-narrow")))]), Js.list([Js.both(Js.either(Js.get(state, Js.text("thread")), { Js.get(state, Js.text("search")) }), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("text", Js.get(words, Js.text("common.back"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("back")), ("with", Js.list([]))])]))]))]), Js.list([])) }), brand(state), (wide.truthy ? findBox(state) : Js.el(Js.text("div"), Js.object([("class", Js.text("grow"))]), Js.list([]))), theme(state), Js.both(wide, { Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", Js.get(words, Js.text("nav.browse"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("browse")]))])]))]))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", Js.get(words, Js.text("common.signIn"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([SIGN_IN()]))])]))]))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("title", Js.get(words, Js.text("language.label"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("language")]))])]))]))]), Js.list([icon(Js.get(ICONS(), Js.text("languages"))), Js.get(Js.find(Js.get(state, Js.text("languages")), { (given95_: Value, unused1_: Value) -> Value in
      let from96_ = given95_
      let code = Js.get(from96_, Js.text("code"))
      return Js.same(code, Js.get(state, Js.text("language")))
    }), Js.text("name"))]))]) })])), Js.both(Js.not(wide), { Js.el(Js.text("div"), Js.object([("class", Js.text("header-search"))]), Js.list([findBox(state)])) })]))
  }

  private static func barItem(_ letter: Value, _ label: Value, _ picked: Value, _ href: Value) -> Value {
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("bar-item bar-picked") : Js.text("bar-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openLink")), ("with", Js.list([href]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (picked.truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", letter)]), Js.list([])), label]))
  }

  private static func bar(_ given97_: Value) -> Value {
    let from98_ = given97_
    let words = Js.get(from98_, Js.text("words"))
    let board = Js.get(from98_, Js.text("board"))
    let thread = Js.get(from98_, Js.text("thread"))
    let search = Js.get(from98_, Js.text("search"))
    return Js.el(Js.text("nav"), Js.object([("class", Js.text("bar")), ("aria-label", Js.get(words, Js.text("shell.mobileNav")))]), Js.list([barItem(Js.get(ICONS(), Js.text("home")), Js.get(words, Js.text("shell.home")), Js.both(Js.both(Js.same(board, Js.nothing()), { Js.not(thread) }), { Js.not(search) }), HOME()), barItem(Js.get(ICONS(), Js.text("list")), Js.get(words, Js.text("shell.myPosts")), Js.no(), Js.text("/mine")), barItem(Js.get(ICONS(), Js.text("bell")), Js.get(words, Js.text("shell.alertsShort")), Js.no(), Js.text("/notifications")), barItem(Js.get(ICONS(), Js.text("logout")), Js.get(words, Js.text("shell.signIn")), Js.no(), SIGN_IN()), Js.el(Js.text("button"), Js.object([("class", Js.text("bar-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("toggleMenu")), ("with", Js.list([Js.text("more")]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("bar-mark"))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("icon bar-icon")), ("text", Js.get(ICONS(), Js.text("dots")))]), Js.list([])), Js.get(words, Js.text("nav.more"))]))]))
  }

  private static func warning(_ given99_: Value) -> Value {
    let from100_ = given99_
    let words = Js.get(from100_, Js.text("words"))
    let leaving = Js.get(from100_, Js.text("leaving"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", Js.get(words, Js.text("safety.linkWarningTitle")))]), Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("panel-title")), ("text", Js.get(words, Js.text("safety.linkWarningTitle")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("text", Js.get(words, Js.text("safety.linkWarningBody")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("code bold")), ("text", leaving)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("buttons"))]), Js.list([Js.el(Js.text("button"), Js.object([("class", Js.text("button primary")), ("text", Js.get(words, Js.text("safety.linkWarningBack"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button danger")), ("text", Js.get(words, Js.text("safety.linkWarningContinue"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goOn")), ("with", Js.list([]))])]))]))]), Js.list([]))]))]))]))
  }

  private static func lightbox(_ given101_: Value) -> Value {
    let from102_ = given101_
    let words = Js.get(from102_, Js.text("words"))
    let picture = Js.get(from102_, Js.text("picture"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("img"), Js.object([("class", Js.text("cover-picture")), ("src", picture), ("alt", Js.get(words, Js.text("shell.lightbox"))), ("data-fit", Js.text("whole"))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", Js.get(words, Js.text("common.close"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([]))]))
  }

  private static func SHORTCUTS() -> Value {
    return Js.list([Js.text("ux.keysHome"), Js.text("ux.keysSearch"), Js.text("ux.keysHelp"), Js.text("shortcuts.posts"), Js.text("shortcuts.close")])
  }

  private static func shortcuts(_ given103_: Value) -> Value {
    let from104_ = given103_
    let words = Js.get(from104_, Js.text("words"))
    let keysOn = Js.get(from104_, Js.text("keysOn"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("cover"))]), Js.list([Js.el(Js.text("section"), Js.object([("class", Js.text("panel warning")), ("aria-label", Js.get(words, Js.text("shortcuts.title")))]), Js.list([Js.el(Js.text("h2"), Js.object([("class", Js.text("panel-title")), ("text", Js.get(words, Js.text("shortcuts.title")))]), Js.list([])), Js.map(SHORTCUTS(), { (key: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("p"), Js.object([("text", Js.get(words, key))]), Js.list([]))
    }), Js.el(Js.text("button"), Js.object([("class", Js.text("check")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("switchKeys")), ("with", Js.list([]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (keysOn.truthy ? Js.text("check-box check-on") : Js.text("check-box")))]), Js.list([Js.both(keysOn, { Js.el(Js.text("span"), Js.object([("text", Js.text("✓"))]), Js.list([])) })])), Js.get(words, Js.text("ux.keysToggle"))])), Js.el(Js.text("button"), Js.object([("class", Js.text("button secondary")), ("text", Js.get(words, Js.text("common.close"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("goBack")), ("with", Js.list([]))])]))]))]), Js.list([]))]))]))
  }

  public static func posts(_ state: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("screen")), ("dir", (Js.get(state, Js.text("rightToLeft")).truthy ? Js.text("rtl") : Js.text("ltr")))]), Js.list([header(state), Js.both(Js.get(state, Js.text("announcement")), { Js.el(Js.text("p"), Js.object([("class", Js.text("announcement")), ("text", Js.get(state, Js.text("announcement")))]), Js.list([])) }), Js.both(Js.get(state, Js.text("wide")), { panel(state) }), Js.el(Js.text("main"), Js.object([("class", (Js.get(state, Js.text("wide")).truthy ? Js.text("page") : Js.text("page page-narrow")))]), Js.list([content(state)])), Js.both(Js.both(Js.get(state, Js.text("wide")), { Js.get(state, Js.text("online")) }), { online(state) }), Js.both(Js.not(Js.get(state, Js.text("wide"))), { panel(state) }), Js.both(Js.not(Js.get(state, Js.text("wide"))), { bar(state) }), Js.both(Js.get(state, Js.text("leaving")), { warning(state) }), Js.both(Js.get(state, Js.text("help")), { shortcuts(state) }), Js.both(Js.get(state, Js.text("picture")), { lightbox(state) })]))
  }

  public static let styles: [Rule] = [
    Rule("screen", "", Style(row: false, grow: 1, background: (0xf7efdcff, 0x131b27ff), color: (0x24364aff, 0xe8e4d8ff), fontSize: 16, lineHeight: 1.6, dotGap: 12, dotSize: 1.2, dotColor: (0xcfbf9cff, 0x26344aff))),
    Rule("page", "", Style(row: false, scroll: true, paddingTop: 42.4, paddingRight: 16, paddingBottom: 64, paddingLeft: 16, grow: 1)),
    Rule("page-narrow", "", Style(paddingTop: 23.2, paddingRight: 10, paddingBottom: 40, paddingLeft: 10)),
    Rule("column", "", Style(row: false, centered: true, gap: 16, maxWidth: 780)),
    Rule("grow", "", Style(grow: 1)),
    Rule("icon", "", Style(fontSize: 18, lineHeight: 1.1, weight: 400, font: "Wempos Forum Icons")),
    Rule("muted", "", Style(color: (0x52606fff, 0xa4aebaff))),
    Rule("small", "", Style(fontSize: 13.6)),
    Rule("bold", "", Style(weight: 700)),
    Rule("center", "", Style(textAlign: "center")),
    Rule("heading", "", Style(fontSize: 24, weight: 700)),
    Rule("page-heading", "", Style(fontSize: 37.6, lineHeight: 1.2, weight: 700, letterSpacing: -0.035)),
    Rule("code-404", "", Style(color: (0xc65343ff, 0xc45744ff), fontSize: 120, lineHeight: 1, weight: 700, letterSpacing: 0.04)),
    Rule("code-404-narrow", "", Style(fontSize: 75.2)),
    Rule("home-link", "", Style(color: (0x245f49ff, 0x7fd0a2ff), weight: 700, decoration: "underline")),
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
    Rule("header-icon", "", Style(minHeight: 44)),
    Rule("button-open", "", Style(borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, dashed: false)),
    Rule("small-button", "", Style(fontSize: 14.4)),
    Rule("header", "", Style(row: false, background: (0xfffaf0ff, 0x1d2836ff), edge: "bottom", edgeWidth: 3, edgeColor: (0xa79a7aff, 0xa79a7aff), edgeDashed: true)),
    Rule("header-row", "", Style(row: true, gap: 12.8, paddingTop: 16, paddingRight: 16, paddingBottom: 16, paddingLeft: 16, align: "center")),
    Rule("header-row-narrow", "", Style(paddingTop: 8, paddingRight: 10, paddingBottom: 10.4, paddingLeft: 10)),
    Rule("header-search", "", Style(paddingTop: 0, paddingRight: 10, paddingBottom: 8, paddingLeft: 10)),
    Rule("search", "", Style(row: true, gap: 8, align: "center")),
    Rule("box", "", Style(row: false, paddingTop: 6.4, paddingRight: 12.8, paddingBottom: 6.4, paddingLeft: 12.8, minHeight: 44.8, justify: "center", background: (0xfffdf8ff, 0x232f40ff), color: (0x24364aff, 0xe8e4d8ff), borderColor: (0x9a9d82ff, 0x4e5e74ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 7.2, radiusBottomRight: 7.2, radiusBottomLeft: 7.2, lineHeight: 1.4, dashed: false)),
    Rule("filter", "", Style(row: false, gap: 5.6)),
    Rule("brand", "", Style(row: true, gap: 9.6, align: "center", fontSize: 17.92, weight: 700)),
    Rule("brand-mark", "", Style(row: true, width: 34.4, height: 34.4, align: "center", justify: "center", background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), borderColor: (0x24364aff, 0x33240dff), borderWidth: 2, radiusTopLeft: 15.2, radiusTopRight: 19.2, radiusBottomRight: 17.6, radiusBottomLeft: 16.8, tilt: -5, dashed: false)),
    Rule("brand-letter", "", Style(fontSize: 19.2, lineHeight: 1, weight: 400, font: "Wempos Forum Icons")),
    Rule("announcement", "", Style(paddingTop: 8, paddingRight: 20, paddingBottom: 8, paddingLeft: 20, background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), weight: 700, textAlign: "center")),
    Rule("menu-panel", "", Style(row: false, scroll: true, gap: 6.4, paddingTop: 12, paddingRight: 16, paddingBottom: 12, paddingLeft: 16, maxHeight: 384, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, dashed: false)),
    Rule("menu-row", "", Style(row: true, wrap: true, gap: 4.8)),
    Rule("menu-title", "", Style(paddingTop: 4.8, paddingRight: 12, paddingBottom: 0, paddingLeft: 12, color: (0x52606fff, 0xa4aebaff), fontSize: 13.6, weight: 700)),
    Rule("menu", "", Style(row: false, paddingTop: 4.8, paddingRight: 4.8, paddingBottom: 4.8, paddingLeft: 4.8, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 9.6, radiusTopRight: 9.6, radiusBottomRight: 9.6, radiusBottomLeft: 9.6, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0, dashed: false)),
    Rule("menu-item", "", Style(row: true, gap: 8.8, paddingTop: 0, paddingRight: 12, paddingBottom: 0, paddingLeft: 12, minHeight: 40, align: "center", color: (0x334a3aff, 0xc9e4cdff), radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, weight: 700)),
    Rule("menu-item", "hover", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("bar", "", Style(row: true, background: (0xfffaf0ff, 0x1d2836ff), edge: "top", edgeWidth: 2, edgeColor: (0x24364aff, 0xe8e4d8ff), edgeDashed: false)),
    Rule("bar-item", "", Style(row: false, gap: 4, paddingTop: 0, paddingRight: 0, paddingBottom: 6.4, paddingLeft: 0, minHeight: 57.6, grow: 1, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 11.52, lineHeight: 1.3, weight: 700)),
    Rule("bar-picked", "", Style(color: (0x2d573fff, 0xd7ecd9ff))),
    Rule("bar-mark", "", Style(width: 30.4, height: 3.2)),
    Rule("bar-mark-picked", "", Style(background: (0x397357ff, 0x378255ff))),
    Rule("bar-icon", "", Style(fontSize: 24)),
    Rule("opening", "", Style(row: false, gap: 25.6)),
    Rule("list-top", "", Style(row: false, gap: 19.2)),
    Rule("intro", "", Style(row: false, gap: 16, paddingTop: 27.2, paddingRight: 27.2, paddingBottom: 27.2, paddingLeft: 27.2, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0x687f5fff, 0x687f5fff), borderWidth: 2, radiusTopLeft: 18.4, radiusTopRight: 12, radiusBottomRight: 16, radiusBottomLeft: 9.6, shadowX: 5, shadowY: 6, shadowColor: (0xe5d7bcff, 0x0c1219ff), tilt: -0.25, shadowBlur: 0, dashed: false, ruleGap: 31.68, ruleWidth: 0.64, ruleColor: (0x5b7c5b1f, 0x5b7c5b1f))),
    Rule("intro-narrow", "", Style(paddingTop: 18.4, paddingRight: 18.4, paddingBottom: 18.4, paddingLeft: 18.4, tilt: -0.15)),
    Rule("tape", "", Style(row: true, width: 88, height: 21.6, justify: "between", background: (0xf3cf67b8, 0xf3cf67b8), floats: true, top: -12.8, left: 22.4, tilt: -3)),
    Rule("tape-end", "", Style(width: 1, background: (0xd3a954ff, 0xd3a954ff))),
    Rule("intro-title", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 44, lineHeight: 1.15, weight: 700, letterSpacing: -0.045)),
    Rule("intro-title-narrow", "", Style(fontSize: 32)),
    Rule("intro-text", "", Style(color: (0x334a3aff, 0xc9e4cdff), fontSize: 17.28, lineHeight: 1.85)),
    Rule("tags", "", Style(row: true, wrap: true, gap: 8.8, paddingTop: 0, paddingRight: 48, paddingBottom: 0, paddingLeft: 0)),
    Rule("tag", "", Style(paddingTop: 4, paddingRight: 11.2, paddingBottom: 4, paddingLeft: 11.2, background: (0xe7efd9ff, 0x253c30ff), color: (0x2d573fff, 0xd7ecd9ff), borderColor: (0x667c61ff, 0x667c61ff), borderWidth: 1, radiusTopLeft: 7.2, radiusTopRight: 12, radiusBottomRight: 6.4, radiusBottomLeft: 11.2, fontSize: 14.4, weight: 700, dashed: false)),
    Rule("tag-red", "", Style(background: (0xf5d5c5ff, 0x41201fff), color: (0x842f27ff, 0xf4b0a4ff), borderColor: (0x9d5749ff, 0x9d5749ff), borderWidth: 1, tilt: 1.4, dashed: false)),
    Rule("tag-yellow", "", Style(background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), tilt: -1)),
    Rule("doodle", "", Style(color: (0xc65343ff, 0xc45744ff), fontSize: 23.2, weight: 700, floats: true, right: 19.2, bottom: 16, tilt: 8)),
    Rule("panel", "", Style(row: false, gap: 18.4, paddingTop: 23.2, paddingRight: 23.2, paddingBottom: 23.2, paddingLeft: 23.2, align: "start", background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0, dashed: false)),
    Rule("panel-narrow", "", Style(gap: 16, paddingTop: 16.8, paddingRight: 16.8, paddingBottom: 16.8, paddingLeft: 16.8)),
    Rule("panel-title", "", Style(fontSize: 24, weight: 700, letterSpacing: -0.025)),
    Rule("panel-button", "", Style(minHeight: 44)),
    Rule("tabs", "", Style(row: true, wrap: true, gap: 6.4)),
    Rule("tab", "", Style(paddingTop: 7.2, paddingRight: 16, paddingBottom: 7.2, paddingLeft: 16, color: (0x52606fff, 0xa4aebaff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, weight: 700, dashed: false)),
    Rule("views", "", Style(row: true, wrap: true, gap: 5.6)),
    Rule("view", "", Style(row: true, paddingTop: 4, paddingRight: 12.8, paddingBottom: 4, paddingLeft: 12.8, align: "center", color: (0x52606fff, 0xa4aebaff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 19.2, radiusTopRight: 19.2, radiusBottomRight: 19.2, radiusBottomLeft: 19.2, fontSize: 14.4, weight: 700, dashed: false)),
    Rule("view-narrow", "", Style(minHeight: 46.4)),
    Rule("picked", "", Style(background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x33240dff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, dashed: false)),
    Rule("hit", "", Style(background: (0xe7efd9ff, 0x253c30ff), color: (0x24364aff, 0xe8e4d8ff), weight: 700)),
    Rule("found", "", Style(row: false, align: "start")),
    Rule("found-title", "", Style(color: (0x245f49ff, 0x7fd0a2ff), weight: 700)),
    Rule("check", "", Style(row: true, gap: 9.6, align: "center")),
    Rule("check-box", "", Style(row: true, width: 24, height: 24, align: "center", justify: "center", background: (0xfffdf8ff, 0x232f40ff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, radiusTopLeft: 4.8, radiusTopRight: 4.8, radiusBottomRight: 4.8, radiusBottomLeft: 4.8, lineHeight: 1, dashed: false)),
    Rule("check-on", "", Style(background: (0x397357ff, 0x378255ff), color: (0xffffffff, 0xffffffff))),
    Rule("empty", "", Style(row: false, gap: 16, paddingTop: 48, paddingRight: 16, paddingBottom: 48, paddingLeft: 16, align: "center", color: (0x52606fff, 0xa4aebaff), textAlign: "center")),
    Rule("trouble", "", Style(paddingTop: 9.6, paddingRight: 14.4, paddingBottom: 9.6, paddingLeft: 14.4, background: (0xf5d5c5ff, 0x41201fff), color: (0x842f27ff, 0xf4b0a4ff), radiusTopLeft: 8.8, radiusTopRight: 8.8, radiusBottomRight: 8.8, radiusBottomLeft: 8.8)),
    Rule("older", "", Style(centered: true, maxWidth: 320)),
    Rule("end", "", Style(row: true, wrap: true, gap: 16, paddingTop: 8, paddingRight: 0, paddingBottom: 8, paddingLeft: 0, align: "center", justify: "center", color: (0x52606fff, 0xa4aebaff))),
    Rule("card", "", Style(row: false, gap: 16, paddingTop: 21.6, paddingRight: 21.6, paddingBottom: 21.6, paddingLeft: 21.6, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0, dashed: false, edge: "left", edgeWidth: 6, edgeColor: (0x7d9b66ff, 0x7d9b66ff), edgeDashed: false)),
    Rule("card-hidden", "", Style(background: (0xe5d7bcff, 0x0c1219ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, dashed: true)),
    Rule("strip-new", "", Style(edge: "left", edgeWidth: 6, edgeColor: (0xc65343ff, 0xc45744ff), edgeDashed: false)),
    Rule("strip-green", "", Style(edge: "left", edgeWidth: 6, edgeColor: (0x7d9b66ff, 0x7d9b66ff), edgeDashed: false)),
    Rule("strip-orange", "", Style(edge: "left", edgeWidth: 6, edgeColor: (0xd48764ff, 0xd48764ff), edgeDashed: false)),
    Rule("strip-blue", "", Style(edge: "left", edgeWidth: 6, edgeColor: (0x6d9ba4ff, 0x6d9ba4ff), edgeDashed: false)),
    Rule("card-here", "", Style(borderColor: (0xc65343ff, 0xc45744ff), borderWidth: 2, dashed: false, edge: "left", edgeWidth: 6, edgeColor: (0xc65343ff, 0xc45744ff), edgeDashed: false)),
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
    Rule("pinned", "", Style(color: (0xe9d9a7ff, 0xd8b74aff))),
    Rule("notice", "", Style(paddingTop: 5.6, paddingRight: 9.6, paddingBottom: 5.6, paddingLeft: 9.6, background: (0xf5d5c5ff, 0x41201fff), color: (0x842f27ff, 0xf4b0a4ff), radiusTopLeft: 4.8, radiusTopRight: 4.8, radiusBottomRight: 4.8, radiusBottomLeft: 4.8, fontSize: 14.72)),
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
    Rule("code-block", "", Style(paddingTop: 9.6, paddingRight: 12, paddingBottom: 9.6, paddingLeft: 12, background: (0xfffdf8ff, 0x232f40ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4, dashed: false)),
    Rule("code", "", Style(fontSize: 14.4, font: "monospace")),
    Rule("list", "", Style(row: false, gap: 3.2, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 12.8)),
    Rule("list-item", "", Style(row: true, gap: 9.6)),
    Rule("quote", "", Style(row: true, background: (0xe7efd9ff, 0x253c30ff), radiusTopLeft: 0, radiusTopRight: 8.8, radiusBottomRight: 8.8, radiusBottomLeft: 0)),
    Rule("quote-strip", "", Style(width: 4, background: (0xcbbd9fff, 0x3d4d61ff))),
    Rule("quote-text", "", Style(row: false, paddingTop: 5.6, paddingRight: 14.4, paddingBottom: 5.6, paddingLeft: 14.4, grow: 1)),
    Rule("pictures", "", Style(row: true, wrap: true, gap: 8, align: "start")),
    Rule("picture-button", "", Style(minHeight: 48, maxHeight: 352)),
    Rule("picture", "", Style(maxHeight: 352, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, dashed: false)),
    Rule("waiting", "", Style(row: true, gap: 6.4, paddingTop: 5.6, paddingRight: 11.2, paddingBottom: 5.6, paddingLeft: 11.2, align: "center", borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 8, radiusTopRight: 8, radiusBottomRight: 8, radiusBottomLeft: 8, fontSize: 13.6, dashed: false)),
    Rule("replies", "", Style(row: false, gap: 4.8, paddingTop: 8.8, paddingRight: 12, paddingBottom: 8.8, paddingLeft: 12, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 8.8, radiusTopRight: 8.8, radiusBottomRight: 8.8, radiusBottomLeft: 8.8, dashed: false)),
    Rule("replies-title", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 12.48)),
    Rule("reply", "", Style(row: true, gap: 8, align: "center", fontSize: 14.4)),
    Rule("reply-name", "", Style(color: (0x2d573fff, 0xd7ecd9ff), weight: 700)),
    Rule("reply-text", "", Style(grow: 1, clamp: 1)),
    Rule("reply-time", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 12.48)),
    Rule("poll", "", Style(row: false, gap: 4.8, paddingTop: 10.4, paddingRight: 13.6, paddingBottom: 10.4, paddingLeft: 13.6, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, dashed: false)),
    Rule("poll-question", "", Style(color: (0x2d573fff, 0xd7ecd9ff), weight: 700)),
    Rule("poll-row", "", Style(row: true, gap: 8, align: "center")),
    Rule("poll-label", "", Style(maxWidth: 224)),
    Rule("poll-bar", "", Style(clip: true, height: 10.4, grow: 1, background: (0xc8e2e9ff, 0x2a3d52ff), radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4)),
    Rule("poll-fill", "", Style(height: 10.4, background: (0x397357ff, 0x378255ff), radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4)),
    Rule("poll-share", "", Style(width: 51.2, color: (0x52606fff, 0xa4aebaff), textAlign: "end")),
    Rule("history", "", Style(row: false, gap: 8, paddingTop: 12, paddingRight: 12, paddingBottom: 12, paddingLeft: 12, borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1.5, radiusTopLeft: 8.8, radiusTopRight: 8.8, radiusBottomRight: 8.8, radiusBottomLeft: 8.8, dashed: false)),
    Rule("history-version", "", Style(row: false)),
    Rule("new-chip", "", Style(paddingTop: 1, paddingRight: 8, paddingBottom: 1, paddingLeft: 8, background: (0xc65343ff, 0xc45744ff), color: (0xffffffff, 0xffffffff), radiusTopLeft: 12.8, radiusTopRight: 12.8, radiusBottomRight: 12.8, radiusBottomLeft: 12.8, fontSize: 12, weight: 700)),
    Rule("in-reply-to", "", Style(row: false, color: (0x245f49ff, 0x7fd0a2ff), fontSize: 14.4, decoration: "underline")),
    Rule("three-lines", "", Style(clamp: 3)),
    Rule("glance", "", Style(row: true, wrap: true, gap: 9.6, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 14.4)),
    Rule("jumps", "", Style(row: false, gap: 8, align: "start")),
    Rule("entries", "", Style(row: false, scroll: true, maxHeight: 288, align: "start")),
    Rule("entry", "", Style(row: true, wrap: true, gap: 6.4, paddingTop: 0, paddingRight: 9.6, paddingBottom: 0, paddingLeft: 9.6, minHeight: 32, align: "center", radiusTopLeft: 6.4, radiusTopRight: 6.4, radiusBottomRight: 6.4, radiusBottomLeft: 6.4)),
    Rule("entry-here", "", Style(background: (0xe7efd9ff, 0x253c30ff))),
    Rule("news", "", Style(row: true, gap: 9.6, align: "center", color: (0xc65343ff, 0xc45744ff), fontSize: 13.6, weight: 700)),
    Rule("news-line", "", Style(height: 2, grow: 1, background: (0xc65343ff, 0xc45744ff))),
    Rule("under", "", Style(row: true, gap: 9.6, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 22.4)),
    Rule("under-line", "", Style(width: 3, background: (0xcbbd9fff, 0x3d4d61ff))),
    Rule("under-replies", "", Style(row: false, gap: 11.2, grow: 1)),
    Rule("post-tag", "", Style(paddingTop: 2.4, paddingRight: 9.6, paddingBottom: 2.4, paddingLeft: 9.6, background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1, radiusTopLeft: 12.8, radiusTopRight: 12.8, radiusBottomRight: 12.8, radiusBottomLeft: 12.8, fontSize: 13.6, dashed: false)),
    Rule("suggested", "", Style(row: false, gap: 6.4, paddingTop: 24, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, align: "start")),
    Rule("suggested-post", "", Style(row: true, wrap: true, gap: 8, align: "center")),
    Rule("buttons", "", Style(row: true, wrap: true, gap: 8.8, align: "center")),
    Rule("heat-low", "", Style(color: (0x7a5200ff, 0xf0c674ff))),
    Rule("heat-medium", "", Style(color: (0x9a4313ff, 0xf6a26bff), weight: 700)),
    Rule("heat-high", "", Style(color: (0xa11d1dff, 0xff8f86ff), weight: 800)),
    Rule("online", "", Style(row: false, gap: 3.2, paddingTop: 9.6, paddingRight: 12, paddingBottom: 9.6, paddingLeft: 12, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1, radiusTopLeft: 7.2, radiusTopRight: 10.4, radiusBottomRight: 6.4, radiusBottomLeft: 8.8, shadowX: 0, shadowY: 6, shadowColor: (0x00000033, 0x00000033), fontSize: 13.6, shadowBlur: 18, dashed: false)),
    Rule("online-corner", "", Style(width: 220, floats: true, bottom: 16, left: 16)),
    Rule("online-title", "", Style(row: true, gap: 6.4, align: "center", fontSize: 14.4)),
    Rule("online-count", "", Style(color: (0x28583fff, 0x2d6543ff), fontSize: 12.8, weight: 700)),
    Rule("online-note", "", Style(color: (0x52606fff, 0xa4aebaff), fontSize: 12)),
    Rule("online-group", "", Style(row: false)),
    Rule("online-names", "", Style(row: true, wrap: true, gap: 6.4)),
    Rule("online-name", "", Style(color: (0x245f49ff, 0x7fd0a2ff), weight: 700)),
    Rule("online-name", "hover", Style(decoration: "underline")),
    Rule("footer", "", Style(row: false, gap: 6.4, paddingTop: 24, paddingRight: 0, paddingBottom: 24, paddingLeft: 0, align: "center", color: (0x52606fff, 0xa4aebaff), fontSize: 13.6)),
    Rule("footer-links", "", Style(row: true, wrap: true, gap: 14.4, justify: "center")),
    Rule("footer-link", "", Style(color: (0x245f49ff, 0x7fd0a2ff), decoration: "underline")),
    Rule("cover", "", Style(row: false, gap: 16, paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24, align: "center", justify: "center", background: (0x0c1219e6, 0x0c1219e6), floats: true, top: 0, right: 0, bottom: 0, left: 0)),
    Rule("warning", "", Style(maxWidth: 544)),
    Rule("cover-picture", "", Style(grow: 1)),
  ]
}
