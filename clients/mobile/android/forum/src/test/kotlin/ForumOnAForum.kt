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
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.text.TextRange
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.wemposforum.app.ForumActivity
import com.wemposforum.shell.Vault
import java.io.File
import java.security.Security
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The whole app against a real forum on this computer, with a member named TEST_MEMBER who has the password below and
 * no second step: TEST_FORUM=http://localhost:8787. Without that address there's nothing to talk to, and it's skipped.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-420dpi")
class ForumOnAForum {
  private companion object {
    const val PASSWORD = "made-up-password-1"
    const val PATIENCE_MS = 15_000L
  }

  @get:Rule val screen = createEmptyComposeRule()
  private val forum = System.getenv("TEST_FORUM")
  private val member = System.getenv("TEST_MEMBER") ?: "sleepy_cactus"

  @Before fun setUp() {
    assumeTrue("TEST_FORUM isn't set", forum != null)
    assumeTrue("only ever on this computer", forum!!.startsWith("http://localhost:"))
    Security.addProvider(PretendKeystore)
    val app = ApplicationProvider.getApplicationContext<Application>()
    check(Vault(app.noBackupFilesDir.resolve("kept")).write("""{"app":{"forum":"$forum"}}""")) { "nothing can be kept" }
  }

  private fun waitFor(text: String) = screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }
  private fun box(label: String) = screen.onNode(hasSetTextAction() and hasContentDescription(label))
  private fun tap(text: String) = screen.onAllNodesWithText(text).onLast().performClick()

  private fun fromMenu(text: String) {
    screen.onAllNodes(hasContentDescription("more")).onFirst().performClick()
    waitFor(text)
    tap(text)
  }

  private fun picture(name: String) {
    screen.waitForIdle()
    val folder = File(System.getProperty("java.io.tmpdir"), "forum").apply { mkdirs() }
    folder.resolve("$name.png").outputStream().use { screen.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
  }

  private fun signIn(before: String, door: String) {
    picture(before)
    tap("sign in")
    waitFor("password")
    box("username").assertIsFocused()
    box("username").performTextInput(member)
    box("password").performTextInput(PASSWORD)
    picture(door)
    tap("sign in")
    screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasSetTextAction() and hasContentDescription("password")).fetchSemanticsNodes().isEmpty() }
  }

  @Test fun signsInRepliesAndStaysSignedIn() {
    val said = "hi from a phone ${System.currentTimeMillis()}"
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      signIn("1-list", "2-door")
      picture("3-member")
      screen.onAllNodesWithText("plants?").onFirst().performScrollTo().performClick()
      // A post with a few replies has a box to look through them as well; the one to write in comes last.
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
      picture("4-post")
      screen.onAllNodes(hasSetTextAction()).onLast().performScrollTo().performTextInput(said)
      picture("5-reply")
      screen.onAllNodesWithText("reply").onLast().performScrollTo().performClick()
      waitFor("reply posted")
      picture("6-replied")
      // The list is where it was.
      screen.onNode(hasContentDescription("back")).performClick()
      waitFor("recent activity")
      screen.onAllNodesWithText("plants?").onFirst().assertIsDisplayed()
      picture("7-back")
    }
    // The next start: no password any more.
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      picture("8-next-start")
    }
  }

  @Test fun changesAndDeletesItsOwnPost() {
    val said = "a post 🐸 ${System.currentTimeMillis()}"
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      signIn("10-list", "11-door")
      tap("start a conversation")
      waitFor("category")
      box("what's on your mind?").assertIsFocused().performTextInput(said)
      box("what's on your mind?").performTextInputSelection(TextRange(2, 6))
      // The button writes around the words and leaves them picked, so a second one goes around them too.
      screen.onNode(hasContentDescription("bold")).performScrollTo().performClick()
      screen.onNode(hasContentDescription("italic")).performScrollTo().performClick()
      box("what's on your mind?").assertTextEquals(said.replace("post", "***post***"))
      picture("12-bold")
      screen.onAllNodesWithText("post message").onLast().performScrollTo().performClick()
      waitFor("your post is live!")
      picture("13-live")
      screen.onAllNodes(hasContentDescription("more")).onFirst().performClick()
      waitFor("edit this post")
      picture("14-menu")
      tap("save this post")
      waitFor("saved!")
      fromMenu("subscribe to this post")
      fromMenu("unsubscribe from this post")
      fromMenu("mute post")
      waitFor("post muted")
      fromMenu("edit this post")
      box("edit post").assertIsFocused().performTextInput(" and more")
      tap("save")
      waitFor("edit saved!")
      waitFor("and more")
      picture("15-edited")
      fromMenu("delete this post")
      waitFor("you can't undo this")
      picture("16-question")
      tap("delete")
      waitFor("post deleted")
      screen.onAllNodesWithText(said.substringAfter("🐸 "), substring = true).assertCountEquals(0)
      tap("alerts")
      waitFor("mark all read")
      picture("17-alerts")
      tap("mark all read")
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText("mark all read").fetchSemanticsNodes().isEmpty() }
      picture("18-all-read")
    }
  }

  @Config(qualifiers = "w1280dp-h800dp-land-mdpi")
  @Test fun aTabletShowsThePostNextToTheList() {
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      screen.onAllNodesWithText("plants?").onFirst().performScrollTo().performClick()
      waitFor("do your plants have names?")
      waitFor("general chatter")
      picture("9-tablet")
    }
  }
}
