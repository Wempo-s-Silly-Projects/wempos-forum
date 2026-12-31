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

package com.wemposforum.admin

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.core.net.toUri
import com.wemposforum.shell.ForumScreen
import webtonative.screens.desk.STYLES
import webtonative.screens.desk.desk

/** The window. Everything in it comes from the Rust side: this draws screens and hands taps back. */
class DeskActivity : ComponentActivity() {
  // --paper and --desk in clients/screens/posts.css, light and dark.
  private val paper = Color(0xfffffaf0) to Color(0xff1d2836)
  private val table = Color(0xfff7efdc) to Color(0xff131b27)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val model: DeskModel by viewModels()
    setContent {
      val phoneDark = isSystemInDarkTheme()
      LaunchedEffect(phoneDark) { model.phoneIsDark(phoneDark) }
      val shown = model.shown ?: return@setContent
      LaunchedEffect(shown.dark) {
        val bars = if (shown.dark) SystemBarStyle.dark(Color.Transparent.toArgb()) else SystemBarStyle.light(Color.Transparent.toArgb(), Color.Black.copy(alpha = 0.3f).toArgb())
        enableEdgeToEdge(bars, bars)
      }
      LaunchedEffect(model.leaving) { model.leaving?.let { open(it); model.left() } }
      BackHandler(shown.canGoBack) { model.act("back", emptyList()) }
      val colors = if (shown.state.field("door").truthy()) table else paper
      ForumScreen(desk(shown.state), STYLES, shown.dark, if (shown.dark) colors.second else colors.first, onAct = model::act)
    }
  }

  private fun open(address: String) {
    // A phone without any browser: there is nothing to open it with.
    try { startActivity(Intent(Intent.ACTION_VIEW, address.toUri())) } catch (_: ActivityNotFoundException) { return }
  }
}
