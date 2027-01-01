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

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor

/** One function for each thing a screen's JavaScript can do; the same list as runtime/rust/src/js.rs. */
object Js {
  fun missing(): Value = Value.Missing
  fun nothing(): Value = Value.Null
  fun yes(): Value = Value.Bool(true)
  fun no(): Value = Value.Bool(false)
  fun text(value: String): Value = Value.Text(value)
  fun number(value: Double): Value = Value.Number(value)
  fun list(vararg items: Value): Value = Value.List(items.toList())
  fun obj(vararg entries: Pair<String, Value>): Value = Value.Object(linkedMapOf(*entries))

  private fun isSpace(char: Char) = char in '\u0009'..'\u000d' || char in '\u2000'..'\u200a' ||
    char in " \u00a0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff"

  fun numberText(number: Double): String {
    if (number.isNaN()) return "NaN"
    if (number.isInfinite()) return if (number > 0) "Infinity" else "-Infinity"
    if (number == 0.0) return "0"
    val exact = java.math.BigDecimal(abs(number).toString()).stripTrailingZeros()
    val digits = exact.unscaledValue().toString()
    val power = digits.length - exact.scale() - 1
    val plain = when {
      power !in -6..20 -> {
        val rest = if (digits.length > 1) ".${digits.substring(1)}" else ""
        "${digits[0]}${rest}e${if (power > 0) "+" else ""}$power"
      }
      else -> exact.toPlainString()
    }
    return if (number < 0) "-$plain" else plain
  }

  private fun string(value: Value): String = when (value) {
    Value.Missing -> "undefined"
    Value.Null -> "null"
    is Value.Bool -> value.yes.toString()
    is Value.Number -> numberText(value.number)
    is Value.Text -> value.text
    is Value.List -> joined(value.list, ",")
    is Value.Object -> "[object Object]"
  }

  private fun joined(items: List<Value>, between: String) =
    items.joinToString(between) { if (it == Value.Missing || it == Value.Null) "" else string(it) }

  private fun float(value: Value): Double = when (value) {
    Value.Missing, is Value.Object -> Double.NaN
    Value.Null -> 0.0
    is Value.Bool -> if (value.yes) 1.0 else 0.0
    is Value.Number -> value.number
    is Value.Text, is Value.List -> parsed(string(value))
  }

  private fun parsed(given: String): Double {
    val text = given.trim(::isSpace)
    return when {
      text.isEmpty() -> 0.0
      text == "Infinity" || text == "+Infinity" -> Double.POSITIVE_INFINITY
      text == "-Infinity" -> Double.NEGATIVE_INFINITY
      // Kotlin also reads "1f" and "NaN"; JavaScript doesn't.
      text.all { it in "0123456789+-.eE" } -> text.toDoubleOrNull() ?: Double.NaN
      else -> Double.NaN
    }
  }

  fun toText(value: Value): Value = text(string(value))
  fun toNumber(value: Value): Value = number(float(value))
  fun isTruthy(value: Value): Value = Value.Bool(value.truthy())
  fun isEmpty(value: Value): Value = Value.Bool(value == Value.Missing || value == Value.Null)
  fun glue(parts: Value): Value = text(parts.items().joinToString("") { string(it) })

  private fun wordy(value: Value) = value is Value.Text || value is Value.List || value is Value.Object
  fun add(left: Value, right: Value): Value =
    if (wordy(left) || wordy(right)) text(string(left) + string(right)) else number(float(left) + float(right))
  fun subtract(left: Value, right: Value): Value = number(float(left) - float(right))
  fun multiply(left: Value, right: Value): Value = number(float(left) * float(right))
  fun divide(left: Value, right: Value): Value = number(float(left) / float(right))
  fun remainder(left: Value, right: Value): Value = number(float(left) % float(right))
  fun negative(value: Value): Value = number(-float(value))

  /** Below zero, zero or above zero; null when the two can't be compared (NaN). */
  private fun order(left: Value, right: Value): Int? {
    if (wordy(left) && wordy(right)) return string(left).compareTo(string(right))
    val (first, second) = float(left) to float(right)
    return if (first < second) -1 else if (first > second) 1 else if (first == second) 0 else null
  }
  fun less(left: Value, right: Value): Value = Value.Bool(order(left, right)?.let { it < 0 } ?: false)
  fun lessOrSame(left: Value, right: Value): Value = Value.Bool(order(left, right)?.let { it <= 0 } ?: false)
  fun more(left: Value, right: Value): Value = Value.Bool(order(left, right)?.let { it > 0 } ?: false)
  fun moreOrSame(left: Value, right: Value): Value = Value.Bool(order(left, right)?.let { it >= 0 } ?: false)

  private fun identical(left: Value, right: Value): Boolean = when {
    left is Value.Number && right is Value.Number -> left.number == right.number
    // As in JavaScript, two lists with the same things in them are still two lists.
    left is Value.List || left is Value.Object -> left === right
    else -> left == right
  }
  fun same(left: Value, right: Value): Value = Value.Bool(identical(left, right))
  fun different(left: Value, right: Value): Value = Value.Bool(!identical(left, right))
  fun not(value: Value): Value = Value.Bool(!value.truthy())
  fun both(left: Value, right: () -> Value): Value = if (left.truthy()) right() else left
  fun either(left: Value, right: () -> Value): Value = if (left.truthy()) left else right()
  fun fallback(left: Value, right: () -> Value): Value = if (left == Value.Missing || left == Value.Null) right() else left

  private fun position(key: Value): Int? = when (key) {
    is Value.Number -> key.number.toInt().takeIf { it >= 0 && it.toDouble() == key.number }
    is Value.Text -> key.text.takeIf { text -> text.isNotEmpty() && text.all { it in '0'..'9' } }?.toIntOrNull()
    else -> null
  }

  /** value.key and value[key]. JavaScript stops when value is null; an app shouldn't, so here it's undefined. */
  fun get(value: Value, key: Value): Value {
    val length = key.asText() == "length"
    return when (value) {
      is Value.Object -> value.field(string(key))
      is Value.List -> if (length) number(value.list.size.toDouble()) else position(key)?.let(value.list::getOrNull) ?: Value.Missing
      is Value.Text -> if (length) number(value.text.length.toDouble()) else position(key)?.let(value.text::getOrNull)?.let { text(it.toString()) } ?: Value.Missing
      else -> Value.Missing
    }
  }

  fun merge(left: Value, right: Value): Value =
    Value.Object((left as? Value.Object)?.fields.orEmpty() + (right as? Value.Object)?.fields.orEmpty())

  private fun letters(text: String): List<Value> = text.codePoints().toArray().map { text(String(Character.toChars(it))) }
  fun spread(left: Value, right: Value): Value =
    Value.List(left.items() + if (right is Value.Text) letters(right.text) else right.items())
  fun concat(left: Value, right: Value): Value = when {
    left is Value.List && right is Value.List -> spread(left, right)
    left is Value.List -> Value.List(left.list + listOf(right))
    else -> text(string(left) + string(right))
  }

  private fun at(index: Int) = number(index.toDouble())
  fun map(items: Value, make: (Value, Value) -> Value): Value = Value.List(items.items().mapIndexed { index, item -> make(item, at(index)) })
  fun filter(items: Value, keep: (Value, Value) -> Value): Value = Value.List(items.items().filterIndexed { index, item -> keep(item, at(index)).truthy() })
  fun find(items: Value, wanted: (Value, Value) -> Value): Value =
    items.items().withIndex().firstOrNull { (index, item) -> wanted(item, at(index)).truthy() }?.value ?: Value.Missing
  fun some(items: Value, test: (Value, Value) -> Value): Value = Value.Bool(items.items().withIndex().any { (index, item) -> test(item, at(index)).truthy() })
  fun every(items: Value, test: (Value, Value) -> Value): Value = Value.Bool(items.items().withIndex().all { (index, item) -> test(item, at(index)).truthy() })

  /** Where slice starts and ends in something this long. */
  private fun range(length: Int, from: Value, to: Value): Pair<Int, Int> {
    fun spot(value: Value, otherwise: Int): Int {
      if (value == Value.Missing) return otherwise
      val given = float(value)
      val whole = if (given.isNaN()) 0.0 else if (given < 0) ceil(given) else floor(given)
      return (if (whole < 0) whole + length else whole).coerceIn(0.0, length.toDouble()).toInt()
    }
    val start = spot(from, 0)
    return start to maxOf(start, spot(to, length))
  }
  fun slice(value: Value, from: Value, to: Value): Value {
    if (value is Value.List) return range(value.list.size, from, to).let { (start, end) -> Value.List(value.list.subList(start, end)) }
    val whole = string(value)
    return range(whole.length, from, to).let { (start, end) -> text(whole.substring(start, end)) }
  }
  fun join(items: Value, between: Value): Value = text(joined(items.items(), if (between == Value.Missing) "," else string(between)))
  fun includes(value: Value, wanted: Value): Value {
    fun notANumber(one: Value) = one is Value.Number && one.number.isNaN()
    return Value.Bool(
      if (value is Value.List) value.list.any { identical(it, wanted) || (notANumber(it) && notANumber(wanted)) }
      else string(wanted) in string(value),
    )
  }
  fun indexOf(value: Value, wanted: Value): Value =
    at(if (value is Value.List) value.list.indexOfFirst { identical(it, wanted) } else string(value).indexOf(string(wanted)))
  fun trim(value: Value): Value = text(string(value).trim(::isSpace))
  fun upper(value: Value): Value = text(string(value).uppercase(java.util.Locale.ROOT))
  fun lower(value: Value): Value = text(string(value).lowercase(java.util.Locale.ROOT))
  fun split(value: Value, at: Value): Value {
    val whole = string(value)
    if (at == Value.Missing) return list(text(whole))
    val between = string(at)
    return Value.List(if (between.isEmpty()) letters(whole) else whole.split(between).map(::text))
  }
  fun startsWith(value: Value, start: Value): Value = Value.Bool(string(value).startsWith(string(start)))
  fun endsWith(value: Value, end: Value): Value = Value.Bool(string(value).endsWith(string(end)))
  fun padStart(value: Value, length: Value, with: Value): Value {
    val whole = string(value)
    val filler = string(with)
    val short = float(length).let { if (it > whole.length) it.toInt() - whole.length else 0 }
    return text(if (filler.isEmpty()) whole else filler.repeat(short / filler.length + 1).take(short) + whole)
  }

  fun floor(value: Value): Value = number(floor(float(value)))
  fun ceil(value: Value): Value = number(ceil(float(value)))
  /** Halves go up, also below zero. */
  fun round(value: Value): Value {
    val given = float(value)
    val down = floor(given)
    return number(if (given - down >= 0.5) down + 1 else down)
  }
  fun abs(value: Value): Value = number(abs(float(value)))
  fun min(left: Value, right: Value): Value = number(minOf(float(left), float(right)))
  fun max(left: Value, right: Value): Value = number(maxOf(float(left), float(right)))

  /** One piece of a screen, the same shape as web/tree.js. */
  fun el(tag: Value, options: Value, children: Value): Value {
    val given = (options as? Value.Object)?.fields.orEmpty()
    val inside = ArrayList<Value>()
    settle(given["text"] ?: Value.Missing, inside)
    settle(children, inside)
    return obj(
      "tag" to tag,
      "props" to Value.Object(given.filter { (name, value) -> name != "on" && name != "text" && !skipped(value) }),
      "on" to (given["on"] as? Value.Object ?: obj()),
      "children" to Value.List(inside),
    )
  }

  private fun skipped(value: Value) = value == Value.Missing || value == Value.Null || value == Value.Bool(false)
  private fun settle(child: Value, into: MutableList<Value>) {
    when {
      child is Value.List -> child.list.forEach { settle(it, into) }
      child is Value.Object -> into.add(child)
      // An empty text is nothing on a web page, but a whole empty line in an app.
      !skipped(child) -> string(child).let { if (it.isNotEmpty()) into.add(text(it)) }
    }
  }
}
