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

import android.app.Application
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import com.wemposforum.shell.Vault
import com.wemposforum.shell.useThePhonesCertificates
import java.util.concurrent.Executors
import uniffi.wempos_forum_phone.Desk
import uniffi.wempos_forum_phone.Phone
import wempiler.Value

/** The Rust side and what it drew last. It lives on when the phone is turned around. */
class DeskModel(app: Application) : AndroidViewModel(app) {
  class Shown(val state: Value, val dark: Boolean, val canGoBack: Boolean)

  var shown by mutableStateOf<Shown?>(null)
    private set
  /** An address on its way to the browser. */
  var leaving by mutableStateOf<String?>(null)
    private set

  private val window = Handler(Looper.getMainLooper())
  /** Files and keys are slow. One thread, so the last thing kept is the one that stays. */
  private val writer = Executors.newSingleThreadExecutor()
  private val vault = Vault(app.noBackupFilesDir.resolve("kept"))
  private val desk: Desk

  init {
    useThePhonesCertificates()
    val setup = app.resources.configuration
    val languages = List(setup.locales.size()) { setup.locales[it].toLanguageTag() }
    val dark = setup.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    desk = Desk(vault.read(), languages, Build.MODEL.orEmpty(), dark, object : Phone {
      override fun draw(screen: String) {
        val state = Value.fromJson(screen)
        window.post { show(state) }
      }
      override fun browse(address: String) { window.post { leaving = address } }
      override fun keep(kept: String) { writer.execute { vault.write(kept) } }
    })
    desk.start()
  }

  private fun show(state: Value) { shown = Shown(state, desk.isDark(), desk.canGoBack()) }

  fun act(name: String, with: List<Value>) = desk.act(name, Value.List(with).toJson())
  fun phoneIsDark(dark: Boolean) = desk.setDark(dark)
  fun left() { leaving = null }
  /** The browser opened the app with this address. Whether it means anything is for the Rust side to say. */
  fun returned(address: String) = act("returned", listOf(Value.Text(address)))

  override fun onCleared() {
    // The Rust side stops first, so nothing new comes; then what it left for the window goes too:
    // a closed desk can't be asked anything. What was still to be kept is kept.
    desk.close()
    window.removeCallbacksAndMessages(null)
    writer.shutdown()
  }
}
