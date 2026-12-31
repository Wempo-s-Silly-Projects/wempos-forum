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

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/**
 * Draws a translated screen with Jetpack Compose. Every piece becomes a real Compose element; there is no web page anywhere.
 *
 * `fonts` are the ones the screen's CSS names, `picture` is what's behind an address or null while it isn't here (yet).
 */
class Screen(
  private val styles: List<Rule>,
  private val dark: Boolean,
  private val fonts: Map<String, FontFamily>,
  private val picture: (String) -> ImageBitmap?,
  private val onAct: (String, List<Value>) -> Unit,
) {
  /** What text takes over from the pieces around it. */
  private data class Words(val style: TextStyle, val lines: Int)

  @Composable
  fun Draw(tree: Value, text: TextStyle) {
    val lines = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)
    val side = if (tree.field("props").field("dir").asText() == "rtl") LayoutDirection.Rtl else LayoutDirection.Ltr
    CompositionLocalProvider(LocalLayoutDirection provides side) {
      Piece(tree, Modifier.fillMaxWidth().fillMaxHeight(), Words(text.copy(lineHeight = 1.6.em, lineHeightStyle = lines), Int.MAX_VALUE), Room(wide = true, tall = true))
    }
  }

  private fun color(shades: Pair<Long, Long>) = (if (dark) shades.second else shades.first).let { Color((it shr 8 and 0xffffff or (it and 0xff shl 24)).toInt()) }

  /** "#7fd0a2" as one color for light and dark. */
  private fun hex(text: String?) = text?.takeIf { Regex("#[0-9a-fA-F]{6}").matches(it) }?.let { it.drop(1).toLong(16) shl 8 or 0xff }?.let { it to it }

  private fun styleOf(piece: Value): Style {
    val props = piece.field("props")
    val style = props.field("class").asText()?.let { styleOf(it, styles) } ?: Style()
    // `style: { ... }` is for what only the data knows: one color of its own.
    val own = props.field("style")
    return style.with(Style(background = hex(own.field("background").asText()), color = hex(own.field("color").asText()), borderColor = hex(own.field("borderColor").asText())))
  }

  /** `style: { width: "40%" }` */
  private fun share(piece: Value) = piece.field("props").field("style").field("width").asText()?.removeSuffix("%")?.toFloatOrNull()?.let { (it / 100).coerceIn(0f, 1f) }

  private fun font(name: String?) = name?.let { fonts[it] ?: if (it == "monospace") FontFamily.Monospace else null }
  private fun weight(style: Style) = style.weight?.let { FontWeight(it.toInt()) }
  private fun slant(style: Style) = style.italic?.let { if (it) FontStyle.Italic else FontStyle.Normal }
  private fun line(style: Style) = when (style.decoration) { "underline" -> TextDecoration.Underline; "through" -> TextDecoration.LineThrough; "none" -> TextDecoration.None; else -> null }

  private fun Words.with(own: Style) = Words(
    style.merge(TextStyle(
      color = own.color?.let(::color) ?: Color.Unspecified,
      fontSize = own.fontSize?.sp ?: style.fontSize,
      fontWeight = weight(own),
      fontStyle = slant(own),
      fontFamily = font(own.font),
      textDecoration = line(own),
      lineHeight = own.lineHeight?.em ?: style.lineHeight,
      textAlign = when (own.textAlign) { "center" -> TextAlign.Center; "end" -> TextAlign.End; "start" -> TextAlign.Start; else -> TextAlign.Unspecified },
    )),
    own.clamp?.toInt() ?: lines,
  )

  private fun run(calls: List<Value>) {
    for (call in calls) call.field("do").asText()?.let { onAct(it, call.field("with").items()) }
  }

  /** Words and spans as one text, so a line breaks where any text would. */
  private fun AnnotatedString.Builder.collect(piece: Value) {
    for (child in piece.field("children").items()) {
      val text = child.asText()
      if (text != null) {
        append(text)
        continue
      }
      val own = styleOf(child)
      pushStyle(SpanStyle(
        color = own.color?.let(::color) ?: Color.Unspecified,
        fontSize = own.fontSize?.sp ?: TextUnit.Unspecified,
        fontWeight = weight(own), fontStyle = slant(own), fontFamily = font(own.font), textDecoration = line(own),
        background = own.background?.let(::color) ?: Color.Unspecified,
      ))
      val calls = child.field("on").field("click").items()
      if (calls.isNotEmpty()) pushLink(LinkAnnotation.Clickable("act") { run(calls) })
      collect(child)
      if (calls.isNotEmpty()) pop()
      pop()
    }
  }

  /** Which sizes a piece got from its parent. Without one, a child that fills it would push it as big as the phone. */
  private data class Room(val wide: Boolean, val tall: Boolean)

  @Composable
  private fun Piece(piece: Value, given: Modifier, around: Words, room: Room) {
    piece.asText()?.let { text ->
      BasicText(text, given, around.style, overflow = TextOverflow.Ellipsis, maxLines = around.lines)
      return
    }
    val style = styleOf(piece)
    val words = around.with(style)
    val look = given.then(looks(piece, style))
    if (piece.field("tag").asText() == "img") return Picture(piece, look, style)
    val inside = Modifier.padding((style.paddingLeft ?: 0f).dp, (style.paddingTop ?: 0f).dp, (style.paddingRight ?: 0f).dp, (style.paddingBottom ?: 0f).dp)
    if (style.flow == true) {
      BasicText(buildAnnotatedString { collect(piece) }, look.then(inside), words.style, overflow = TextOverflow.Ellipsis, maxLines = words.lines)
      return
    }
    val (floating, children) = piece.field("children").items().partition { styleOf(it).floats == true }
    if (floating.isEmpty()) return Pieces(children, style, look.then(inside), words, room)
    Box(look, propagateMinConstraints = true) {
      Pieces(children, style, inside, words, room)
      // Each lies in a layer as big as this piece, so it can't make it bigger.
      for (child in floating) Box(Modifier.matchParentSize()) { Floating(child, words) }
    }
  }

  @Composable
  private fun BoxScope.Floating(child: Value, words: Words) {
    val own = styleOf(child)
    val across = own.left != null && own.right != null
    val down = own.top != null && own.bottom != null
    val corner = when {
      own.right != null && !across -> if (own.bottom != null && !down) Alignment.BottomEnd else Alignment.TopEnd
      own.bottom != null && !down -> Alignment.BottomStart
      else -> Alignment.TopStart
    }
    var place = Modifier.align(corner).offset(((if (corner == Alignment.TopEnd || corner == Alignment.BottomEnd) -(own.right ?: 0f) else own.left) ?: 0f).dp, ((if (corner == Alignment.BottomStart || corner == Alignment.BottomEnd) -(own.bottom ?: 0f) else own.top) ?: 0f).dp)
    if (across) place = place.fillMaxWidth()
    if (down) place = place.fillMaxHeight()
    // What lies on top gets the taps, not what's under it.
    if (across && down) place = place.clickable(interactionSource = null, indication = null) {}
    Piece(child, place, words, Room(wide = across || own.width != null, tall = down || own.height != null))
  }

  /** A picture fills its box; what sticks out is cut off, or with `data-fit: "whole"` it stays whole. */
  @Composable
  private fun Picture(piece: Value, look: Modifier, style: Style) {
    val props = piece.field("props")
    val image = props.field("src").asText()?.let(picture) ?: return Box(look) {}
    val sized = style.width != null && style.height != null
    val fit = if (props.field("data-fit").asText() == "whole" || !sized) ContentScale.Fit else ContentScale.Crop
    Image(image, props.field("alt").asText()?.ifEmpty { null }, look, contentScale = fit)
  }

  @OptIn(ExperimentalLayoutApi::class)
  @Composable
  private fun Pieces(children: List<Value>, style: Style, look: Modifier, words: Words, room: Room) {
    val gap = (style.gap ?: 0f).dp
    if (style.row != true) {
      val across = when (style.align) { "center" -> Alignment.CenterHorizontally; "end" -> Alignment.End; else -> Alignment.Start }
      val down = when (style.justify) {
        "between" -> Arrangement.SpaceBetween
        "center" -> Arrangement.spacedBy(gap, Alignment.CenterVertically)
        "end" -> Arrangement.spacedBy(gap, Alignment.Bottom)
        else -> Arrangement.spacedBy(gap)
      }
      val stretch = room.wide && (style.align ?: "stretch") == "stretch"
      Column(look, down, across) {
        for (child in children) {
          val own = styleOf(child)
          val sized = own.width != null || share(child) != null
          val grows = own.grow != null && room.tall && style.scroll != true
          var place: Modifier = Modifier
          if (grows) place = place.weight(own.grow ?: 1f)
          if (own.centered == true) place = place.align(Alignment.CenterHorizontally)
          own.maxWidth?.let { place = place.widthIn(max = it.dp) }
          if (stretch && !sized) place = place.fillMaxWidth()
          Piece(child, place, words, Room(wide = stretch || sized, tall = grows || own.height != null))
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
        for (child in children) {
          val own = styleOf(child)
          var place = Modifier.align(middle)
          own.grow?.let { place = place.weight(it) }
          own.maxWidth?.let { place = place.widthIn(max = it.dp) }
          Piece(child, place, words, Room(wide = own.grow != null || own.width != null, tall = own.height != null))
        }
      }
      return
    }
    // Without align-items every child is as tall as the row, but only a colored strip at its start shows it. The strip
    // lies in a layer as big as the row, because a Row can't know how tall it gets before it has asked every child.
    val strip = children.firstOrNull()?.takeIf { val own = styleOf(it); style.align == null && own.width != null && own.height == null }
    Box(look, propagateMinConstraints = true) {
      Row(Modifier, along, middle) {
        for (child in children) {
          val own = styleOf(child)
          if (child === strip) {
            Spacer(Modifier.width((own.width ?: 0f).dp))
            continue
          }
          var place: Modifier = own.grow?.let { Modifier.weight(it) } ?: Modifier
          own.maxWidth?.let { place = place.widthIn(max = it.dp) }
          Piece(child, place, words, Room(wide = own.grow != null || own.width != null, tall = own.height != null))
        }
      }
      if (strip != null) Box(Modifier.matchParentSize()) { Piece(strip, Modifier.fillMaxHeight(), words, Room(wide = true, tall = true)) }
    }
  }

  /** Everything about a piece except its children and the room around them. The order counts: what comes first is drawn around the rest. */
  @Composable
  private fun looks(piece: Value, style: Style): Modifier {
    val shape = RoundedCornerShape((style.radiusTopLeft ?: 0f).dp, (style.radiusTopRight ?: 0f).dp, (style.radiusBottomRight ?: 0f).dp, (style.radiusBottomLeft ?: 0f).dp)
    val props = piece.field("props")
    var look: Modifier = Modifier
    style.width?.let { look = look.requiredWidth(it.dp) }
    style.height?.let { look = look.requiredHeight(it.dp) }
    share(piece)?.let { look = look.fillMaxWidth(it) }
    if (style.minHeight != null || style.maxHeight != null) look = look.heightIn((style.minHeight ?: 0f).dp, style.maxHeight?.dp ?: Dp.Unspecified)
    val tag = piece.field("tag").asText()
    if (tag == "h1" || tag == "h2" || tag == "h3") look = look.semantics { heading() }
    props.field("aria-label").asText()?.let { name -> look = look.semantics { contentDescription = name } }
    val calls = piece.field("on").field("click").items()
    val disabled = props.field("disabled").truthy()
    val faded = (style.opacity ?: 1f) * if (disabled) 0.6f else 1f
    if (faded < 1f) look = look.graphicsLayer { alpha = faded }
    style.shadowColor?.let { shades ->
      val shadow = color(shades)
      look = look.drawBehind { translate((style.shadowX ?: 0f).dp.toPx(), (style.shadowY ?: 0f).dp.toPx()) { drawOutline(shape.createOutline(size, layoutDirection, this), shadow) } }
    }
    if (style.clip == true || calls.isNotEmpty() || tag == "img") look = look.clip(shape)
    if (calls.isNotEmpty()) look = look.clickable(enabled = !disabled, role = Role.Button) { run(calls) }
    style.background?.let { look = look.background(color(it), shape) }
    val line = style.borderWidth ?: 0f
    if (line > 0 && style.borderColor != null) look = look.border(line.dp, color(style.borderColor), shape).padding(line.dp)
    if (style.scroll == true) look = look.verticalScroll(rememberScrollState())
    return look
  }
}
