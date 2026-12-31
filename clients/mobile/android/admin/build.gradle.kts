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

// The moderation desk as an Android app: `gradle :admin:assembleDebug`.
plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.plugin.compose")
}

val clients: File = rootDir.resolve("../..")

android {
  namespace = "com.wemposforum.admin"
  compileSdk { version = release(37) { minorApiLevel = 1 } }
  defaultConfig {
    applicationId = "com.wemposforum.admin"
    minSdk = 26
    targetSdk = 37
    versionCode = 1
    versionName = "0.1.0"
    // What the Rust side is built for. JNA brings more, and an app without our part can't start.
    ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
  }
  buildFeatures { compose = true }
  // Pretends to be Android's own key store.
  sourceSets["test"].kotlin.directories += "../shell/src/pretend/kotlin"
  testOptions { unitTests.isIncludeAndroidResources = true }
}

dependencies {
  implementation(project(":shell"))
  implementation("androidx.activity:activity-compose:1.13.1")
  testImplementation("junit:junit:4.13.2")
  testImplementation("androidx.compose.ui:ui-test-junit4")
  testImplementation("org.robolectric:robolectric:4.18.1")
  // The app's own copy only has the libraries for phones in it.
  testImplementation("net.java.dev.jna:jna:5.19.1")
}

tasks.withType<Test>().configureEach {
  // Android holds on to the first app it sees, so a second test would get the first one's files.
  forkEvery = 1
  systemProperty("jna.library.path", clients.resolve("target/debug").path)
  systemProperty("robolectric.graphicsMode", "NATIVE")
  System.getenv("DESK_FORUM")?.let { environment("DESK_FORUM", it) }
}
