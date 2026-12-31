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

package com.wemposforum.app

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.wemposforum.shell.ForumScreen
import kotlinx.coroutines.delay
import wempiler.screens.posts.STYLES
import wempiler.screens.posts.posts

/** The window. Everything in it comes from the Rust side: this draws screens and hands taps back. */
class ForumActivity : ComponentActivity() {
  private companion object { const val MINUTE_MS = 60_000L }

  // --desk in clients/screens/posts.css, light and dark.
  private val table = Color(0xfff7efdc) to Color(0xff131b27)

  // With this app, not the first one Android's own factory ever saw: tests start several.
  private val model: ForumModel by viewModels { viewModelFactory { initializer { ForumModel(application) } } }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContent {
      val phoneDark = isSystemInDarkTheme()
      val width = LocalConfiguration.current.screenWidthDp
      LaunchedEffect(phoneDark, width) { model.look(phoneDark, width) }
      // Who's here and "5 minutes ago" move on by themselves, but only while somebody looks.
      LaunchedEffect(Unit) { repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) { model.minute(); delay(MINUTE_MS) } } }
      val shown = model.shown ?: return@setContent
      LaunchedEffect(shown.dark) {
        val bars = if (shown.dark) SystemBarStyle.dark(Color.Transparent.toArgb()) else SystemBarStyle.light(Color.Transparent.toArgb(), Color.Black.copy(alpha = 0.3f).toArgb())
        enableEdgeToEdge(bars, bars)
      }
      LaunchedEffect(model.leaving) { model.leaving?.let { open(it); model.left() } }
      LaunchedEffect(model.copied) { model.copied?.let { copy(it); model.left() } }
      BackHandler(shown.canGoBack) { model.act("close", emptyList()) }
      ForumScreen(posts(shown.state), STYLES, shown.dark, if (shown.dark) table.second else table.first, model::picture, model.places, model::act)
    }
  }

  override fun onStop() {
    model.leave()
    super.onStop()
  }

  private fun copy(text: String) = getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(null, text))

  private fun open(address: String) {
    // A phone without any browser: there is nothing to open it with.
    try { startActivity(Intent(Intent.ACTION_VIEW, address.toUri())) } catch (_: ActivityNotFoundException) { return }
  }
}
