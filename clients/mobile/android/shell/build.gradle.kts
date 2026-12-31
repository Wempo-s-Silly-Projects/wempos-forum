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

// What every forum app for Android needs around its screens: our Rust code,
// the fonts, and a safe place for the session. Needs Rust with the targets
// aarch64-linux-android and x86_64-linux-android.
import javax.inject.Inject
import org.gradle.process.ExecOperations

plugins {
  id("com.android.library")
  id("org.jetbrains.kotlin.plugin.compose")
}

val clients: File = rootDir.resolve("../..")
val ndk = "30.0.16248370"
val oldest = 26

android {
  namespace = "com.wemposforum.shell"
  compileSdk { version = release(37) { minorApiLevel = 1 } }
  ndkVersion = ndk
  defaultConfig { minSdk = oldest }
  buildFeatures { compose = true }
}

dependencies {
  api(project(":screens"))
  api(platform("androidx.compose:compose-bom:2026.12.00"))
  api("androidx.compose.foundation:foundation")
  implementation("net.java.dev.jna:jna:5.19.1@aar")
}

/** Cargo knows best what changed, so it always gets to look. */
abstract class Cargo @Inject constructor(private val run: ExecOperations) : DefaultTask() {
  @get:Internal abstract val workspace: DirectoryProperty
  @get:OutputDirectory abstract val into: DirectoryProperty

  init { outputs.upToDateWhen { false } }

  protected fun cargo(vararg words: String, with: Map<String, String> = emptyMap()) {
    run.exec {
      workingDir = workspace.get().asFile
      environment(with)
      commandLine(listOf("cargo") + words)
    }
  }
}

abstract class RustForPhones @Inject constructor(run: ExecOperations) : Cargo(run) {
  @get:Internal abstract val tools: Property<File>
  @get:Input abstract val oldest: Property<Int>

  @TaskAction fun build() {
    for ((abi, target) in mapOf("arm64-v8a" to "aarch64-linux-android", "x86_64" to "x86_64-linux-android")) {
      val clang = tools.get().resolve("$target${oldest.get()}-clang").path
      val name = target.replace('-', '_')
      cargo(
        "build", "--release", "--locked", "-p", "wempos-forum-phone", "--lib", "--target", target,
        with = mapOf("CC_$name" to clang, "AR_$name" to tools.get().resolve("llvm-ar").path, "CARGO_TARGET_${name.uppercase()}_LINKER" to clang),
      )
      val made = workspace.get().asFile.resolve("target/$target/release/libwempos_forum_phone.so")
      made.copyTo(into.get().asFile.resolve("$abi/${made.name}"), overwrite = true)
    }
  }
}

abstract class KotlinSide @Inject constructor(run: ExecOperations) : Cargo(run) {
  @TaskAction fun write() {
    cargo("build", "--locked", "-p", "wempos-forum-phone", "--lib")
    val made = workspace.get().asFile.resolve("target/debug").resolve(System.mapLibraryName("wempos_forum_phone"))
    cargo(
      "run", "--locked", "-p", "wempos-forum-phone", "--features", "bindings", "--bin", "bindings",
      "generate", made.path, "--language", "kotlin", "--no-format", "--out-dir", into.get().asFile.path,
    )
  }
}

val rust = tasks.register<RustForPhones>("rust") {
  workspace = clients
  oldest = 26
  tools = androidComponents.sdkComponents.ndkDirectory.map { ndk -> ndk.asFile.resolve("toolchains/llvm/prebuilt").listFiles()!!.single().resolve("bin") }
}
val kotlinSide = tasks.register<KotlinSide>("kotlinSide") { workspace = clients }

androidComponents.onVariants { variant ->
  variant.sources.jniLibs?.addGeneratedSourceDirectory(rust, Cargo::into)
  variant.sources.kotlin?.addGeneratedSourceDirectory(kotlinSide, Cargo::into)
}
