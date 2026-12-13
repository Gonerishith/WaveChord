plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.ksp) apply false
    alias(libs.plugins.hilt) apply false
}

extra["compileSdkVersion"] = 35
extra["minSdkVersion"] = 26
extra["targetSdkVersion"] = 35
extra["androidxActivityVersion"] = "1.10.0"
extra["androidxAppCompatVersion"] = "1.7.0"
extra["androidxCoordinatorLayoutVersion"] = "1.2.0"
extra["androidxCoreVersion"] = "1.15.0"
extra["androidxFragmentVersion"] = "1.8.5"
extra["androidxWebkitVersion"] = "1.12.1"
