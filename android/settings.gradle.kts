pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "WaveChord"
include(":shared")
include(":app")

val capacitorAndroidDir = File(settingsDir, "../node_modules/@capacitor/android/capacitor")
if (capacitorAndroidDir.exists()) {
    include(":capacitor-android")
    project(":capacitor-android").projectDir = capacitorAndroidDir
}
