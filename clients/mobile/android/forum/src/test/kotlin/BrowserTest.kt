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
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.core.net.toUri
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.sun.net.httpserver.HttpServer
import com.wemposforum.app.ForumActivity
import com.wemposforum.shell.Vault
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.security.Security
import java.util.Base64
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Signing in through the browser, with a made-up forum that only knows that much. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-420dpi")
class BrowserTest {
  private companion object {
    const val BUTTON = "sign in with your browser"
    const val PATIENCE_MS = 15_000L
    const val APP = """"app":{"id":"a1","desk":false}"""
  }

  @get:Rule val screen = createEmptyComposeRule()
  private val forum = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
  private var challenge = ""
  @Volatile private var trades = 0

  @Before fun setUp() {
    forum.createContext("/") { asked ->
      val cookie = asked.requestHeaders.getFirst("Cookie").orEmpty()
      val body = asked.requestBody.readBytes().decodeToString()
      val signedIn = "session=made-up" in cookie
      val (status, answer) = when (asked.requestURI.path) {
        "/api/app-signin" -> 200 to """{"version":1}"""
        "/api/app-signin/redeem" -> {
          trades += 1
          val verifier = Regex("\"verifier\":\"([^\"]+)\"").find(body)!!.groupValues[1]
          val hash = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray())
          val fits = Base64.getUrlEncoder().withoutPadding().encodeToString(hash) == challenge && "\"code\":\"c1\"" in body
          if (fits) asked.responseHeaders.add("Set-Cookie", "session=made-up; Path=/; HttpOnly")
          if (fits) 200 to """{"user":{"id":1,"username":"snaccoon","role":"member"},"csrfToken":"t",$APP}""" else 400 to """{"error":"wrong code"}"""
        }
        "/api/session" -> if (signedIn) 200 to """{"user":{"id":1,"username":"snaccoon","role":"member"},"csrfToken":"t",$APP}""" else 401 to """{"error":"captcha required"}"""
        else -> if (signedIn) 200 to "{}" else 401 to """{"error":"captcha required"}"""
      }
      val bytes = answer.toByteArray()
      asked.sendResponseHeaders(status, bytes.size.toLong())
      asked.responseBody.use { it.write(bytes) }
    }
    forum.start()
    Security.addProvider(PretendKeystore)
    val app = ApplicationProvider.getApplicationContext<Application>()
    Vault(app.noBackupFilesDir.resolve("kept")).write("""{"app":{"forum":"http://localhost:${forum.address.port}"}}""")
  }

  @After fun tearDown() = forum.stop(0)

  private fun waitFor(text: String) = screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }

  private fun waitUntilGone(text: String) = screen.waitUntil(PATIENCE_MS) { screen.onAllNodesWithText(text).fetchSemanticsNodes().isEmpty() }

  private fun openBrowser(): Uri {
    val app = ApplicationProvider.getApplicationContext<Application>()
    screen.onAllNodesWithText(BUTTON).onFirst().performClick()
    screen.waitForIdle()
    val opened = shadowOf(app).nextStartedActivity
    assertTrue("on top of the app", opened.hasExtra("android.support.customtabs.extra.SESSION"))
    return opened.data!!.also { challenge = it.getQueryParameter("challenge")!! }
  }

  private fun back(query: String) = Intent(Intent.ACTION_VIEW, "wempos-forum://app-signin?$query".toUri())

  @Test fun comesBackSignedInAndStaysSignedIn() {
    val phone = ApplicationProvider.getApplicationContext<Application>()
    // The phone closed the app while the browser was open: its secret is gone, so the answer is worth nothing.
    ActivityScenario.launch<ForumActivity>(back("code=c1&state=x").setClass(phone, ForumActivity::class.java)).use { app ->
      waitFor("that sign-in didn't finish. press the button again.")
      waitFor(BUTTON)
      val page = openBrowser()
      assertEquals("/app-signin", page.path)
      assertEquals("mobile", page.getQueryParameter("app"))
      app.onActivity { it.onNewIntent(back("code=c1&state=somebody-else")) }
      screen.waitForIdle()
      assertEquals(0, trades)
      app.onActivity { it.onNewIntent(back("code=c1&state=${page.getQueryParameter("state")}")) }
      waitUntilGone(BUTTON)
      assertEquals(1, trades)
    }
    ActivityScenario.launch(ForumActivity::class.java).use {
      waitFor("more")
      assertTrue("still signed in", screen.onAllNodesWithText("sign in").fetchSemanticsNodes().isEmpty())
    }
  }
}
