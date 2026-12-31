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
  private val asked = mutableSetOf<String>()

  /** Null until it's here; the screen draws itself again then. */
  fun at(address: String): ImageBitmap? {
    if (address == "art:crown") return crown
    val known = here[address]
    if (known == null && asked.add(address)) ask(address)
    return known
  }

  fun put(address: String, picture: ImageBitmap) { here[address] = picture }

  /** The reader's own pictures, and codes to scan, go when no screen has them any more. */
  fun keepOwn(screen: String) {
    val gone = asked.filter { it.startsWith("own:") && it !in screen }
    here.keys.removeAll(gone.toSet())
    asked.removeAll(gone.toSet())
  }

  fun clear() {
    here.clear()
    asked.clear()
  }
}
