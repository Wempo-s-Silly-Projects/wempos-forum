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

// Made from clients/admin/desk.js by clients/screens/build.js. Change that file, not this one.
public enum DeskScreen {
  private static func TONES() -> Value {
    return Js.object([("green", Js.text("strip-green")), ("blue", Js.text("strip-blue")), ("orange", Js.text("strip-orange")), ("red", Js.text("strip-new"))])
  }

  private static func LOOKS() -> Value {
    return Js.object([("plain", Js.text("words")), ("muted", Js.text("words muted small")), ("quote", Js.text("words")), ("code", Js.text("words code"))])
  }

  private static func icon(_ letter: Value, _ look: Value) -> Value {
    return Js.el(Js.text("span"), Js.object([("class", Js.glue(Js.list([Js.text("icon "), look]))), ("text", letter), ("aria-hidden", Js.text("true"))]), Js.list([]))
  }

  private static func button(_ given1_: Value, _ busy: Value) -> Value {
    let from2_ = given1_
    let letter = Js.get(from2_, Js.text("icon"))
    let text = Js.get(from2_, Js.text("text"))
    let look = Js.get(from2_, Js.text("look"))
    let press = Js.get(from2_, Js.text("press"))
    return Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("button "), look, Js.text(" grow")]))), ("disabled", busy), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("press")), ("with", Js.list([press]))])]))]))]), Js.list([icon(letter, Js.text("in-button")), text]))
  }

  private static func pairs(_ all: Value) -> Value {
    return Js.filter(Js.map(all, { (one: Value, index: Value) -> Value in
      return Js.both(Js.same(Js.remainder(index, Js.number(2.0)), Js.number(0.0)), { Js.list([one, Js.fallback(Js.get(all, Js.add(index, Js.number(1.0))), { Js.nothing() })]) })
    }), { (pair: Value, unused1_: Value) -> Value in
      return pair
    })
  }

  private static func buttons(_ all: Value, _ busy: Value) -> Value {
    return Js.both(Js.more(Js.get(all, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("desk-buttons"))]), Js.list([Js.map(pairs(all), { (pair: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("div"), Js.object([("class", Js.text("desk-button-row"))]), Js.list([Js.map(pair, { (one: Value, unused1_: Value) -> Value in
        return Js.both(one, { button(one, busy) })
      })]))
    })])) })
  }

  private static func line(_ given3_: Value) -> Value {
    let from4_ = given3_
    let look = Js.get(from4_, Js.text("look"))
    let text = Js.get(from4_, Js.text("text"))
    let words = Js.el(Js.text("p"), Js.object([("class", Js.get(LOOKS(), look)), ("text", text)]), Js.list([]))
    if Js.same(look, Js.text("quote")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("quote"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("quote-strip"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("quote-text"))]), Js.list([words]))]))
    }
    return (Js.same(look, Js.text("code")).truthy ? Js.el(Js.text("div"), Js.object([("class", Js.text("code-block"))]), Js.list([words])) : words)
  }

  private static func card(_ given5_: Value, _ busy: Value) -> Value {
    let from6_ = given5_
    let letter = Js.get(from6_, Js.text("icon"))
    let title = Js.get(from6_, Js.text("title"))
    let mark = Js.get(from6_, Js.text("mark"))
    let tone = Js.get(from6_, Js.text("tone"))
    let lines = Js.get(from6_, Js.text("lines"))
    let all = Js.get(from6_, Js.text("buttons"))
    return Js.el(Js.text("article"), Js.object([("class", Js.glue(Js.list([Js.text("card card-narrow desk-card "), Js.get(TONES(), tone)])))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("desk-card-top"))]), Js.list([icon(letter, Js.text("desk-card-icon")), Js.el(Js.text("h3"), Js.object([("class", Js.text("bold grow")), ("text", title)]), Js.list([])), Js.both(mark, { Js.el(Js.text("span"), Js.object([("class", Js.text("chip")), ("text", mark)]), Js.list([])) })])), Js.map(lines, { (item0_: Value, item1_: Value) -> Value in
      return line(item0_)
    }), buttons(all, busy)]))
  }

  private static func tile(_ one: Value, _ icons: Value) -> Value {
    return (one.truthy ? Js.el(Js.text("button"), Js.object([("class", (Js.get(one, Js.text("hot")).truthy ? Js.text("desk-tile desk-tile-hot grow") : Js.text("desk-tile grow"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("press")), ("with", Js.list([Js.get(one, Js.text("press"))]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("desk-tile-top"))]), Js.list([icon(Js.get(one, Js.text("icon")), Js.text("desk-tile-icon")), Js.el(Js.text("div"), Js.object([("class", Js.text("grow"))]), Js.list([])), Js.el(Js.text("span"), Js.object([("class", Js.text("desk-tile-count")), ("text", Js.get(one, Js.text("count")))]), Js.list([]))])), Js.el(Js.text("div"), Js.object([("class", Js.text("desk-tile-top"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("bold grow")), ("text", Js.get(one, Js.text("text")))]), Js.list([])), Js.both(Js.get(one, Js.text("outside")), { icon(Js.get(icons, Js.text("open")), Js.text("in-button muted")) })]))])) : Js.el(Js.text("div"), Js.object([("class", Js.text("grow"))]), Js.list([])))
  }

  private static func entry(_ given7_: Value, _ icons: Value) -> Value {
    let from8_ = given7_
    let letter = Js.get(from8_, Js.text("icon"))
    let text = Js.get(from8_, Js.text("text"))
    let outside = Js.get(from8_, Js.text("outside"))
    let press = Js.get(from8_, Js.text("press"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("menu-item")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("press")), ("with", Js.list([press]))])]))]))]), Js.list([icon(letter, Js.text("")), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", text)]), Js.list([])), Js.both(outside, { icon(Js.get(icons, Js.text("open")), Js.text("in-button muted")) })]))
  }

  private static func bar(_ given9_: Value) -> Value {
    let from10_ = given9_
    let text = Js.get(from10_, Js.text("text"))
    let value = Js.get(from10_, Js.text("value"))
    let share = Js.get(from10_, Js.text("share"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("poll-row"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("desk-bar-name small")), ("text", text)]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("poll-bar"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("poll-fill")), ("style", Js.object([("width", share)]))]), Js.list([]))])), Js.el(Js.text("span"), Js.object([("class", Js.text("poll-share small")), ("text", value)]), Js.list([]))]))
  }

  private static func group(_ given11_: Value, _ given13_: Value) -> Value {
    let from12_ = given11_
    let title = Js.get(from12_, Js.text("title"))
    let lede = Js.get(from12_, Js.text("lede"))
    let tiles = Js.get(from12_, Js.text("tiles"))
    let entries = Js.get(from12_, Js.text("entries"))
    let cards = Js.get(from12_, Js.text("cards"))
    let bars = Js.get(from12_, Js.text("bars"))
    let empty = Js.get(from12_, Js.text("empty"))
    let from14_ = given13_
    let icons = Js.get(from14_, Js.text("icons"))
    let busy = Js.get(from14_, Js.text("busy"))
    return Js.el(Js.text("section"), Js.object([("class", Js.text("desk-group"))]), Js.list([Js.both(title, { Js.el(Js.text("h2"), Js.object([("class", Js.text("pile-title")), ("text", title)]), Js.list([])) }), Js.both(lede, { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", lede)]), Js.list([])) }), Js.map(pairs(tiles), { (pair: Value, unused1_: Value) -> Value in
      return Js.el(Js.text("div"), Js.object([("class", Js.text("desk-pair"))]), Js.list([Js.map(pair, { (one: Value, unused1_: Value) -> Value in
        return tile(one, icons)
      })]))
    }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("desk-panel"))]), Js.list([Js.map(entries, { (one: Value, unused1_: Value) -> Value in
      return entry(one, icons)
    })])) }), Js.map(cards, { (one: Value, unused1_: Value) -> Value in
      return card(one, busy)
    }), Js.both(Js.more(Js.get(bars, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("desk-panel desk-bars"))]), Js.list([Js.map(bars, { (item0_: Value, item1_: Value) -> Value in
      return bar(item0_)
    })])) }), Js.both(empty, { Js.el(Js.text("div"), Js.object([("class", Js.text("desk-empty"))]), Js.list([icon(Js.get(icons, Js.text("empty")), Js.text("desk-empty-icon")), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", empty)]), Js.list([]))])) })]))
  }

  private static func tab(_ given15_: Value) -> Value {
    let from16_ = given15_
    let text = Js.get(from16_, Js.text("text"))
    let picked = Js.get(from16_, Js.text("picked"))
    let press = Js.get(from16_, Js.text("press"))
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("tab picked") : Js.text("tab"))), ("text", text), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("press")), ("with", Js.list([press]))])]))]))]), Js.list([]))
  }

  private static func notice(_ given17_: Value) -> Value {
    let from18_ = given17_
    let said = Js.get(from18_, Js.text("notice"))
    return Js.both(said, { Js.el(Js.text("div"), Js.object([("class", (Js.get(said, Js.text("bad")).truthy ? Js.text("desk-notice desk-notice-bad") : Js.text("desk-notice")))]), Js.list([icon(Js.get(said, Js.text("icon")), Js.text("")), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", Js.get(said, Js.text("text")))]), Js.list([]))])) })
  }

  private static func failed(_ text: Value, _ icons: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("desk-notice desk-notice-bad"))]), Js.list([icon(Js.get(icons, Js.text("warning")), Js.text("")), Js.el(Js.text("p"), Js.object([("class", Js.text("grow")), ("text", text)]), Js.list([]))]))
  }

  private static func waiting(_ given19_: Value) -> Value {
    let from20_ = given19_
    let icons = Js.get(from20_, Js.text("icons"))
    let said = Js.get(from20_, Js.text("said"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("desk-empty"))]), Js.list([icon(Js.get(icons, Js.text("clock")), Js.text("desk-empty-icon")), Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(said, Js.text("loading")))]), Js.list([]))]))
  }

  private static func page(_ state: Value) -> Value {
    let from21_ = state
    let desk = Js.get(from21_, Js.text("desk"))
    let icons = Js.get(from21_, Js.text("icons"))
    let said = Js.get(from21_, Js.text("said"))
    let busy = Js.get(from21_, Js.text("busy"))
    let from22_ = desk
    let body = Js.get(from22_, Js.text("body"))
    return Js.el(Js.text("div"), Js.object([("class", Js.text("column"))]), Js.list([notice(state), Js.both(Js.get(desk, Js.text("trouble")), { Js.list([failed(Js.get(desk, Js.text("trouble")), icons), buttons(Js.list([Js.get(desk, Js.text("again"))]), busy)]) }), Js.both(body, { Js.list([Js.both(Js.get(body, Js.text("lede")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted")), ("text", Js.get(body, Js.text("lede")))]), Js.list([])) }), Js.both(Js.more(Js.get(Js.get(body, Js.text("tabs")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(Js.get(body, Js.text("tabs")), { (item0_: Value, item1_: Value) -> Value in
      return tab(item0_)
    })])) }), buttons(Js.get(body, Js.text("tools")), busy), Js.map(Js.get(body, Js.text("groups")), { (one: Value, unused1_: Value) -> Value in
      return group(one, state)
    }), Js.both(Js.get(desk, Js.text("older")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("disabled", Js.get(desk, Js.text("loading"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("older")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(icons, Js.text("older")), Js.text("in-button")), Js.get(said, Js.text("older"))])) })]) }), Js.both(Js.both(Js.not(body), { Js.not(Js.get(desk, Js.text("trouble"))) }), { waiting(state) })]))
  }

  private static func top(_ given23_: Value) -> Value {
    let from24_ = given23_
    let desk = Js.get(from24_, Js.text("desk"))
    let icons = Js.get(from24_, Js.text("icons"))
    let said = Js.get(from24_, Js.text("said"))
    return Js.el(Js.text("header"), Js.object([("class", Js.text("phone-top"))]), Js.list([(Js.get(desk, Js.text("deep")).truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("top-button")), ("aria-label", Js.get(said, Js.text("back"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("back")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(icons, Js.text("back")), Js.text("top-icon"))])) : Js.el(Js.text("div"), Js.object([("class", Js.text("top-button"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("brand-mark"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("brand-letter")), ("text", Js.get(icons, Js.text("mark")))]), Js.list([]))]))]))), Js.el(Js.text("h1"), Js.object([("class", Js.text("phone-title grow")), ("text", Js.get(desk, Js.text("title")))]), Js.list([])), Js.el(Js.text("button"), Js.object([("class", Js.text("top-button")), ("aria-label", Js.get(Js.get(desk, Js.text("again")), Js.text("text"))), ("disabled", Js.get(desk, Js.text("loading"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("press")), ("with", Js.list([Js.get(Js.get(desk, Js.text("again")), Js.text("press"))]))])]))]))]), Js.list([icon(Js.get(Js.get(desk, Js.text("again")), Js.text("icon")), Js.text("top-icon"))]))]))
  }

  private static func barItem(_ given25_: Value) -> Value {
    let from26_ = given25_
    let letter = Js.get(from26_, Js.text("icon"))
    let text = Js.get(from26_, Js.text("text"))
    let picked = Js.get(from26_, Js.text("picked"))
    let count = Js.get(from26_, Js.text("count"))
    let press = Js.get(from26_, Js.text("press"))
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("bar-item bar-picked") : Js.text("bar-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("press")), ("with", Js.list([press]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (picked.truthy ? Js.text("bar-mark bar-mark-picked") : Js.text("bar-mark")))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("desk-bar-icon"))]), Js.list([icon(letter, Js.text("bar-icon")), Js.both(count, { Js.el(Js.text("span"), Js.object([("class", Js.text("new-chip")), ("text", count)]), Js.list([])) })])), text]))
  }

  private static func tape() -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("tape"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("tape-end"))]), Js.list([])), Js.el(Js.text("div"), Js.object([("class", Js.text("tape-end"))]), Js.list([]))]))
  }

  private static func sheet(_ letter: Value, _ title: Value, _ items: Value, _ under: Value) -> Value {
    return Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("dim")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])]))]))]), Js.list([])), Js.el(Js.text("section"), Js.object([("class", Js.text("sheet")), ("aria-label", title), ("data-enter", Js.text("rise"))]), Js.list([tape(), Js.el(Js.text("div"), Js.object([("class", Js.text("desk-sheet-title"))]), Js.list([Js.both(letter, { icon(letter, Js.text("desk-card-icon")) }), Js.el(Js.text("h2"), Js.object([("class", Js.text("phone-title grow")), ("text", title)]), Js.list([]))])), Js.el(Js.text("div"), Js.object([("class", Js.text("desk-sheet-list")), ("data-place", title)]), Js.list([items])), Js.both(under, { Js.el(Js.text("div"), Js.object([("class", Js.text("desk-button-row desk-sheet-end"))]), Js.list([under])) })]))])
  }

  private static func menuItem(_ given27_: Value, _ icons: Value) -> Value {
    let from28_ = given27_
    let letter = Js.get(from28_, Js.text("icon"))
    let text = Js.get(from28_, Js.text("text"))
    let picked = Js.get(from28_, Js.text("picked"))
    let outside = Js.get(from28_, Js.text("outside"))
    let press = Js.get(from28_, Js.text("press"))
    return Js.el(Js.text("button"), Js.object([("class", (picked.truthy ? Js.text("menu-item picked") : Js.text("menu-item"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("press")), ("with", Js.list([press]))])]))]))]), Js.list([icon(letter, Js.text("")), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", text)]), Js.list([])), Js.both(outside, { icon(Js.get(icons, Js.text("open")), Js.text("in-button muted")) })]))
  }

  private static func control(_ given29_: Value) -> Value {
    let from30_ = given29_
    let name = Js.get(from30_, Js.text("name"))
    let label = Js.get(from30_, Js.text("label"))
    let input = Js.get(from30_, Js.text("input"))
    let value = Js.get(from30_, Js.text("value"))
    let hint = Js.get(from30_, Js.text("hint"))
    let most = Js.get(from30_, Js.text("most"))
    let choices = Js.get(from30_, Js.text("choices"))
    if Js.same(input, Js.text("choice")).truthy {
      return Js.el(Js.text("div"), Js.object([("class", Js.text("views"))]), Js.list([Js.map(choices, { (one: Value, unused1_: Value) -> Value in
        return Js.el(Js.text("button"), Js.object([("class", (Js.get(one, Js.text("picked")).truthy ? Js.text("tab picked") : Js.text("tab"))), ("text", Js.get(one, Js.text("text"))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("choose")), ("with", Js.list([name, Js.get(one, Js.text("value"))]))])]))]))]), Js.list([]))
      })]))
    }
    if Js.same(input, Js.text("area")).truthy {
      return Js.el(Js.text("textarea"), Js.object([("class", Js.text("box desk-area")), ("name", name), ("aria-label", label), ("placeholder", hint), ("maxlength", most), ("value", value), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([name]))])]))]))]), Js.list([]))
    }
    return Js.el(Js.text("input"), Js.object([("class", Js.text("box")), ("name", name), ("type", input), ("aria-label", label), ("placeholder", hint), ("maxlength", most), ("value", value), ("on", Js.object([("input", Js.list([Js.object([("do", Js.text("typed")), ("with", Js.list([name]))])])), ("enter", Js.list([Js.object([("do", Js.text("submit")), ("with", Js.list([]))])]))]))]), Js.list([]))
  }

  private static func field(_ one: Value, _ icons: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("filter"))]), Js.list([(Js.same(Js.get(one, Js.text("input")), Js.text("tick")).truthy ? Js.el(Js.text("button"), Js.object([("class", Js.text("check")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("flip")), ("with", Js.list([Js.get(one, Js.text("name"))]))])]))]))]), Js.list([Js.el(Js.text("div"), Js.object([("class", (Js.get(one, Js.text("on")).truthy ? Js.text("check-box check-on") : Js.text("check-box")))]), Js.list([Js.both(Js.get(one, Js.text("on")), { icon(Js.get(icons, Js.text("check")), Js.text("in-button")) })])), Js.el(Js.text("span"), Js.object([("class", Js.text("grow")), ("text", Js.get(one, Js.text("label")))]), Js.list([]))])) : Js.list([Js.el(Js.text("p"), Js.object([("class", Js.text("bold small")), ("text", Js.get(one, Js.text("label")))]), Js.list([])), control(one)])), Js.both(Js.get(one, Js.text("help")), { Js.el(Js.text("p"), Js.object([("class", Js.text("muted small")), ("text", Js.get(one, Js.text("help")))]), Js.list([])) })]))
  }

  private static func asked(_ given31_: Value) -> Value {
    let from32_ = given31_
    let form = Js.get(from32_, Js.text("form"))
    let icons = Js.get(from32_, Js.text("icons"))
    let said = Js.get(from32_, Js.text("said"))
    return Js.list([Js.both(Js.get(form, Js.text("lede")), { Js.el(Js.text("p"), Js.object([("class", Js.text("words muted")), ("text", Js.get(form, Js.text("lede")))]), Js.list([])) }), Js.map(Js.get(form, Js.text("fields")), { (one: Value, unused1_: Value) -> Value in
      return field(one, icons)
    }), Js.both(Js.get(form, Js.text("another")), { Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("anotherReason")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(icons, Js.text("plus")), Js.text("in-button")), Js.get(said, Js.text("another"))])) }), Js.both(Js.get(form, Js.text("trouble")), { failed(Js.get(form, Js.text("trouble")), icons) })])
  }

  private static func send(_ given33_: Value) -> Value {
    let from34_ = given33_
    let form = Js.get(from34_, Js.text("form"))
    return Js.el(Js.text("button"), Js.object([("class", Js.glue(Js.list([Js.text("button "), Js.get(form, Js.text("look")), Js.text(" grow")]))), ("disabled", Js.not(Js.get(form, Js.text("ready")))), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("submit")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(form, Js.text("icon")), Js.text("in-button")), Js.get(form, Js.text("send"))]))
  }

  private static func cancel(_ given35_: Value) -> Value {
    let from36_ = given35_
    let icons = Js.get(from36_, Js.text("icons"))
    let said = Js.get(from36_, Js.text("said"))
    return Js.el(Js.text("button"), Js.object([("class", Js.text("button quiet grow")), ("on", Js.object([("click", Js.list([Js.object([("do", Js.text("close")), ("with", Js.list([]))])]))]))]), Js.list([icon(Js.get(icons, Js.text("cross")), Js.text("in-button")), Js.get(said, Js.text("cancel"))]))
  }

  private static func door(_ state: Value) -> Value {
    let from37_ = state
    let shut = Js.get(from37_, Js.text("door"))
    let form = Js.get(from37_, Js.text("form"))
    let busy = Js.get(from37_, Js.text("busy"))
    return Js.el(Js.text("main"), Js.object([("class", Js.text("page page-narrow")), ("data-place", Js.text("door"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("column desk-door"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("desk-door-top"))]), Js.list([Js.el(Js.text("div"), Js.object([("class", Js.text("brand-mark desk-door-mark"))]), Js.list([Js.el(Js.text("span"), Js.object([("class", Js.text("brand-letter desk-door-letter")), ("text", Js.get(Js.get(state, Js.text("icons")), Js.text("mark")))]), Js.list([]))])), Js.el(Js.text("h1"), Js.object([("class", Js.text("heading center")), ("text", Js.get(shut, Js.text("title")))]), Js.list([])), Js.el(Js.text("p"), Js.object([("class", Js.text("muted center")), ("text", Js.get(shut, Js.text("name")))]), Js.list([]))])), notice(state), Js.both(form, { Js.el(Js.text("section"), Js.object([("class", Js.text("panel panel-narrow desk-door-card"))]), Js.list([tape(), Js.el(Js.text("div"), Js.object([("class", Js.text("desk-card-top"))]), Js.list([icon(Js.get(form, Js.text("icon")), Js.text("desk-card-icon")), Js.el(Js.text("h2"), Js.object([("class", Js.text("phone-title grow")), ("text", Js.get(form, Js.text("title")))]), Js.list([]))])), asked(state), send(state)])) }), Js.both(Js.get(shut, Js.text("text")), { Js.el(Js.text("p"), Js.object([("class", Js.text("center")), ("text", Js.get(shut, Js.text("text")))]), Js.list([])) }), (Js.both(form, { Js.get(form, Js.text("away")) }).truthy ? cancel(state) : buttons(Js.get(shut, Js.text("buttons")), busy))]))]))
  }

  private static func inside(_ state: Value) -> Value {
    return Js.list([top(state), Js.el(Js.text("main"), Js.object([("class", Js.text("page page-narrow")), ("data-place", Js.get(Js.get(state, Js.text("desk")), Js.text("place")))]), Js.list([page(state)])), Js.el(Js.text("nav"), Js.object([("class", Js.text("bar")), ("aria-label", Js.get(Js.get(state, Js.text("said")), Js.text("navigation")))]), Js.list([Js.map(Js.get(Js.get(state, Js.text("desk")), Js.text("bar")), { (item0_: Value, item1_: Value) -> Value in
      return barItem(item0_)
    })])), Js.both(Js.get(state, Js.text("menu")), { sheet(Js.nothing(), Js.get(Js.get(state, Js.text("menu")), Js.text("title")), Js.map(Js.get(Js.get(state, Js.text("menu")), Js.text("items")), { (one: Value, unused1_: Value) -> Value in
      return menuItem(one, Js.get(state, Js.text("icons")))
    }), Js.nothing()) }), Js.both(Js.get(state, Js.text("form")), { sheet(Js.get(Js.get(state, Js.text("form")), Js.text("icon")), Js.get(Js.get(state, Js.text("form")), Js.text("title")), asked(state), Js.list([send(state), cancel(state)])) })])
  }

  public static func desk(_ state: Value) -> Value {
    return Js.el(Js.text("div"), Js.object([("class", Js.text("screen")), ("dir", (Js.get(state, Js.text("rightToLeft")).truthy ? Js.text("rtl") : Js.text("ltr")))]), Js.list([(Js.get(state, Js.text("door")).truthy ? door(state) : inside(state))]))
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
    Rule("desk-group", "", Style(row: false, gap: 12.8)),
    Rule("desk-buttons", "", Style(row: false, gap: 8.8)),
    Rule("desk-button-row", "", Style(row: true, gap: 8.8, align: "center")),
    Rule("desk-card", "", Style(gap: 11.2)),
    Rule("desk-card-top", "", Style(row: true, gap: 9.6, align: "center")),
    Rule("desk-card-icon", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 20.8)),
    Rule("desk-pair", "", Style(row: true, gap: 11.2)),
    Rule("desk-tile", "", Style(row: false, gap: 8, paddingTop: 12.8, paddingRight: 14.4, paddingBottom: 12.8, paddingLeft: 14.4, minHeight: 99.2, justify: "between", background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), lineHeight: 1.3, shadowBlur: 0, dashed: false)),
    Rule("desk-tile", "active", Style(background: (0xe9d9a7ff, 0x31404fff))),
    Rule("desk-tile-hot", "", Style(background: (0xe7efd9ff, 0x253c30ff), borderColor: (0x24364aff, 0xe8e4d8ff), borderWidth: 2, dashed: false)),
    Rule("desk-tile-top", "", Style(row: true, gap: 6.4, align: "center")),
    Rule("desk-tile-icon", "", Style(color: (0x2d573fff, 0xd7ecd9ff), fontSize: 24)),
    Rule("desk-tile-count", "", Style(fontSize: 32, lineHeight: 1.1, weight: 700)),
    Rule("desk-panel", "", Style(row: false, paddingTop: 6.4, paddingRight: 6.4, paddingBottom: 6.4, paddingLeft: 6.4, background: (0xfffaf0ff, 0x1d2836ff), borderColor: (0xcbbd9fff, 0x3d4d61ff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, shadowX: 3, shadowY: 4, shadowColor: (0xe5d7bcff, 0x0c1219ff), shadowBlur: 0, dashed: false)),
    Rule("desk-bars", "", Style(gap: 6.4, paddingTop: 12.8, paddingRight: 14.4, paddingBottom: 12.8, paddingLeft: 14.4)),
    Rule("desk-bar-name", "", Style(width: 104, clamp: 1)),
    Rule("desk-bar-icon", "", Style(row: true, gap: 3.2, align: "center")),
    Rule("desk-empty", "", Style(row: false, gap: 8, paddingTop: 22.4, paddingRight: 16, paddingBottom: 22.4, paddingLeft: 16, align: "center", color: (0x52606fff, 0xa4aebaff), borderColor: (0xa79a7aff, 0xa79a7aff), borderWidth: 2, radiusTopLeft: 10.4, radiusTopRight: 16, radiusBottomRight: 9.6, radiusBottomLeft: 14.4, dashed: true)),
    Rule("desk-empty-icon", "", Style(fontSize: 27.2)),
    Rule("desk-notice", "", Style(row: true, gap: 9.6, paddingTop: 10.4, paddingRight: 14.4, paddingBottom: 10.4, paddingLeft: 14.4, align: "center", background: (0xe7efd9ff, 0x253c30ff), color: (0x334a3aff, 0xc9e4cdff), borderColor: (0x397357ff, 0x378255ff), borderWidth: 2, radiusTopLeft: 8.8, radiusTopRight: 8.8, radiusBottomRight: 8.8, radiusBottomLeft: 8.8, lineHeight: 1.4, weight: 700, dashed: false)),
    Rule("desk-notice-bad", "", Style(background: (0xf5d5c5ff, 0x41201fff), color: (0x842f27ff, 0xf4b0a4ff), borderColor: (0xc65343ff, 0xc45744ff), borderWidth: 2, dashed: false)),
    Rule("desk-sheet-title", "", Style(row: true, gap: 9.6, paddingTop: 0, paddingRight: 8, paddingBottom: 11.2, paddingLeft: 8, align: "center")),
    Rule("desk-sheet-list", "", Style(row: false, scroll: true, gap: 14.4, paddingTop: 0, paddingRight: 8, paddingBottom: 6.4, paddingLeft: 8)),
    Rule("desk-sheet-end", "", Style(paddingTop: 12.8, paddingRight: 8, paddingBottom: 6.4, paddingLeft: 8)),
    Rule("desk-area", "", Style(minHeight: 104, justify: "start")),
    Rule("desk-door", "", Style(gap: 20.8)),
    Rule("desk-door-top", "", Style(row: false, gap: 8, paddingTop: 40, paddingRight: 0, paddingBottom: 8, paddingLeft: 0, align: "center")),
    Rule("desk-door-mark", "", Style(width: 67.2, height: 67.2)),
    Rule("desk-door-letter", "", Style(fontSize: 38.4)),
    Rule("desk-door-card", "", Style(align: "stretch")),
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
    (411, Style(color: (0x0c2618ff, 0xffffffff))),
    (413, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (414, Style(background: (0xf3cf67ff, 0x0a1a2aff))),
    (415, Style(background: (0xe2efd0ff, 0x0c2618ff), borderColor: (0x000000ff, 0xffffffff))),
    (417, Style(color: (0x0c2618ff, 0xffffffff))),
    (419, Style(background: (0xffffffff, 0x000000ff), borderColor: (0x000000ff, 0xffffffff), shadowColor: (0x000000ff, 0xffffffff))),
    (423, Style(color: (0x333333ff, 0xd6d6d6ff), borderColor: (0x000000ff, 0xffffffff))),
    (425, Style(background: (0xe2efd0ff, 0x0c2618ff), color: (0x0c2618ff, 0xffffffff), borderColor: (0x1f4d36ff, 0x1f4d36ff))),
    (426, Style(background: (0xffffffff, 0x000000ff), color: (0x6b1a12ff, 0xffc9c0ff), borderColor: (0x8f2416ff, 0x8f2416ff))),
  ]
}
