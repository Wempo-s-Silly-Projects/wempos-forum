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

import Foundation

/// One function for each thing a screen's JavaScript can do; the same list as
/// runtime/rust/src/js.rs. Text is counted in UTF-16 units, as JavaScript does.
public enum Js {
  public typealias Each = (Value, Value) -> Value

  public static func missing() -> Value { .missing }
  public static func nothing() -> Value { .null }
  public static func yes() -> Value { .bool(true) }
  public static func no() -> Value { .bool(false) }
  public static func text(_ value: String) -> Value { .text(value) }
  public static func number(_ value: Double) -> Value { .number(value) }
  public static func list(_ items: [Value]) -> Value { .list(Value.ListBox(items)) }
  public static func object(_ entries: [(String, Value)]) -> Value { .object(Value.ObjectBox(entries)) }

  private static func isSpace(_ unit: UInt16) -> Bool {
    switch unit {
    case 9...13, 32, 0xa0, 0x1680, 0x2000...0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff: return true
    default: return false
    }
  }

  static func numberText(_ number: Double) -> String {
    if number.isNaN { return "NaN" }
    if number.isInfinite { return number > 0 ? "Infinity" : "-Infinity" }
    if number == 0 { return "0" }
    // Swift writes the shortest digits too, but switches to 1e+16 sooner.
    let parts = abs(number).description.split(separator: "e")
    let halves = parts[0].split(separator: ".", omittingEmptySubsequences: false).map(String.init)
    let fraction = halves.count > 1 && halves[1] != "0" ? halves[1] : ""
    var digits = Array(halves[0] + fraction)
    var power = halves[0].count - 1 + (parts.count > 1 ? Int(parts[1])! : 0)
    while digits.count > 1 && digits[0] == "0" { digits.removeFirst(); power -= 1 }
    while digits.count > 1 && digits.last == "0" { digits.removeLast() }
    let sign = number < 0 ? "-" : ""
    if !(-6...20).contains(power) {
      let rest = digits.count > 1 ? "." + String(digits[1...]) : ""
      return "\(sign)\(digits[0])\(rest)e\(power > 0 ? "+" : "")\(power)"
    }
    if power < 0 { return sign + "0." + String(repeating: "0", count: -power - 1) + String(digits) }
    if digits.count <= power + 1 { return sign + String(digits) + String(repeating: "0", count: power + 1 - digits.count) }
    return sign + String(digits[...power]) + "." + String(digits[(power + 1)...])
  }

  private static func string(_ value: Value) -> String {
    switch value {
    case .missing: return "undefined"
    case .null: return "null"
    case .bool(let yes): return String(yes)
    case .number(let number): return numberText(number)
    case .text(let text): return text
    case .list(let box): return joined(box.items, ",")
    case .object: return "[object Object]"
    }
  }

  private static func isNothing(_ value: Value) -> Bool {
    switch value {
    case .missing, .null: return true
    default: return false
    }
  }
  private static func joined(_ items: [Value], _ between: String) -> String {
    items.map { isNothing($0) ? "" : string($0) }.joined(separator: between)
  }

  private static func float(_ value: Value) -> Double {
    switch value {
    case .missing, .object: return .nan
    case .null: return 0
    case .bool(let yes): return yes ? 1 : 0
    case .number(let number): return number
    case .text, .list: return parsed(string(value))
    }
  }

  private static func parsed(_ given: String) -> Double {
    let text = trimmed(given)
    switch text {
    case "": return 0
    case "Infinity", "+Infinity": return .infinity
    case "-Infinity": return -.infinity
    default:
      // Swift also reads "inf" and "0x1p3"; JavaScript doesn't.
      return text.unicodeScalars.allSatisfy { "0123456789+-.eE".unicodeScalars.contains($0) } ? Double(text) ?? .nan : .nan
    }
  }

  private static func units(_ text: String) -> [UInt16] { Array(text.utf16) }
  private static func made(_ units: some Collection<UInt16>) -> String { String(decoding: units, as: UTF16.self) }
  private static func trimmed(_ text: String) -> String {
    let all = units(text)
    guard let start = all.firstIndex(where: { !isSpace($0) }), let end = all.lastIndex(where: { !isSpace($0) }) else { return "" }
    return made(all[start...end])
  }
  /// Swift thinks "é" and "e" + accent are the same letter; JavaScript doesn't, so text is compared by its units.
  private static func place(of wanted: [UInt16], in all: [UInt16], from: Int = 0) -> Int? {
    guard all.count - from >= wanted.count else { return nil }
    return (from...(all.count - wanted.count)).first { all[$0..<($0 + wanted.count)].elementsEqual(wanted) }
  }

  public static func toText(_ value: Value) -> Value { .text(string(value)) }
  public static func toNumber(_ value: Value) -> Value { .number(float(value)) }
  public static func isTruthy(_ value: Value) -> Value { .bool(value.truthy) }
  public static func isEmpty(_ value: Value) -> Value { .bool(isNothing(value)) }
  public static func glue(_ parts: Value) -> Value { .text(parts.items.map(string).joined()) }

  private static func wordy(_ value: Value) -> Bool {
    switch value {
    case .text, .list, .object: return true
    default: return false
    }
  }
  public static func add(_ left: Value, _ right: Value) -> Value {
    wordy(left) || wordy(right) ? .text(string(left) + string(right)) : .number(float(left) + float(right))
  }
  public static func subtract(_ left: Value, _ right: Value) -> Value { .number(float(left) - float(right)) }
  public static func multiply(_ left: Value, _ right: Value) -> Value { .number(float(left) * float(right)) }
  public static func divide(_ left: Value, _ right: Value) -> Value { .number(float(left) / float(right)) }
  public static func remainder(_ left: Value, _ right: Value) -> Value { .number(float(left).truncatingRemainder(dividingBy: float(right))) }
  public static func negative(_ value: Value) -> Value { .number(-float(value)) }

  /// Below zero, zero or above zero; nil when the two can't be compared (NaN).
  private static func order(_ left: Value, _ right: Value) -> Int? {
    if wordy(left) && wordy(right) {
      let (first, second) = (units(string(left)), units(string(right)))
      return first == second ? 0 : first.lexicographicallyPrecedes(second) ? -1 : 1
    }
    let (first, second) = (float(left), float(right))
    return first < second ? -1 : first > second ? 1 : first == second ? 0 : nil
  }
  public static func less(_ left: Value, _ right: Value) -> Value { .bool(order(left, right).map { $0 < 0 } ?? false) }
  public static func lessOrSame(_ left: Value, _ right: Value) -> Value { .bool(order(left, right).map { $0 <= 0 } ?? false) }
  public static func more(_ left: Value, _ right: Value) -> Value { .bool(order(left, right).map { $0 > 0 } ?? false) }
  public static func moreOrSame(_ left: Value, _ right: Value) -> Value { .bool(order(left, right).map { $0 >= 0 } ?? false) }

  private static func identical(_ left: Value, _ right: Value) -> Bool {
    switch (left, right) {
    case (.missing, .missing), (.null, .null): return true
    case (.bool(let left), .bool(let right)): return left == right
    case (.number(let left), .number(let right)): return left == right
    case (.text(let left), .text(let right)): return left.utf16.elementsEqual(right.utf16)
    case (.list(let left), .list(let right)): return left === right
    case (.object(let left), .object(let right)): return left === right
    default: return false
    }
  }
  public static func same(_ left: Value, _ right: Value) -> Value { .bool(identical(left, right)) }
  public static func different(_ left: Value, _ right: Value) -> Value { .bool(!identical(left, right)) }
  public static func not(_ value: Value) -> Value { .bool(!value.truthy) }
  public static func both(_ left: Value, _ right: () -> Value) -> Value { left.truthy ? right() : left }
  public static func either(_ left: Value, _ right: () -> Value) -> Value { left.truthy ? left : right() }
  public static func fallback(_ left: Value, _ right: () -> Value) -> Value { isNothing(left) ? right() : left }

  private static func position(_ key: Value, below count: Int) -> Int? {
    let at: Int?
    switch key {
    case .number(let number): at = Int(exactly: number)
    case .text(let text): at = text.utf8.allSatisfy { (48...57).contains($0) } ? Int(text) : nil
    default: at = nil
    }
    return at.flatMap { $0 >= 0 && $0 < count ? $0 : nil }
  }

  /// value.key and value[key]. JavaScript stops when value is null; an app shouldn't, so here it's undefined.
  public static func get(_ value: Value, _ key: Value) -> Value {
    let length = key.asText == "length"
    switch value {
    case .object: return value.field(string(key))
    case .list(let box):
      if length { return .number(Double(box.items.count)) }
      return position(key, below: box.items.count).map { box.items[$0] } ?? .missing
    case .text(let text):
      let all = units(text)
      if length { return .number(Double(all.count)) }
      return position(key, below: all.count).map { .text(made([all[$0]])) } ?? .missing
    default: return .missing
    }
  }

  public static func merge(_ left: Value, _ right: Value) -> Value {
    func entries(_ value: Value) -> [(String, Value)] {
      if case .object(let box) = value { return box.entries }
      return []
    }
    return object(entries(left) + entries(right))
  }

  private static func letters(_ text: String) -> [Value] { text.unicodeScalars.map { .text(String($0)) } }
  public static func spread(_ left: Value, _ right: Value) -> Value {
    list(left.items + (right.asText.map(letters) ?? right.items))
  }
  public static func concat(_ left: Value, _ right: Value) -> Value {
    guard case .list(let box) = left else { return .text(string(left) + string(right)) }
    if case .list(let more) = right { return list(box.items + more.items) }
    return list(box.items + [right])
  }

  public static func map(_ items: Value, _ make: Each) -> Value {
    list(items.items.enumerated().map { make($0.element, .number(Double($0.offset))) })
  }
  public static func filter(_ items: Value, _ keep: Each) -> Value {
    list(items.items.enumerated().filter { keep($0.element, .number(Double($0.offset))).truthy }.map(\.element))
  }
  public static func find(_ items: Value, _ wanted: Each) -> Value {
    items.items.enumerated().first { wanted($0.element, .number(Double($0.offset))).truthy }?.element ?? .missing
  }
  public static func some(_ items: Value, _ test: Each) -> Value {
    .bool(items.items.enumerated().contains { test($0.element, .number(Double($0.offset))).truthy })
  }
  public static func every(_ items: Value, _ test: Each) -> Value {
    .bool(items.items.enumerated().allSatisfy { test($0.element, .number(Double($0.offset))).truthy })
  }

  /// Where slice starts and ends in something this long.
  private static func range(_ length: Int, _ from: Value, _ to: Value) -> Range<Int> {
    func spot(_ value: Value, _ otherwise: Int) -> Int {
      if case .missing = value { return otherwise }
      let given = float(value)
      let whole = given.isNaN ? 0 : given.rounded(.towardZero)
      return Int(min(max(whole < 0 ? whole + Double(length) : whole, 0), Double(length)))
    }
    let start = spot(from, 0)
    return start..<max(start, spot(to, length))
  }
  public static func slice(_ value: Value, _ from: Value, _ to: Value) -> Value {
    if case .list(let box) = value { return list(Array(box.items[range(box.items.count, from, to)])) }
    let all = units(string(value))
    return .text(made(all[range(all.count, from, to)]))
  }
  public static func join(_ items: Value, _ between: Value) -> Value {
    if case .missing = between { return .text(joined(items.items, ",")) }
    return .text(joined(items.items, string(between)))
  }
  public static func includes(_ value: Value, _ wanted: Value) -> Value {
    func notANumber(_ one: Value) -> Bool {
      if case .number(let number) = one { return number.isNaN }
      return false
    }
    if case .list(let box) = value {
      return .bool(box.items.contains { identical($0, wanted) || (notANumber($0) && notANumber(wanted)) })
    }
    return .bool(place(of: units(string(wanted)), in: units(string(value))) != nil)
  }
  public static func indexOf(_ value: Value, _ wanted: Value) -> Value {
    if case .list(let box) = value { return .number(Double(box.items.firstIndex { identical($0, wanted) } ?? -1)) }
    return .number(Double(place(of: units(string(wanted)), in: units(string(value))) ?? -1))
  }
  public static func trim(_ value: Value) -> Value { .text(trimmed(string(value))) }
  public static func upper(_ value: Value) -> Value { .text(string(value).uppercased()) }
  public static func lower(_ value: Value) -> Value { .text(string(value).lowercased()) }
  public static func split(_ value: Value, _ at: Value) -> Value {
    if case .missing = at { return list([.text(string(value))]) }
    let (whole, between) = (units(string(value)), units(string(at)))
    if between.isEmpty { return list(letters(string(value))) }
    var pieces: [Value] = []
    var start = 0
    while let next = place(of: between, in: whole, from: start) {
      pieces.append(.text(made(whole[start..<next])))
      start = next + between.count
    }
    return list(pieces + [.text(made(whole[start...]))])
  }
  public static func startsWith(_ value: Value, _ start: Value) -> Value { .bool(units(string(value)).starts(with: units(string(start)))) }
  public static func endsWith(_ value: Value, _ end: Value) -> Value {
    .bool(units(string(value)).reversed().starts(with: units(string(end)).reversed()))
  }
  public static func padStart(_ value: Value, _ length: Value, _ with: Value) -> Value {
    let (whole, filler, wanted) = (units(string(value)), units(string(with)), float(length))
    guard !filler.isEmpty, wanted > Double(whole.count) else { return .text(made(whole)) }
    return .text(made((0..<(Int(wanted) - whole.count)).map { filler[$0 % filler.count] } + whole))
  }

  public static func floor(_ value: Value) -> Value { .number(float(value).rounded(.down)) }
  public static func ceil(_ value: Value) -> Value { .number(float(value).rounded(.up)) }
  /// Halves go up, also below zero.
  public static func round(_ value: Value) -> Value {
    let given = float(value)
    let down = given.rounded(.down)
    return .number(given - down >= 0.5 ? down + 1 : down)
  }
  public static func abs(_ value: Value) -> Value { .number(float(value).magnitude) }
  private static func abs(_ value: Double) -> Double { value.magnitude }
  public static func min(_ left: Value, _ right: Value) -> Value {
    let (first, second) = (float(left), float(right))
    return .number(first.isNaN || second.isNaN ? .nan : Swift.min(first, second))
  }
  public static func max(_ left: Value, _ right: Value) -> Value {
    let (first, second) = (float(left), float(right))
    return .number(first.isNaN || second.isNaN ? .nan : Swift.max(first, second))
  }
  private static func min(_ left: Double, _ right: Double) -> Double { Swift.min(left, right) }
  private static func max(_ left: Double, _ right: Double) -> Double { Swift.max(left, right) }
  private static func max(_ left: Int, _ right: Int) -> Int { Swift.max(left, right) }

  /// One piece of a screen, the same shape as web/tree.js.
  public static func el(_ tag: Value, _ options: Value, _ children: Value) -> Value {
    var given: [(String, Value)] = []
    if case .object(let box) = options { given = box.entries }
    var on = object([])
    if case .object = options.field("on") { on = options.field("on") }
    let props = given.filter { $0.0 != "on" && $0.0 != "text" && !skipped($0.1) }
    return object([("tag", tag), ("props", object(props)), ("on", on), ("children", list(settled(options.field("text")) + settled(children)))])
  }

  private static func skipped(_ value: Value) -> Bool {
    if case .bool(false) = value { return true }
    return isNothing(value)
  }
  private static func settled(_ child: Value) -> [Value] {
    switch child {
    case .list(let box): return box.items.flatMap(settled)
    case .object: return [child]
    default:
      // An empty text is nothing on a web page, but a whole empty line in an app.
      let words = skipped(child) ? "" : string(child)
      return words.isEmpty ? [] : [.text(words)]
    }
  }
}
