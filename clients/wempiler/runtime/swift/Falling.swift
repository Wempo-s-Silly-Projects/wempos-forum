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

/// One thing that flies or falls; `size` is half its width.
public struct Bit {
  public var x: Double
  public var y: Double
  var speedX: Double
  var speedY: Double
  public let size: Double
}

/// `data-enter="confetti"` and `data-enter="balls"`: things that fly up or
/// fall down inside a piece when it comes on the screen. The same steps as
/// runtime/gpui/src/falling.rs and Falling.kt.
public final class Falling {
  /// So many steps in a second.
  public static let steps = 60.0
  private static let wall = 20.0
  private static let gravity = 0.28
  private static let bounce = 0.6
  /// Slower than this it lies still instead of trembling.
  private static let still = 0.6

  public let balls: Bool
  /// So many steps until the confetti is gone, or the balls lie still.
  public let lasts: Int
  public private(set) var done = 0
  public private(set) var bits: [Bit] = []
  private var wide = 0.0
  private var tall = 0.0

  public init(balls: Bool) {
    self.balls = balls
    lasts = balls ? 600 : 200
  }

  /// Goes on until so many steps are done. Another size of the piece starts over.
  public func goOn(wide: Double, tall: Double, until: Int) {
    if self.wide != wide || self.tall != tall {
      self.wide = wide
      self.tall = tall
      done = 0
      bits = balls ? (0..<24).map(ball) : (0..<120).map(paper)
    }
    while done < min(until, lasts) {
      if balls { fall() } else { fly() }
      done += 1
    }
  }

  /// Always the same for the same number, and looks like no order at all.
  private func scattered(_ number: Int, _ salt: Double) -> Double {
    (abs(sin(Double(number + 1) * salt)) * 1000).truncatingRemainder(dividingBy: 1)
  }

  /// Up, and at most 35 degrees to either side.
  private func paper(_ index: Int) -> Bit {
    let angle = (scattered(index, 12.99) - 0.5) * 70 * Double.pi / 180
    let speed = 45 * (0.5 + 0.5 * scattered(index, 78.23))
    return Bit(x: wide / 2, y: tall * 0.6, speedX: sin(angle) * speed, speedY: -cos(angle) * speed, size: 4)
  }

  /// Spread out, three sizes, one after the other from above.
  private func ball(_ index: Int) -> Bit {
    let along = (Double(index) * 53).truncatingRemainder(dividingBy: max(wide - 2 * Self.wall, 1))
    return Bit(x: Self.wall + along, y: Double(index) * -18, speedX: 0, speedY: 0, size: 10 + Double(index % 3) * 4)
  }

  private func fly() {
    for at in bits.indices {
      bits[at].x += bits[at].speedX
      bits[at].y += bits[at].speedY + 3
      bits[at].speedX *= 0.9
      bits[at].speedY *= 0.9
    }
  }

  private func fall() {
    for at in bits.indices {
      bits[at].speedY += Self.gravity
      bits[at].x += bits[at].speedX
      bits[at].y += bits[at].speedY
    }
    for one in bits.indices {
      for other in bits.indices where other > one { pushApart(one, other) }
    }
    // The walls last: nothing is ever outside them.
    for at in bits.indices {
      let size = bits[at].size
      if bits[at].y > tall - size {
        bits[at].y = tall - size
        bits[at].speedY = bits[at].speedY > Self.still ? -bits[at].speedY * Self.bounce : 0
        bits[at].speedX *= 0.98
      }
      let inside = min(max(bits[at].x, size), max(wide - size, size))
      if inside != bits[at].x {
        bits[at].x = inside
        bits[at].speedX *= -Self.bounce
      }
    }
  }

  /// Two balls never lie in each other, and bounce where they meet.
  private func pushApart(_ one: Int, _ other: Int) {
    let (a, b) = (bits[one], bits[other])
    let far = hypot(b.x - a.x, b.y - a.y)
    let need = a.size + b.size
    guard far < need, far > 0 else { return }
    let wayX = (b.x - a.x) / far
    let wayY = (b.y - a.y) / far
    let meet = (a.speedX - b.speedX) * wayX + (a.speedY - b.speedY) * wayY
    let hit = max(meet, 0) * (1 + (meet > Self.still ? Self.bounce : 0)) / 2
    let push = (need - far) / 2
    bits[one].x -= wayX * push
    bits[one].y -= wayY * push
    bits[other].x += wayX * push
    bits[other].y += wayY * push
    bits[one].speedX -= wayX * hit
    bits[one].speedY -= wayY * hit
    bits[other].speedX += wayX * hit
    bits[other].speedY += wayY * hit
  }
}
