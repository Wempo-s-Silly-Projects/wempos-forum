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
  /// "hover", "active" (it's being pressed) or "focus"; "" always counts.
  public let when: String
  public let style: Style
  public init(_ name: String, _ when: String, _ style: Style) {
    self.name = name
    self.when = when
    self.style = style
  }
}

public struct Style: Sendable {
  public typealias Shades = (light: UInt32, dark: UInt32)

  public var row, wrap, scroll, centered, italic, flow, clip, floats, dashed, edgeDashed, swipe: Bool?
  public var gap, paddingTop, paddingRight, paddingBottom, paddingLeft, width, height, maxWidth, minHeight, maxHeight, grow, borderWidth, radiusTopLeft, radiusTopRight, radiusBottomRight, radiusBottomLeft, shadowX, shadowY, opacity, fontSize, lineHeight, weight, clamp, top, right, bottom, left, tilt, lift, letterSpacing, shadowBlur, edgeWidth, ruleGap, ruleWidth, dotGap, dotSize, outlineWidth: Double?
  public var align, justify, textAlign, font, decoration, edge: String?
  public var background, color, borderColor, shadowColor, edgeColor, ruleColor, dotColor, outlineColor: Shades?

  public init(
    row: Bool? = nil, wrap: Bool? = nil, scroll: Bool? = nil, centered: Bool? = nil, italic: Bool? = nil,
    flow: Bool? = nil, clip: Bool? = nil, gap: Double? = nil, paddingTop: Double? = nil, paddingRight: Double? = nil,
    paddingBottom: Double? = nil, paddingLeft: Double? = nil, width: Double? = nil, height: Double? = nil, maxWidth: Double? = nil,
    minHeight: Double? = nil, maxHeight: Double? = nil, grow: Double? = nil, align: String? = nil, justify: String? = nil,
    background: Shades? = nil, color: Shades? = nil, borderColor: Shades? = nil, borderWidth: Double? = nil, radiusTopLeft: Double? = nil,
    radiusTopRight: Double? = nil, radiusBottomRight: Double? = nil, radiusBottomLeft: Double? = nil, shadowX: Double? = nil, shadowY: Double? = nil,
    shadowColor: Shades? = nil, opacity: Double? = nil, fontSize: Double? = nil, lineHeight: Double? = nil, weight: Double? = nil,
    clamp: Double? = nil, textAlign: String? = nil, font: String? = nil, decoration: String? = nil, floats: Bool? = nil,
    top: Double? = nil, right: Double? = nil, bottom: Double? = nil, left: Double? = nil, tilt: Double? = nil,
    lift: Double? = nil, letterSpacing: Double? = nil, shadowBlur: Double? = nil, dashed: Bool? = nil, edge: String? = nil,
    edgeWidth: Double? = nil, edgeColor: Shades? = nil, edgeDashed: Bool? = nil, ruleGap: Double? = nil, ruleWidth: Double? = nil,
    ruleColor: Shades? = nil, dotGap: Double? = nil, dotSize: Double? = nil, dotColor: Shades? = nil, outlineWidth: Double? = nil,
    outlineColor: Shades? = nil, swipe: Bool? = nil
  ) {
    self.row = row; self.wrap = wrap; self.scroll = scroll; self.centered = centered
    self.italic = italic; self.flow = flow; self.clip = clip; self.gap = gap
    self.paddingTop = paddingTop; self.paddingRight = paddingRight; self.paddingBottom = paddingBottom; self.paddingLeft = paddingLeft
    self.width = width; self.height = height; self.maxWidth = maxWidth; self.minHeight = minHeight
    self.maxHeight = maxHeight; self.grow = grow; self.align = align; self.justify = justify
    self.background = background; self.color = color; self.borderColor = borderColor; self.borderWidth = borderWidth
    self.radiusTopLeft = radiusTopLeft; self.radiusTopRight = radiusTopRight; self.radiusBottomRight = radiusBottomRight; self.radiusBottomLeft = radiusBottomLeft
    self.shadowX = shadowX; self.shadowY = shadowY; self.shadowColor = shadowColor; self.opacity = opacity
    self.fontSize = fontSize; self.lineHeight = lineHeight; self.weight = weight; self.clamp = clamp
    self.textAlign = textAlign; self.font = font; self.decoration = decoration; self.floats = floats
    self.top = top; self.right = right; self.bottom = bottom; self.left = left
    self.tilt = tilt; self.lift = lift; self.letterSpacing = letterSpacing; self.shadowBlur = shadowBlur
    self.dashed = dashed; self.edge = edge; self.edgeWidth = edgeWidth; self.edgeColor = edgeColor
    self.edgeDashed = edgeDashed; self.ruleGap = ruleGap; self.ruleWidth = ruleWidth; self.ruleColor = ruleColor
    self.dotGap = dotGap; self.dotSize = dotSize; self.dotColor = dotColor; self.outlineWidth = outlineWidth
    self.outlineColor = outlineColor; self.swipe = swipe
  }

  /// This style with a later one on top, like two rules in one CSS file.
  func with(_ later: Style) -> Style {
    Style(
      row: later.row ?? row, wrap: later.wrap ?? wrap, scroll: later.scroll ?? scroll,
      centered: later.centered ?? centered, italic: later.italic ?? italic, flow: later.flow ?? flow,
      clip: later.clip ?? clip, gap: later.gap ?? gap, paddingTop: later.paddingTop ?? paddingTop,
      paddingRight: later.paddingRight ?? paddingRight, paddingBottom: later.paddingBottom ?? paddingBottom, paddingLeft: later.paddingLeft ?? paddingLeft,
      width: later.width ?? width, height: later.height ?? height, maxWidth: later.maxWidth ?? maxWidth,
      minHeight: later.minHeight ?? minHeight, maxHeight: later.maxHeight ?? maxHeight, grow: later.grow ?? grow,
      align: later.align ?? align, justify: later.justify ?? justify, background: later.background ?? background,
      color: later.color ?? color, borderColor: later.borderColor ?? borderColor, borderWidth: later.borderWidth ?? borderWidth,
      radiusTopLeft: later.radiusTopLeft ?? radiusTopLeft, radiusTopRight: later.radiusTopRight ?? radiusTopRight, radiusBottomRight: later.radiusBottomRight ?? radiusBottomRight,
      radiusBottomLeft: later.radiusBottomLeft ?? radiusBottomLeft, shadowX: later.shadowX ?? shadowX, shadowY: later.shadowY ?? shadowY,
      shadowColor: later.shadowColor ?? shadowColor, opacity: later.opacity ?? opacity, fontSize: later.fontSize ?? fontSize,
      lineHeight: later.lineHeight ?? lineHeight, weight: later.weight ?? weight, clamp: later.clamp ?? clamp,
      textAlign: later.textAlign ?? textAlign, font: later.font ?? font, decoration: later.decoration ?? decoration,
      floats: later.floats ?? floats, top: later.top ?? top, right: later.right ?? right,
      bottom: later.bottom ?? bottom, left: later.left ?? left, tilt: later.tilt ?? tilt,
      lift: later.lift ?? lift, letterSpacing: later.letterSpacing ?? letterSpacing, shadowBlur: later.shadowBlur ?? shadowBlur,
      dashed: later.dashed ?? dashed, edge: later.edge ?? edge, edgeWidth: later.edgeWidth ?? edgeWidth,
      edgeColor: later.edgeColor ?? edgeColor, edgeDashed: later.edgeDashed ?? edgeDashed, ruleGap: later.ruleGap ?? ruleGap,
      ruleWidth: later.ruleWidth ?? ruleWidth, ruleColor: later.ruleColor ?? ruleColor, dotGap: later.dotGap ?? dotGap,
      dotSize: later.dotSize ?? dotSize, dotColor: later.dotColor ?? dotColor, outlineWidth: later.outlineWidth ?? outlineWidth,
      outlineColor: later.outlineColor ?? outlineColor, swipe: later.swipe ?? swipe
    )
  }
}

/// The look of class="card quiet". As in CSS, the order of the rules counts, not the order of the names.
public func styleOf(_ classes: String, _ rules: [Rule], now: Set<String> = []) -> Style {
  let names = Set(classes.split(separator: " ").map(String.init))
  let known = rules.filter { names.contains($0.name) }
  // ".button:hover" wins from ".quiet", wherever they stand, as in CSS.
  return (known.filter { $0.when.isEmpty } + known.filter { now.contains($0.when) }).reduce(Style()) { $0.with($1.style) }
}

extension Style {
  /// Hand-drawn corners are uneven; pills, circles and even ones stay round.
  func squared() -> Style {
    let corners = [radiusTopLeft, radiusTopRight, radiusBottomRight, radiusBottomLeft]
    if corners.allSatisfy({ $0 == corners[0] }) { return self }
    return with(Style(radiusTopLeft: 0, radiusTopRight: 0, radiusBottomRight: 0, radiusBottomLeft: 0))
  }

  /// Text and the room around it. Lines and shadows stay as thin as they are.
  func scaled(_ by: Double) -> Style {
    var style = self
    let sizes: [WritableKeyPath<Style, Double?>] = [
      \.gap, \.paddingTop, \.paddingRight, \.paddingBottom, \.paddingLeft, \.width, \.height, \.maxWidth, \.minHeight, \.maxHeight,
      \.radiusTopLeft, \.radiusTopRight, \.radiusBottomRight, \.radiusBottomLeft, \.fontSize,
    ]
    for size in sizes { style[keyPath: size] = style[keyPath: size].map { $0 * by } }
    return style
  }
}

/// The rules as this reader wants them: `strong` are the colors with more contrast, by the place of their rule
/// (nil: the usual ones), and `look` is { scale, square, rules: [{ class, lineHeight, letterSpacing }] }.
/// Its own rules come last, so they win. What isn't there stays as it is.
public func fitted(_ styles: [Rule], strong: [(Int, Style)]?, look: Value) -> [Rule] {
  func number(_ value: Value) -> Double? {
    if case .number(let number) = value { return number }
    return nil
  }
  let colors = Dictionary(uniqueKeysWithValues: strong ?? [])
  let scale = number(look.field("scale")) ?? 1
  let square = look.field("square").truthy
  let rules = styles.enumerated().map { at, rule -> Rule in
    let colored = colors[at].map(rule.style.with) ?? rule.style
    let cornered = square ? colored.squared() : colored
    return Rule(rule.name, rule.when, scale == 1 ? cornered : cornered.scaled(scale))
  }
  let own = look.field("rules").items.compactMap { rule -> Rule? in
    guard let name = rule.field("class").asText else { return nil }
    return Rule(name, "", Style(lineHeight: number(rule.field("lineHeight")), letterSpacing: number(rule.field("letterSpacing"))))
  }
  return rules + own
}
