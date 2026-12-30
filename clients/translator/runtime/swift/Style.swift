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

/// What a class looks like. Sizes are points, a color is 0xRRGGBBAA for a
/// light and for a dark screen.
public struct Rule: Sendable {
  public let name: String
  public let style: Style
  public init(_ name: String, _ style: Style) {
    self.name = name
    self.style = style
  }
}

public struct Style: Sendable {
  public typealias Shades = (light: UInt32, dark: UInt32)

  public var row, wrap, scroll, centered, italic: Bool?
  public var gap, paddingTop, paddingRight, paddingBottom, paddingLeft: Double?
  public var width, height, maxWidth, minHeight: Double?
  public var grow: Double?
  public var align, justify: String?
  public var background, color, borderColor: Shades?
  public var borderWidth, radius: Double?
  public var fontSize, weight, clamp: Double?
  public var textAlign: String?

  public init(
    row: Bool? = nil, wrap: Bool? = nil, scroll: Bool? = nil, centered: Bool? = nil, italic: Bool? = nil,
    gap: Double? = nil, paddingTop: Double? = nil, paddingRight: Double? = nil, paddingBottom: Double? = nil, paddingLeft: Double? = nil,
    width: Double? = nil, height: Double? = nil, maxWidth: Double? = nil, minHeight: Double? = nil,
    grow: Double? = nil, align: String? = nil, justify: String? = nil,
    background: Shades? = nil, color: Shades? = nil, borderColor: Shades? = nil, borderWidth: Double? = nil, radius: Double? = nil,
    fontSize: Double? = nil, weight: Double? = nil, clamp: Double? = nil, textAlign: String? = nil
  ) {
    (self.row, self.wrap, self.scroll, self.centered, self.italic) = (row, wrap, scroll, centered, italic)
    (self.gap, self.paddingTop, self.paddingRight, self.paddingBottom, self.paddingLeft) = (gap, paddingTop, paddingRight, paddingBottom, paddingLeft)
    (self.width, self.height, self.maxWidth, self.minHeight) = (width, height, maxWidth, minHeight)
    (self.grow, self.align, self.justify) = (grow, align, justify)
    (self.background, self.color, self.borderColor, self.borderWidth, self.radius) = (background, color, borderColor, borderWidth, radius)
    (self.fontSize, self.weight, self.clamp, self.textAlign) = (fontSize, weight, clamp, textAlign)
  }

  /// This style with a later one on top, like two rules in one CSS file.
  func with(_ later: Style) -> Style {
    Style(
      row: later.row ?? row, wrap: later.wrap ?? wrap, scroll: later.scroll ?? scroll, centered: later.centered ?? centered, italic: later.italic ?? italic,
      gap: later.gap ?? gap, paddingTop: later.paddingTop ?? paddingTop, paddingRight: later.paddingRight ?? paddingRight,
      paddingBottom: later.paddingBottom ?? paddingBottom, paddingLeft: later.paddingLeft ?? paddingLeft,
      width: later.width ?? width, height: later.height ?? height, maxWidth: later.maxWidth ?? maxWidth, minHeight: later.minHeight ?? minHeight,
      grow: later.grow ?? grow, align: later.align ?? align, justify: later.justify ?? justify,
      background: later.background ?? background, color: later.color ?? color, borderColor: later.borderColor ?? borderColor,
      borderWidth: later.borderWidth ?? borderWidth, radius: later.radius ?? radius,
      fontSize: later.fontSize ?? fontSize, weight: later.weight ?? weight, clamp: later.clamp ?? clamp, textAlign: later.textAlign ?? textAlign
    )
  }
}

/// The look of class="card quiet". As in CSS, the order of the rules counts, not the order of the names.
public func styleOf(_ classes: String, _ rules: [Rule]) -> Style {
  let names = Set(classes.split(separator: " ").map(String.init))
  return rules.filter { names.contains($0.name) }.reduce(Style()) { $0.with($1.style) }
}
