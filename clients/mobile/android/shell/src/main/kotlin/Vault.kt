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

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Where a key comes from. On a phone that's the Android Keystore, which never hands the key itself out. */
fun interface Keys { fun key(): SecretKey }

val phoneKeys = Keys {
  val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  store.getKey("session", null) as SecretKey? ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
    init(
      KeyGenParameterSpec.Builder("session", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build(),
    )
  }.generateKey()
}

/** One encrypted file. Give it a place that no backup takes along: on another phone the key is missing anyway. */
class Vault(file: File, private val keys: Keys = phoneKeys) {
  private companion object {
    const val CIPHER = "AES/GCM/NoPadding"
    const val START = 12
    const val SEAL_BITS = 128
  }

  private val file = AtomicFile(file)

  /** What was kept, or null. A file that can't be opened any more is as good as none: you sign in again. */
  fun read(): String? = try {
    val kept = file.readFully()
    val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.DECRYPT_MODE, keys.key(), GCMParameterSpec(SEAL_BITS, kept, 0, START)) }
    cipher.doFinal(kept, START, kept.size - START).decodeToString()
  } catch (_: IOException) { null } catch (_: GeneralSecurityException) { null } catch (_: IllegalArgumentException) { null }

  /** False when it couldn't be kept; the app works on, only the next start asks for the password again. */
  fun write(text: String): Boolean {
    var open: java.io.FileOutputStream? = null
    return try {
      val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, keys.key()) }
      val sealed = cipher.iv + cipher.doFinal(text.encodeToByteArray())
      open = file.startWrite()
      open.write(sealed)
      file.finishWrite(open)
      true
    } catch (_: IOException) { file.failWrite(open); false } catch (_: GeneralSecurityException) { file.failWrite(open); false }
  }
}
