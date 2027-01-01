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

package wempiler

import android.content.ClipData
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.platform.toClipEntry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The phone's clipboard, but what was copied from a web page comes out the way [read] writes it. Null: the plain text will do. */
internal class PagesAsText(private val phone: Clipboard, private val read: (String) -> String?) : Clipboard by phone {
  override suspend fun getClipEntry(): ClipEntry? {
    val entry = phone.getClipEntry() ?: return null
    val copied = entry.clipData
    val page = (0 until copied.itemCount).firstNotNullOfOrNull { copied.getItemAt(it).htmlText } ?: return entry
    val text = withContext(Dispatchers.Default) { read(page) } ?: return entry
    return ClipData.newPlainText("", text).toClipEntry()
  }
}
