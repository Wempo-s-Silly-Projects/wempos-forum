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

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/** Draws a translated screen with Jetpack Compose. Every piece becomes a real Compose element; there is no web page anywhere. */
class Screen(private val styles: List<Rule>, private val dark: Boolean, private val onAct: (String, List<Value>) -> Unit) {
  /** What text takes over from the pieces around it. */
  private data class Words(val style: TextStyle, val lines: Int)

  @Composable
  fun Draw(tree: Value, text: TextStyle) {
    val lines = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)
    Piece(tree, Modifier.fillMaxWidth().fillMaxHeight(), Words(text.copy(lineHeight = 1.6.em, lineHeightStyle = lines), Int.MAX_VALUE), wide = true)
  }

  private fun color(shades: Pair<Long, Long>) = (if (dark) shades.second else shades.first).let { Color((it shr 8 and 0xffffff or (it and 0xff shl 24)).toInt()) }
  private fun styleOf(piece: Value) = piece.field("props").field("class").asText()?.let { styleOf(it, styles) } ?: Style()

  private fun Words.with(own: Style) = Words(
    style.merge(TextStyle(
      color = own.color?.let(::color) ?: Color.Unspecified,
      fontSize = own.fontSize?.sp ?: style.fontSize,
      fontWeight = own.weight?.let { FontWeight(it.toInt()) },
      fontStyle = own.italic?.let { if (it) FontStyle.Italic else FontStyle.Normal },
      textAlign = when (own.textAlign) { "center" -> TextAlign.Center; "end" -> TextAlign.End; "start" -> TextAlign.Start; else -> TextAlign.Unspecified },
    )),
    own.clamp?.toInt() ?: lines,
  )

  /** `wide`: this piece got a width from its parent. Without one, a child that fills it would push it as wide as the phone. */
  @OptIn(ExperimentalLayoutApi::class)
  @Composable
  private fun Piece(piece: Value, given: Modifier, around: Words, wide: Boolean) {
    piece.asText()?.let { text ->
      BasicText(text, given, around.style, overflow = TextOverflow.Ellipsis, maxLines = around.lines)
      return
    }
    val style = styleOf(piece)
    val words = around.with(style)
    val look = given.then(looks(piece, style))
    val children = piece.field("children").items()
    val gap = (style.gap ?: 0f).dp
    if (style.row != true) {
      val across = when (style.align) { "center" -> Alignment.CenterHorizontally; "end" -> Alignment.End; else -> Alignment.Start }
      val down = when (style.justify) {
        "between" -> Arrangement.SpaceBetween
        "center" -> Arrangement.spacedBy(gap, Alignment.CenterVertically)
        "end" -> Arrangement.spacedBy(gap, Alignment.Bottom)
        else -> Arrangement.spacedBy(gap)
      }
      val stretch = wide && (style.align ?: "stretch") == "stretch"
      Column(look, down, across) {
        for (child in children) {
          val own = styleOf(child)
          val sized = own.width != null
          var place: Modifier = Modifier
          if (own.grow != null && style.scroll != true) place = place.weight(own.grow)
          if (own.centered == true) place = place.align(Alignment.CenterHorizontally)
          own.maxWidth?.let { place = place.widthIn(max = it.dp) }
          if (stretch && !sized) place = place.fillMaxWidth()
          Piece(child, place, words, wide = stretch || sized)
        }
      }
      return
    }
    val along = when (style.justify) {
      "between" -> Arrangement.SpaceBetween
      "center" -> Arrangement.spacedBy(gap, Alignment.CenterHorizontally)
      "end" -> Arrangement.spacedBy(gap, Alignment.End)
      else -> Arrangement.spacedBy(gap)
    }
    val middle = when (style.align) { "center" -> Alignment.CenterVertically; "end" -> Alignment.Bottom; else -> Alignment.Top }
    if (style.wrap == true) {
      FlowRow(look, along, Arrangement.spacedBy(gap)) {
        for (child in children) Piece(child, Modifier.align(middle), words, wide = styleOf(child).width != null)
      }
      return
    }
    Row(look, along, middle) {
      for (child in children) {
        val own = styleOf(child)
        Piece(child, own.grow?.let { Modifier.weight(it) } ?: Modifier, words, wide = own.grow != null || own.width != null)
      }
    }
  }

  /** Everything about a piece except where its children go. The order counts: what comes first is drawn around the rest. */
  @Composable
  private fun looks(piece: Value, style: Style): Modifier {
    val shape = RoundedCornerShape((style.radius ?: 0f).dp)
    var look: Modifier = Modifier
    style.width?.let { look = look.requiredWidth(it.dp) }
    style.height?.let { look = look.requiredHeight(it.dp) }
    style.minHeight?.let { look = look.heightIn(min = it.dp) }
    if (piece.field("tag").asText() == "h1") look = look.semantics { heading() }
    val calls = piece.field("on").field("click").items()
    val disabled = piece.field("props").field("disabled").truthy()
    if (disabled) look = look.alpha(0.6f)
    if (style.radius != null) look = look.clip(shape)
    if (calls.isNotEmpty()) {
      look = look.clickable(enabled = !disabled, role = Role.Button) {
        for (call in calls) call.field("do").asText()?.let { onAct(it, call.field("with").items()) }
      }
    }
    style.background?.let { look = look.background(color(it), shape) }
    val line = style.borderWidth ?: 0f
    if (line > 0 && style.borderColor != null) look = look.border(line.dp, color(style.borderColor), shape).padding(line.dp)
    if (style.scroll == true) look = look.verticalScroll(rememberScrollState())
    return look.padding((style.paddingLeft ?: 0f).dp, (style.paddingTop ?: 0f).dp, (style.paddingRight ?: 0f).dp, (style.paddingBottom ?: 0f).dp)
  }
}
