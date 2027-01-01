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
import androidx.compose.ui.graphics.ImageBitmap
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
import wempiler.screens.desk.STYLES
import wempiler.screens.desk.desk

/** Draws the moderation desk the way an Android phone does, with made-up members. */
class DeskPicture {
  @get:Rule val phone = Paparazzi(deviceConfig = DeviceConfig.PIXEL_6, useDeviceResolution = true)

  private val example = Value.fromJson(File(System.getProperty("clients"), "admin/desk.example.json").readText())

  @Composable
  private fun Desk(name: String, dark: Boolean) {
    val assets = LocalContext.current.assets
    val text = FontFamily(
      Font("wempos-forum-text-regular.ttf", assets, FontWeight.Normal),
      Font("wempos-forum-text-bold.ttf", assets, FontWeight.Bold),
    )
    val icons = FontFamily(Font("wempos-forum-icons.ttf", assets))
    Screen(STYLES, dark, mapOf("Wempos Forum Icons" to icons), { ImageBitmap(1, 1) }, still = true, onAct = { _, _ -> })
      .Draw(desk(example.field(name)), TextStyle(fontFamily = text))
  }

  private fun both(name: String) {
    phone.snapshot("light") { Desk(name, dark = false) }
    phone.snapshot("dark") { Desk(name, dark = true) }
  }

  @Test fun door() = both("door")
  @Test fun overview() = both("overview")
  @Test fun reports() = both("reports")
  @Test fun arabic() = both("arabic")
  @Test fun appeals() = both("appeals")
  @Test fun member() = both("member")
  @Test fun ban() = both("ban")
  @Test fun cases() = both("cases")
  @Test fun case() = both("case")
  @Test fun more() = both("more")
}
