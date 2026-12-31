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

import android.app.UiModeManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.PersistableBundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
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
import uniffi.wempos_forum_phone.pastedPage
import wempiler.Rule
import wempiler.fitted
import wempiler.screens.posts.STRONG
import wempiler.screens.posts.STYLES
import wempiler.screens.posts.posts

/** The window. Everything in it comes from the Rust side: this draws screens and hands taps back. */
class ForumActivity : ComponentActivity() {
  private companion object {
    const val MINUTE_MS = 60_000L
    /** More than fit in a post, so the app can say which ones it left out. */
    const val MOST_FILES = 10
    const val SIGN_IN = "/app-signin"
    // CustomTabsIntent.EXTRA_SESSION: all a browser needs to see to open one.
    const val CUSTOM_TAB = "android.support.customtabs.extra.SESSION"
  }

  // With this app, not the first one Android's own factory ever saw: tests start several.
  private val model: ForumModel by viewModels { viewModelFactory { initializer { ForumModel(application) } } }

  // The phone's own picker: this app only ever sees what somebody picks, and asks for no permission.
  private val choose = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(MOST_FILES)) { model.picked(it.take(MOST_FILES)) }

  // The same for a new file: the phone asks where it goes.
  private val place = registerForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { model.saveTo(it) }
  private val picturePlace = registerForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { model.saveTo(it) }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // Picked from the recent apps, it gets the same old address once more.
    val isOld = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
    if (savedInstanceState == null && !isOld) intent.dataString?.let(model::returned)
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
      LaunchedEffect(model.copied) { model.copied?.let { (text, secret) -> copy(text, secret); model.left() } }
      LaunchedEffect(model.shared) { model.shared?.let { (title, address) -> share(title, address); model.left() } }
      LaunchedEffect(model.picking) { if (model.picking != null) { model.picks(); pick() } }
      LaunchedEffect(model.saving) { model.saving?.let { (name, _) -> model.saves(); save(name) } }
      BackHandler(shown.canGoBack) { model.act("close", emptyList()) }
      val look = shown.state.field("look")
      val strong = when (look.field("contrast").asText()) { "on" -> true; "off" -> false; else -> phoneWantsContrast() }
      val styles = remember(look.toJson(), strong) { fitted(STYLES, STRONG.takeIf { strong }, look) }
      val around = remember(styles, shown.dark) { table(styles, shown.dark) }
      ForumScreen(posts(shown.state), styles, shown.dark, around, model::picture, model.places, look.field("plain").truthy(), model::moving, ::pastedPage, model::act)
    }
  }

  /** The app was still there when the browser came back. */
  public override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    intent.dataString?.let(model::returned)
  }

  /** Newer phones have a setting for more contrast: 0 is the usual, 1 the most. */
  private fun phoneWantsContrast() =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && getSystemService(UiModeManager::class.java).contrast > 0f

  /** The color of the page, for behind the phone's own bars. */
  private fun table(styles: List<Rule>, dark: Boolean): Color {
    val (light, night) = checkNotNull(styles.first { it.name == "screen" }.style.background)
    val color = if (dark) night else light
    return Color((color shr 8) or ((color and 0xff) shl 24))
  }

  override fun onStop() {
    model.leave()
    super.onStop()
  }

  private fun copy(text: String, secret: Boolean) {
    val clip = ClipData.newPlainText(null, text)
    // Newer phones show what was copied for a moment, and keyboards can remember it.
    if (secret && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
  }

  private fun pick() {
    // A phone without a picker and without files: there is nothing to pick from.
    try { choose.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) } catch (_: ActivityNotFoundException) { return }
  }

  private fun save(name: String) {
    // A phone without files: there is no place for it.
    try { (if (name.endsWith(".png")) picturePlace else place).launch(name) } catch (_: ActivityNotFoundException) { model.saveTo(null) }
  }

  private fun share(title: String, address: String) {
    val post = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, address).putExtra(Intent.EXTRA_SUBJECT, title)
    startActivity(Intent.createChooser(post, null))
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
