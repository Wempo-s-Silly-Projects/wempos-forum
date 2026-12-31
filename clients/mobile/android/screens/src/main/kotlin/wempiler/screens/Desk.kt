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
@file:Suppress("ALL")

package wempiler.screens.desk

import wempiler.Js
import wempiler.Rule
import wempiler.Style
import wempiler.Value

private fun TONES(): Value {
  return Js.obj("green" to Js.text("strip-green"), "blue" to Js.text("strip-blue"), "orange" to Js.text("strip-orange"), "red" to Js.text("strip-new"))
}

private fun LOOKS(): Value {
  return Js.obj("plain" to Js.text("words"), "muted" to Js.text("words muted small"), "quote" to Js.text("words"), "code" to Js.text("words code"))
}

private fun icon(letter: Value, look: Value): Value {
  return Js.el(Js.text("span"), Js.obj("class" to Js.glue(Js.list(Js.text("icon "), look)), "text" to letter, "aria-hidden" to Js.text("true")), Js.list())
}

private fun button(given1_: Value, busy: Value): Value {
  val from2_ = given1_
  val letter = Js.get(from2_, Js.text("icon"))
  val text = Js.get(from2_, Js.text("text"))
  val look = Js.get(from2_, Js.text("look"))
  val press = Js.get(from2_, Js.text("press"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("button "), look, Js.text(" grow"))), "disabled" to busy, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("press"), "with" to Js.list(press))))), Js.list(icon(letter, Js.text("in-button")), text))
}

private fun pairs(all: Value): Value {
  return Js.filter(Js.map(all, fun(one: Value, index: Value): Value {
    return Js.both(Js.same(Js.remainder(index, Js.number(2.0)), Js.number(0.0)), { Js.list(one, Js.fallback(Js.get(all, Js.add(index, Js.number(1.0))), { Js.nothing() })) })
  }), fun(pair: Value, unused1_: Value): Value {
    return pair
  })
}

private fun buttons(all: Value, busy: Value): Value {
  return Js.both(Js.more(Js.get(all, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-buttons")), Js.list(Js.map(pairs(all), fun(pair: Value, unused1_: Value): Value {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-button-row")), Js.list(Js.map(pair, fun(one: Value, unused1_: Value): Value {
      return Js.both(one, { button(one, busy) })
    })))
  }))) })
}

private fun line(given3_: Value): Value {
  val from4_ = given3_
  val look = Js.get(from4_, Js.text("look"))
  val text = Js.get(from4_, Js.text("text"))
  val words = Js.el(Js.text("p"), Js.obj("class" to Js.get(LOOKS(), look), "text" to text), Js.list())
  if (Js.same(look, Js.text("quote")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("quote")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("quote-strip")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("quote-text")), Js.list(words))))
  }
  return (if (Js.same(look, Js.text("code")).truthy()) Js.el(Js.text("div"), Js.obj("class" to Js.text("code-block")), Js.list(words)) else words)
}

private fun card(given5_: Value, busy: Value): Value {
  val from6_ = given5_
  val letter = Js.get(from6_, Js.text("icon"))
  val title = Js.get(from6_, Js.text("title"))
  val mark = Js.get(from6_, Js.text("mark"))
  val tone = Js.get(from6_, Js.text("tone"))
  val lines = Js.get(from6_, Js.text("lines"))
  val all = Js.get(from6_, Js.text("buttons"))
  return Js.el(Js.text("article"), Js.obj("class" to Js.glue(Js.list(Js.text("card card-narrow desk-card "), Js.get(TONES(), tone)))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-card-top")), Js.list(icon(letter, Js.text("desk-card-icon")), Js.el(Js.text("h3"), Js.obj("class" to Js.text("bold grow"), "text" to title), Js.list()), Js.both(mark, { Js.el(Js.text("span"), Js.obj("class" to Js.text("chip"), "text" to mark), Js.list()) }))), Js.map(lines, fun(item0_: Value, item1_: Value): Value {
    return line(item0_)
  }), buttons(all, busy)))
}

private fun tile(one: Value, icons: Value): Value {
  return (if (one.truthy()) Js.el(Js.text("button"), Js.obj("class" to (if (Js.get(one, Js.text("hot")).truthy()) Js.text("desk-tile desk-tile-hot grow") else Js.text("desk-tile grow")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("press"), "with" to Js.list(Js.get(one, Js.text("press"))))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-tile-top")), Js.list(icon(Js.get(one, Js.text("icon")), Js.text("desk-tile-icon")), Js.el(Js.text("div"), Js.obj("class" to Js.text("grow")), Js.list()), Js.el(Js.text("span"), Js.obj("class" to Js.text("desk-tile-count"), "text" to Js.get(one, Js.text("count"))), Js.list()))), Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-tile-top")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("bold grow"), "text" to Js.get(one, Js.text("text"))), Js.list()), Js.both(Js.get(one, Js.text("outside")), { icon(Js.get(icons, Js.text("open")), Js.text("in-button muted")) }))))) else Js.el(Js.text("div"), Js.obj("class" to Js.text("grow")), Js.list()))
}

private fun entry(given7_: Value, icons: Value): Value {
  val from8_ = given7_
  val letter = Js.get(from8_, Js.text("icon"))
  val text = Js.get(from8_, Js.text("text"))
  val outside = Js.get(from8_, Js.text("outside"))
  val press = Js.get(from8_, Js.text("press"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("menu-item"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("press"), "with" to Js.list(press))))), Js.list(icon(letter, Js.text("")), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to text), Js.list()), Js.both(outside, { icon(Js.get(icons, Js.text("open")), Js.text("in-button muted")) })))
}

private fun bar(given9_: Value): Value {
  val from10_ = given9_
  val text = Js.get(from10_, Js.text("text"))
  val value = Js.get(from10_, Js.text("value"))
  val share = Js.get(from10_, Js.text("share"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-row")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("desk-bar-name small"), "text" to text), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-bar")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("poll-fill"), "style" to Js.obj("width" to share)), Js.list()))), Js.el(Js.text("span"), Js.obj("class" to Js.text("poll-share small"), "text" to value), Js.list())))
}

private fun group(given11_: Value, given13_: Value): Value {
  val from12_ = given11_
  val title = Js.get(from12_, Js.text("title"))
  val lede = Js.get(from12_, Js.text("lede"))
  val tiles = Js.get(from12_, Js.text("tiles"))
  val entries = Js.get(from12_, Js.text("entries"))
  val cards = Js.get(from12_, Js.text("cards"))
  val bars = Js.get(from12_, Js.text("bars"))
  val empty = Js.get(from12_, Js.text("empty"))
  val from14_ = given13_
  val icons = Js.get(from14_, Js.text("icons"))
  val busy = Js.get(from14_, Js.text("busy"))
  return Js.el(Js.text("section"), Js.obj("class" to Js.text("desk-group")), Js.list(Js.both(title, { Js.el(Js.text("h2"), Js.obj("class" to Js.text("pile-title"), "text" to title), Js.list()) }), Js.both(lede, { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to lede), Js.list()) }), Js.map(pairs(tiles), fun(pair: Value, unused1_: Value): Value {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-pair")), Js.list(Js.map(pair, fun(one: Value, unused1_: Value): Value {
      return tile(one, icons)
    })))
  }), Js.both(Js.more(Js.get(entries, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-panel")), Js.list(Js.map(entries, fun(one: Value, unused1_: Value): Value {
    return entry(one, icons)
  }))) }), Js.map(cards, fun(one: Value, unused1_: Value): Value {
    return card(one, busy)
  }), Js.both(Js.more(Js.get(bars, Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-panel desk-bars")), Js.list(Js.map(bars, fun(item0_: Value, item1_: Value): Value {
    return bar(item0_)
  }))) }), Js.both(empty, { Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-empty")), Js.list(icon(Js.get(icons, Js.text("empty")), Js.text("desk-empty-icon")), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to empty), Js.list()))) })))
}

private fun tab(given15_: Value): Value {
  val from16_ = given15_
  val text = Js.get(from16_, Js.text("text"))
  val picked = Js.get(from16_, Js.text("picked"))
  val press = Js.get(from16_, Js.text("press"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("tab picked") else Js.text("tab")), "text" to text, "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("press"), "with" to Js.list(press))))), Js.list())
}

private fun notice(given17_: Value): Value {
  val from18_ = given17_
  val said = Js.get(from18_, Js.text("notice"))
  return Js.both(said, { Js.el(Js.text("div"), Js.obj("class" to (if (Js.get(said, Js.text("bad")).truthy()) Js.text("desk-notice desk-notice-bad") else Js.text("desk-notice"))), Js.list(icon(Js.get(said, Js.text("icon")), Js.text("")), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to Js.get(said, Js.text("text"))), Js.list()))) })
}

private fun failed(text: Value, icons: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-notice desk-notice-bad")), Js.list(icon(Js.get(icons, Js.text("warning")), Js.text("")), Js.el(Js.text("p"), Js.obj("class" to Js.text("grow"), "text" to text), Js.list())))
}

private fun waiting(given19_: Value): Value {
  val from20_ = given19_
  val icons = Js.get(from20_, Js.text("icons"))
  val said = Js.get(from20_, Js.text("said"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-empty")), Js.list(icon(Js.get(icons, Js.text("clock")), Js.text("desk-empty-icon")), Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(said, Js.text("loading"))), Js.list())))
}

private fun page(state: Value): Value {
  val from21_ = state
  val desk = Js.get(from21_, Js.text("desk"))
  val icons = Js.get(from21_, Js.text("icons"))
  val said = Js.get(from21_, Js.text("said"))
  val busy = Js.get(from21_, Js.text("busy"))
  val from22_ = desk
  val body = Js.get(from22_, Js.text("body"))
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("column")), Js.list(notice(state), Js.both(Js.get(desk, Js.text("trouble")), { Js.list(failed(Js.get(desk, Js.text("trouble")), icons), buttons(Js.list(Js.get(desk, Js.text("again"))), busy)) }), Js.both(body, { Js.list(Js.both(Js.get(body, Js.text("lede")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted"), "text" to Js.get(body, Js.text("lede"))), Js.list()) }), Js.both(Js.more(Js.get(Js.get(body, Js.text("tabs")), Js.text("length")), Js.number(0.0)), { Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(Js.get(body, Js.text("tabs")), fun(item0_: Value, item1_: Value): Value {
    return tab(item0_)
  }))) }), buttons(Js.get(body, Js.text("tools")), busy), Js.map(Js.get(body, Js.text("groups")), fun(one: Value, unused1_: Value): Value {
    return group(one, state)
  }), Js.both(Js.get(desk, Js.text("older")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "disabled" to Js.get(desk, Js.text("loading")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("older"), "with" to Js.list())))), Js.list(icon(Js.get(icons, Js.text("older")), Js.text("in-button")), Js.get(said, Js.text("older")))) })) }), Js.both(Js.both(Js.not(body), { Js.not(Js.get(desk, Js.text("trouble"))) }), { waiting(state) })))
}

private fun top(given23_: Value): Value {
  val from24_ = given23_
  val desk = Js.get(from24_, Js.text("desk"))
  val icons = Js.get(from24_, Js.text("icons"))
  val said = Js.get(from24_, Js.text("said"))
  return Js.el(Js.text("header"), Js.obj("class" to Js.text("phone-top")), Js.list((if (Js.get(desk, Js.text("deep")).truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("top-button"), "aria-label" to Js.get(said, Js.text("back")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("back"), "with" to Js.list())))), Js.list(icon(Js.get(icons, Js.text("back")), Js.text("top-icon")))) else Js.el(Js.text("div"), Js.obj("class" to Js.text("top-button")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("brand-mark")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("brand-letter"), "text" to Js.get(icons, Js.text("mark"))), Js.list())))))), Js.el(Js.text("h1"), Js.obj("class" to Js.text("phone-title grow"), "text" to Js.get(desk, Js.text("title"))), Js.list()), Js.el(Js.text("button"), Js.obj("class" to Js.text("top-button"), "aria-label" to Js.get(Js.get(desk, Js.text("again")), Js.text("text")), "disabled" to Js.get(desk, Js.text("loading")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("press"), "with" to Js.list(Js.get(Js.get(desk, Js.text("again")), Js.text("press"))))))), Js.list(icon(Js.get(Js.get(desk, Js.text("again")), Js.text("icon")), Js.text("top-icon"))))))
}

private fun barItem(given25_: Value): Value {
  val from26_ = given25_
  val letter = Js.get(from26_, Js.text("icon"))
  val text = Js.get(from26_, Js.text("text"))
  val picked = Js.get(from26_, Js.text("picked"))
  val count = Js.get(from26_, Js.text("count"))
  val press = Js.get(from26_, Js.text("press"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-item bar-picked") else Js.text("bar-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("press"), "with" to Js.list(press))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (picked.truthy()) Js.text("bar-mark bar-mark-picked") else Js.text("bar-mark"))), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-bar-icon")), Js.list(icon(letter, Js.text("bar-icon")), Js.both(count, { Js.el(Js.text("span"), Js.obj("class" to Js.text("new-chip"), "text" to count), Js.list()) }))), text))
}

private fun tape(): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("tape")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("tape-end")), Js.list()), Js.el(Js.text("div"), Js.obj("class" to Js.text("tape-end")), Js.list())))
}

private fun sheet(letter: Value, title: Value, items: Value, under: Value): Value {
  return Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("dim"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())))), Js.list()), Js.el(Js.text("section"), Js.obj("class" to Js.text("sheet"), "aria-label" to title, "data-enter" to Js.text("rise")), Js.list(tape(), Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-sheet-title")), Js.list(Js.both(letter, { icon(letter, Js.text("desk-card-icon")) }), Js.el(Js.text("h2"), Js.obj("class" to Js.text("phone-title grow"), "text" to title), Js.list()))), Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-sheet-list"), "data-place" to title), Js.list(items)), Js.both(under, { Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-button-row desk-sheet-end")), Js.list(under)) }))))
}

private fun menuItem(given27_: Value, icons: Value): Value {
  val from28_ = given27_
  val letter = Js.get(from28_, Js.text("icon"))
  val text = Js.get(from28_, Js.text("text"))
  val picked = Js.get(from28_, Js.text("picked"))
  val outside = Js.get(from28_, Js.text("outside"))
  val press = Js.get(from28_, Js.text("press"))
  return Js.el(Js.text("button"), Js.obj("class" to (if (picked.truthy()) Js.text("menu-item picked") else Js.text("menu-item")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("press"), "with" to Js.list(press))))), Js.list(icon(letter, Js.text("")), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to text), Js.list()), Js.both(outside, { icon(Js.get(icons, Js.text("open")), Js.text("in-button muted")) })))
}

private fun control(given29_: Value): Value {
  val from30_ = given29_
  val name = Js.get(from30_, Js.text("name"))
  val label = Js.get(from30_, Js.text("label"))
  val input = Js.get(from30_, Js.text("input"))
  val value = Js.get(from30_, Js.text("value"))
  val hint = Js.get(from30_, Js.text("hint"))
  val most = Js.get(from30_, Js.text("most"))
  val choices = Js.get(from30_, Js.text("choices"))
  if (Js.same(input, Js.text("choice")).truthy()) {
    return Js.el(Js.text("div"), Js.obj("class" to Js.text("views")), Js.list(Js.map(choices, fun(one: Value, unused1_: Value): Value {
      return Js.el(Js.text("button"), Js.obj("class" to (if (Js.get(one, Js.text("picked")).truthy()) Js.text("tab picked") else Js.text("tab")), "text" to Js.get(one, Js.text("text")), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("choose"), "with" to Js.list(name, Js.get(one, Js.text("value"))))))), Js.list())
    })))
  }
  if (Js.same(input, Js.text("area")).truthy()) {
    return Js.el(Js.text("textarea"), Js.obj("class" to Js.text("box desk-area"), "name" to name, "aria-label" to label, "placeholder" to hint, "maxlength" to most, "value" to value, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(name))))), Js.list())
  }
  return Js.el(Js.text("input"), Js.obj("class" to Js.text("box"), "name" to name, "type" to input, "aria-label" to label, "placeholder" to hint, "maxlength" to most, "value" to value, "on" to Js.obj("input" to Js.list(Js.obj("do" to Js.text("typed"), "with" to Js.list(name))), "enter" to Js.list(Js.obj("do" to Js.text("submit"), "with" to Js.list())))), Js.list())
}

private fun field(one: Value, icons: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("filter")), Js.list((if (Js.same(Js.get(one, Js.text("input")), Js.text("tick")).truthy()) Js.el(Js.text("button"), Js.obj("class" to Js.text("check"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("flip"), "with" to Js.list(Js.get(one, Js.text("name"))))))), Js.list(Js.el(Js.text("div"), Js.obj("class" to (if (Js.get(one, Js.text("on")).truthy()) Js.text("check-box check-on") else Js.text("check-box"))), Js.list(Js.both(Js.get(one, Js.text("on")), { icon(Js.get(icons, Js.text("check")), Js.text("in-button")) }))), Js.el(Js.text("span"), Js.obj("class" to Js.text("grow"), "text" to Js.get(one, Js.text("label"))), Js.list()))) else Js.list(Js.el(Js.text("p"), Js.obj("class" to Js.text("bold small"), "text" to Js.get(one, Js.text("label"))), Js.list()), control(one))), Js.both(Js.get(one, Js.text("help")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("muted small"), "text" to Js.get(one, Js.text("help"))), Js.list()) })))
}

private fun asked(given31_: Value): Value {
  val from32_ = given31_
  val form = Js.get(from32_, Js.text("form"))
  val icons = Js.get(from32_, Js.text("icons"))
  val said = Js.get(from32_, Js.text("said"))
  return Js.list(Js.both(Js.get(form, Js.text("lede")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("words muted"), "text" to Js.get(form, Js.text("lede"))), Js.list()) }), Js.map(Js.get(form, Js.text("fields")), fun(one: Value, unused1_: Value): Value {
    return field(one, icons)
  }), Js.both(Js.get(form, Js.text("another")), { Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("anotherReason"), "with" to Js.list())))), Js.list(icon(Js.get(icons, Js.text("plus")), Js.text("in-button")), Js.get(said, Js.text("another")))) }), Js.both(Js.get(form, Js.text("trouble")), { failed(Js.get(form, Js.text("trouble")), icons) }))
}

private fun send(given33_: Value): Value {
  val from34_ = given33_
  val form = Js.get(from34_, Js.text("form"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.glue(Js.list(Js.text("button "), Js.get(form, Js.text("look")), Js.text(" grow"))), "disabled" to Js.not(Js.get(form, Js.text("ready"))), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("submit"), "with" to Js.list())))), Js.list(icon(Js.get(form, Js.text("icon")), Js.text("in-button")), Js.get(form, Js.text("send"))))
}

private fun cancel(given35_: Value): Value {
  val from36_ = given35_
  val icons = Js.get(from36_, Js.text("icons"))
  val said = Js.get(from36_, Js.text("said"))
  return Js.el(Js.text("button"), Js.obj("class" to Js.text("button quiet grow"), "on" to Js.obj("click" to Js.list(Js.obj("do" to Js.text("close"), "with" to Js.list())))), Js.list(icon(Js.get(icons, Js.text("cross")), Js.text("in-button")), Js.get(said, Js.text("cancel"))))
}

private fun door(state: Value): Value {
  val from37_ = state
  val shut = Js.get(from37_, Js.text("door"))
  val form = Js.get(from37_, Js.text("form"))
  val busy = Js.get(from37_, Js.text("busy"))
  return Js.el(Js.text("main"), Js.obj("class" to Js.text("page page-narrow"), "data-place" to Js.text("door")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("column desk-door")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-door-top")), Js.list(Js.el(Js.text("div"), Js.obj("class" to Js.text("brand-mark desk-door-mark")), Js.list(Js.el(Js.text("span"), Js.obj("class" to Js.text("brand-letter desk-door-letter"), "text" to Js.get(Js.get(state, Js.text("icons")), Js.text("mark"))), Js.list()))), Js.el(Js.text("h1"), Js.obj("class" to Js.text("heading center"), "text" to Js.get(shut, Js.text("title"))), Js.list()), Js.el(Js.text("p"), Js.obj("class" to Js.text("muted center"), "text" to Js.get(shut, Js.text("name"))), Js.list()))), notice(state), Js.both(form, { Js.el(Js.text("section"), Js.obj("class" to Js.text("panel panel-narrow desk-door-card")), Js.list(tape(), Js.el(Js.text("div"), Js.obj("class" to Js.text("desk-card-top")), Js.list(icon(Js.get(form, Js.text("icon")), Js.text("desk-card-icon")), Js.el(Js.text("h2"), Js.obj("class" to Js.text("phone-title grow"), "text" to Js.get(form, Js.text("title"))), Js.list()))), asked(state), send(state))) }), Js.both(Js.get(shut, Js.text("text")), { Js.el(Js.text("p"), Js.obj("class" to Js.text("center"), "text" to Js.get(shut, Js.text("text"))), Js.list()) }), (if (Js.both(form, { Js.get(form, Js.text("away")) }).truthy()) cancel(state) else buttons(Js.get(shut, Js.text("buttons")), busy))))))
}

private fun inside(state: Value): Value {
  return Js.list(top(state), Js.el(Js.text("main"), Js.obj("class" to Js.text("page page-narrow"), "data-place" to Js.get(Js.get(state, Js.text("desk")), Js.text("place"))), Js.list(page(state))), Js.el(Js.text("nav"), Js.obj("class" to Js.text("bar"), "aria-label" to Js.get(Js.get(state, Js.text("said")), Js.text("navigation"))), Js.list(Js.map(Js.get(Js.get(state, Js.text("desk")), Js.text("bar")), fun(item0_: Value, item1_: Value): Value {
    return barItem(item0_)
  }))), Js.both(Js.get(state, Js.text("menu")), { sheet(Js.nothing(), Js.get(Js.get(state, Js.text("menu")), Js.text("title")), Js.map(Js.get(Js.get(state, Js.text("menu")), Js.text("items")), fun(one: Value, unused1_: Value): Value {
    return menuItem(one, Js.get(state, Js.text("icons")))
  }), Js.nothing()) }), Js.both(Js.get(state, Js.text("form")), { sheet(Js.get(Js.get(state, Js.text("form")), Js.text("icon")), Js.get(Js.get(state, Js.text("form")), Js.text("title")), asked(state), Js.list(send(state), cancel(state))) }))
}

fun desk(state: Value): Value {
  return Js.el(Js.text("div"), Js.obj("class" to Js.text("screen"), "dir" to (if (Js.get(state, Js.text("rightToLeft")).truthy()) Js.text("rtl") else Js.text("ltr"))), Js.list((if (Js.get(state, Js.text("door")).truthy()) door(state) else inside(state))))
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
  Rule("desk-group", "", Style(row = false, gap = 12.8f)),
  Rule("desk-buttons", "", Style(row = false, gap = 8.8f)),
  Rule("desk-button-row", "", Style(row = true, gap = 8.8f, align = "center")),
  Rule("desk-card", "", Style(gap = 11.2f)),
  Rule("desk-card-top", "", Style(row = true, gap = 9.6f, align = "center")),
  Rule("desk-card-icon", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 20.8f)),
  Rule("desk-pair", "", Style(row = true, gap = 11.2f)),
  Rule("desk-tile", "", Style(row = false, gap = 8f, paddingTop = 12.8f, paddingRight = 14.4f, paddingBottom = 12.8f, paddingLeft = 14.4f, minHeight = 99.2f, justify = "between", background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, lineHeight = 1.3f, shadowBlur = 0f, dashed = false)),
  Rule("desk-tile", "active", Style(background = 0xe9d9a7ffL to 0x31404fffL)),
  Rule("desk-tile-hot", "", Style(background = 0xe7efd9ffL to 0x253c30ffL, borderColor = 0x24364affL to 0xe8e4d8ffL, borderWidth = 2f, dashed = false)),
  Rule("desk-tile-top", "", Style(row = true, gap = 6.4f, align = "center")),
  Rule("desk-tile-icon", "", Style(color = 0x2d573fffL to 0xd7ecd9ffL, fontSize = 24f)),
  Rule("desk-tile-count", "", Style(fontSize = 32f, lineHeight = 1.1f, weight = 700f)),
  Rule("desk-panel", "", Style(row = false, paddingTop = 6.4f, paddingRight = 6.4f, paddingBottom = 6.4f, paddingLeft = 6.4f, background = 0xfffaf0ffL to 0x1d2836ffL, borderColor = 0xcbbd9fffL to 0x3d4d61ffL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, shadowX = 3f, shadowY = 4f, shadowColor = 0xe5d7bcffL to 0x0c1219ffL, shadowBlur = 0f, dashed = false)),
  Rule("desk-bars", "", Style(gap = 6.4f, paddingTop = 12.8f, paddingRight = 14.4f, paddingBottom = 12.8f, paddingLeft = 14.4f)),
  Rule("desk-bar-name", "", Style(width = 104f, clamp = 1f)),
  Rule("desk-bar-icon", "", Style(row = true, gap = 3.2f, align = "center")),
  Rule("desk-empty", "", Style(row = false, gap = 8f, paddingTop = 22.4f, paddingRight = 16f, paddingBottom = 22.4f, paddingLeft = 16f, align = "center", color = 0x52606fffL to 0xa4aebaffL, borderColor = 0xa79a7affL to 0xa79a7affL, borderWidth = 2f, radiusTopLeft = 10.4f, radiusTopRight = 16f, radiusBottomRight = 9.6f, radiusBottomLeft = 14.4f, dashed = true)),
  Rule("desk-empty-icon", "", Style(fontSize = 27.2f)),
  Rule("desk-notice", "", Style(row = true, gap = 9.6f, paddingTop = 10.4f, paddingRight = 14.4f, paddingBottom = 10.4f, paddingLeft = 14.4f, align = "center", background = 0xe7efd9ffL to 0x253c30ffL, color = 0x334a3affL to 0xc9e4cdffL, borderColor = 0x397357ffL to 0x378255ffL, borderWidth = 2f, radiusTopLeft = 8.8f, radiusTopRight = 8.8f, radiusBottomRight = 8.8f, radiusBottomLeft = 8.8f, lineHeight = 1.4f, weight = 700f, dashed = false)),
  Rule("desk-notice-bad", "", Style(background = 0xf5d5c5ffL to 0x41201fffL, color = 0x842f27ffL to 0xf4b0a4ffL, borderColor = 0xc65343ffL to 0xc45744ffL, borderWidth = 2f, dashed = false)),
  Rule("desk-sheet-title", "", Style(row = true, gap = 9.6f, paddingTop = 0f, paddingRight = 8f, paddingBottom = 11.2f, paddingLeft = 8f, align = "center")),
  Rule("desk-sheet-list", "", Style(row = false, scroll = true, gap = 14.4f, paddingTop = 0f, paddingRight = 8f, paddingBottom = 6.4f, paddingLeft = 8f)),
  Rule("desk-sheet-end", "", Style(paddingTop = 12.8f, paddingRight = 8f, paddingBottom = 6.4f, paddingLeft = 8f)),
  Rule("desk-area", "", Style(minHeight = 104f, justify = "start")),
  Rule("desk-door", "", Style(gap = 20.8f)),
  Rule("desk-door-top", "", Style(row = false, gap = 8f, paddingTop = 40f, paddingRight = 0f, paddingBottom = 8f, paddingLeft = 0f, align = "center")),
  Rule("desk-door-mark", "", Style(width = 67.2f, height = 67.2f)),
  Rule("desk-door-letter", "", Style(fontSize = 38.4f)),
  Rule("desk-door-card", "", Style(align = "stretch")),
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
  411 to Style(color = 0x0c2618ffL to 0xffffffffL),
  413 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  414 to Style(background = 0xf3cf67ffL to 0x0a1a2affL),
  415 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, borderColor = 0x000000ffL to 0xffffffffL),
  417 to Style(color = 0x0c2618ffL to 0xffffffffL),
  419 to Style(background = 0xffffffffL to 0x000000ffL, borderColor = 0x000000ffL to 0xffffffffL, shadowColor = 0x000000ffL to 0xffffffffL),
  423 to Style(color = 0x333333ffL to 0xd6d6d6ffL, borderColor = 0x000000ffL to 0xffffffffL),
  425 to Style(background = 0xe2efd0ffL to 0x0c2618ffL, color = 0x0c2618ffL to 0xffffffffL, borderColor = 0x1f4d36ffL to 0x1f4d36ffL),
  426 to Style(background = 0xffffffffL to 0x000000ffL, color = 0x6b1a12ffL to 0xffc9c0ffL, borderColor = 0x8f2416ffL to 0x8f2416ffL),
)

val STRONG = strong0() + strong1()
