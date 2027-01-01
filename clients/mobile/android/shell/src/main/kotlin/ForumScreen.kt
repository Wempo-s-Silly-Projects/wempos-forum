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

package com.wemposforum.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import wempiler.Places
import wempiler.Rule
import wempiler.Screen
import wempiler.Value

/** A translated screen with the forum's fonts, clear of the camera, the phone's own bars and the keyboard. `around` is behind those; `plain` is the phone's own font. */
@Composable
fun ForumScreen(tree: Value, styles: List<Rule>, dark: Boolean, around: Color, picture: (String) -> ImageBitmap? = { null }, places: Places = remember { Places() }, plain: Boolean = false, moving: (String) -> ByteArray? = { null }, pasted: ((String) -> String?)? = null, onAct: (String, List<Value>) -> Unit) {
  val assets = LocalContext.current.assets
  val (text, icons) = remember {
    FontFamily(Font("wempos-forum-text-regular.ttf", assets, FontWeight.Normal), Font("wempos-forum-text-bold.ttf", assets, FontWeight.Bold)) to
      FontFamily(Font("wempos-forum-icons.ttf", assets))
  }
  val screen = remember(styles, dark, picture, moving, places, onAct) { Screen(styles, dark, mapOf("Wempos Forum Icons" to icons), picture, moving, pasted, places = places, onAct = onAct) }
  Box(Modifier.fillMaxSize().background(around).windowInsetsPadding(WindowInsets.safeDrawing)) { screen.Draw(tree, TextStyle(fontFamily = if (plain) FontFamily.Default else text)) }
}
