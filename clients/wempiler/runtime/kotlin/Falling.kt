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
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/** One thing that flies or falls; `size` is half its width. */
class Bit(var x: Float, var y: Float, var speedX: Float, var speedY: Float, val size: Float)

/**
 * `data-enter="confetti"` and `data-enter="balls"`: things that fly up or fall down inside a piece when it comes on the
 * screen. The same steps as runtime/gpui/src/falling.rs and Falling.swift.
 */
class Falling(val balls: Boolean) {
  companion object {
    /** So many steps in a second. */
    const val STEPS = 60
    private const val CONFETTI = 120
    private const val BALLS = 24
    private const val WALL = 20f
    private const val GRAVITY = 0.28f
    private const val BOUNCE = 0.6f
    /** Slower than this it lies still instead of trembling. */
    private const val STILL = 0.6f

    fun named(name: String?) = when (name) { "confetti" -> Falling(false); "balls" -> Falling(true); else -> null }

    /** Always the same for the same number, and looks like no order at all. */
    private fun scattered(number: Int, salt: Float) = abs(sin((number + 1) * salt)) * 1000 % 1
  }

  /** So many steps until the confetti is gone, or the balls lie still. */
  val lasts = if (balls) 600 else 200
  var done = 0
    private set
  var bits = listOf<Bit>()
    private set
  private var wide = 0f
  private var tall = 0f

  /** Goes on until so many steps are done. Another size of the piece starts over. */
  fun goOn(wide: Float, tall: Float, until: Int) {
    if (this.wide != wide || this.tall != tall) {
      this.wide = wide
      this.tall = tall
      done = 0
      bits = if (balls) List(BALLS, ::ball) else List(CONFETTI, ::paper)
    }
    while (done < minOf(until, lasts)) {
      if (balls) fall() else fly()
      done++
    }
  }

  /** Up, and at most 35 degrees to either side. */
  private fun paper(index: Int): Bit {
    val angle = Math.toRadians((scattered(index, 12.99f) - 0.5) * 70).toFloat()
    val speed = 45 * (0.5f + 0.5f * scattered(index, 78.23f))
    return Bit(wide / 2, tall * 0.6f, sin(angle) * speed, -cos(angle) * speed, 4f)
  }

  /** Spread out, three sizes, one after the other from above. */
  private fun ball(index: Int) = Bit(WALL + index * 53f % maxOf(wide - 2 * WALL, 1f), index * -18f, 0f, 0f, 10f + index % 3 * 4)

  private fun fly() {
    for (bit in bits) {
      bit.x += bit.speedX
      bit.y += bit.speedY + 3
      bit.speedX *= 0.9f
      bit.speedY *= 0.9f
    }
  }

  private fun fall() {
    for (bit in bits) {
      bit.speedY += GRAVITY
      bit.x += bit.speedX
      bit.y += bit.speedY
    }
    for (one in bits.indices) for (other in one + 1 until bits.size) pushApart(bits[one], bits[other])
    // The walls last: nothing is ever outside them.
    for (bit in bits) {
      if (bit.y > tall - bit.size) {
        bit.y = tall - bit.size
        bit.speedY = if (bit.speedY > STILL) -bit.speedY * BOUNCE else 0f
        bit.speedX *= 0.98f
      }
      val inside = bit.x.coerceIn(bit.size, maxOf(wide - bit.size, bit.size))
      if (inside != bit.x) {
        bit.x = inside
        bit.speedX *= -BOUNCE
      }
    }
  }

  /** Two balls never lie in each other, and bounce where they meet. */
  private fun pushApart(a: Bit, b: Bit) {
    val far = hypot(b.x - a.x, b.y - a.y)
    val need = a.size + b.size
    if (far >= need || far == 0f) return
    val wayX = (b.x - a.x) / far
    val wayY = (b.y - a.y) / far
    val meet = (a.speedX - b.speedX) * wayX + (a.speedY - b.speedY) * wayY
    val hit = maxOf(meet, 0f) * (1 + if (meet > STILL) BOUNCE else 0f) / 2
    val push = (need - far) / 2
    a.x -= wayX * push
    a.y -= wayY * push
    b.x += wayX * push
    b.y += wayY * push
    a.speedX -= wayX * hit
    a.speedY -= wayY * hit
    b.speedX += wayX * hit
    b.speedY += wayY * hit
  }
}
