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

import android.system.Os
import java.io.File

/**
 * Tells the Rust side where this phone keeps the certificate authorities it trusts; it only knows the folders of
 * computers. Call it before anything in Rust, or every https connection fails.
 */
fun useThePhonesCertificates() {
  // Android 14 and up update them apart from the system. Before that they came with it.
  val updated = File("/apex/com.android.conscrypt/cacerts")
  val folder = if (updated.isDirectory) updated else File("/system/etc/security/cacerts")
  Os.setenv("SSL_CERT_DIR", folder.path, true)
}
