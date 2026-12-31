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

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.EaseOut
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.PointMode
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.BitmapPainter
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.BaselineShift
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlin.coroutines.coroutineContext

/** Where everything that scrolls is, and what the app wants to have in the window. */
class Places {
  enum class Spot { TOP, MIDDLE, /** It only moves as far as it takes to see all of it. */ NEAR }
  internal class Wanted(val id: String, val spot: Spot)

  /** Something that scrolls: how far, and the window it scrolls in. */
  internal class Part {
    val scroll = ScrollState(0)
    var window: LayoutCoordinates? = null
  }

  private val parts = mutableMapOf<String, Part>()
  internal var wanted by mutableStateOf<Wanted?>(null)
  internal var box by mutableStateOf<String?>(null)
  internal var rewrite by mutableStateOf<Pair<String, (TextFieldValue) -> TextFieldValue?>?>(null)

  internal fun part(place: String) = parts.getOrPut(place) { Part() }

  /** What scrolls in this place starts at its top again. */
  fun top(place: String) { parts[place]?.scroll?.let { it.dispatchRawDelta(-it.value.toFloat()) } }

  /** Brings the piece with this `id` into its window, as soon as it's there. */
  fun show(id: String, spot: Spot) { wanted = Wanted(id, spot) }

  /** Puts the cursor in the text box with this name, as soon as it's there. */
  fun focus(name: String) { box = name }

  /** Changes the text and what's selected in the text box with this name; [how] answers null to leave it. */
  fun rewrite(name: String, how: (TextFieldValue) -> TextFieldValue?) { rewrite = name to how }

  /** Something else is in here now, with the same names for its places. */
  fun clear() {
    parts.keys.forEach(::top)
    wanted = null
    box = null
    rewrite = null
  }
}

/**
 * Draws a translated screen with Jetpack Compose. Every piece becomes a real Compose element; there is no web page anywhere.
 *
 * `fonts` are the ones the screen's CSS names, `picture` is what's behind an address or null while it isn't here (yet).
 * Keep `places` as long as the app.
 */
class Screen(
  private val styles: List<Rule>,
  private val dark: Boolean,
  private val fonts: Map<String, FontFamily>,
  private val picture: (String) -> ImageBitmap?,
  /** The file behind an address whose picture moves. */
  private val moving: (String) -> ByteArray? = { null },
  /** What a copied web page becomes in a text box with `data-paste: "page"`. */
  private val pasted: ((String) -> String?)? = null,
  /** For a picture of the screen: nothing moves, everything is where it ends up. */
  private val still: Boolean = false,
  private val places: Places = Places(),
  private val onAct: (String, List<Value>) -> Unit,
) {
  private companion object {
    const val LETTER_MS = 45L
    const val WAVE_LETTER_MS = 30L
    const val WAVE_MS = 600L
    const val RISE_MS = 280
    /** Dots of a picture that moves; more would fill the memory. */
    const val MOVING_MOST = 1024
  }

  /** What a piece takes over from the ones around it: how text looks, and the part it scrolls in. */
  @Immutable
  private data class Words(val style: TextStyle, val lines: Int, val part: Places.Part? = null)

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

  /** `now` says whether a finger is on it; see `styleOf` in Style.kt. */
  private fun styleOf(piece: Value, now: Set<String> = emptySet()): Style {
    val props = piece.field("props")
    val style = props.field("class").asText()?.let { styleOf(it, styles, now) } ?: Style()
    // `style: { ... }` is for what only the data knows: a color or a size of its own.
    val own = props.field("style")
    return style.with(Style(width = rem(own.field("width").asText()), height = rem(own.field("height").asText()), background = hex(own.field("background").asText()), color = hex(own.field("color").asText()), borderColor = hex(own.field("borderColor").asText())))
  }

  /** "1.5rem" in dp. */
  private fun rem(text: String?) = text?.takeIf { it.endsWith("rem") }?.dropLast(3)?.toFloatOrNull()?.takeIf { it.isFinite() && it >= 0 }?.let { it * 16 }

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
      letterSpacing = own.letterSpacing?.em ?: style.letterSpacing,
      textAlign = when (own.textAlign) { "center" -> TextAlign.Center; "end" -> TextAlign.End; "start" -> TextAlign.Start; else -> TextAlign.Unspecified },
    )),
    own.clamp?.toInt() ?: lines,
    part,
  )

  private fun run(calls: List<Value>, vararg typed: Value) {
    for (call in calls) call.field("do").asText()?.let { onAct(it, call.field("with").items() + typed) }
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

  /** Letters that hang together, as in Arabic, can't be moved apart. */
  private fun hangs(text: String) = text.any { it in '\u0590'..'\u08ff' || it in '\ufb1d'..'\ufefc' }
  private fun TextStyle.forText(text: String) = if (hangs(text)) copy(letterSpacing = TextUnit.Unspecified) else this

  /** Which sizes a piece got from its parent. Without one, a child that fills it would push it as big as the phone. */
  private data class Room(val wide: Boolean, val tall: Boolean)

  /** A piece that says it never changes, so Compose leaves alone what looks the same as before: after a tap most of the screen does. */
  @Immutable
  private data class Same(val piece: Value)

  @Composable
  private fun Piece(piece: Value, given: Modifier, around: Words, room: Room) = Piece(Same(piece), given, around, room)

  @Composable
  private fun Piece(same: Same, given: Modifier, around: Words, room: Room) {
    val piece = same.piece
    piece.asText()?.let { text ->
      BasicText(text, if (isSign(text)) given.clearAndSetSemantics {} else given, around.style.forText(text), overflow = TextOverflow.Ellipsis, maxLines = around.lines)
      return
    }
    val touch = remember { MutableInteractionSource() }
    val pressed by touch.collectIsPressedAsState()
    // There's no mouse, so what happens under one happens under a finger.
    val style = styleOf(piece, if (pressed) setOf("hover", "active") else emptySet())
    val scrolls = if (style.scroll == true || style.swipe == true) partOf(piece) else null
    val words = around.with(style).let { if (style.scroll == true) it.copy(part = scrolls) else it }
    val look = given.then(shown(piece, around.part)).then(looks(piece, style, touch, scrolls))
    if (piece.field("tag").asText() == "img") return Picture(piece, look, style)
    if (piece.field("tag").asText() in setOf("input", "textarea")) return TextBox(piece, look, style, words)
    val inside = Modifier.padding((style.paddingLeft ?: 0f).dp, (style.paddingTop ?: 0f).dp, (style.paddingRight ?: 0f).dp, (style.paddingBottom ?: 0f).dp)
    if (style.flow == true) {
      val text = buildAnnotatedString { collect(piece) }
      BasicText(text, look.then(inside), words.style.forText(text.text), overflow = TextOverflow.Ellipsis, maxLines = words.lines)
      return
    }
    val (floating, children) = piece.field("children").items().partition { styleOf(it).floats == true }
    val types = piece.field("props").field("data-enter").asText() == "type"
    if (floating.isEmpty()) return Pieces(children, style, look.then(inside), words, room, types)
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
    // What lies on top gets the taps, not what's under it. Confetti is only for the eye.
    if (across && down && child.field("props").field("data-enter").asText() != "confetti") place = place.clickable(interactionSource = null, indication = null) {}
    Piece(child, place, words, Room(wide = across || own.width != null, tall = down || own.height != null))
  }

  /**
   * `data-enter="type"`: a text that types itself when it comes on the screen, and then goes up and down once like a
   * wave. Without movement, on a phone set to that, it's just there. It has its whole size from the start.
   */
  @Composable
  private fun TypingText(text: String, words: Words) {
    var passed by remember(text) { mutableStateOf(if (still) Long.MAX_VALUE else 0L) }
    val letters = remember(text) { text.codePoints().toArray().runningFold(0) { at, letter -> at + Character.charCount(letter) } }
    // Letters that hang together, as in Arabic, stay where they are.
    val waves = remember(text) { !hangs(text) }
    val typed = LETTER_MS * (letters.size - 1)
    val end = typed + if (waves) WAVE_LETTER_MS * letters.size + WAVE_MS else 0L
    LaunchedEffect(text) {
      if (coroutineContext[MotionDurationScale]?.scaleFactor == 0f) passed = Long.MAX_VALUE
      val from = withFrameMillis { it }
      while (passed < end) withFrameMillis { passed = maxOf(passed, it - from) }
    }
    val shown = buildAnnotatedString {
      append(text)
      if (passed >= end) return@buildAnnotatedString
      val here = (passed / LETTER_MS).toInt().coerceAtMost(letters.size - 1)
      addStyle(SpanStyle(color = Color.Transparent), letters[here], text.length)
      if (waves && passed > typed) for (at in 0 until letters.size - 1) {
        val share = (passed - typed - WAVE_LETTER_MS * at) / WAVE_MS.toFloat()
        val up = if (share <= 0f || share >= 1f) 0f else if (share < 0.4f) EaseOut.transform(share / 0.4f) else 1f - EaseOut.transform((share - 0.4f) / 0.6f)
        if (up > 0f) addStyle(SpanStyle(baselineShift = BaselineShift(0.15f * up)), letters[at], letters[at + 1])
      }
    }
    BasicText(shown, Modifier.semantics { contentDescription = text }, words.style.forText(text), overflow = TextOverflow.Ellipsis, maxLines = words.lines)
  }

  /** A text box. What's typed goes along as the last value of what it does, and behind it what's before the cursor when that changed. */
  @Composable
  private fun TextBox(piece: Value, look: Modifier, style: Style, words: Words) {
    val props = piece.field("props")
    val value = props.field("value").asText().orEmpty()
    // What's typed stays while the screen is drawn again; the screen only changes it by giving another value.
    var typed by remember(props.field("name").asText()) { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
    var given by remember(props.field("name").asText()) { mutableStateOf(value) }
    // What was typed and hasn't come back yet. Someone who types on is ahead of the screen, and its late answers
    // to the letters before must not take the newer ones away.
    val underway = remember(props.field("name").asText()) { ArrayDeque<String>() }
    if (value != given) {
      given = value
      val answers = underway.indexOf(value)
      if (answers >= 0) repeat(answers + 1) { underway.removeFirst() }
      // The last word is the screen's, also when its own idea crossed with a letter.
      if ((answers < 0 || underway.isEmpty()) && value != typed.text) typed = TextFieldValue(value, TextRange(value.length))
    }
    val cursor = remember { FocusRequester() }
    val called = places.box != null && places.box == props.field("name").asText()
    LaunchedEffect(called) {
      if (!called) return@LaunchedEffect
      cursor.requestFocus()
      places.box = null
    }
    val say = { name: String ->
      val before = if (name == "input") arrayOf(Value.Text(typed.text.take(typed.selection.max))) else emptyArray()
      run(piece.field("on").field(name).items(), Value.Text(typed.text), *before)
    }
    val rewrite = places.rewrite?.takeIf { it.first == props.field("name").asText() }
    LaunchedEffect(rewrite) {
      if (rewrite == null) return@LaunchedEffect
      places.rewrite = null
      val next = rewrite.second(typed) ?: return@LaunchedEffect
      typed = next
      underway.addLast(next.text)
      say("input")
      cursor.requestFocus()
    }
    val most = props.field("maxlength").asText()?.toIntOrNull() ?: (props.field("maxlength") as? Value.Number)?.number?.toInt() ?: Int.MAX_VALUE
    val one = piece.field("tag").asText() == "input"
    val type = props.field("type").asText()
    val inside = Modifier.padding((style.paddingLeft ?: 0f).dp, (style.paddingTop ?: 0f).dp, (style.paddingRight ?: 0f).dp, (style.paddingBottom ?: 0f).dp)
    val phone = LocalClipboard.current
    val clipboard = remember(phone) { pasted?.takeIf { props.field("data-paste").asText() == "page" }?.let { PagesAsText(phone, it) } ?: phone }
    CompositionLocalProvider(LocalClipboard provides clipboard) { BasicTextField(
      typed,
      { next ->
        val changed = next.text != typed.text
        val moved = next.selection != typed.selection
        if (next.text.length <= most || next.text.length < typed.text.length) {
          typed = next
          if (changed) {
            underway.addLast(next.text)
            say("input")
          }
          if (moved) run(piece.field("on").field("select").items(), Value.Text(next.text.substring(next.selection.min, next.selection.max)))
        }
      },
      look.focusRequester(cursor), enabled = !props.field("disabled").truthy(), readOnly = props.field("readonly").truthy(), textStyle = words.style, singleLine = one,
      keyboardOptions = KeyboardOptions(
        keyboardType = when (type) { "password" -> KeyboardType.Password; "email" -> KeyboardType.Email; "number" -> KeyboardType.Number; else -> KeyboardType.Text },
        imeAction = if (!one) ImeAction.Default else if (type == "search") ImeAction.Search else ImeAction.Done,
      ),
      keyboardActions = KeyboardActions(onSearch = { say("enter") }, onDone = { say("enter") }),
      visualTransformation = if (type == "password") PasswordVisualTransformation() else VisualTransformation.None,
      cursorBrush = SolidColor(words.style.color),
      decorationBox = { field ->
        Box(inside, contentAlignment = if (one) Alignment.CenterStart else Alignment.TopStart) {
          if (typed.text.isEmpty()) BasicText(props.field("placeholder").asText().orEmpty(), style = words.style.copy(color = words.style.color.copy(alpha = 0.65f)), maxLines = if (one) 1 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)
          field()
        }
      },
    ) }
  }

  /**
   * A picture fills its box; what sticks out is cut off, or with `data-fit: "whole"` it stays whole. Where nothing may move,
   * one with a name for it in `data-gif` has a button that plays it.
   */
  @Composable
  private fun Picture(piece: Value, look: Modifier, style: Style) {
    val props = piece.field("props")
    val image = props.field("src").asText()?.let(picture) ?: return Box(look) {}
    val sized = style.width != null && style.height != null
    val fit = if (props.field("data-fit").asText() == "whole" || !sized) ContentScale.Fit else ContentScale.Crop
    val alt = props.field("alt").asText()?.ifEmpty { null }
    val movie = props.field("src").asText()?.takeIf { !still }?.let(moving) ?: return Image(image, alt, look, contentScale = fit)
    val moves = mayMove()
    var plays by remember(movie, moves) { mutableStateOf(moves) }
    // Far down a long page they'd all move at once, so only the ones in view do.
    var seen by remember { mutableStateOf(false) }
    val whole = Size(image.width.toFloat(), image.height.toFloat())
    val painter = (if (plays && seen) movingPainter(movie, MOVING_MOST, whole) else null) ?: remember(image) { BitmapPainter(image) }
    val watched = Modifier.onGloballyPositioned { seen = !it.boundsInWindow().isEmpty }
    val button = props.field("data-gif").asText()?.takeIf { !moves } ?: return Image(painter, alt, watched.then(look), contentScale = fit)
    Box(look, propagateMinConstraints = true) {
      Image(painter, alt, watched, contentScale = fit)
      Box(Modifier.matchParentSize(), contentAlignment = Alignment.BottomStart) {
        val badge = Modifier.padding(8.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xE624364A)).clickable { plays = !plays }
        BasicText("GIF", badge.semantics { contentDescription = button; selected = plays }.padding(horizontal = 14.dp, vertical = 14.dp), style = TextStyle(color = Color.White, fontWeight = FontWeight.Bold))
      }
    }
  }

  @OptIn(ExperimentalLayoutApi::class)
  @Composable
  private fun Pieces(children: List<Value>, style: Style, look: Modifier, words: Words, room: Room, types: Boolean = false) {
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
          if (types && child.asText() != null) {
            TypingText(child.asText()!!, words)
            continue
          }
          val own = styleOf(child)
          val sized = own.width != null || share(child) != null
          val grows = own.grow != null && room.tall && style.scroll != true
          var place: Modifier = Modifier
          if (grows) place = place.weight(own.grow ?: 1f)
          // What scrolls makes room for what stands under it, like in CSS.
          else if (own.scroll == true && style.scroll != true) place = place.weight(1f, fill = false)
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
          own.grow?.let { place = place.weight(it, fill = room.wide) }
          own.maxWidth?.let { place = place.widthIn(max = it.dp) }
          Piece(child, place, words, Room(wide = (own.grow != null && room.wide) || own.width != null, tall = own.height != null))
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
          var place: Modifier = own.grow?.let { Modifier.weight(it, fill = room.wide) } ?: Modifier
          own.maxWidth?.let { place = place.widthIn(max = it.dp) }
          Piece(child, place, words, Room(wide = (own.grow != null && room.wide) || own.width != null, tall = own.height != null))
        }
      }
      if (strip != null) Box(Modifier.matchParentSize()) { Piece(strip, Modifier.fillMaxHeight(), words, Room(wide = true, tall = true)) }
    }
  }

  /** A part that scrolls can say what's in it with `data-place`. Something else in it starts at the top, and it's still where it was when it comes back. */
  @Composable
  private fun partOf(piece: Value): Places.Part {
    val place = piece.field("props").field("data-place").asText()
    return remember(place) { if (place == null) Places.Part() else places.part(place) }
  }

  /** Brings a piece with an `id` into the window when the app wants to see it. */
  @Composable
  private fun shown(piece: Value, part: Places.Part?): Modifier {
    val id = piece.field("props").field("id").asText()
    if (id == null || part == null) return Modifier
    val here = remember { arrayOfNulls<LayoutCoordinates>(1) }
    val wanted = places.wanted?.takeIf { it.id == id }
    LaunchedEffect(wanted) {
      if (wanted == null) return@LaunchedEffect
      // What came along with it is laid out first.
      repeat(2) { withFrameMillis {} }
      val window = part.window?.takeIf { it.isAttached } ?: return@LaunchedEffect
      val own = here[0]?.takeIf { it.isAttached } ?: return@LaunchedEffect
      val top = window.localPositionOf(own, Offset.Zero).y
      val space = (window.size.height - own.size.height).coerceAtLeast(0).toFloat()
      val at = when (wanted.spot) { Places.Spot.TOP -> 0f; Places.Spot.MIDDLE -> space / 2; Places.Spot.NEAR -> top.coerceIn(0f, space) }
      places.wanted = null
      part.scroll.scrollBy(top - at)
    }
    return Modifier.onGloballyPositioned { here[0] = it }
  }

  /** Only letters of an icon font: nothing to read out loud. */
  private fun isSign(text: String) = text.isNotEmpty() && text.all { it in '\uE000'..'\uF8FF' }

  /** Everything about a piece except its children and the room around them. The order counts: what comes first is drawn around the rest. */
  @Composable
  private fun looks(piece: Value, style: Style, touch: MutableInteractionSource, part: Places.Part?): Modifier {
    val shape = RoundedCornerShape((style.radiusTopLeft ?: 0f).dp, (style.radiusTopRight ?: 0f).dp, (style.radiusBottomRight ?: 0f).dp, (style.radiusBottomLeft ?: 0f).dp)
    val props = piece.field("props")
    var look: Modifier = Modifier
    style.width?.let { look = look.requiredWidth(it.dp) }
    style.height?.let { look = look.requiredHeight(it.dp) }
    share(piece)?.let { look = look.fillMaxWidth(it) }
    if (style.minHeight != null || style.maxHeight != null) look = look.heightIn((style.minHeight ?: 0f).dp, style.maxHeight?.dp ?: Dp.Unspecified)
    val (tilt, lift) = (style.tilt ?: 0f) to (style.lift ?: 0f)
    if (props.field("data-enter").asText() == "rise") {
      // From below the screen up to where it belongs.
      val below = remember { Animatable(if (still) 0f else 1f) }
      LaunchedEffect(Unit) { below.animateTo(0f, tween(RISE_MS, easing = EaseOut)) }
      look = look.graphicsLayer { translationY = below.value * size.height }
    }
    Falling.named(props.field("data-enter").asText())?.let { look = look.then(falling(it.balls, props.field("data-colors").asText().orEmpty())) }
    if (tilt != 0f || lift != 0f) look = look.graphicsLayer { rotationZ = tilt; translationY = lift.dp.toPx() }
    val tag = piece.field("tag").asText()
    if (tag == "h1" || tag == "h2" || tag == "h3") look = look.semantics { heading() }
    props.field("aria-label").asText()?.let { name -> look = look.semantics { contentDescription = name } }
    val calls = piece.field("on").field("click").items()
    val disabled = props.field("disabled").truthy()
    val faded = (style.opacity ?: 1f) * if (disabled) 0.6f else 1f
    if (faded < 1f) look = look.graphicsLayer { alpha = faded }
    style.shadowColor?.let { shades ->
      val shadow = color(shades)
      val blur = style.shadowBlur ?: 0f
      look = if (blur > 0f) look.dropShadow(shape, Shadow(radius = blur.dp, color = shadow, offset = DpOffset((style.shadowX ?: 0f).dp, (style.shadowY ?: 0f).dp)))
      else look.drawBehind { translate((style.shadowX ?: 0f).dp.toPx(), (style.shadowY ?: 0f).dp.toPx()) { drawOutline(shape.createOutline(size, layoutDirection, this), shadow) } }
    }
    val held = piece.field("on").field("contextmenu").items()
    if (style.clip == true || calls.isNotEmpty() || tag == "img") look = look.clip(shape)
    // A long press is what the right mouse button is on a computer.
    val hold = if (held.isEmpty()) null else ({ run(held) })
    if (calls.isNotEmpty() || hold != null) look = look.combinedClickable(touch, indication = null, enabled = !disabled, role = if (tag == "button") Role.Button else null, onLongClick = hold) { run(calls) }
    style.background?.let { look = look.background(color(it), shape) }
    look = look.then(paper(style))
    val line = style.borderWidth ?: 0f
    val drawn = line > 0 && style.borderColor != null
    if (style.edge == null) {
      if (drawn && style.dashed == true) look = look.drawBehind { dashed(shape, line.dp.toPx(), color(style.borderColor!!)) }
      else if (drawn) look = look.border(line.dp, color(style.borderColor!!), shape)
      if (drawn) look = look.padding(line.dp)
    } else {
      val edge = (style.edgeWidth ?: 0f).dp
      look = look.drawBehind { edge(style, shape) }.padding(
        start = if (style.edge == "left") edge else line.dp, top = if (style.edge == "top") edge else line.dp,
        end = if (style.edge == "right") edge else line.dp, bottom = if (style.edge == "bottom") edge else line.dp,
      )
    }
    if (part != null) {
      look = look.onGloballyPositioned { part.window = it }
      look = if (style.swipe == true) look.horizontalScroll(part.scroll) else look.verticalScroll(part.scroll)
    }
    return look
  }

  /** Things that fly up or fall down in a piece. Without movement there's no confetti, and the balls just lie there. */
  @Composable
  private fun falling(balls: Boolean, all: String): Modifier {
    val colors = remember(all) { all.split(" ").mapNotNull(::hex).map(::color) }
    val falling = remember { Falling(balls) }
    var step by remember { mutableStateOf(if (!still) 0 else if (balls) falling.lasts else -1) }
    LaunchedEffect(Unit) {
      if (step != 0) return@LaunchedEffect
      if (coroutineContext[MotionDurationScale]?.scaleFactor == 0f) { step = if (balls) falling.lasts else -1; return@LaunchedEffect }
      val from = withFrameMillis { it }
      while (step < falling.lasts) withFrameMillis { step = ((it - from) * Falling.STEPS / 1000).toInt().coerceAtMost(falling.lasts) }
    }
    return Modifier.drawWithContent {
      drawContent()
      if (colors.isEmpty() || step < 0) return@drawWithContent
      falling.goOn(size.width / density, size.height / density, step)
      falling.bits.forEachIndexed { index, bit ->
        val color = colors[index % colors.size]
        val half = bit.size.dp.toPx()
        val middle = Offset(bit.x.dp.toPx(), bit.y.dp.toPx())
        if (balls) drawCircle(color, half, middle)
        else drawRect(color, middle - Offset(half, half * 0.7f), Size(half * 2, half * 1.4f), alpha = 1f - step / falling.lasts.toFloat())
      }
    }
  }

  /** Ruled or dotted paper, inside the border. */
  private fun paper(style: Style): Modifier {
    val rules = style.ruleColor?.let(::color)
    val dots = style.dotColor?.let(::color)
    if (rules == null && dots == null) return Modifier
    return Modifier.drawBehind {
      val border = (style.borderWidth ?: 0f).dp.toPx()
      val rule = (style.ruleGap ?: 0f).dp.toPx()
      if (rules != null && rule > 0f) {
        val tall = (style.ruleWidth ?: 1f).dp.toPx()
        var y = border + rule - tall * 1.5f
        while (y < size.height - border) {
          drawRect(rules, Offset(border, y), Size(size.width - border * 2, tall))
          y += rule
        }
      }
      val gap = (style.dotGap ?: 0f).dp.toPx()
      if (dots != null && gap > 0f) {
        val points = (0..(size.height / gap).toInt()).flatMap { row -> (0..(size.width / gap).toInt()).map { Offset((it + 0.5f) * gap, (row + 0.5f) * gap) } }
        drawPoints(points, PointMode.Points, dots, (style.dotSize ?: 1f).dp.toPx(), StrokeCap.Round)
      }
    }
  }

  private fun DrawScope.dashed(shape: RoundedCornerShape, line: Float, color: Color) {
    val inside = Size(size.width - line, size.height - line)
    translate(line / 2, line / 2) {
      drawOutline(shape.createOutline(inside, layoutDirection, this), color, style = Stroke(line, pathEffect = PathEffect.dashPathEffect(floatArrayOf(line * 3, line * 2))))
    }
  }

  /** A box with one side of its own: "left" is where the text starts. The border ends where that side begins, on the line from the outer corner to the inner one. */
  private fun DrawScope.edge(style: Style, shape: RoundedCornerShape) {
    val line = (style.borderWidth ?: 0f).dp.toPx()
    val wide = (style.edgeWidth ?: 0f).dp.toPx()
    val color = color(style.edgeColor ?: return)
    style.borderColor?.takeIf { line > 0f }?.let { shades ->
      if (style.dashed == true) dashed(shape, line, color(shades))
      else translate(line / 2, line / 2) { drawOutline(shape.createOutline(Size(size.width - line, size.height - line), layoutDirection, this), color(shades), style = Stroke(line)) }
    }
    if (style.edge == "right") {
      val x = if (layoutDirection == LayoutDirection.Rtl) wide / 2 else size.width - wide / 2
      drawLine(color, Offset(x, 0f), Offset(x, size.height), wide, pathEffect = if (style.edgeDashed == true) PathEffect.dashPathEffect(floatArrayOf(wide * 2, wide)) else null)
      return
    }
    if (style.edge != "left") {
      val y = if (style.edge == "top") wide / 2 else size.height - wide / 2
      val dash = if (style.edgeDashed == true) PathEffect.dashPathEffect(floatArrayOf(wide * 2, wide)) else null
      drawLine(color, Offset(0f, y), Offset(size.width, y), wide, pathEffect = dash)
      return
    }
    val right = layoutDirection == LayoutDirection.Rtl
    val whole = Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@edge)) }
    val round = { radius: Float?, across: Float, along: Float -> CornerRadius(((radius ?: 0f).dp.toPx() - across).coerceAtLeast(0f), ((radius ?: 0f).dp.toPx() - along).coerceAtLeast(0f)) }
    val (top, bottom) = round(style.radiusTopLeft, wide, line) to round(style.radiusBottomLeft, wide, line)
    val inside = Path().apply {
      addRoundRect(
        if (right) RoundRect(0f, line, size.width - wide, size.height - line, topRightCornerRadius = top, bottomRightCornerRadius = bottom)
        else RoundRect(wide, line, size.width, size.height - line, topLeftCornerRadius = top, bottomLeftCornerRadius = bottom),
      )
    }
    // Everything on the side's part of the two corners; the inside is cut out of it.
    val far = maxOf(wide, (style.radiusTopLeft ?: 0f).dp.toPx(), (style.radiusBottomLeft ?: 0f).dp.toPx())
    val x = { at: Float -> if (right) size.width - at else at }
    val slope = line / wide
    val part = Path().apply {
      moveTo(x(0f), 0f)
      lineTo(x(far), far * slope)
      lineTo(x(far), size.height - far * slope)
      lineTo(x(0f), size.height)
      close()
    }
    drawPath(Path.combine(PathOperation.Intersect, Path.combine(PathOperation.Difference, whole, inside), part), color)
  }
}
