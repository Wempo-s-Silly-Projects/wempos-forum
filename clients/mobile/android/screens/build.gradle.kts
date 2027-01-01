// The translated screens and the code that draws them. `gradle
// :screens:recordPaparazzi` draws them to pictures without a phone.
plugins {
  id("com.android.library")
  id("org.jetbrains.kotlin.plugin.compose")
  id("app.cash.paparazzi")
}

val clients = rootDir.resolve("../..")

android {
  namespace = "com.wemposforum.screens"
  compileSdk { version = release(37) { minorApiLevel = 1 } }
  defaultConfig { minSdk = 26 }
  buildFeatures { compose = true }
  sourceSets["main"].apply {
    kotlin.directories += listOf("kotlin", "compose").map { clients.resolve("wempiler/runtime/$it").path }
    assets.directories += listOf("fonts/text", "screens/art").map { clients.resolve(it).path }
  }
}

dependencies {
  implementation(platform("androidx.compose:compose-bom:2026.12.00"))
  implementation("androidx.compose.foundation:foundation")
  testImplementation("junit:junit:4.13.2")
}

tasks.withType<Test>().configureEach { systemProperty("clients", clients.path) }
