pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.PREFER_SETTINGS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "WaveChord"
include(":shared")
include(":app")

val capacitorSettingsFile = File(settingsDir, "capacitor.settings.gradle")
if (capacitorSettingsFile.exists()) {
    apply(from = capacitorSettingsFile)
} else {
    val capacitorAndroidDir = File(settingsDir, "../node_modules/@capacitor/android/capacitor")
    if (capacitorAndroidDir.exists()) {
        include(":capacitor-android")
        project(":capacitor-android").projectDir = capacitorAndroidDir
    }
    val capacitorPreferencesDir = File(settingsDir, "../node_modules/@capacitor/preferences/android")
    if (capacitorPreferencesDir.exists()) {
        include(":capacitor-preferences")
        project(":capacitor-preferences").projectDir = capacitorPreferencesDir
    }
}
