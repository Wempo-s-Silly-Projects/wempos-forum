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
import android.content.ContentResolver
import android.content.res.Configuration
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.system.Os
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.lifecycle.AndroidViewModel
import com.wemposforum.shell.Vault
import com.wemposforum.shell.useThePhonesCertificates
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import uniffi.wempos_forum_phone.Forum
import uniffi.wempos_forum_phone.MemberPhone
import uniffi.wempos_forum_phone.Picked
import uniffi.wempos_forum_phone.Spot
import uniffi.wempos_forum_phone.formatChange
import uniffi.wempos_forum_phone.isPicture
import uniffi.wempos_forum_phone.mostPictureBytes
import uniffi.wempos_forum_phone.mostPictures
import wempiler.Places
import wempiler.Value

/** What a formatting button does to a text box; null: nothing. */
internal fun formatted(kind: String, box: TextFieldValue): TextFieldValue? {
  val change = formatChange(kind, box.text, box.selection.min.toUInt(), box.selection.max.toUInt()) ?: return null
  val text = box.text.replaceRange(change.start.toInt(), change.end.toInt(), change.text)
  return TextFieldValue(text, TextRange(change.from.toInt(), change.to.toInt()))
}

private fun nameOf(file: Uri, resolver: ContentResolver): String {
  val name = try {
    resolver.query(file, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
  } catch (_: RuntimeException) { null } // Another app answers here, and it can answer anything.
  return name ?: file.lastPathSegment ?: "picture"
}

/** As many as fit on a post, however many somebody picks: photos are big. The others are only names, to say they stay out. */
private fun read(files: List<Uri>, resolver: ContentResolver): List<Picked> {
  var room = mostPictures().toInt()
  return files.map {
    val bytes = if (room > 0) bytesOf(it, resolver) else ByteArray(0)
    if (bytes.size <= mostPictureBytes().toInt() && isPicture(bytes.copyOf(minOf(bytes.size, KIND_BYTES)))) room--
    Picked(nameOf(it, resolver), bytes)
  }
}

/** The start of a file says what it is. */
private const val KIND_BYTES = 16

/** Empty: it can't be read, and the Rust side says it's not a picture. */
private fun bytesOf(file: Uri, resolver: ContentResolver): ByteArray {
  val most = mostPictureBytes().toInt() + 1
  return try {
    resolver.openInputStream(file)?.use { from ->
      val read = ByteArrayOutputStream()
      val some = ByteArray(64 * 1024)
      while (read.size() < most) {
        val count = from.read(some, 0, minOf(some.size, most - read.size()))
        if (count < 0) break
        read.write(some, 0, count)
      }
      read.toByteArray()
    }
  } catch (_: IOException) { null } catch (_: RuntimeException) { null } ?: ByteArray(0)
}

/** The Rust side and what it drew last. It lives on when the phone is turned around. */
class ForumModel(app: Application) : AndroidViewModel(app) {
  private companion object {
    const val ALMOST_A_MINUTE_MS = 55_000L
    const val QUIET_AFTER_MS = 500L
    /** clients/core/src/export.rs calls its files that. */
    const val EXPORTS = "wempos-forum-data-"
  }

  class Shown(val state: Value, val dark: Boolean, val canGoBack: Boolean)

  var shown by mutableStateOf<Shown?>(null)
    private set
  /** An address on its way to the browser. */
  var leaving by mutableStateOf<String?>(null)
    private set
  /** A text on its way to the clipboard, and whether it's a secret. */
  var copied by mutableStateOf<Pair<String, Boolean>?>(null)
    private set
  /** A post on its way to another app: its title and address. */
  var shared by mutableStateOf<Pair<String, String>?>(null)
    private set
  /** A file that needs a place: what to call it, and where it is now. */
  var saving by mutableStateOf<Pair<String, String>?>(null)
    private set
  /** The same while somebody picks the place. */
  private var savingFrom: String? = null
  /** The text box that wants pictures. */
  var picking by mutableStateOf<String?>(null)
    private set
  /** The same while the picker is open. */
  private var pickingFor: String? = null
  val places = Places()

  private val window = Handler(Looper.getMainLooper())
  /** Files and keys are slow. One thread, so the last thing kept is the one that stays. */
  private val writer = Executors.newSingleThreadExecutor()
  /** A photo that still has to come from the internet takes even longer, and what was typed doesn't wait for it. */
  private val reader = Executors.newSingleThreadExecutor()
  private var closed = false
  private val vault = Vault(app.noBackupFilesDir.resolve("kept"))
  private val copies = Vault(app.noBackupFilesDir.resolve("saved"))
  private val pictures = Pictures(app.assets) { forum.picture(it) }
  private var lastMinute = SystemClock.elapsedRealtime()
  private val forum: Forum

  init {
    useThePhonesCertificates()
    // Files for a moment go where Android cleans up, and one that stayed when the app was ended goes now.
    Os.setenv("TMPDIR", app.cacheDir.path, true)
    app.cacheDir.listFiles { file -> file.name.startsWith(EXPORTS) }?.forEach { it.delete() }
    val setup = app.resources.configuration
    val languages = List(setup.locales.size()) { setup.locales[it].toLanguageTag() }
    val dark = setup.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    forum = Forum(vault.read(), copies.read(), languages, Build.MODEL.orEmpty(), dark, setup.screenWidthDp.toFloat(), object : MemberPhone {
      override fun draw(screen: String) {
        val state = Value.fromJson(screen)
        window.post { pictures.keepOwn(screen); show(state) }
      }
      override fun browse(address: String) { window.post { leaving = address } }
      override fun copy(text: String, secret: Boolean) { window.post { copied = text to secret } }
      override fun keep(kept: String) { writer.execute { if (!vault.write(kept)) window.post { if (!closed) forum.notKept() } } }
      // Only copies: one that can't be kept is no trouble.
      override fun keepSaved(saved: String) { writer.execute { copies.write(saved) } }
      override fun top(place: String) { window.post { places.top(place) } }
      override fun show(id: String, spot: Spot) {
        val where = when (spot) { Spot.TOP -> Places.Spot.TOP; Spot.MIDDLE -> Places.Spot.MIDDLE; Spot.NEAR -> Places.Spot.NEAR }
        window.post { places.show(id, where) }
      }
      override fun focus(name: String) { window.post { places.focus(name) } }
      override fun format(name: String, kind: String) { window.post { places.rewrite(name) { formatted(kind, it) } } }
      override fun pick(name: String) { window.post { picking = name } }
      override fun share(title: String, address: String) { window.post { shared = title to address } }
      override fun picture(address: String, picture: ByteArray) {
        val drawn = Pictures.read(picture) ?: return
        val moves = picture.takeIf(Pictures::moves)
        window.post { pictures.put(address, drawn, moves) }
      }
      override fun chime(sound: ByteArray, rate: UInt) { window.post { play(sound, rate.toInt()) } }
      override fun save(name: String, path: String) { window.post { saving = name to path } }
      override fun moved() { window.post { pictures.clear(); places.clear() } }
    })
    forum.start()
  }

  /** As a notification sound, so a phone on silent stays silent. A phone that can't play it just stays quiet. */
  private fun play(sound: ByteArray, rate: Int) {
    val kind = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
    val format = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
    val track = try {
      AudioTrack.Builder().setAudioAttributes(kind).setAudioFormat(format).setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(sound.size).build()
    } catch (_: UnsupportedOperationException) { return }
    try {
      track.write(sound, 0, sound.size)
      track.play()
    } catch (_: IllegalStateException) { return track.release() }
    val milliseconds = sound.size * 1000L / (rate * 2)
    window.postDelayed({ track.release() }, milliseconds + QUIET_AFTER_MS)
  }

  private fun show(state: Value) { shown = Shown(state, forum.isDark(), forum.canGoBack()) }

  fun act(name: String, with: List<Value>) = forum.act(name, Value.List(with).toJson())
  fun look(dark: Boolean, width: Int) = forum.look(dark, width.toFloat())
  fun picture(address: String): ImageBitmap? = pictures.at(address)
  fun moving(address: String): ByteArray? = pictures.moving(address)

  /** The picker opens. */
  fun picks() {
    pickingFor = picking
    picking = null
  }

  /** What the reader picked, or nothing. Reading a photo takes a moment, so that isn't done on the window's thread. */
  fun picked(files: List<Uri>) {
    val name = pickingFor ?: return
    pickingFor = null
    if (files.isEmpty()) return
    val resolver = getApplication<Application>().contentResolver
    reader.execute {
      val read = read(files, resolver)
      window.post { if (!closed) forum.attach(name, read) }
    }
  }

  /** The window for a place opens. */
  fun saves() {
    savingFrom = saving?.second
    saving = null
  }

  /** Where the file goes, or nowhere. */
  fun saveTo(place: Uri?) {
    val path = savingFrom
    savingFrom = null
    if (place == null) {
      if (path != null) forum.saved(null)
      return
    }
    val resolver = getApplication<Application>().contentResolver
    reader.execute {
      val trouble = try {
        // Android ended the app while somebody picked: the file went with it.
        val from = File(path ?: throw IOException("the file is gone"))
        val into = resolver.openOutputStream(place) ?: throw IOException(place.toString())
        into.use { from.inputStream().use { file -> file.copyTo(it) } }
        null
      } catch (error: IOException) { error.toString() } catch (error: SecurityException) { error.toString() }
      if (trouble != null) removeHalf(place, resolver)
      window.post { if (!closed) forum.saved(trouble) }
    }
  }

  /** The phone made the file already when it asked for the place. Half of one is no use. */
  private fun removeHalf(place: Uri, resolver: ContentResolver) {
    try { DocumentsContract.deleteDocument(resolver, place) } catch (_: IOException) {} catch (_: RuntimeException) {}
  }

  /** Once a minute, however often somebody comes back in between. */
  fun minute() {
    val now = SystemClock.elapsedRealtime()
    if (now - lastMinute < ALMOST_A_MINUTE_MS) return
    lastMinute = now
    forum.minute()
  }

  /** The browser opened the app with this address. Whether it means anything is for the Rust side to say. */
  fun returned(address: String) = forum.cameBack(address)

  /** Out of sight: what was typed is put away. */
  fun leave() = forum.leave()

  fun left() {
    leaving = null
    copied = null
    shared = null
  }

  override fun onCleared() {
    // The Rust side stops first, so nothing new comes; then what it left for the window goes too:
    // a closed forum can't be asked anything. What was still to be kept is kept.
    closed = true
    forum.close()
    window.removeCallbacksAndMessages(null)
    writer.shutdown()
    reader.shutdownNow()
  }
}
