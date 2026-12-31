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

import android.animation.ValueAnimator
import android.app.Application
import android.content.ComponentName
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.wemposforum.app.Pictures
import com.wemposforum.shell.ForumScreen
import java.time.Duration
import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import wempiler.Value

/** Red for a moment, then blue. */
private const val TWO_FRAMES = "R0lGODlhKAAeAIEAAMgoKAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAKAAeAAAIOgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsqTJkyhTqlzJsqXLlzAxBgQAIfkEAQoAAQAsAAAAACgAHgCBKDzIAAAAAAAAAAAACDoAAQgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcyLGjx48gQ4ocSbKkyZMoU6pcybKly5cwMQYEADs="
private const val PATIENCE_MS = 10_000L

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class MovingTest {
  @get:Rule(order = 0) val window = object : ExternalResource() {
    override fun before() {
      val app = ApplicationProvider.getApplicationContext<Application>()
      shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app, ComponentActivity::class.java))
    }
    override fun after() = animations(1f)
  }
  @get:Rule(order = 1) val screen = createComposeRule()

  private val gif = Base64.getDecoder().decode(TWO_FRAMES)
  private val pictures = Pictures(ApplicationProvider.getApplicationContext<Application>().assets) {}
  private val piece = Value.fromJson("""{"tag":"img","props":{"src":"/a","alt":"soup","data-gif":"animated GIF"},"on":{},"children":[]}""")

  /** What the switch in the phone's settings does. */
  private fun animations(scale: Float) {
    ValueAnimator::class.java.getMethod("setDurationScale", Float::class.javaPrimitiveType).invoke(null, scale)
  }

  private fun draw() {
    pictures.put("/a", checkNotNull(Pictures.read(gif)), gif)
    screen.setContent { ForumScreen(piece, emptyList(), false, Color.White, pictures::at, moving = pictures::moving) { _, _ -> } }
  }

  /** The test's own clock stands still, so it goes a frame further each time. */
  private fun turnsBlue() = screen.waitUntil(PATIENCE_MS) {
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(60))
    blue()
  }

  private fun blue(): Boolean {
    val dots = screen.onNode(hasContentDescription("soup")).captureToImage().toPixelMap()
    val dot = dots[dots.width * 3 / 4, dots.height / 2]
    return dot.blue > dot.red
  }

  @Test fun aGifMovesByItself() {
    draw()
    turnsBlue()
    screen.onNode(hasContentDescription("animated GIF")).assertDoesNotExist()
  }

  @Test fun withAnimationsOffItWaitsForAPress() {
    animations(0f)
    draw()
    repeat(5) {
      shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(60))
      assertFalse("the first frame", blue())
    }
    screen.onNode(hasContentDescription("animated GIF")).performClick()
    turnsBlue()
    screen.onNode(hasContentDescription("animated GIF")).performClick()
    screen.waitForIdle()
    assertFalse("the first frame again", blue())
  }

  @Test fun onlyPicturesThatMoveAreKeptAsFiles() {
    val webp = "RIFF....WEBPVP8X....".toByteArray()
    assertTrue(Pictures.moves(gif) && Pictures.moves(webp + 2))
    assertFalse(Pictures.moves(webp + 1) || Pictures.moves(webp) || Pictures.moves("GIF".toByteArray()))
    val drawn = checkNotNull(Pictures.read(gif))
    val half = ByteArray(Pictures.MOST_MOVING / 2)
    for (name in listOf("/a", "/b", "/c")) pictures.put(name, drawn, half)
    assertNull("the oldest stands still now", pictures.moving("/a"))
    assertNotNull(pictures.at("/a"))
    pictures.put("/d", drawn, ByteArray(Pictures.MOST_MOVING + 1))
    assertEquals(listOf(true, true, false), listOf("/b", "/c", "/d").map { pictures.moving(it) != null })
  }
}
