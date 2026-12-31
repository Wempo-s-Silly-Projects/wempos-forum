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

import com.wemposforum.shell.Keys
import com.wemposforum.shell.Vault
import java.io.File
import javax.crypto.KeyGenerator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class VaultTest {
  @get:Rule val folder = TemporaryFolder()
  private fun keys(): Keys { val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey(); return Keys { key } }
  private fun file(): File = folder.root.resolve("kept")

  @Test fun givesBackWhatItGot() {
    val keys = keys()
    assertNull(Vault(file(), keys).read())
    assertTrue(Vault(file(), keys).write("session=née"))
    assertEquals("session=née", Vault(file(), keys).read())
    assertFalse("nobody can read it in the file", file().readBytes().decodeToString().contains("session"))
  }

  @Test fun isEmptyWithAnotherKeyOrADamagedFile() {
    val keys = keys()
    Vault(file(), keys).write("session")
    assertNull(Vault(file(), keys()).read())
    file().writeBytes(file().readBytes().also { it[it.size - 1] = (it.last() + 1).toByte() })
    assertNull(Vault(file(), keys).read())
    file().writeBytes(byteArrayOf(1, 2, 3))
    assertNull(Vault(file(), keys).read())
  }
}
