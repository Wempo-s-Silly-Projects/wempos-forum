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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import com.wemposforum.app.Pictures
import com.wemposforum.shell.ForumScreen
import java.time.Duration
import java.util.Base64
import java.util.zip.GZIPInputStream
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
import wempiler.screens.posts.STYLES

/** Red for a moment, then blue. */
private const val TWO_FRAMES = "R0lGODlhKAAeAIEAAMgoKAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAKAAeAAAIOgABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsqTJkyhTqlzJsqXLlzAxBgQAIfkEAQoAAQAsAAAAACgAHgCBKDzIAAAAAAAAAAAACDoAAQgcSLCgwYMIEypcyLChw4cQI0qcSLGixYsYM2rcyLGjx48gQ4ocSbKkyZMoU6pcybKly5cwMQYEADs="
/** The same two at 1400 by 1000, zipped. */
private const val WIDE_FRAMES = "H4sIAAAAAAAC/+3W60/ThxoH8Do9QBSQbAYIOMfZFqiISJwBDpiFswuU0hayGSDoHLsEEBGJM0DQLHgZZVgKU0dZQSy3trSllFtbWkQEpPeCghTLrdx6v99+vdKzneSc8yecNzxvvsnz5Hn3ffHJyExP/sd31X9THrwDAnHBYNB/5u++I4gvL3z9+T9zvjwbn3DwwF8r5yHQ4T8z7q/7Xy+gAB/oQMBxCA334l7Ae7GXuLTOaWTIR9B2yGDXywfhn5Sucge7OU1Rnzcczxzq4T0Cf026xBvqFWASfuC3Zw7jRW3JP6lXecOEuadp9w6/Dx0hvuqGPIr9hj/St0DI6YY+gY6S3pDzh0vX+KNkyUDhdMP7WXTK2+GSBdI3Anr/CqNim/8ki0FdY1db1GsCxsDG89qDR07AmLTN6fr3Tl0WMge3Oc0fZXXAxoZ2Ba2fXF0Xjg0r5nCfPzgBZ42oFohfky+LWKMaCe0HQQecTdetMH/SrIvYDMPG5L0jHyDGmaZt7qNT34rHxyyK+e6sp4hnLJtmefjqhvgZGzDIph/4PsieGHdalAvkb+cmnrkB47bgafbzCa/bYdFszD1/7vOB/MCy2kOhJbI7AdFE2d3ARKXsXkg6ePP+sdySzV/Ci4ibdccrlZvIqDrwVv3HLSVbv4LxxK2GOLpy60HCLHgbdW6pZLsxWU7cRp+3K7eb0vxO7jR/EXpl5zdIdN/OQ1iiaudRTvrJ3ccXcq/s/p5f1LfbcqlStYsprDspb/2x5Yr8jxJ8nxxbRlfJ2ypmTyraby5dUTyplvcpOm7bVYqntX6xStz90FJlZ300SdmFSlQru5vTY1U9j3NLVb2tRSQVvr1SrSLg6mLVxJ6WUnUfEU9Skyh0tZpMm/XFaigjS6WafqacpKGO29WagUm/U1raTOhV7SA3mqwdEiZqtMPz6ad0I4u5V3Wjy0VkHX21UqNjyOpO6Zk7LVf1Y0o8Wc/S0jV6tnH2lGHcunTV8MwhJxsmPHaN4TnIP844eSiszPgiIIZinApM0hqnQzLiTDPH8spML8OLKabZ41VaEycKGWfmfowpM/PABIqZH8fQmgUJnDiL8JykzCJKVlAs4vOA1jKX5n/aOv9F2DXrK0hMv/U1LElnXcjJOG1bvJB3zfYmv7jftnSpSmeTFCJP25d/xFyzvy0h9NulZQydfaWCcxpYvSm5BqxVK/qB9duATwds1PrHO2T3w8odm/UxVMcWKknv2G7OiHfuPM4rd+62FlOd8vYqvVOBQ8a7lD2YcpeKSKC61BSG3qWhceLd2hFJuVvHVFDd+nFA7zZM+p/xGGfCrntM3JgBj1mYZPBY5jPOeK2Lede9tuXiAa99tcrgBWTIM3uOHcz1PaeSMLDn0jIMe24j54zPY5Vc93kdigHfngcw/NnAQBzIHzL5ToSxNgCGeyeMO+mXYrwTgsIdioG8OFxgvBsuxPklcV8E1xjvRQV2BmRApt7FGu+DYZ2H87hToSzjLwmozsBiyHSE1FiXLOwMruJOn3AZkWmBXSE+JGTmwwhTPQTW9S6GOxOdYvo1B9V1jAB5GVtgasgXdoUyuC/ja0wPCgO7wzmQ2bNYE6oE1h0h4c4mskyNFaju4woIJ0VqQlcLu08AXM6nLlNTbWBPlH8m97MIc3M9rOfDMB43PcX8WzOq5+OYTB60wPywVdgTncTjIWrMj3CBveCMTP5XWPNjIqw3No/Hz2WZf6eheuOKMwUFUnMLU9gbX8UTXHaZMZOB+ARkpvD7CEsrF4Y/i+EJi1Isf8yj8OcImaLSAgt2WYhPZPBE5TWWNlkgIZmTKb6BtbQrYYQUCU9cybI8MaII5xWZczVSS4dDSPgU4PnmfnZZnoKCiGn+0Pm7EVZcAJz4WRh/vi7F2hnSSPwiBvqqocDaFS4ipifxX6FrrN1RQX2QDOjrh1hrDxjeB83jv25hWXsTGvtgxdAFrNSKTxb1Iar4Cx0uKyEtiJSDhC52RdiIEDjpKwx/EZ9i68tpJF0gQN+QCmykfBEpl8F/Q62xkQuDyPkc6NIQ1kYpgZMLJPwlOsvWX9FIvqSASlhSG7VaRL4M8CUTLttAbRCl0D9reSrCTquHU74PEyzPptgHmxspP8ZkveUX2IdaRZSiJMFbcY19GBfUX5KRJX2NtY8Q4f2leQLpEss+SmvsLyvOWpH6pHY6U9RfXiVYWXfZGZNB1Apk1upWBMDkwqk3MIJVeQowNt9IvUnIWlMXAKxlEbWSIVjT1wBsWdBANSdr3YwFxpXwgRqJYN3OAp4ZGwduK7I2XFJgwiEa+BkQbOy5gOegYFqtP0z2TqRjMgBBuxsmlPmlOl6EoGn3Y2Cbhy86psLFtLok4WbwLcd0VPBgfQZs6902xwwYMdiQJ9wKZTteJqAHUcWw7YgVx2yyeBBdJdw+4XZw0oKHmpGwnQ8jnVwIYughRrgTnerk5aCHHhNgu7EXnfx88VALQ7gbf8spKAwebuXA5GfbnMISxDBWIpQnsp0+UQV6uF0BU6SsOMXV4uEOQKj41O2cqw0ewfnDlZ9FuubrESNdYSJleqrrVTN6pCcGroJedL1uFY/gk0QqxC3XAi54lJgBV3/V5lokIkZJeSJ1Ltv1hoYepRTDNQUrriWmeJRaJdJcdrskk8F0GhKu/T7SvcxF0IcwIm1RqvvtPJo+QoDrSi+6pctiOp0h0pXfcq/IghlMDlx/o829qkQwWBKRvpLtXjOiGeMKuKFmxb3uEDMmAJHhZ7d7A3SUOemPMN6N9MgCsplTYWJjXapnM6SJORODMDVc9GyFzzFnk8Qm9C3PdtTRMW4GwvywzbMDrs8e4+eJzS1sz25C05iwGGHBrnjkyXNj4iqxpcPtUaQdZc0jEdauSK8Sks16jRFb8aleVU4Ta5GAsJEuetX5c6wlhthGveXVFB5lL3MQ9qE2r7Ykmy2ViO10tldX0cReVSAA1opXXz3HXgfEwITba6g9Oi7zz3ZMRe4Z6xU30v6NkwOHQQf+h5M74PPc/2pmHyr7UNmHyj5U9qGyD5V9qOxD5f8IldR/AX0OsYtzEQAA"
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

  /** Like in a post: nothing around it says how big it is. */
  private val inAPost = Value.fromJson("""{"tag":"div","props":{"class":"pictures"},"on":{},"children":[{"tag":"button","props":{"class":"picture-button"},"on":{},"children":[
    {"tag":"img","props":{"class":"picture","src":"/a","alt":"soup","data-gif":"animated GIF"},"on":{},"children":[]}]}]}""")

  /** What the switch in the phone's settings does. */
  private fun animations(scale: Float) {
    ValueAnimator::class.java.getMethod("setDurationScale", Float::class.javaPrimitiveType).invoke(null, scale)
  }

  private fun draw(piece: Value = this.piece, gif: ByteArray = this.gif) {
    pictures.put("/a", checkNotNull(Pictures.read(gif)), gif)
    screen.setContent { ForumScreen(piece, STYLES, false, Color.White, pictures::at, moving = pictures::moving) { _, _ -> } }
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

  @Test fun itStaysAsBigAsThePicture() {
    animations(0f)
    draw(inAPost, GZIPInputStream(Base64.getDecoder().decode(WIDE_FRAMES).inputStream()).readBytes())
    val before = screen.onNode(hasContentDescription("soup")).fetchSemanticsNode().size
    assertTrue("bigger than the badge: $before", before.width >= 300)
    screen.onNode(hasContentDescription("animated GIF")).performClick()
    turnsBlue()
    assertEquals(before, screen.onNode(hasContentDescription("soup")).fetchSemanticsNode().size)
  }

  @Test fun farDownItMovesOnceItsInView() {
    val list = """{"tag":"div","props":{"class":"side-list"},"on":{},"children":[{"tag":"div","props":{"style":{"height":"200rem"}},"on":{},"children":[]},${inAPost.toJson()}]}"""
    draw(Value.fromJson("""{"tag":"div","props":{"class":"desk"},"on":{},"children":[$list]}"""))
    screen.onNode(hasContentDescription("soup")).performScrollTo()
    turnsBlue()
  }

  /** A tap draws the whole screen again, and on a slow phone that takes long. */
  @Test fun whatStaysTheSameIsntDrawnAgain() {
    fun page(words: String) = Value.fromJson("""{"tag":"div","props":{},"on":{},"children":[${inAPost.toJson()},"$words"]}""")
    var asked = 0
    var tree by mutableStateOf(page("one"))
    pictures.put("/a", checkNotNull(Pictures.read(gif)))
    val picture = { address: String -> asked++; pictures.at(address) }
    screen.setContent { ForumScreen(tree, STYLES, false, Color.White, picture) { _, _ -> } }
    screen.onNodeWithText("one").assertExists()
    val before = asked
    tree = page("two")
    screen.onNodeWithText("two").assertExists()
    assertEquals("only the words changed", before, asked)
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
