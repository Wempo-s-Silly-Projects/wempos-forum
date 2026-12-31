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

import android.app.Application
import android.content.ComponentName
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import com.wemposforum.shell.ForumScreen
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import wempiler.Value

/** Somebody types faster than the Rust side answers. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class TypingTest {
  /** An empty window for the box, known to the test only: the app itself has just the one. */
  @get:Rule(order = 0) val window = object : ExternalResource() {
    override fun before() {
      val app = ApplicationProvider.getApplicationContext<Application>()
      shadowOf(app.packageManager).addActivityIfNotPresent(ComponentName(app, ComponentActivity::class.java))
    }
  }
  @get:Rule(order = 1) val screen = createComposeRule()

  private fun box(value: String): Value = Value.fromJson(
    """{"tag":"input","props":{"name":"place","value":"$value"},"on":{"input":[{"do":"typed","with":[]}]},"children":[]}""",
  )

  @Test fun lateScreensDontEatLetters() {
    var given by mutableStateOf("")
    // Typing says the text first, and then the part before the cursor.
    val said = mutableListOf<Value>()
    screen.setContent { ForumScreen(box(given), emptyList(), false, Color.White) { _, with -> said += with.first() } }
    val field = screen.onNode(hasSetTextAction())
    for (letter in listOf("a", "b", "c")) { field.performTextInput(letter); screen.waitForIdle() }
    assertEquals(listOf("a", "ab", "abc").map(Value::Text), said)
    // The answers to the first letters arrive now.
    for (late in listOf("a", "ab", "abc")) {
      given = late
      screen.waitForIdle()
      field.assertTextEquals("abc")
    }
    // Another value is the screen's own idea, and wins: a sent form is empty again.
    given = ""
    screen.waitForIdle()
    field.assertTextEquals("")
  }

  @Test fun aLetterThatCrossesTheScreensOwnTextDoesntHide() {
    var given by mutableStateOf("")
    screen.setContent { ForumScreen(box(given), emptyList(), false, Color.White) { _, _ -> } }
    val field = screen.onNode(hasSetTextAction())
    field.performTextInput("h")
    for (late in listOf("a starting text", "h")) {
      given = late
      screen.waitForIdle()
    }
    field.assertTextEquals("h")
  }
}
