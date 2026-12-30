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

import androidx.compose.runtime.Composable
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
import webtonative.Screen
import webtonative.Value
import webtonative.screens.posts.STYLES
import webtonative.screens.posts.posts

/** Draws the post list the way an Android phone does. */
class PostsPicture {
  @get:Rule val phone = Paparazzi(deviceConfig = DeviceConfig.PIXEL_6, useDeviceResolution = true)

  private val state = Value.fromJson(File(System.getProperty("clients"), "screens/posts.example.json").readText())

  @Composable
  private fun Posts(dark: Boolean) {
    val assets = LocalContext.current.assets
    val font = FontFamily(
      Font("wempos-forum-text-regular.ttf", assets, FontWeight.Normal),
      Font("wempos-forum-text-bold.ttf", assets, FontWeight.Bold),
    )
    Screen(STYLES, dark) { _, _ -> }.Draw(posts(state), TextStyle(fontFamily = font))
  }

  @Test fun light() = phone.snapshot { Posts(dark = false) }
  @Test fun dark() = phone.snapshot { Posts(dark = true) }
}
