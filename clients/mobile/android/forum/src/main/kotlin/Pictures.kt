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

package com.wemposforum.app

import android.content.res.AssetManager
import android.graphics.BitmapFactory
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap

/** What's behind the addresses of a screen. `ask` goes to get one. */
class Pictures(private val assets: AssetManager, private val ask: (String) -> Unit) {
  companion object {
    /** Wider or higher than any phone shows them; a photo at its own size would fill the memory. */
    const val MOST = 2048

    /** How many of its dots become one, always a power of two. */
    fun shrink(width: Int, height: Int): Int {
      var by = 1
      while (maxOf(width, height) / by > MOST) by *= 2
      return by
    }

    /** Files of moving pictures together; the oldest go first, and stand still from then on. */
    const val MOST_MOVING = 48 * 1024 * 1024

    /** A GIF, or a WebP that says it's animated. */
    fun moves(bytes: ByteArray): Boolean {
      val says = { at: Int, word: String -> bytes.size >= at + word.length && word.indices.all { bytes[at + it] == word[it].code.toByte() } }
      return says(0, "GIF8") || (says(8, "WEBPVP8X") && bytes.size > 20 && bytes[20].toInt() and 2 != 0)
    }

    fun read(bytes: ByteArray): ImageBitmap? {
      val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
      if (size.outWidth <= 0 || size.outHeight <= 0) return null
      val smaller = BitmapFactory.Options().apply { inSampleSize = shrink(size.outWidth, size.outHeight) }
      return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, smaller)?.asImageBitmap()
    }
  }

  private val crown by lazy { assets.open("crown.png").use(BitmapFactory::decodeStream).asImageBitmap() }
  private val here = mutableStateMapOf<String, ImageBitmap>()
  private val moving = mutableStateMapOf<String, ByteArray>()
  private val movingSince = mutableListOf<String>()
  private val asked = mutableSetOf<String>()

  /** Null until it's here; the screen draws itself again then. */
  fun at(address: String): ImageBitmap? {
    if (address == "art:crown") return crown
    val known = here[address]
    if (known == null && asked.add(address)) ask(address)
    return known
  }

  fun moving(address: String): ByteArray? = moving[address]

  fun put(address: String, picture: ImageBitmap, moves: ByteArray? = null) {
    here[address] = picture
    if (moves == null || moves.size > MOST_MOVING) return
    movingSince.remove(address)
    movingSince.add(address)
    moving[address] = moves
    while (moving.values.sumOf { it.size } > MOST_MOVING) moving.remove(movingSince.removeAt(0))
  }

  /** The reader's own pictures, and codes to scan, go when no screen has them any more. */
  fun keepOwn(screen: String) {
    val gone = asked.filter { it.startsWith("own:") && it !in screen }
    here.keys.removeAll(gone.toSet())
    moving.keys.removeAll(gone.toSet())
    movingSince.removeAll(gone.toSet())
    asked.removeAll(gone.toSet())
  }

  fun clear() {
    here.clear()
    moving.clear()
    movingSince.clear()
    asked.clear()
  }
}
