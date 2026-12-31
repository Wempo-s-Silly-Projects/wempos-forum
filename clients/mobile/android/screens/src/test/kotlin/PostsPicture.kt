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

import android.graphics.BitmapFactory
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import java.io.File
import org.junit.Rule
import org.junit.Test
import wempiler.Screen
import wempiler.Value
import wempiler.screens.posts.STYLES
import wempiler.screens.posts.posts

/** Draws the post list the way an Android phone does. */
class PostsPicture {
  @get:Rule val phone = Paparazzi(deviceConfig = DeviceConfig.PIXEL_6, useDeviceResolution = true)

  private val example = Value.fromJson(File(System.getProperty("clients"), "screens/posts.example.json").readText())

  /** Something to look at where the forum's own pictures would be. */
  private val picture by lazy { ImageBitmap(640, 360).also { made ->
    Canvas(made).apply {
      drawRect(0f, 0f, 640f, 360f, Paint().apply { color = Color(0xff8fb3c9) })
      for (step in 0..5) drawRect(80f * step, 300f - 45f * step, 640f, 360f, Paint().apply { color = Color(0xff3d7359).copy(alpha = 0.35f + 0.1f * step) })
    }
  } }

  @Composable
  private fun Posts(name: String, dark: Boolean, still: Boolean = true) {
    val assets = LocalContext.current.assets
    val text = FontFamily(
      Font("wempos-forum-text-regular.ttf", assets, FontWeight.Normal),
      Font("wempos-forum-text-bold.ttf", assets, FontWeight.Bold),
    )
    val icons = FontFamily(Font("wempos-forum-icons.ttf", assets))
    val crown = remember { BitmapFactory.decodeStream(assets.open("crown.png")).asImageBitmap() }
    val state = (example.field("states").field(name) as Value.Object).fields
    val words = example.field("words").field(state.getValue("language").asText().orEmpty()) as Value.Object
    val own = state.getValue("words") as Value.Object
    val screen = posts(Value.Object(state + ("words" to Value.Object(words.fields + own.fields)) + ("dark" to Value.Bool(dark))))
    Screen(STYLES, dark, mapOf("Wempos Forum Icons" to icons), { if (it == "art:crown") crown else picture }, still = still, onAct = { _, _ -> }).Draw(screen, TextStyle(fontFamily = text))
  }

  @Test fun light() = phone.snapshot { Posts("phone", dark = false) }
  @Test fun dark() = phone.snapshot { Posts("phone", dark = true) }
  @Test fun arabic() = phone.snapshot { Posts("arabic", dark = false) }
  @Test fun leaving() = phone.snapshot { Posts("leaving", dark = true) }
  @Test fun picture() = phone.snapshot { Posts("picture", dark = false) }

  @Test fun hold() = phone.snapshot { Posts("hold", dark = false) }
  @Test fun reading() = phone.snapshot { Posts("thread", dark = true) }
  @Test fun search() = phone.snapshot { Posts("search", dark = false) }

  @Test fun forums() = phone.snapshot { Posts("forums", dark = false) }
  @Test fun older() = phone.snapshot { Posts("oldPhone", dark = true) }

  @Test fun door() = phone.snapshot { Posts("door", dark = false) }
  @Test fun member() = phone.snapshot { Posts("member", dark = false) }
  @Test fun answering() = phone.snapshot { Posts("answering", dark = true) }

  @Test fun ownProfile() = phone.snapshot { Posts("ownProfile", dark = true) }
  @Test fun memberCard() = phone.snapshot { Posts("memberCard", dark = false) }
  @Test fun leaders() = phone.snapshot { Posts("leaders", dark = false) }
  @Test fun recent() = phone.snapshot { Posts("recent", dark = true) }
  @Test fun folder() = phone.snapshot { Posts("folder", dark = false) }
  @Test fun gone() = phone.snapshot { Posts("gone", dark = false) }
  @Test fun failed() = phone.snapshot { Posts("failed", dark = false) }

  @Test fun toy() = phone.snapshot { Posts("toy", dark = false) }
  @Test fun changing() = phone.snapshot { Posts("changing", dark = true) }

  /** What waits is at the end of a post. */
  @Test fun waiting() {
    phone.unsafeUpdateConfig(DeviceConfig.PIXEL_6.copy(screenHeight = 15000, softButtons = false))
    phone.snapshot { Posts("waiting", dark = false) }
  }

  /** The whole list on one very long phone. */
  @Test fun everything() {
    phone.unsafeUpdateConfig(DeviceConfig.PIXEL_6.copy(screenHeight = 11000, softButtons = false))
    phone.snapshot { Posts("phone", dark = false) }
  }

  /** A post on its own page, all of it. */
  @Test fun thread() {
    phone.unsafeUpdateConfig(DeviceConfig.PIXEL_6.copy(screenHeight = 9000, softButtons = false))
    phone.snapshot { Posts("thread", dark = false) }
  }

  /** Everything about a member. */
  @Test fun profile() {
    phone.unsafeUpdateConfig(DeviceConfig.PIXEL_6.copy(screenHeight = 11000, softButtons = false))
    phone.snapshot { Posts("profile", dark = false) }
  }
}
