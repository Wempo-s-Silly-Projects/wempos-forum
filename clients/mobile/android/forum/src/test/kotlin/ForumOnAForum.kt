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

import android.app.Activity
import android.app.Application
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasTextExactly
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.text.TextRange
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.wemposforum.app.ForumActivity
import com.wemposforum.shell.Vault
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.Security
import java.util.zip.ZipInputStream
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * The whole app against a real forum on this computer, with a member named TEST_MEMBER who has the password below and
 * no second step, and who has an alert to read: TEST_FORUM=http://localhost:8787. Without that address there's nothing to talk to, and it's skipped.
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
    // A forum with much switched on has a menu that's longer than the phone.
    screen.onAllNodesWithText(text).onLast().performScrollTo().performClick()
  }

  /** From the menu in the bar below. */
  private fun toPage(text: String) {
    tap("more")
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

  /** TEST_BANNED is a member who is banned, has the same password and didn't appeal yet. */
  @Test fun aBannedMemberHearsWhyAndAppeals() {
    val banned = System.getenv("TEST_BANNED")
    assumeTrue("TEST_BANNED isn't set", banned != null)
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      tap("sign in")
      waitFor("password")
      box("username").performTextInput(banned!!)
      box("password").performTextInput(PASSWORD)
      tap("sign in")
      waitFor("you're banned!")
      waitFor("you're back in")
      picture("120-banned")
      box("why should this ban be lifted?").performScrollTo().performTextInput("the soup was very good though")
      screen.onAllNodesWithText("appeal this ban").onLast().performScrollTo().performClick()
      waitFor("got your appeal!")
      picture("121-appealed")
    }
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

  @Test fun putsAPictureAPollAndANameInANewPost() {
    val said = "a picture ${System.currentTimeMillis()} for @moss"
    ActivityScenario.launch(ForumActivity::class.java).use { scenario ->
      waitFor("plants?")
      signIn("20-list", "21-door")
      tap("start a conversation")
      waitFor("category")
      box("what's on your mind?").performTextInput(said)
      // Somebody with that name may be in the list of posts as well.
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasContentDescription("mention a member")).fetchSemanticsNodes().isNotEmpty() }
      picture("22-names")
      tap("mossgoblin42")
      box("what's on your mind?").assertTextEquals(said + "goblin42 ")
      screen.onAllNodesWithText("attach images").onLast().performScrollTo().performClick()
      screen.waitForIdle()
      scenario.onActivity { activity ->
        val drawn = ByteArrayOutputStream().also { Bitmap.createBitmap(300, 200, Bitmap.Config.ARGB_8888).apply { eraseColor(0xff7d9b66.toInt()) }.compress(Bitmap.CompressFormat.PNG, 100, it) }
        val file = Uri.parse("content://photos/1")
        shadowOf(activity.contentResolver).registerInputStream(file, ByteArrayInputStream(drawn.toByteArray()))
        val asked = shadowOf(activity).nextStartedActivityForResult
        shadowOf(activity).receiveResult(asked.intent, Activity.RESULT_OK, Intent().apply { clipData = ClipData.newRawUri(null, file) })
      }
      waitFor("remove")
      screen.onAllNodesWithText("poll").onLast().performScrollTo().performClick()
      waitFor("add a poll")
      box("ask the forum something!").assertIsFocused().performTextInput("a good one?")
      box("option 1").performTextInput("yes")
      box("option 2").performTextInput("very")
      picture("23-poll")
      screen.onAllNodesWithText("add poll").onLast().performScrollTo().performClick()
      waitFor("poll attached!")
      picture("24-all")
      screen.onAllNodesWithText("post message").onLast().performScrollTo().performClick()
      waitFor("0 votes")
      waitFor("your post is live!")
      picture("25-live")
      screen.onAllNodesWithText("share").onFirst().performScrollTo().performClick()
      screen.waitForIdle()
      scenario.onActivity { activity ->
        val shared = shadowOf(activity).nextStartedActivity.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        check(shared?.getStringExtra(Intent.EXTRA_TEXT).orEmpty().startsWith("$forum/posts/"))
      }
      fromMenu("quote")
      screen.onAllNodes(hasSetTextAction()).onLast().assertIsFocused().assert(hasText("> @$member: a picture", substring = true))
      picture("26-quote")
    }
  }

  @Test fun writesWithTheSmallTools() {
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      signIn("30-list", "31-door")
      tap("start a conversation")
      waitFor("category")
      val words = "what's on your mind?"
      // What was copied from a web page keeps its looks.
      it.onActivity { activity ->
        val phone = activity.getSystemService(ClipboardManager::class.java)
        phone.setPrimaryClip(ClipData.newHtmlText("", "very good", "<b>very</b> <a href=\"https://moss.example/soup\">good</a>"))
      }
      box(words).performSemanticsAction(SemanticsActions.PasteText)
      waitFor("**very** [good](https://moss.example/soup)")
      box(words).performTextClearance()
      box(words).performTextInput("WHY IS THERE SO MUCH SOUP")
      waitFor("lower the caps")
      picture("32-loud")
      screen.onNodeWithText("lower the caps").performScrollTo().performClick()
      waitFor("caps lowered")
      box(words).assertTextEquals("Why is there so much soup")
      screen.onNode(hasContentDescription("add an emoji")).performScrollTo().performClick()
      waitFor("pick an emoji")
      picture("33-emoji")
      box("search emoji").performTextInput("frog")
      waitFor("1 emoji found")
      tap("🐸")
      waitFor("start a conversation")
      box(words).assertTextEquals("Why is there so much soup🐸")
      screen.onAllNodesWithText("post message").onLast().performScrollTo().performClick()
      waitFor("your post is live!")
      fromMenu("select text")
      waitFor("select the words you want")
      // Nothing can be typed there, only selected.
      screen.onAllNodes(hasContentDescription("select text")).onLast().performTextInputSelection(TextRange(13, 25))
      picture("34-part")
      screen.onAllNodesWithText("quote").onLast().performScrollTo().performClick()
      screen.onAllNodes(hasSetTextAction()).onLast().assertIsFocused().assert(hasText("> @$member: so much soup", substring = true))
      picture("35-quoted")
      // Only those words, somewhere else in the same post.
      fromMenu("select text")
      waitFor("select the words you want")
      screen.onAllNodes(hasContentDescription("select text")).onLast().performTextInputSelection(TextRange(13, 25))
      screen.onAllNodesWithText("edit").onLast().performScrollTo().performClick()
      waitFor("what should this say instead?")
      box("what should this say instead?").performTextReplacement("no soup")
      picture("36-changing")
      tap("save")
      waitFor("Why is there no soup🐸")
      picture("37-changed")
      fromMenu("delete this post")
      waitFor("you can't undo this")
      tap("delete")
      waitFor("post deleted")
    }
  }

  @Test fun looksAtSomebodysProfile() {
    val said = "nice frogs ${System.currentTimeMillis()}"
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      signIn("40-list", "41-door")
      screen.onAllNodes(hasTextExactly("mossgoblin42") and hasClickAction()).onFirst().performScrollTo().performClick()
      waitFor("view profile")
      picture("42-card")
      tap("view profile")
      waitFor("report profile")
      // Whatever it was, it's the other one now, and then the first one again.
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasText("follow") or hasText("following")).fetchSemanticsNodes().isNotEmpty() }
      val follows = screen.onAllNodesWithText("following").fetchSemanticsNodes().isNotEmpty()
      val (now, then) = if (follows) "following" to "follow" else "follow" to "following"
      tap(now)
      waitFor(if (follows) "you unfollowed @mossgoblin42" else "you're following @mossgoblin42")
      tap(then)
      waitFor(if (follows) "you're following @mossgoblin42" else "you unfollowed @mossgoblin42")
      picture("43-profile")
      tap("block")
      waitFor("block @mossgoblin42?")
      tap("cancel")
      waitFor("post to wall")
      box("post to the wall").performScrollTo().performTextInput(said)
      screen.onAllNodesWithText("post to wall").onLast().performScrollTo().performClick()
      waitFor(said)
      waitFor("posted to the wall!")
      waitFor(said)
      screen.onAllNodesWithText(said).onLast().performScrollTo()
      picture("44-wall")
      screen.onNode(hasContentDescription("back")).performClick()
      waitFor("recent activity")
    }
  }

  @Test fun goesThroughTheListsAndASearch() {
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      screen.onAllNodesWithText("load older posts").onLast().performScrollTo().performClick()
      waitFor("back to top")
      picture("50-end")
      screen.onAllNodesWithText("newest").onFirst().performScrollTo().performClick()
      waitFor("plants?")
      tap("general chatter")
      waitFor("rainy weekend")
      screen.onAllNodesWithText("ideas & suggestions").onFirst().performScrollTo().performClick()
      waitFor("#1")
      picture("51-ideas")
      tap("search")
      box("search posts and people").performTextInput("frog")
      screen.onAllNodes(hasContentDescription("search")).onLast().performClick()
      waitFor("past week")
      waitFor("mossgoblin42")
      tap("past month")
      waitFor("devlog")
      picture("52-search")
    }
  }

  /** Needs a forum with top-lists, list-filter and user-directory on. */
  @Test fun findsThingsInTheOtherLists() {
    val folder = "soups ${System.currentTimeMillis() % 1_000_000}"
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      signIn("70-list", "71-door")
      toPage("top")
      waitFor("past month")
      tap("all time")
      waitFor("pixelpickle")
      picture("72-top")
      toPage("leaderboard")
      waitFor("#1")
      picture("73-leaders")
      screen.onAllNodesWithText("see all members").onLast().performScrollTo().performClick()
      waitFor("member since")
      box("search members by name").performTextInput("moss")
      screen.onAllNodes(hasContentDescription("search")).onFirst().performClick()
      waitFor("mossgoblin42")
      picture("74-members")
      toPage("filter")
      waitFor("type tokens exactly")
      box("filter posts").performTextInput("by:mossgoblin42")
      screen.onAllNodes(hasContentDescription("search")).onFirst().performClick()
      waitFor("devlog")
      picture("75-filter")
      tap("search")
      box("search posts and people").performTextInput("frog")
      screen.onAllNodes(hasContentDescription("search")).onLast().performClick()
      waitFor("past week")
      tap("search")
      waitFor("clear recent searches")
      picture("76-recent")
      tap("clear recent searches")
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText("clear recent searches").fetchSemanticsNodes().isEmpty() }
      toPage("saved posts")
      waitFor("new folder")
      tap("new folder")
      waitFor("folder name")
      box("folder name (1 to 40 characters)").performTextInput(folder)
      picture("77-folder")
      tap("save")
      waitFor("folder created!")
      waitFor("nothing in this folder yet.")
      picture("78-folder")
      tap("delete folder")
      waitFor("the posts in it stay saved")
      tap("delete folder")
      waitFor("folder deleted.")
      screen.waitForIdle()
      screen.onAllNodesWithText(folder).assertCountEquals(0)
    }
  }

  @Test fun readsWhatAPostCanHoldAndTheRules() {
    ActivityScenario.launch(ForumActivity::class.java).use {
      signIn("80-list", "81-door")
      screen.onAllNodesWithText("packing for the trip", substring = true).onFirst().performScrollTo().performClick()
      waitFor("a surprise")
      picture("82-marked")
      screen.onAllNodesWithText("a surprise").onFirst().performScrollTo().performClick()
      picture("83-open")
      screen.onAllNodesWithText("tree view").onFirst().performScrollTo().performClick()
      waitFor("Array[2]")
      picture("84-code")
      toPage("rules")
      waitFor("forum rules")
      picture("85-rules")
      screen.onAllNodesWithText("terms").onLast().performScrollTo().performClick()
      waitFor("last updated")
      picture("86-terms")
    }
  }

  private fun press(text: String) = screen.onAllNodesWithText(text).onLast().performScrollTo().performClick()

  /** Needs a forum with user-api-keys, user-fields and custom-sidebar-sections on. */
  @Test fun savesWhatIsInTheSettings() {
    val pronouns = "they/them"
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("plants?")
      signIn("90-list", "91-door")
      toPage("settings")
      waitFor("two-factor & passkeys")
      picture("92-groups")
      box("find a setting").performTextInput("color")
      waitFor("profile color")
      picture("93-found")
      tap("profile color")
      waitFor("edit your profile")
      box("pronouns").performScrollTo().performTextReplacement("they(them)")
      press("save profile")
      // What's allowed is said again as an error.
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText("optional! letters", substring = true).fetchSemanticsNodes().size > 1 }
      box("pronouns").performScrollTo().performTextReplacement(pronouns)
      press("save profile")
      waitFor("profile updated!")
      picture("94-profile")
      waitFor("about me")
      waitFor("getting started")
      press("sky")
      waitFor("tint from my picture")
      picture("95-color")
      box("status text").performScrollTo().performTextReplacement("watering things")
      press("1 hour")
      press("set status")
      waitFor("clear status")
      picture("96-status")
      press("clear status")
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText("clear status").fetchSemanticsNodes().isEmpty() }
      press("default")
      screen.onNode(hasContentDescription("back")).performClick()
      waitFor("fun stuff")
      tap("notifications")
      waitFor("replies to your posts")
      press("replies to your posts")
      waitFor("notification settings saved!")
      press("replies to your posts")
      picture("97-notifications")
    }
  }

  @Test fun takesItsDataAlong() {
    ActivityScenario.launch(ForumActivity::class.java).use { scenario ->
      waitFor("plants?")
      signIn("100-list", "101-door")
      toPage("settings")
      waitFor("account & data")
      tap("account & data")
      waitFor("download my data")
      press("download my data")
      picture("102-data")
      val zip = ByteArrayOutputStream()
      val place = Uri.parse("content://files/1")
      screen.waitUntil(PATIENCE_MS) {
        var asked = false
        scenario.onActivity { activity ->
          val window = shadowOf(activity).nextStartedActivityForResult ?: return@onActivity
          asked = true
          check(window.intent.action == Intent.ACTION_CREATE_DOCUMENT && window.intent.getStringExtra(Intent.EXTRA_TITLE) == "wempos-forum-data.zip")
          shadowOf(activity.contentResolver).registerOutputStream(place, zip)
          shadowOf(activity).receiveResult(window.intent, Activity.RESULT_OK, Intent().setData(place))
        }
        asked
      }
      screen.waitUntil(PATIENCE_MS) { zip.size() > 0 }
      screen.waitForIdle()
      val names = ZipInputStream(ByteArrayInputStream(zip.toByteArray())).use { files -> generateSequence { files.nextEntry?.name }.toList() }
      check("data.json" in names && "posts.json" in names) { names }
      picture("103-saved")
    }
  }

  @Test fun drawsMathAndAQuoteCardAndWatchesABoard() {
    ActivityScenario.launch(ForumActivity::class.java).use { scenario ->
      waitFor("plants?")
      signIn("110-list", "111-door")
      press("show & tell")
      waitFor("gallery")
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasContentDescription("showcase picture:", substring = true)).fetchSemanticsNodes().isNotEmpty() }
      picture("112-gallery")
      waitFor("notify me about this board")
      screen.onAllNodesWithText("notify me about this board", substring = true).onFirst().performClick()
      waitFor("muted")
      picture("113-levels")
      press("new posts")
      waitFor("saved!")
      picture("114-watching")
      screen.onAllNodesWithText("recent activity").onFirst().performScrollTo().performClick()
      waitFor("plants?")
      screen.onAllNodesWithText("plants?").onFirst().performScrollTo().performClick()
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
      screen.onAllNodes(hasSetTextAction()).onLast().performScrollTo().performTextInput("a round pond is \$x^2 + y^2 = r^2\$, and all the ducks in it are \$\$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}\$\$ right?")
      picture("115-typed")
      press("reply")
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasContentDescription("\$x^2", substring = true)).fetchSemanticsNodes().isNotEmpty() }
      screen.onAllNodes(hasContentDescription("\$x^2", substring = true)).onLast().performScrollTo()
      picture("116-math")
      fromMenu("quote card")
      waitFor("light card")
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasContentDescription("plants?", substring = true)).fetchSemanticsNodes().isNotEmpty() }
      picture("117-card")
      press("download PNG")
      val png = ByteArrayOutputStream()
      val place = Uri.parse("content://files/2")
      screen.waitUntil(PATIENCE_MS) {
        var asked = false
        scenario.onActivity { activity ->
          val window = shadowOf(activity).nextStartedActivityForResult ?: return@onActivity
          asked = true
          check(window.intent.type == "image/png" && window.intent.getStringExtra(Intent.EXTRA_TITLE)!!.endsWith(".png"))
          shadowOf(activity.contentResolver).registerOutputStream(place, png)
          shadowOf(activity).receiveResult(window.intent, Activity.RESULT_OK, Intent().setData(place))
        }
        asked
      }
      screen.waitUntil(PATIENCE_MS) { png.size() > 0 }
      picture("118-saved")
    }
  }

  @Test fun changesTheLookAndTriesTheLocks() {
    ActivityScenario.launch(ForumActivity::class.java).use { scenario ->
      waitFor("plants?")
      signIn("100-list", "101-door")
      toPage("settings")
      waitFor("appearance & reading")
      tap("appearance & reading")
      waitFor("text size")
      picture("102-look")
      press("larger")
      press("on")
      press("square corners")
      picture("103-strong")
      press("standard")
      picture("104-standard")
      press("reset appearance")
      waitFor("appearance is back to the defaults.")
      screen.onNode(hasContentDescription("back")).performClick()
      tap("two-factor & passkeys")
      waitFor("no passkeys yet.")
      box("current password").performScrollTo().performTextInput("not-this-one")
      press("enable two-factor")
      waitFor("your current password isn't right.")
      picture("105-wrong")
      box("current password").performScrollTo().performTextReplacement(PASSWORD)
      press("enable two-factor")
      waitFor("otpauth URI")
      picture("106-code")
      screen.onNode(hasContentDescription("back")).performClick()
      tap("security")
      waitFor("make a key")
      box("key name").performScrollTo().performTextInput("a test key")
      press("make a key")
      waitFor("it can't be shown again")
      picture("107-key")
      press("copy code")
      screen.waitForIdle()
      scenario.onActivity { activity ->
        val clip = checkNotNull(activity.getSystemService(ClipboardManager::class.java).primaryClip)
        check(clip.getItemAt(0).text.startsWith("wk_") && clip.description.extras.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE))
      }
      press("delete")
      waitFor("keys: 0 of 5")
      picture("108-no-key")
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
