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

import android.animation.ValueAnimator
import android.graphics.ImageDecoder
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.painter.Painter
import java.io.IOException
import java.nio.ByteBuffer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The phone's own switch: with animations off, pictures stand still too. */
internal fun mayMove(): Boolean = ValueAnimator.areAnimatorsEnabled()

/** Draws the frame that's up. */
private class MovingPainter(private val movie: Drawable, override val intrinsicSize: Size) : Painter() {
  var frame by mutableIntStateOf(0)
  override fun DrawScope.onDraw() {
    // Reading it is what draws this again when it changes.
    frame.let {
      movie.setBounds(0, 0, size.width.toInt(), size.height.toInt())
      drawIntoCanvas { canvas -> movie.draw(canvas.nativeCanvas) }
    }
  }
}

/** Null: there's only one frame, or this phone can't read it. */
@RequiresApi(Build.VERSION_CODES.P)
private fun decode(bytes: ByteArray, most: Int): AnimatedImageDrawable? = try {
  ImageDecoder.decodeDrawable(ImageDecoder.createSource(ByteBuffer.wrap(bytes))) { decoder, info, _ ->
    var by = 1
    while (maxOf(info.size.width, info.size.height) / by > most) by *= 2
    decoder.setTargetSampleSize(by)
  } as? AnimatedImageDrawable
} catch (error: IOException) {
  Log.w("wempiler", "a picture that should move can't be read", error)
  null
} catch (error: OutOfMemoryError) {
  Log.w("wempiler", "no room for a picture that moves", error)
  null
}

/** As big as [still], whatever size it's read at. Null until it's ready, and on phones before Android 9: the still picture stays then. */
@Composable
internal fun movingPainter(bytes: ByteArray, most: Int, still: Size): Painter? {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null
  var movie by remember(bytes) { mutableStateOf<AnimatedImageDrawable?>(null) }
  LaunchedEffect(bytes) { movie = withContext(Dispatchers.IO) { decode(bytes, most) } }
  val ready = movie ?: return null
  val painter = remember(ready, still) { MovingPainter(ready, still) }
  DisposableEffect(painter) {
    val window = Handler(Looper.getMainLooper())
    ready.callback = object : Drawable.Callback {
      override fun invalidateDrawable(who: Drawable) { painter.frame += 1 }
      override fun scheduleDrawable(who: Drawable, what: Runnable, at: Long) { window.postAtTime(what, who, at) }
      override fun unscheduleDrawable(who: Drawable, what: Runnable) { window.removeCallbacks(what, who) }
    }
    ready.start()
    onDispose {
      ready.stop()
      ready.callback = null
      window.removeCallbacksAndMessages(ready)
    }
  }
  return painter
}
