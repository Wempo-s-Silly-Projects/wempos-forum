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
import wempiler.screens.desk.STYLES
import wempiler.screens.desk.desk

/** The window. Everything in it comes from the Rust side: this draws screens and hands taps back. */
class DeskActivity : ComponentActivity() {
  private companion object {
    const val SIGN_IN = "/app-signin"
    // CustomTabsIntent.EXTRA_SESSION: all a browser needs to see to open one.
    const val CUSTOM_TAB = "android.support.customtabs.extra.SESSION"
  }

  // --paper and --desk in clients/screens/posts.css, light and dark.
  private val paper = Color(0xfffffaf0) to Color(0xff1d2836)
  private val table = Color(0xfff7efdc) to Color(0xff131b27)

  private val model: DeskModel by viewModels()

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // Picked from the recent apps, it gets the same old address once more.
    val isOld = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
    if (savedInstanceState == null && !isOld) intent.dataString?.let(model::returned)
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

  /** The app was still there when the browser came back. */
  public override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    intent.dataString?.let(model::returned)
  }

  private fun open(address: String) {
    val page = address.toUri()
    val show = Intent(Intent.ACTION_VIEW, page)
    // The reader's own browser, but on top of the app: it goes away by itself when they come back.
    if (page.path == SIGN_IN) show.putExtras(Bundle().apply { putBinder(CUSTOM_TAB, null) })
    // A phone without any browser: there is nothing to open it with.
    try { startActivity(show) } catch (_: ActivityNotFoundException) { return }
  }
}
