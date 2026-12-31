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

import android.app.Application
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.lifecycle.AndroidViewModel
import com.wemposforum.shell.Vault
import com.wemposforum.shell.useThePhonesCertificates
import java.util.concurrent.Executors
import uniffi.wempos_forum_phone.Forum
import uniffi.wempos_forum_phone.MemberPhone
import uniffi.wempos_forum_phone.Spot
import uniffi.wempos_forum_phone.formatChange
import wempiler.Places
import wempiler.Value

/** What a formatting button does to a text box; null: nothing. */
internal fun formatted(kind: String, box: TextFieldValue): TextFieldValue? {
  val change = formatChange(kind, box.text, box.selection.min.toUInt(), box.selection.max.toUInt()) ?: return null
  val text = box.text.replaceRange(change.start.toInt(), change.end.toInt(), change.text)
  return TextFieldValue(text, TextRange(change.from.toInt(), change.to.toInt()))
}

/** The Rust side and what it drew last. It lives on when the phone is turned around. */
class ForumModel(app: Application) : AndroidViewModel(app) {
  private companion object { const val ALMOST_A_MINUTE_MS = 55_000L }

  class Shown(val state: Value, val dark: Boolean, val canGoBack: Boolean)

  var shown by mutableStateOf<Shown?>(null)
    private set
  /** An address on its way to the browser. */
  var leaving by mutableStateOf<String?>(null)
    private set
  /** A text on its way to the clipboard. */
  var copied by mutableStateOf<String?>(null)
    private set
  val places = Places()

  private val window = Handler(Looper.getMainLooper())
  /** Files and keys are slow. One thread, so the last thing kept is the one that stays. */
  private val writer = Executors.newSingleThreadExecutor()
  private val vault = Vault(app.noBackupFilesDir.resolve("kept"))
  private val pictures = Pictures(app.assets) { forum.picture(it) }
  private var lastMinute = SystemClock.elapsedRealtime()
  private val forum: Forum

  init {
    useThePhonesCertificates()
    val setup = app.resources.configuration
    val languages = List(setup.locales.size()) { setup.locales[it].toLanguageTag() }
    val dark = setup.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    forum = Forum(vault.read(), languages, dark, setup.screenWidthDp.toFloat(), object : MemberPhone {
      override fun draw(screen: String) {
        val state = Value.fromJson(screen)
        window.post { show(state) }
      }
      override fun browse(address: String) { window.post { leaving = address } }
      override fun copy(text: String) { window.post { copied = text } }
      override fun keep(kept: String) { writer.execute { if (!vault.write(kept)) window.post { forum.notKept() } } }
      override fun top(place: String) { window.post { places.top(place) } }
      override fun show(id: String, spot: Spot) {
        val where = when (spot) { Spot.TOP -> Places.Spot.TOP; Spot.MIDDLE -> Places.Spot.MIDDLE; Spot.NEAR -> Places.Spot.NEAR }
        window.post { places.show(id, where) }
      }
      override fun focus(name: String) { window.post { places.focus(name) } }
      override fun format(name: String, kind: String) { window.post { places.rewrite(name) { formatted(kind, it) } } }
      override fun picture(address: String, picture: ByteArray) {
        val drawn = Pictures.read(picture) ?: return
        window.post { pictures.put(address, drawn) }
      }
      override fun moved() { window.post { pictures.clear(); places.clear() } }
    })
    forum.start()
  }

  private fun show(state: Value) { shown = Shown(state, forum.isDark(), forum.canGoBack()) }

  fun act(name: String, with: List<Value>) = forum.act(name, Value.List(with).toJson())
  fun look(dark: Boolean, width: Int) = forum.look(dark, width.toFloat())
  fun picture(address: String): ImageBitmap? = pictures.at(address)

  /** Once a minute, however often somebody comes back in between. */
  fun minute() {
    val now = SystemClock.elapsedRealtime()
    if (now - lastMinute < ALMOST_A_MINUTE_MS) return
    lastMinute = now
    forum.minute()
  }

  /** Out of sight: what was typed is put away. */
  fun leave() = forum.leave()

  fun left() {
    leaving = null
    copied = null
  }

  override fun onCleared() {
    // The Rust side stops first, so nothing new comes; then what it left for the window goes too:
    // a closed forum can't be asked anything. What was still to be kept is kept.
    forum.close()
    window.removeCallbacksAndMessages(null)
    writer.shutdown()
  }
}
