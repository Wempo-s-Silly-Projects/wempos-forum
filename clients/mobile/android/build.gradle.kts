plugins {
  id("com.android.application") version "9.5.3" apply false
  id("com.android.library") version "9.5.3" apply false
  id("org.jetbrains.kotlin.plugin.compose") version "2.5.0" apply false
  id("app.cash.paparazzi") version "2.0.0-alpha06" apply false
}

// Next to the repo's other caches, so what Gradle makes never mixes with our own code.
subprojects { layout.buildDirectory = rootDir.resolve("../../../node_modules/.cache/android/$name") }
