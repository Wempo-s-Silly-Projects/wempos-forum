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

import SwiftUI

/// Draws a translated screen with SwiftUI. Every piece becomes a real SwiftUI
/// view with the look its classes give it; there is no web page anywhere.
/// SwiftUI only exists on Apple's systems, so building this needs a Mac.
public struct ScreenView: View {
  public typealias OnAct = (String, [Value]) -> Void

  private let tree: Value
  private let styles: [Rule]
  private let onAct: OnAct

  public init(_ tree: Value, styles: [Rule], onAct: @escaping OnAct) {
    self.tree = tree
    self.styles = styles
    self.onAct = onAct
  }

  public var body: some View {
    PieceView(piece: tree, styles: styles, onAct: onAct, fontSize: 16, weight: 400, wide: true)
  }
}

private struct PieceView: View {
  let piece: Value
  let styles: [Rule]
  let onAct: ScreenView.OnAct
  let fontSize: Double
  let weight: Double
  /// This piece got a width from its parent and fills it.
  let wide: Bool
  @Environment(\.colorScheme) private var scheme

  private var style: Style { look(of: piece) }

  var body: some View {
    if let text = piece.asText {
      Text(verbatim: text)
        .font(.system(size: fontSize, weight: weight >= 600 ? .bold : .regular))
        .frame(maxWidth: wide ? .infinity : nil, alignment: .leading)
    } else {
      pressable(dressed(style.scroll == true ? AnyView(ScrollView { layout }) : AnyView(layout)))
    }
  }

  private func look(of piece: Value) -> Style {
    styleOf(piece.field("props").field("class").asText ?? "", styles)
  }

  private func color(_ shades: Style.Shades) -> Color {
    let shade = scheme == .dark ? shades.dark : shades.light
    let part = { (shift: UInt32) in Double(shade >> shift & 0xff) / 255 }
    return Color(.sRGB, red: part(24), green: part(16), blue: part(8), opacity: part(0))
  }

  private func child(_ child: Value, wide: Bool) -> PieceView {
    PieceView(piece: child, styles: styles, onAct: onAct, fontSize: style.fontSize ?? fontSize, weight: style.weight ?? weight, wide: wide)
  }

  @ViewBuilder private var layout: some View {
    let children = Array(piece.field("children").items.enumerated())
    let gap = style.gap ?? 0
    if style.row != true {
      let stretch = wide && (style.align ?? "stretch") == "stretch"
      VStack(alignment: style.align == "center" ? .center : style.align == "end" ? .trailing : .leading, spacing: gap) {
        ForEach(children, id: \.offset) { _, one in
          let own = look(of: one)
          child(one, wide: stretch && own.width == nil)
            .frame(maxWidth: own.maxWidth.map { CGFloat($0) })
            .frame(maxWidth: stretch ? .infinity : nil, maxHeight: own.grow == nil ? nil : .infinity, alignment: own.centered == true ? .top : .topLeading)
        }
      }
    } else if style.wrap == true {
      Wrapping(gap: gap) {
        ForEach(children, id: \.offset) { _, one in child(one, wide: false) }
      }
    } else {
      HStack(alignment: style.align == "center" ? .center : style.align == "end" ? .bottom : .top, spacing: gap) {
        ForEach(children, id: \.offset) { at, one in
          let grows = look(of: one).grow != nil
          child(one, wide: grows).frame(maxWidth: grows ? .infinity : nil, alignment: .leading)
          if style.justify == "between" && at < children.count - 1 { Spacer(minLength: gap) }
        }
      }
    }
  }

  private func dressed(_ inside: AnyView) -> AnyView {
    let shape = RoundedRectangle(cornerRadius: style.radius ?? 0)
    var made = inside
    if let shades = style.color { made = AnyView(made.foregroundColor(color(shades))) }
    if style.italic == true { made = AnyView(made.italic()) }
    if let lines = style.clamp { made = AnyView(made.lineLimit(Int(lines))) }
    if let align = style.textAlign { made = AnyView(made.multilineTextAlignment(align == "center" ? .center : align == "end" ? .trailing : .leading)) }
    made = AnyView(made
      .padding(EdgeInsets(top: style.paddingTop ?? 0, leading: style.paddingLeft ?? 0, bottom: style.paddingBottom ?? 0, trailing: style.paddingRight ?? 0))
      .frame(width: style.width.map { CGFloat($0) }, height: style.height.map { CGFloat($0) })
      .frame(minHeight: style.minHeight.map { CGFloat($0) }))
    if let shades = style.background { made = AnyView(made.background(color(shades), in: shape)) }
    if let shades = style.borderColor, let width = style.borderWidth, width > 0 {
      made = AnyView(made.overlay(shape.strokeBorder(color(shades), lineWidth: width)))
    }
    return piece.field("tag").asText == "h1" ? AnyView(made.accessibilityAddTraits(.isHeader)) : made
  }

  @ViewBuilder private func pressable(_ view: AnyView) -> some View {
    let calls = piece.field("on").field("click").items
    if calls.isEmpty {
      view
    } else {
      Button {
        for call in calls { if let name = call.field("do").asText { onAct(name, call.field("with").items) } }
      } label: { view }
        .buttonStyle(.plain)
        .disabled(piece.field("props").field("disabled").truthy)
    }
  }
}

/// A row that goes on underneath when it's full, like flex-wrap.
private struct Wrapping: Layout {
  let gap: Double

  private func places(_ width: Double, _ views: Subviews) -> (spots: [CGPoint], size: CGSize) {
    var spots: [CGPoint] = []
    var (x, y, tall, widest) = (0.0, 0.0, 0.0, 0.0)
    for view in views {
      let size = view.sizeThatFits(.unspecified)
      if x > 0 && x + size.width > width { (x, y, tall) = (0, y + tall + gap, 0) }
      spots.append(CGPoint(x: x, y: y))
      x += size.width + gap
      tall = max(tall, size.height)
      widest = max(widest, x - gap)
    }
    return (spots, CGSize(width: widest, height: y + tall))
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    places(proposal.width ?? .infinity, subviews).size
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (spot, view) in zip(places(bounds.width, subviews).spots, subviews) {
      view.place(at: CGPoint(x: bounds.minX + spot.x, y: bounds.minY + spot.y), proposal: .unspecified)
    }
  }
}
