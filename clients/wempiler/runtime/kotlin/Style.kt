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

package wempiler

/** What a class looks like. Sizes are pixels (dp), a color is 0xRRGGBBAA for a light and for a dark screen. */
class Rule(val name: String, val `when`: String, val style: Style)

data class Style(
  val row: Boolean? = null, val wrap: Boolean? = null, val scroll: Boolean? = null, val centered: Boolean? = null, val italic: Boolean? = null,
  val flow: Boolean? = null, val clip: Boolean? = null, val gap: Float? = null, val paddingTop: Float? = null, val paddingRight: Float? = null,
  val paddingBottom: Float? = null, val paddingLeft: Float? = null, val width: Float? = null, val height: Float? = null, val maxWidth: Float? = null,
  val minHeight: Float? = null, val maxHeight: Float? = null, val grow: Float? = null, val align: String? = null, val justify: String? = null,
  val background: Pair<Long, Long>? = null, val color: Pair<Long, Long>? = null, val borderColor: Pair<Long, Long>? = null, val borderWidth: Float? = null, val radiusTopLeft: Float? = null,
  val radiusTopRight: Float? = null, val radiusBottomRight: Float? = null, val radiusBottomLeft: Float? = null, val shadowX: Float? = null, val shadowY: Float? = null,
  val shadowColor: Pair<Long, Long>? = null, val opacity: Float? = null, val fontSize: Float? = null, val lineHeight: Float? = null, val weight: Float? = null,
  val clamp: Float? = null, val textAlign: String? = null, val font: String? = null, val decoration: String? = null, val floats: Boolean? = null,
  val top: Float? = null, val right: Float? = null, val bottom: Float? = null, val left: Float? = null, val tilt: Float? = null,
  val lift: Float? = null, val letterSpacing: Float? = null, val shadowBlur: Float? = null, val dashed: Boolean? = null, val edge: String? = null,
  val edgeWidth: Float? = null, val edgeColor: Pair<Long, Long>? = null, val edgeDashed: Boolean? = null, val ruleGap: Float? = null, val ruleWidth: Float? = null,
  val ruleColor: Pair<Long, Long>? = null, val dotGap: Float? = null, val dotSize: Float? = null, val dotColor: Pair<Long, Long>? = null, val outlineWidth: Float? = null,
  val outlineColor: Pair<Long, Long>? = null, val swipe: Boolean? = null,
) {
  /** This style with a later one on top, like two rules in one CSS file. */
  fun with(later: Style) = Style(
    later.row ?: row, later.wrap ?: wrap, later.scroll ?: scroll, later.centered ?: centered, later.italic ?: italic,
    later.flow ?: flow, later.clip ?: clip, later.gap ?: gap, later.paddingTop ?: paddingTop, later.paddingRight ?: paddingRight,
    later.paddingBottom ?: paddingBottom, later.paddingLeft ?: paddingLeft, later.width ?: width, later.height ?: height, later.maxWidth ?: maxWidth,
    later.minHeight ?: minHeight, later.maxHeight ?: maxHeight, later.grow ?: grow, later.align ?: align, later.justify ?: justify,
    later.background ?: background, later.color ?: color, later.borderColor ?: borderColor, later.borderWidth ?: borderWidth, later.radiusTopLeft ?: radiusTopLeft,
    later.radiusTopRight ?: radiusTopRight, later.radiusBottomRight ?: radiusBottomRight, later.radiusBottomLeft ?: radiusBottomLeft, later.shadowX ?: shadowX, later.shadowY ?: shadowY,
    later.shadowColor ?: shadowColor, later.opacity ?: opacity, later.fontSize ?: fontSize, later.lineHeight ?: lineHeight, later.weight ?: weight,
    later.clamp ?: clamp, later.textAlign ?: textAlign, later.font ?: font, later.decoration ?: decoration, later.floats ?: floats,
    later.top ?: top, later.right ?: right, later.bottom ?: bottom, later.left ?: left, later.tilt ?: tilt,
    later.lift ?: lift, later.letterSpacing ?: letterSpacing, later.shadowBlur ?: shadowBlur, later.dashed ?: dashed, later.edge ?: edge,
    later.edgeWidth ?: edgeWidth, later.edgeColor ?: edgeColor, later.edgeDashed ?: edgeDashed, later.ruleGap ?: ruleGap, later.ruleWidth ?: ruleWidth,
    later.ruleColor ?: ruleColor, later.dotGap ?: dotGap, later.dotSize ?: dotSize, later.dotColor ?: dotColor, later.outlineWidth ?: outlineWidth,
    later.outlineColor ?: outlineColor, later.swipe ?: swipe,
  )
}

/**
 * The look of class="card quiet". As in CSS, the order of the rules counts, not the order of the names.
 * `now` names what's going on: "hover", "active" (it's being pressed) or "focus".
 */
fun styleOf(classes: String, rules: List<Rule>, now: Set<String> = emptySet()): Style {
  val names = classes.split(' ').toSet()
  // ".button:hover" wins from ".quiet", wherever they stand, as in CSS.
  val (always, sometimes) = rules.filter { it.name in names }.partition { it.`when`.isEmpty() }
  return (always + sometimes.filter { it.`when` in now }).fold(Style()) { sofar, rule -> sofar.with(rule.style) }
}

/** Hand-drawn corners are uneven; pills, circles and even ones stay round. */
private fun Style.squared() =
  if (setOf(radiusTopLeft, radiusTopRight, radiusBottomRight, radiusBottomLeft).size == 1) this
  else copy(radiusTopLeft = 0f, radiusTopRight = 0f, radiusBottomRight = 0f, radiusBottomLeft = 0f)

/** Text and the room around it. Lines and shadows stay as thin as they are. */
private fun Style.scaled(by: Float): Style {
  fun Float?.sized() = this?.times(by)
  return copy(
    gap = gap.sized(), paddingTop = paddingTop.sized(), paddingRight = paddingRight.sized(), paddingBottom = paddingBottom.sized(), paddingLeft = paddingLeft.sized(),
    width = width.sized(), height = height.sized(), maxWidth = maxWidth.sized(), minHeight = minHeight.sized(), maxHeight = maxHeight.sized(),
    radiusTopLeft = radiusTopLeft.sized(), radiusTopRight = radiusTopRight.sized(), radiusBottomRight = radiusBottomRight.sized(), radiusBottomLeft = radiusBottomLeft.sized(), fontSize = fontSize.sized(),
  )
}

/**
 * The rules as this reader wants them: `strong` are the colors with more contrast, by the place of their rule
 * (null: the usual ones), and `look` is { scale, square, rules: [{ class, lineHeight, letterSpacing }] }.
 * Its own rules come last, so they win. What isn't there stays as it is.
 */
fun fitted(styles: List<Rule>, strong: List<Pair<Int, Style>>?, look: Value): List<Rule> {
  fun Value.number() = (this as? Value.Number)?.number?.toFloat()
  val colors = strong.orEmpty().toMap()
  val scale = look.field("scale").number() ?: 1f
  val square = look.field("square").truthy()
  val rules = styles.mapIndexed { at, rule ->
    val colored = colors[at]?.let(rule.style::with) ?: rule.style
    val cornered = if (square) colored.squared() else colored
    Rule(rule.name, rule.`when`, if (scale == 1f) cornered else cornered.scaled(scale))
  }
  val own = look.field("rules").items().mapNotNull { rule ->
    val name = rule.field("class").asText() ?: return@mapNotNull null
    Rule(name, "", Style(lineHeight = rule.field("lineHeight").number(), letterSpacing = rule.field("letterSpacing").number()))
  }
  return rules + own
}
