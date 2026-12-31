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
  /// As a share of the text size.
  var spacing = 0.0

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
    made.spacing = own.letterSpacing ?? spacing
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
  @Environment(\.layoutDirection) private var direction
  @State private var over = false

  private var style: Style { look(of: piece, now: over ? ["hover"] : []) }
  private var props: Value { piece.field("props") }

  var body: some View {
    if let text = piece.asText {
      // A letter from an icon font says nothing, so a screen reader skips it.
      written(self.text(text, words), words)
        .accessibilityHidden(!text.isEmpty && text.unicodeScalars.allSatisfy { (0xE000...0xF8FF).contains($0.value) })
    } else if piece.field("tag").asText == "img" {
      dressed(AnyView(picture))
    } else if ["input", "textarea"].contains(piece.field("tag").asText ?? "") {
      dressed(AnyView(TextBox(piece: piece, kit: kit, font: letters(words.with(style, kit.fonts)), color: (style.color ?? words.color).map(color))))
    } else if props.field("data-enter").asText == "type", let text = piece.field("children").items.first?.asText {
      dressed(AnyView(TypingText(text: text, size: words.with(style, kit.fonts).size) { written(Text($0), words.with(style, kit.fonts)) } plain: { attributed($0, words.with(style, kit.fonts), link: nil) }))
    } else if style.flow == true {
      dressed(AnyView(written(flowing(piece, words.with(style, kit.fonts)), words.with(style, kit.fonts))))
    } else {
      pressable(dressed(scrolling))
    }
  }

  /// A part that scrolls can say what's in it. Something else in it starts at the top.
  private var scrolling: AnyView {
    let place = props.field("data-place").asText ?? ""
    if style.scroll == true { return AnyView(ScrollView { layout }.id(place)) }
    if style.swipe == true { return AnyView(ScrollView(.horizontal, showsIndicators: false) { layout }.id(place)) }
    return AnyView(layout)
  }

  // MARK: Looks

  /// `now` says whether the mouse is on it; see `styleOf` in Style.swift.
  private func look(of piece: Value, now: Set<String> = []) -> Style {
    let props = piece.field("props")
    // `style: { ... }` is for what only the data knows: one color of its own.
    let own = props.field("style")
    let known = styleOf(props.field("class").asText ?? "", kit.styles, now: now)
    return known.with(Style(width: rem(own.field("width").asText), height: rem(own.field("height").asText), background: hex(own.field("background").asText), color: hex(own.field("color").asText), borderColor: hex(own.field("borderColor").asText)))
  }

  /// "#7fd0a2" as one color for light and dark.
  private func hex(_ text: String?) -> Style.Shades? {
    guard let text, text.hasPrefix("#"), text.count == 7, let digits = UInt32(text.dropFirst(), radix: 16) else { return nil }
    return (light: digits << 8 | 0xff, dark: digits << 8 | 0xff)
  }

  /// "1.5rem" in points.
  private func rem(_ text: String?) -> Double? {
    guard let text, text.hasSuffix("rem"), let size = Double(text.dropLast(3)), size.isFinite, size >= 0 else { return nil }
    return size * 16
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

  private func letters(_ words: Words) -> Font {
    let font = Font.custom(words.font, fixedSize: words.size).weight(words.weight >= 600 ? .bold : .regular)
    return words.italic ? font.italic() : font
  }

  private func attributed(_ text: String, _ words: Words, link: URL?) -> AttributedString {
    var made = AttributedString(text)
    made.font = letters(words)
    // Letters that hang together can't be moved apart.
    if words.spacing != 0 && !hangs(text) { made.kern = words.spacing * words.size }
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
          let grows = own.grow != nil && wide
          child(one, wide: grows, tall: style.align == nil && own.width != nil)
            .frame(maxWidth: grows ? .infinity : own.maxWidth.map { CGFloat($0) }, alignment: .leading)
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
      .padding(EdgeInsets(top: room("top", line), leading: room("left", line), bottom: room("bottom", line), trailing: room("right", line)))
      .frame(width: style.width.map { CGFloat($0) }, height: style.height.map { CGFloat($0) })
      .frame(maxWidth: wide && share(piece) == nil ? .infinity : nil, minHeight: style.minHeight.map { CGFloat($0) }, maxHeight: tall ? .infinity : style.maxHeight.map { CGFloat($0) },
             alignment: Alignment(horizontal: middle, vertical: style.minHeight == nil ? .top : .center)))
    if let share = share(piece) {
      made = AnyView(GeometryReader { room in made.frame(width: room.size.width * share, alignment: .leading) })
    }
    made = AnyView(made.background(paper(line)))
    if let shades = style.background { made = AnyView(made.background(color(shades), in: shape)) }
    if let shades = style.borderColor, line > 0 {
      let dash = style.dashed == true ? [line * 3, line * 2] : []
      made = AnyView(made.overlay(shape.strokeBorder(color(shades), style: StrokeStyle(lineWidth: line, dash: dash)).allowsHitTesting(false)))
    }
    if let side = style.edge, let shades = style.edgeColor {
      let edge = SideEdge(side: side, width: style.edgeWidth ?? 0, next: line, corners: shape, color: color(shades), dashed: style.edgeDashed == true, mirrored: direction == .rightToLeft)
      made = AnyView(made.overlay(edge.allowsHitTesting(false)))
    }
    if let kind = props.field("data-enter").asText, ["confetti", "balls"].contains(kind) {
      let colors = (props.field("data-colors").asText ?? "").split(separator: " ").compactMap { hex(String($0)) }
      made = AnyView(made.overlay(FallingLayer(balls: kind == "balls", colors: colors.map(color))))
    }
    if style.clip == true || piece.field("tag").asText == "img" { made = AnyView(made.clipShape(shape)) }
    made = AnyView(made.overlay(floating))
    if let shades = style.shadowColor {
      made = AnyView(made.background(shape.fill(color(shades)).blur(radius: (style.shadowBlur ?? 0) / 2).offset(x: style.shadowX ?? 0, y: style.shadowY ?? 0)))
    }
    if let tilt = style.tilt { made = AnyView(made.rotationEffect(.degrees(tilt))) }
    if let lift = style.lift { made = AnyView(made.offset(y: lift)) }
    if let share = style.opacity { made = AnyView(made.opacity(share)) }
    if let name = props.field("aria-label").asText { made = AnyView(made.accessibilityLabel(Text(verbatim: name))) }
    if props.field("data-enter").asText == "rise" { made = AnyView(made.modifier(Rise())) }
    return ["h1", "h2", "h3"].contains(piece.field("tag").asText ?? "") ? AnyView(made.accessibilityAddTraits(.isHeader)) : made
  }

  /// How much of the box a side takes: its own width, or the border's.
  private func room(_ side: String, _ line: Double) -> Double { style.edge == side ? style.edgeWidth ?? 0 : line }

  /// Ruled or dotted paper, inside the border.
  @ViewBuilder private func paper(_ border: Double) -> some View {
    let rules = style.ruleColor.map(color)
    let dots = style.dotColor.map(color)
    if rules != nil || dots != nil {
      Canvas { canvas, size in
        if let rules, let gap = style.ruleGap, gap > 0 {
          let tall = style.ruleWidth ?? 1
          for y in stride(from: border + gap - tall * 1.5, to: size.height - border, by: gap) {
            canvas.fill(Path(CGRect(x: border, y: y, width: size.width - border * 2, height: tall)), with: .color(rules))
          }
        }
        if let dots, let gap = style.dotGap, gap > 0 {
          let wide = style.dotSize ?? 1
          var path = Path()
          for y in stride(from: gap / 2, to: size.height, by: gap) {
            for x in stride(from: gap / 2, to: size.width, by: gap) { path.addEllipse(in: CGRect(x: x - wide / 2, y: y - wide / 2, width: wide, height: wide)) }
          }
          canvas.fill(path, with: .color(dots))
        }
      }
      .allowsHitTesting(false)
    }
  }

  // MARK: Clicks

  private func run(_ calls: Value) {
    for call in calls.items { if let name = call.field("do").asText { kit.onAct(name, call.field("with").items) } }
  }

  @ViewBuilder private func pressable(_ view: AnyView) -> some View {
    let calls = piece.field("on").field("click")
    let held = piece.field("on").field("contextmenu")
    let disabled = props.field("disabled").truthy
    if !held.items.isEmpty {
      // A long press is what the right mouse button is on a computer.
      view.contentShape(Rectangle()).onTapGesture { run(calls) }.onLongPressGesture { run(held) }
        .accessibilityAction { run(calls) }
    } else if calls.items.isEmpty {
      view.opacity(disabled ? 0.6 : 1)
    } else {
      Button { run(calls) } label: { view }
        .buttonStyle(Pressed(lift: look(of: piece, now: ["active"]).lift ?? 0))
        .onHover { over = $0 && !disabled }
        .disabled(disabled)
        .opacity(disabled ? 0.6 : 1)
    }
  }
}

/// `data-enter="confetti"` and `data-enter="balls"`. Without movement there's no confetti, and the balls just lie there.
private struct FallingLayer: View {
  let colors: [Color]
  @State private var falling: Falling
  @State private var since = Date()
  @State private var over = false
  @Environment(\.accessibilityReduceMotion) private var still

  init(balls: Bool, colors: [Color]) {
    self.colors = colors
    _falling = State(initialValue: Falling(balls: balls))
  }

  var body: some View {
    TimelineView(.animation(paused: still || over)) { now in
      Canvas { canvas, size in
        guard !colors.isEmpty, falling.balls || !still else { return }
        let passed = Int(now.date.timeIntervalSince(since) * Falling.steps)
        falling.goOn(wide: size.width, tall: size.height, until: still || over ? falling.lasts : passed)
        for (index, bit) in falling.bits.enumerated() {
          let half = falling.balls ? bit.size : bit.size * 0.7
          let place = CGRect(x: bit.x - bit.size, y: bit.y - half, width: bit.size * 2, height: half * 2)
          let seen = falling.balls ? 1 : 1 - Double(falling.done) / Double(falling.lasts)
          canvas.fill(falling.balls ? Path(ellipseIn: place) : Path(place), with: .color(colors[index % colors.count].opacity(seen)))
        }
      }
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
    .task {
      try? await Task.sleep(for: .seconds(Double(falling.lasts) / Falling.steps))
      over = true
    }
  }
}

/// `data-enter="rise"`: comes up from below the screen to where it belongs.
private struct Rise: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var here = false

  func body(content: Content) -> some View {
    content
      .offset(y: here || still ? 0 : 700)
      .onAppear { withAnimation(.easeOut(duration: 0.28)) { here = true } }
  }
}

/// A button goes down a little under a finger, as its `:active` rule says.
private struct Pressed: ButtonStyle {
  let lift: Double

  func makeBody(configuration: Configuration) -> some View {
    configuration.label.offset(y: configuration.isPressed ? lift : 0)
  }
}

/// Arabic and Hebrew, where the letters of a word belong together.
private func hangs(_ text: String) -> Bool {
  text.unicodeScalars.contains { (0x590...0x8ff).contains($0.value) || (0xfb1d...0xfefc).contains($0.value) }
}

/// `data-enter="type"`: a text that types itself when it comes on the screen, and then goes up and down once like a
/// wave. For someone who asked for less movement it's just there. It has its whole size from the start.
private struct TypingText<Drawn: View>: View {
  let text: String
  let size: Double
  let drawn: (AttributedString) -> Drawn
  let plain: (String) -> AttributedString
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var since = Date()

  private static var letter: Double { 0.045 }
  private static var waveLetter: Double { 0.03 }
  private static var wave: Double { 0.6 }

  init(text: String, size: Double, drawn: @escaping (AttributedString) -> Drawn, plain: @escaping (String) -> AttributedString) {
    self.text = text
    self.size = size
    self.drawn = drawn
    self.plain = plain
  }

  private var end: Double { Double(text.count) * (Self.letter + (hangs(text) ? 0 : Self.waveLetter)) + (hangs(text) ? 0 : Self.wave) }

  var body: some View {
    TimelineView(.animation(paused: still || Date().timeIntervalSince(since) > end)) { now in
      drawn(still ? plain(text) : after(now.date.timeIntervalSince(since)))
    }
    .accessibilityLabel(Text(verbatim: text))
    .onChange(of: text) { since = Date() }
  }

  private func after(_ passed: Double) -> AttributedString {
    var made = plain(text)
    guard passed < end else { return made }
    var place = made.startIndex
    for at in 0..<text.count {
      let next = made.index(afterCharacter: place)
      if passed < Self.letter * Double(at + 1) {
        made[place...].foregroundColor = .clear
        break
      }
      let share = (passed - Self.letter * Double(text.count) - Self.waveLetter * Double(at)) / Self.wave
      if !hangs(text) && share > 0 && share < 1 {
        let up = share < 0.4 ? easeOut(share / 0.4) : 1 - easeOut((share - 0.4) / 0.6)
        made[place..<next].baselineOffset = up * 0.15 * size
      }
      place = next
    }
    return made
  }

  private func easeOut(_ share: Double) -> Double { 1 - pow(1 - share, 1.7) }
}

/// A text box. What's typed goes along as the last value of what it does.
private struct TextBox: View {
  let piece: Value
  let kit: ScreenView.Kit
  let font: Font
  let color: Color?
  @State private var typed = ""
  /// What was typed and hasn't come back yet. Someone who types on is ahead of the screen, and its late answers
  /// to the letters before must not take the newer ones away.
  @State private var underway: [String] = []

  private var props: Value { piece.field("props") }
  private var given: String { props.field("value").asText ?? "" }

  var body: some View {
    let hint = Text(verbatim: props.field("placeholder").asText ?? "")
    let type = props.field("type").asText
    Group {
      if type == "password" {
        SecureField(text: $typed, prompt: hint) { hint }
      } else {
        TextField(text: $typed, prompt: hint, axis: piece.field("tag").asText == "input" ? .horizontal : .vertical) { hint }
      }
    }
    .textFieldStyle(.plain)
    .font(font)
    .foregroundStyle(color ?? .primary)
    .submitLabel(type == "search" ? .search : .done)
    .disabled(props.field("disabled").truthy)
    .onAppear { typed = given }
    // The screen only changes what's typed by giving another value.
    .onChange(of: given) {
      if let answer = underway.firstIndex(of: given) { underway.removeFirst(answer + 1) } else { typed = given }
    }
    .onChange(of: typed) {
      // Also when it's back at what the screen still has: newer letters may be on their way there.
      if typed != given || !underway.isEmpty {
        underway.append(typed)
        say("input")
      }
    }
    .onSubmit { say("enter") }
  }

  private func say(_ event: String) {
    for call in piece.field("on").field(event).items {
      if let name = call.field("do").asText { kit.onAct(name, call.field("with").items + [.text(typed)]) }
    }
  }
}

/// One side of a box with a color of its own: "left" is where the text starts. The border ends where that side begins,
/// on the line from the outer corner to the inner one.
private struct SideEdge: View {
  let side: String
  let width: Double
  let next: Double
  let corners: UnevenRoundedRectangle
  let color: Color
  let dashed: Bool
  let mirrored: Bool

  var body: some View {
    Canvas { canvas, size in
      if side == "right" {
        let x = mirrored ? width / 2 : size.width - width / 2
        let line = Path { $0.move(to: CGPoint(x: x, y: 0)); $0.addLine(to: CGPoint(x: x, y: size.height)) }
        canvas.stroke(line, with: .color(color), style: StrokeStyle(lineWidth: width, dash: dashed ? [width * 2, width] : []))
        return
      }
      if side != "left" {
        let y = side == "top" ? width / 2 : size.height - width / 2
        let line = Path { $0.move(to: CGPoint(x: 0, y: y)); $0.addLine(to: CGPoint(x: size.width, y: y)) }
        canvas.stroke(line, with: .color(color), style: StrokeStyle(lineWidth: width, dash: dashed ? [width * 2, width] : []))
        return
      }
      if mirrored {
        canvas.translateBy(x: size.width, y: 0)
        canvas.scaleBy(x: -1, y: 1)
      }
      let (top, bottom) = (corners.cornerRadii.topLeading, corners.cornerRadii.bottomLeading)
      let whole = Path(roundedRect: CGRect(origin: .zero, size: size), cornerRadii: RectangleCornerRadii(topLeading: top, bottomLeading: bottom))
      // The inside has an oval corner where the two sides are not as wide.
      let inside = Path { path in
        let (above, under) = (CGSize(width: max(top - width, 0), height: max(top - next, 0)), CGSize(width: max(bottom - width, 0), height: max(bottom - next, 0)))
        path.move(to: CGPoint(x: size.width, y: next))
        path.addLine(to: CGPoint(x: width + above.width, y: next))
        path.addQuadCurve(to: CGPoint(x: width, y: next + above.height), control: CGPoint(x: width, y: next))
        path.addLine(to: CGPoint(x: width, y: size.height - next - under.height))
        path.addQuadCurve(to: CGPoint(x: width + under.width, y: size.height - next), control: CGPoint(x: width, y: size.height - next))
        path.addLine(to: CGPoint(x: size.width, y: size.height - next))
        path.closeSubpath()
      }
      let far = max(width, top, bottom)
      let part = Path { path in
        path.move(to: .zero)
        path.addLine(to: CGPoint(x: far, y: far * next / width))
        path.addLine(to: CGPoint(x: far, y: size.height - far * next / width))
        path.addLine(to: CGPoint(x: 0, y: size.height))
        path.closeSubpath()
      }
      canvas.fill(whole.subtracting(inside).intersection(part), with: .color(color))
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
