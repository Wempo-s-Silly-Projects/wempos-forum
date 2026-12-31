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

  /// What every piece of the screen needs.
  struct Kit {
    let styles: [Rule]
    /// The font family for a name in the screen's CSS.
    let fonts: [String: String]
    /// The picture behind an address, or nil while it isn't here (yet).
    let picture: (String) -> Image?
    let onAct: OnAct
  }

  private let tree: Value
  private let kit: Kit
  private let font: String

  /// `font` is the family of all text that doesn't ask for another one.
  public init(_ tree: Value, styles: [Rule], font: String, fonts: [String: String], picture: @escaping (String) -> Image?, onAct: @escaping OnAct) {
    self.tree = tree
    self.font = font
    self.kit = Kit(styles: styles, fonts: fonts, picture: picture, onAct: onAct)
  }

  public var body: some View {
    PieceView(piece: tree, kit: kit, words: Words(font: font), wide: true, tall: true)
      .environment(\.layoutDirection, tree.field("props").field("dir").asText == "rtl" ? .rightToLeft : .leftToRight)
  }
}

/// What text takes over from the pieces around it.
private struct Words {
  var font: String
  var size = 16.0
  var weight = 400.0
  var lineHeight = 1.6
  var italic = false
  var decoration: String?
  var color: Style.Shades?
  var background: Style.Shades?
  var align: String?
  var clamp: Double?

  func with(_ own: Style, _ fonts: [String: String]) -> Words {
    var made = self
    if let name = own.font { made.font = fonts[name] ?? (name == "monospace" ? "Menlo" : name) }
    made.size = own.fontSize ?? size
    made.weight = own.weight ?? weight
    made.lineHeight = own.lineHeight ?? lineHeight
    made.italic = own.italic ?? italic
    made.decoration = own.decoration ?? decoration
    made.color = own.color ?? color
    made.align = own.textAlign ?? align
    made.clamp = own.clamp ?? clamp
    made.background = nil
    return made
  }
}

private struct PieceView: View {
  let piece: Value
  let kit: ScreenView.Kit
  let words: Words
  /// This piece got this size from its parent and fills it.
  let wide: Bool
  let tall: Bool
  @Environment(\.colorScheme) private var scheme

  private var style: Style { look(of: piece) }
  private var props: Value { piece.field("props") }

  var body: some View {
    if let text = piece.asText {
      written(self.text(text, words), words)
    } else if piece.field("tag").asText == "img" {
      dressed(AnyView(picture))
    } else if style.flow == true {
      dressed(AnyView(written(flowing(piece, words.with(style, kit.fonts)), words.with(style, kit.fonts))))
    } else {
      pressable(dressed(style.scroll == true ? AnyView(ScrollView { layout }) : AnyView(layout)))
    }
  }

  // MARK: Looks

  private func look(of piece: Value) -> Style {
    let props = piece.field("props")
    // `style: { ... }` is for what only the data knows: one color of its own.
    let own = props.field("style")
    let known = styleOf(props.field("class").asText ?? "", kit.styles)
    return known.with(Style(background: hex(own.field("background").asText), color: hex(own.field("color").asText), borderColor: hex(own.field("borderColor").asText)))
  }

  /// "#7fd0a2" as one color for light and dark.
  private func hex(_ text: String?) -> Style.Shades? {
    guard let text, text.hasPrefix("#"), text.count == 7, let digits = UInt32(text.dropFirst(), radix: 16) else { return nil }
    return (light: digits << 8 | 0xff, dark: digits << 8 | 0xff)
  }

  /// `style: { width: "40%" }`
  private func share(_ piece: Value) -> Double? {
    guard let text = piece.field("props").field("style").field("width").asText, text.hasSuffix("%"), let share = Double(text.dropLast()) else { return nil }
    return min(max(share / 100, 0), 1)
  }

  private func color(_ shades: Style.Shades) -> Color {
    let shade = scheme == .dark ? shades.dark : shades.light
    let part = { (shift: UInt32) in Double(shade >> shift & 0xff) / 255 }
    return Color(.sRGB, red: part(24), green: part(16), blue: part(8), opacity: part(0))
  }

  // MARK: Text

  private func text(_ text: String, _ words: Words) -> Text {
    Text(attributed(text, words, link: nil))
  }

  private func attributed(_ text: String, _ words: Words, link: URL?) -> AttributedString {
    var made = AttributedString(text)
    let font = Font.custom(words.font, fixedSize: words.size).weight(words.weight >= 600 ? .bold : .regular)
    made.font = words.italic ? font.italic() : font
    if let shades = words.color { made.foregroundColor = color(shades) }
    if let shades = words.background { made.backgroundColor = color(shades) }
    if words.decoration == "underline" { made.underlineStyle = .single }
    if words.decoration == "through" { made.strikethroughStyle = .single }
    made.link = link
    return made
  }

  /// Words and spans as one text, so a line breaks where any text would.
  private func flowing(_ piece: Value, _ words: Words) -> Text {
    var calls: [Value] = []
    return Text(collect(piece, words, link: nil, calls: &calls))
  }

  private func collect(_ piece: Value, _ words: Words, link: URL?, calls: inout [Value]) -> AttributedString {
    var made = AttributedString()
    for child in piece.field("children").items {
      if let text = child.asText {
        made += attributed(text, words, link: link)
        continue
      }
      let own = look(of: child)
      var inner = words.with(own, kit.fonts)
      inner.background = own.background ?? words.background
      let click = child.field("on").field("click")
      var here = link
      if !click.items.isEmpty {
        // A text can only carry links, so a click is one with its number in it.
        here = URL(string: "act:\(calls.count)")
        calls.append(click)
      }
      made += collect(child, inner, link: here, calls: &calls)
    }
    return made
  }

  private func clicks(_ piece: Value) -> [Value] {
    var calls: [Value] = []
    _ = collect(piece, words, link: nil, calls: &calls)
    return calls
  }

  private func written(_ text: Text, _ words: Words) -> some View {
    let side: TextAlignment = words.align == "center" ? .center : words.align == "end" ? .trailing : .leading
    let box: Alignment = words.align == "center" ? .center : words.align == "end" ? .trailing : .leading
    return text
      // A font's own lines are about 1.2 times its size.
      .lineSpacing(max(0, (words.lineHeight - 1.2) * words.size))
      .multilineTextAlignment(side)
      .lineLimit(words.clamp.map { Int($0) })
      .padding(.vertical, max(0, (words.lineHeight - 1.2) * words.size / 2))
      .frame(maxWidth: wide ? .infinity : nil, alignment: box)
      .environment(\.openURL, OpenURLAction { url in
        let calls = piece.asText == nil ? clicks(piece) : []
        guard url.scheme == "act", let index = Int(url.absoluteString.dropFirst(4)), calls.indices.contains(index) else { return .discarded }
        run(calls[index])
        return .handled
      })
  }

  // MARK: Pictures

  /// A picture fills its box; what sticks out is cut off, or with `data-fit: "whole"` it stays whole.
  @ViewBuilder private var picture: some View {
    if let image = props.field("src").asText.flatMap(kit.picture) {
      let whole = props.field("data-fit").asText == "whole" || style.width == nil || style.height == nil
      image.resizable().aspectRatio(contentMode: whole ? .fit : .fill)
        .accessibilityLabel(Text(verbatim: props.field("alt").asText ?? ""))
        .accessibilityHidden((props.field("alt").asText ?? "").isEmpty)
    } else {
      Color.clear.frame(width: style.width ?? 0, height: style.height ?? 0)
    }
  }

  // MARK: Children

  private func child(_ child: Value, wide: Bool, tall: Bool = false) -> PieceView {
    PieceView(piece: child, kit: kit, words: words.with(style, kit.fonts), wide: wide, tall: tall)
  }

  @ViewBuilder private var layout: some View {
    let all = Array(piece.field("children").items.enumerated())
    let children = all.filter { look(of: $0.element).floats != true }
    let gap = style.gap ?? 0
    if style.row != true {
      let stretch = wide && (style.align ?? "stretch") == "stretch"
      VStack(alignment: style.align == "center" ? .center : style.align == "end" ? .trailing : .leading, spacing: gap) {
        ForEach(children, id: \.offset) { _, one in
          let own = look(of: one)
          let grows = own.grow != nil && tall && style.scroll != true
          child(one, wide: stretch && own.width == nil, tall: grows || own.height != nil)
            .frame(maxWidth: own.maxWidth.map { CGFloat($0) })
            .frame(maxWidth: stretch ? .infinity : nil, maxHeight: grows ? .infinity : nil, alignment: own.centered == true ? .top : .topLeading)
        }
      }
    } else if style.wrap == true {
      Wrapping(gap: gap, side: style.justify ?? "start") {
        ForEach(children, id: \.offset) { _, one in child(one, wide: false) }
      }
    } else {
      HStack(alignment: style.align == "center" ? .center : style.align == "end" ? .bottom : .top, spacing: gap) {
        ForEach(children, id: \.offset) { at, one in
          let own = look(of: one)
          child(one, wide: own.grow != nil, tall: style.align == nil && own.width != nil)
            .frame(maxWidth: own.grow != nil ? .infinity : own.maxWidth.map { CGFloat($0) }, alignment: .leading)
          if style.justify == "between" && at < children.count - 1 { Spacer(minLength: gap) }
        }
      }
      // Lets a colored strip be as tall as the row.
      .fixedSize(horizontal: false, vertical: !tall)
    }
  }

  /// `position: absolute`: on top of the piece, without making it bigger.
  private var floating: some View {
    let floats = Array(piece.field("children").items.enumerated()).filter { look(of: $0.element).floats == true }
    return ZStack {
      ForEach(floats, id: \.offset) { _, one in
        let own = look(of: one)
        let across = own.left != nil && own.right != nil
        let down = own.top != nil && own.bottom != nil
        let side: HorizontalAlignment = own.right != nil && !across ? .trailing : .leading
        let edge: VerticalAlignment = own.bottom != nil && !down ? .bottom : .top
        child(one, wide: across || own.width != nil, tall: down || own.height != nil)
          .padding(.leading, own.left ?? 0)
          .padding(.trailing, own.right ?? 0)
          .padding(.top, own.top ?? 0)
          .padding(.bottom, own.bottom ?? 0)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: Alignment(horizontal: side, vertical: edge))
      }
    }
  }

  private func dressed(_ inside: AnyView) -> AnyView {
    let shape = UnevenRoundedRectangle(
      topLeadingRadius: style.radiusTopLeft ?? 0, bottomLeadingRadius: style.radiusBottomLeft ?? 0,
      bottomTrailingRadius: style.radiusBottomRight ?? 0, topTrailingRadius: style.radiusTopRight ?? 0)
    let line = style.borderColor == nil ? 0 : style.borderWidth ?? 0
    let middle = style.justify == "center" && style.row == true ? HorizontalAlignment.center : .leading
    var made = AnyView(inside
      .padding(EdgeInsets(top: style.paddingTop ?? 0, leading: style.paddingLeft ?? 0, bottom: style.paddingBottom ?? 0, trailing: style.paddingRight ?? 0))
      .padding(line)
      .frame(width: style.width.map { CGFloat($0) }, height: style.height.map { CGFloat($0) })
      .frame(maxWidth: wide && share(piece) == nil ? .infinity : nil, minHeight: style.minHeight.map { CGFloat($0) }, maxHeight: tall ? .infinity : style.maxHeight.map { CGFloat($0) },
             alignment: Alignment(horizontal: middle, vertical: style.minHeight == nil ? .top : .center)))
    if let share = share(piece) {
      made = AnyView(GeometryReader { room in made.frame(width: room.size.width * share, alignment: .leading) })
    }
    if let shades = style.background { made = AnyView(made.background(color(shades), in: shape)) }
    if let shades = style.borderColor, line > 0 { made = AnyView(made.overlay(shape.strokeBorder(color(shades), lineWidth: line))) }
    if style.clip == true || piece.field("tag").asText == "img" { made = AnyView(made.clipShape(shape)) }
    made = AnyView(made.overlay(floating))
    if let shades = style.shadowColor {
      made = AnyView(made.background(shape.fill(color(shades)).offset(x: style.shadowX ?? 0, y: style.shadowY ?? 0)))
    }
    if let share = style.opacity { made = AnyView(made.opacity(share)) }
    if let name = props.field("aria-label").asText { made = AnyView(made.accessibilityLabel(Text(verbatim: name))) }
    return ["h1", "h2", "h3"].contains(piece.field("tag").asText ?? "") ? AnyView(made.accessibilityAddTraits(.isHeader)) : made
  }

  // MARK: Clicks

  private func run(_ calls: Value) {
    for call in calls.items { if let name = call.field("do").asText { kit.onAct(name, call.field("with").items) } }
  }

  @ViewBuilder private func pressable(_ view: AnyView) -> some View {
    let calls = piece.field("on").field("click")
    let disabled = props.field("disabled").truthy
    if calls.items.isEmpty {
      view.opacity(disabled ? 0.6 : 1)
    } else {
      Button { run(calls) } label: { view }
        .buttonStyle(.plain)
        .disabled(disabled)
        .opacity(disabled ? 0.6 : 1)
    }
  }
}

/// A row that goes on underneath when it's full, like flex-wrap.
private struct Wrapping: Layout {
  let gap: Double
  let side: String

  private func places(_ width: Double, _ views: Subviews) -> (spots: [CGPoint], size: CGSize) {
    var rows: [(from: Int, wide: Double, tall: Double)] = []
    let sizes = views.map { $0.sizeThatFits(ProposedViewSize(width: width.isFinite ? width : nil, height: nil)) }
    let natural = views.map { $0.sizeThatFits(.unspecified) }
    let used = zip(sizes, natural).map { $1.width > width ? $0 : $1 }
    for (index, size) in used.enumerated() {
      if let last = rows.last, last.wide + gap + size.width <= width {
        rows[rows.count - 1] = (last.from, last.wide + gap + size.width, max(last.tall, size.height))
      } else {
        rows.append((index, size.width, size.height))
      }
    }
    var spots: [CGPoint] = []
    var y = 0.0
    for (at, row) in rows.enumerated() {
      let end = at + 1 < rows.count ? rows[at + 1].from : used.count
      let spare = width.isFinite ? width - row.wide : 0
      var x = side == "center" ? spare / 2 : side == "end" ? spare : 0
      for size in used[row.from..<end] {
        spots.append(CGPoint(x: x, y: y + (row.tall - size.height) / 2))
        x += size.width + gap
      }
      y += row.tall + gap
    }
    let widest = rows.map(\.wide).max() ?? 0
    return (spots, CGSize(width: side == "start" || !width.isFinite ? widest : width, height: max(0, y - gap)))
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    places(proposal.width ?? .infinity, subviews).size
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (spot, view) in zip(places(bounds.width, subviews).spots, subviews) {
      view.place(at: CGPoint(x: bounds.minX + spot.x, y: bounds.minY + spot.y), proposal: ProposedViewSize(width: bounds.width, height: nil))
    }
  }
}
