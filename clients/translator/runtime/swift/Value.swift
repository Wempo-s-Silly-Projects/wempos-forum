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

/// Any JavaScript value a screen can hold (the same set as runtime/rust).
/// Nothing can change one. Lists and objects are boxes, so === can tell two
/// equal lists apart, like JavaScript does.
public indirect enum Value {
  case missing
  case null
  case bool(Bool)
  case number(Double)
  case text(String)
  case list(ListBox)
  case object(ObjectBox)

  public final class ListBox: Sendable {
    public let items: [Value]
    init(_ items: [Value]) { self.items = items }
  }

  public final class ObjectBox: Sendable {
    public let keys: [String]
    public let fields: [String: Value]
    init(_ entries: [(String, Value)]) {
      var keys: [String] = []
      var fields: [String: Value] = [:]
      for (key, value) in entries where fields.updateValue(value, forKey: key) == nil { keys.append(key) }
      self.keys = keys
      self.fields = fields
    }
    var entries: [(String, Value)] { keys.map { ($0, fields[$0] ?? .missing) } }
  }

  public var truthy: Bool {
    switch self {
    case .missing, .null: return false
    case .bool(let yes): return yes
    case .number(let number): return number != 0 && !number.isNaN
    case .text(let text): return !text.isEmpty
    case .list, .object: return true
    }
  }

  public func field(_ name: String) -> Value {
    if case .object(let box) = self { return box.fields[name] ?? .missing }
    return .missing
  }
  public var items: [Value] {
    if case .list(let box) = self { return box.items }
    return []
  }
  public var asText: String? {
    if case .text(let text) = self { return text }
    return nil
  }

  public static func fromJson(_ data: Data) throws -> Value {
    from(try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]))
  }

  private static func from(_ json: Any) -> Value {
    switch json {
    case let text as String: return .text(text)
    case let items as [Any]: return .list(ListBox(items.map(from)))
    case let fields as [String: Any]: return .object(ObjectBox(fields.sorted { $0.key < $1.key }.map { ($0.key, from($0.value)) }))
    case let number as NSNumber:
      return CFGetTypeIDIsBool(number) ? .bool(number.boolValue) : .number(number.doubleValue)
    default: return .null
    }
  }

  /// The same answer as JSON.stringify: a missing field is left out, a number JSON can't write is null.
  public func toJson() -> String {
    switch self {
    case .missing, .null: return "null"
    case .bool(let yes): return String(yes)
    case .number(let number): return number.isFinite ? Js.numberText(number) : "null"
    case .text(let text): return Value.quoted(text)
    case .list(let box): return "[" + box.items.map { $0.toJson() }.joined(separator: ",") + "]"
    case .object(let box):
      return "{" + box.entries.compactMap { key, value in
        if case .missing = value { return nil }
        return Value.quoted(key) + ":" + value.toJson()
      }.joined(separator: ",") + "}"
    }
  }

  private static func quoted(_ text: String) -> String {
    let safe = text.unicodeScalars.map { scalar -> String in
      if scalar == "\"" || scalar == "\\" { return "\\" + String(scalar) }
      return scalar.value < 32 ? String(format: "\\u%04x", scalar.value) : String(scalar)
    }
    return "\"" + safe.joined() + "\""
  }
}

extension Value: Sendable {}

/// JSON's true and 1 both arrive as NSNumber; only the type inside tells them apart.
private func CFGetTypeIDIsBool(_ number: NSNumber) -> Bool {
  String(cString: number.objCType) == "c" || String(cString: number.objCType) == "B"
}
