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

/** Any JavaScript value a screen can hold (the same set as runtime/rust). Nothing can change one. */
sealed class Value {
  object Missing : Value()
  object Null : Value()
  data class Bool(val yes: Boolean) : Value()
  data class Number(val number: Double) : Value()
  data class Text(val text: String) : Value()
  data class List(val list: kotlin.collections.List<Value>) : Value()
  data class Object(val fields: Map<String, Value>) : Value()

  fun truthy(): Boolean = when (this) {
    Missing, Null -> false
    is Bool -> yes
    is Number -> number != 0.0 && !number.isNaN()
    is Text -> text.isNotEmpty()
    is List, is Object -> true
  }

  fun field(name: String): Value = (this as? Object)?.fields?.get(name) ?: Missing
  fun items(): kotlin.collections.List<Value> = (this as? List)?.list ?: emptyList()
  fun asText(): String? = (this as? Text)?.text

  /** The same answer as JSON.stringify: a missing field is left out, a number JSON can't write is null. */
  fun toJson(): String = when (this) {
    Missing, Null -> "null"
    is Bool -> yes.toString()
    is Number -> if (number.isFinite()) Js.numberText(number) else "null"
    is Text -> quoted(text)
    is List -> list.joinToString(",", "[", "]") { it.toJson() }
    is Object -> fields.filterValues { it != Missing }.entries.joinToString(",", "{", "}") { (key, value) -> "${quoted(key)}:${value.toJson()}" }
  }

  companion object {
    private fun quoted(text: String) = text.map { char ->
      if (char == '"' || char == '\\') "\\$char" else if (char < ' ' || char.isSurrogate()) "\\u%04x".format(char.code) else char.toString()
    }.joinToString("", "\"", "\"")

    fun fromJson(json: String): Value = JsonReader(json).whole()
  }
}

/** Android has a JSON reader and plain Kotlin doesn't, so the runtime brings its own. */
private class JsonReader(private val source: String) {
  private var at = 0

  fun whole(): Value {
    val value = value()
    space()
    if (at != source.length) stop()
    return value
  }

  private fun stop(): Nothing = throw IllegalArgumentException("this isn't JSON, from character $at on")
  private fun space() { while (at < source.length && source[at] in " \n\r\t") at += 1 }
  private fun next(): Char { space(); return source.getOrNull(at) ?: stop() }
  private fun take(char: Char) { if (next() != char) stop(); at += 1 }
  private fun word(word: String, value: Value): Value { if (!source.startsWith(word, at)) stop(); at += word.length; return value }

  private fun value(): Value = when (next()) {
    '{' -> Value.Object(LinkedHashMap<String, Value>().also { fields -> group('{', '}') { space(); val key = text(); take(':'); fields[key] = value() } })
    '[' -> Value.List(ArrayList<Value>().also { items -> group('[', ']') { items.add(value()) } })
    '"' -> Value.Text(text())
    't' -> word("true", Value.Bool(true))
    'f' -> word("false", Value.Bool(false))
    'n' -> word("null", Value.Null)
    else -> number()
  }

  private fun group(open: Char, close: Char, one: () -> Unit) {
    take(open)
    if (next() == close) { at += 1; return }
    while (true) {
      one()
      if (next() == close) { at += 1; return }
      take(',')
    }
  }

  private fun number(): Value {
    val start = at
    while (at < source.length && source[at] in "+-.eE0123456789") at += 1
    return Value.Number(source.substring(start, at).toDoubleOrNull() ?: stop())
  }

  private fun text(): String {
    take('"')
    val made = StringBuilder()
    while (true) {
      val char = source.getOrNull(at++) ?: stop()
      if (char == '"') return made.toString()
      if (char != '\\') { made.append(char); continue }
      when (val code = source.getOrNull(at++) ?: stop()) {
        'n' -> made.append('\n')
        't' -> made.append('\t')
        'r' -> made.append('\r')
        'b' -> made.append('\b')
        'f' -> made.append('\u000c')
        'u' -> { made.append((source.substring(at, minOf(at + 4, source.length)).toIntOrNull(16) ?: stop()).toChar()); at += 4 }
        else -> made.append(code)
      }
    }
  }
}
