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

package webtonative

/** What a class looks like. Sizes are pixels (dp), a color is 0xRRGGBBAA for a light and for a dark screen. */
class Rule(val name: String, val style: Style)

data class Style(
  val row: Boolean? = null, val wrap: Boolean? = null, val scroll: Boolean? = null, val centered: Boolean? = null, val italic: Boolean? = null,
  val gap: Float? = null, val paddingTop: Float? = null, val paddingRight: Float? = null, val paddingBottom: Float? = null, val paddingLeft: Float? = null,
  val width: Float? = null, val height: Float? = null, val maxWidth: Float? = null, val minHeight: Float? = null,
  val grow: Float? = null, val align: String? = null, val justify: String? = null,
  val background: Pair<Long, Long>? = null, val color: Pair<Long, Long>? = null, val borderColor: Pair<Long, Long>? = null, val borderWidth: Float? = null, val radius: Float? = null,
  val fontSize: Float? = null, val weight: Float? = null, val clamp: Float? = null, val textAlign: String? = null,
) {
  /** This style with a later one on top, like two rules in one CSS file. */
  fun with(later: Style) = Style(
    later.row ?: row, later.wrap ?: wrap, later.scroll ?: scroll, later.centered ?: centered, later.italic ?: italic,
    later.gap ?: gap, later.paddingTop ?: paddingTop, later.paddingRight ?: paddingRight, later.paddingBottom ?: paddingBottom, later.paddingLeft ?: paddingLeft,
    later.width ?: width, later.height ?: height, later.maxWidth ?: maxWidth, later.minHeight ?: minHeight,
    later.grow ?: grow, later.align ?: align, later.justify ?: justify,
    later.background ?: background, later.color ?: color, later.borderColor ?: borderColor, later.borderWidth ?: borderWidth, later.radius ?: radius,
    later.fontSize ?: fontSize, later.weight ?: weight, later.clamp ?: clamp, later.textAlign ?: textAlign,
  )
}

/** The look of class="card quiet". As in CSS, the order of the rules counts, not the order of the names. */
fun styleOf(classes: String, rules: List<Rule>): Style {
  val names = classes.split(' ').toSet()
  return rules.filter { it.name in names }.fold(Style()) { sofar, rule -> sofar.with(rule.style) }
}
