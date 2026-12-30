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
  private static func BOARDS() -> Value {
    return Js.list([Js.object([("id", Js.nothing()), ("label", Js.text("everything"))]), Js.object([("id", Js.text("general")), ("label", Js.text("general chatter"))]), Js.object([("id", Js.text("game-dev")), ("label", Js.text("game dev stuff"))]), Js.object([("id", Js.text("showcase")), ("label", Js.text("show & tell"))]), Js.object([("id", Js.text("help")), ("label", Js.text("help & bugs"))]), Js.object([("id", Js.text("suggestions")), ("label", Js.text("ideas & suggestions"))]), Js.object([("id", Js.text("updates")), ("label", Js.text("forum news"))]), Js.object([("id", Js.text("polls")), ("label", Js.text("polls"))])])
  }

  private static func LONG_POST() -> Value {
    return Js.number(220.0)
  }

  private static func HOUR() -> Value {
    return Js.number(60.0)
  }

  private static func DAY() -> Value {
    return Js.multiply(Js.number(24.0), HOUR())
  }

  private static func WEEK() -> Value {
    return Js.multiply(Js.number(7.0), DAY())
  }

  private static func shortAge(_ minutes: Value) -> Value {
    if Js.less(minutes, Js.number(1.0)).truthy {
      return Js.text("now")
    }
    if Js.less(minutes, HOUR()).truthy {
      return Js.glue(Js.list([Js.round(minutes), Js.text("m ago")]))
    }
    if Js.less(minutes, DAY()).truthy {
      return Js.glue(Js.list([Js.round(Js.divide(minutes, HOUR())), Js.text("h ago")]))
    }
    if Js.less(minutes, WEEK()).truthy {
      return Js.glue(Js.list([Js.round(Js.divide(minutes, DAY())), Js.text("d ago")]))
    }
    return Js.glue(Js.list([Js.round(Js.divide(minutes, WEEK())), Js.text("w ago")]))
  }

  private static func count(_ number: Value, _ one: Value, _ many: Value) -> Value {
    return Js.glue(Js.list([number, Js.text(" "), (Js.same(number, Js.number(1.0)).truthy ? one : many)]))
  }

  private static func boardLabel(_ id: Value) -> Value {
    return Js.fallback(Js.get(Js.find(BOARDS(), { (board: Value, unused1_: Value) -> Value in
      return Js.same(Js.get(board, Js.text("id")), id)
    }), Js.text("label")), { id })
  }

  private static func readable(_ body: Value) -> Value {
    let parts = Js.split(body, Js.text("||"))
    return Js.trim(Js.join(Js.map(parts, { (part: Value, index: Value) -> Value in
      return (Js.both(Js.same(Js.remainder(index, Js.number(2.0)), Js.number(1.0)), { Js.less(index, Js.subtract(Js.get(parts, Js.text("length")), Js.number(1.0))) }).truthy ? Js.text("[spoiler]") : part)
    }), Js.text("")))
  }

  private static func boardChip(_ board: Value, _ current: Value) -> Value {
    let picked = Js.same(Js.get(board, Js.text("id")), current)
    return Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("chip "), (picked.truthy ? Js.text("chip-picked") : Js.text(""))]))), ("text", Js.get(board, Js.text("label"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("openBoard")), ("with", Js.list([Js.get(board, Js.text("id"))]))])]))]))]), Js.list([]))
  }

  private static func byline(_ post: Value) -> Value {
    let name = Js.fallback(Js.get(Js.get(post, Js.text("author")), Js.text("username")), { Js.text("someone who left") })
    return Js.el(Js.text("div"), Js.object([("class", Js.text("byline"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("avatar"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("avatar-letter")), ("text", Js.upper(Js.slice(name, Js.number(0.0), Js.number(1.0))))]), Js.list([]))])), Js.el(Js.text("div"), Js.object([("class", Js.text("who"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("name")), ("text", name)]), Js.list([])), Js.both(Js.get(Js.get(post, Js.text("author")), Js.text("flair")), { Js.el(Js.text("span"), Js.object([("class", Js.text("quiet small")), ("text", Js.get(Js.get(post, Js.text("author")), Js.text("flair")))]), Js.list([])) })])), Js.el(Js.text("span"), Js.object([("class", Js.text("quiet small")), ("text", Js.glue(Js.list([shortAge(Js.get(post, Js.text("minutesAgo"))), (Js.get(post, Js.text("editedAt")).truthy ? Js.text(", edited") : Js.text(""))])))]), Js.list([]))]))
  }

  private static func postCard(_ post: Value, _ openPost: Value) -> Value {
    let open_ = Js.same(Js.get(post, Js.text("id")), openPost)
    let text = readable(Js.get(post, Js.text("body")))
    let long = Js.either(Js.more(Js.get(text, Js.text("length")), LONG_POST()), { Js.more(Js.get(Js.split(text, Js.text("\u{a}")), Js.text("length")), Js.number(4.0)) })
    return Js.el(Js.text("article"), Js.object([("class", Js.text("card"))]), Js.list([byline(post), Js.el(Js.text("p"), Js.object([("class", (Js.either(open_, { Js.not(long) }).truthy ? Js.text("body") : Js.text("body folded"))), ("text", text)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("facts"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("tag")), ("text", boardLabel(Js.get(post, Js.text("board"))))]), Js.list([])), Js.both(Js.get(post, Js.text("pinnedAt")), { Js.el(Js.text("span"), Js.object([("class", Js.text("tag pinned")), ("text", Js.text("pinned"))]), Js.list([])) }), Js.both(Js.get(post, Js.text("locked")), { Js.el(Js.text("span"), Js.object([("class", Js.text("tag")), ("text", Js.text("locked"))]), Js.list([])) }), Js.el(Js.text("span"), Js.object([("class", Js.text("quiet small")), ("text", count(Js.fallback(Js.get(post, Js.text("replyCount")), { Js.number(0.0) }), Js.text("reply"), Js.text("replies")))]), Js.list([])), Js.both(Js.more(Js.get(post, Js.text("likeCount")), Js.number(0.0)), { Js.el(Js.text("span"), Js.object([("class", Js.text("quiet small")), ("text", count(Js.get(post, Js.text("likeCount")), Js.text("like"), Js.text("likes")))]), Js.list([])) }), Js.both(long, { Js.el(Js.text("button"), Js.object([("class", Js.text("link")), ("text", (open_.truthy ? Js.text("show less") : Js.text("read it all"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("togglePost")), ("with", Js.list([Js.get(post, Js.text("id"))]))])]))]))]), Js.list([])) })]))]))
  }

  private static func list(_ state: Value) -> Value {
    if Js.same(Js.get(state, Js.text("status")), Js.text("loading")).truthy {
      return Js.el(Js.text("p"), Js.object([("class", Js.text("note quiet")), ("text", Js.text("getting the posts..."))]), Js.list([]))
    }
    if Js.same(Js.get(state, Js.text("status")), Js.text("failed")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("note"))]), Js.list([Js.el(Js.text("p"), Js.object([("text", Js.glue(Js.list([Js.text("couldn't get the posts: "), Js.get(state, Js.text("message"))])))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("button")), ("text", Js.text("try again")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("reload")), ("with", Js.list([]))])]))]))]), Js.list([]))]))
    }
    if Js.not(Js.get(Js.get(state, Js.text("posts")), Js.text("length"))).truthy {
      return Js.el(Js.text("p"), Js.object([("class", Js.text("note quiet")), ("text", Js.text("no posts here yet. start the conversation!"))]), Js.list([]))
    }
    return Js.list([Js.map(Js.get(state, Js.text("posts")), { (post: Value, unused1_: Value) -> Value in
      return postCard(post, Js.get(state, Js.text("openPost")))
    }), Js.both(Js.get(state, Js.text("hasMore")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button")), ("text", (Js.get(state, Js.text("loadingMore")).truthy ? Js.text("getting more...") : Js.text("show more posts"))), ("disabled", Js.get(state, Js.text("loadingMore"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("loadMore")), ("with", Js.list([]))])]))]))]), Js.list([])) })])
  }

  public static func posts(_ state: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("screen"))]), Js.list([Js.el(Js.text("header"), Js.object([("class", Js.text("top"))]), Js.list([Js.el(Js.text("h1"), Js.object([("class", Js.text("title")), ("text", Js.text("Wempo's Forum"))]), Js.list([])), Js.el(Js.text("nav"), Js.object([("class", Js.text("chips"))]), Js.list([Js.map(BOARDS(), { (board: Value, unused1_: Value) -> Value in
      return boardChip(board, Js.fallback(Js.get(state, Js.text("board")), { Js.nothing() }))
    })]))])), Js.el(Js.text("main"), Js.object([("class", Js.text("page"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([list(state)]))]))]))
  }

  public static let styles: [Rule] = [
    Rule("screen", Style(row: false, grow: 1, background: (0xf7efdcff, 0x131b27ff), color: (0x24364aff, 0xe8e4d8ff), fontSize: 16)),
    Rule("top", Style(row: false, gap: 10, paddingTop: 14, paddingRight: 16, paddingBottom: 14, paddingLeft: 16, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1)),
    Rule("title", Style(fontSize: 24, weight: 700)),
    Rule("chips", Style(row: true, wrap: true, gap: 8)),
    Rule("chip", Style(paddingTop: 5, paddingRight: 12, paddingBottom: 5, paddingLeft: 12, background: (0xf7efdcff, 0x131b27ff), color: (0x24364aff, 0xe8e4d8ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1, radius: 16, fontSize: 14)),
    Rule("chip-picked", Style(background: (0x397357ff, 0x378255ff), color: (0xffffffff, 0xffffffff), borderColor: (0x397357ff, 0x378255ff), borderWidth: 1)),
    Rule("page", Style(row: false, scroll: true, paddingTop: 16, paddingRight: 16, paddingBottom: 16, paddingLeft: 16, grow: 1)),
    Rule("column", Style(row: false, centered: true, gap: 12, maxWidth: 720)),
    Rule("note", Style(row: false, gap: 12, paddingTop: 48, paddingRight: 16, paddingBottom: 48, paddingLeft: 16, align: "center", textAlign: "center")),
    Rule("card", Style(row: false, gap: 10, paddingTop: 14, paddingRight: 16, paddingBottom: 14, paddingLeft: 16, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 1, radius: 12)),
    Rule("byline", Style(row: true, gap: 10, align: "center")),
    Rule("avatar", Style(row: true, width: 38, height: 38, align: "center", justify: "center", background: (0x397357ff, 0x378255ff), radius: 19)),
    Rule("avatar-letter", Style(color: (0xffffffff, 0xffffffff), weight: 700)),
    Rule("who", Style(row: false, grow: 1)),
    Rule("name", Style(weight: 700)),
    Rule("quiet", Style(color: (0x52606fff, 0xa4aebaff))),
    Rule("small", Style(fontSize: 13)),
    Rule("folded", Style(clamp: 4)),
    Rule("facts", Style(row: true, wrap: true, gap: 10, align: "center")),
    Rule("tag", Style(paddingTop: 2, paddingRight: 9, paddingBottom: 2, paddingLeft: 9, background: (0xf7efdcff, 0x131b27ff), color: (0x52606fff, 0xa4aebaff), radius: 9, fontSize: 13)),
    Rule("pinned", Style(background: (0xf3cf67ff, 0xf3cf67ff), color: (0x24364aff, 0x24364aff))),
    Rule("link", Style(paddingTop: 2, paddingRight: 0, paddingBottom: 2, paddingLeft: 0, color: (0x245f49ff, 0x7fd0a2ff), fontSize: 14, weight: 700)),
    Rule("button", Style(paddingTop: 9, paddingRight: 16, paddingBottom: 9, paddingLeft: 16, background: (0x397357ff, 0x378255ff), color: (0xffffffff, 0xffffffff), radius: 10, weight: 700, textAlign: "center")),
  ]
}
