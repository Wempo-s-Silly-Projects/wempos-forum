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
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.wemposforum.admin.DeskActivity
import com.wemposforum.shell.Vault
import java.io.File
import java.nio.ByteBuffer
import java.security.Security
import java.util.Locale
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The whole app against a real forum on this computer, with the people from scripts/desk-test-forum.js:
 * DESK_FORUM=http://localhost:8787. Without that address there's nothing to talk to, and it's skipped.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-420dpi")
class DeskOnAForum {
  private companion object {
    const val PASSWORD = "made-up-password-1"
    const val SEED = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
    const val PATIENCE_MS = 15_000L
  }

  @get:Rule val screen = createEmptyComposeRule()
  private val forum = System.getenv("DESK_FORUM")

  @Before fun setUp() {
    assumeTrue("DESK_FORUM isn't set", forum != null)
    assumeTrue("only ever on this computer", forum!!.startsWith("http://localhost:"))
    Security.addProvider(PretendKeystore)
    val app = ApplicationProvider.getApplicationContext<Application>()
    Vault(app.noBackupFilesDir.resolve("kept")).write("""{"app":{"origin":"$forum"}}""")
  }

  private fun code(): String {
    val letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
    val bits = SEED.flatMap { letter -> (4 downTo 0).map { letters.indexOf(letter) shr it and 1 } }
    val key = bits.chunked(8).filter { it.size == 8 }.map { it.fold(0) { sum, bit -> sum * 2 + bit }.toByte() }.toByteArray()
    val step = ByteBuffer.allocate(8).putLong(System.currentTimeMillis() / 30_000).array()
    val hash = Mac.getInstance("HmacSHA1").apply { init(SecretKeySpec(key, "HmacSHA1")) }.doFinal(step)
    val number = ByteBuffer.wrap(hash, hash.last().toInt() and 15, 4).int and Int.MAX_VALUE
    return String.format(Locale.ROOT, "%06d", number % 1_000_000)
  }

  private fun waitFor(text: String) = screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
  private fun type(label: String, text: String) = screen.onNode(hasSetTextAction() and hasContentDescription(label)).performTextInput(text)
  private fun tap(text: String) = screen.onAllNodesWithText(text).onFirst().performClick()

  private fun picture(name: String) {
    screen.waitForIdle()
    val folder = File(System.getProperty("java.io.tmpdir"), "desk").apply { mkdirs() }
    folder.resolve("$name.png").outputStream().use { screen.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
  }

  @Test fun signsInWithBothStepsAndStaysSignedIn() {
    ActivityScenario.launch(DeskActivity::class.java).use {
      waitFor("sign in")
      picture("1-door")
      type("username", "deskowner")
      type("password", PASSWORD)
      picture("2-filled-in")
      tap("sign in")
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().size == 1 }
      picture("3-code")
      screen.onNode(hasSetTextAction()).performTextInput(code())
      tap("sign in")
      waitFor("overview")
      waitFor("hidden posts")
      picture("4-overview")
      tap("people")
      waitFor("find a member")
      picture("5-people")
      tap("reports")
      screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText("report #", substring = true).fetchSemanticsNodes().isNotEmpty() }
      picture("6-reports")
      tap("profile — bargainbeetle")
      waitFor("ban member")
      picture("7-member")
      tap("ban member")
      waitFor("cancel")
      type("reason to ban bargainbeetle", "socks, socks and more socks")
      tap("1 day")
      picture("8-ban")
      screen.onAllNodesWithText("ban member").onLast().performClick()
      waitFor("unban user")
      picture("9-banned")
      tap("unban user")
      type("reason to unban bargainbeetle", "said sorry")
      screen.onAllNodesWithText("unban user").onLast().performClick()
      waitFor("ban member")
      tap("more")
      waitFor("site health")
      picture("10-more")
    }
    // The next start: no password any more.
    ActivityScenario.launch(DeskActivity::class.java).use {
      waitFor("hidden posts")
      picture("11-next-start")
    }
  }
}
