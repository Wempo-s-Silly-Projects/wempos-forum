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

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.test.core.app.ApplicationProvider
import com.wemposforum.admin.DeskModel
import com.wemposforum.shell.Vault
import java.security.Security
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ClosingTest {
  @Test fun aScreenThatComesAfterClosingIsDropped() {
    Security.addProvider(PretendKeystore)
    val app = ApplicationProvider.getApplicationContext<Application>()
    // Nobody answers there: this test never leaves the computer.
    Vault(app.noBackupFilesDir.resolve("kept")).write("""{"app":{"origin":"http://localhost:1"}}""")
    val store = ViewModelStore()
    val model = ViewModelProvider(store, ViewModelProvider.AndroidViewModelFactory(app))[DeskModel::class.java]
    // The first screen is waiting for the window by now, and the window is busy closing.
    store.clear()
    shadowOf(Looper.getMainLooper()).idle()
    assertNull(model.shown)
  }
}
