plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.ksp) apply false
    alias(libs.plugins.hilt) apply false
}

extra["compileSdkVersion"] = 37
extra["minSdkVersion"] = 26
extra["targetSdkVersion"] = 37
extra["androidxActivityVersion"] = "1.13.0"
extra["androidxAppCompatVersion"] = "1.8.0"
extra["androidxCoordinatorLayoutVersion"] = "1.3.0"
extra["androidxCoreVersion"] = "1.19.1"
extra["androidxFragmentVersion"] = "1.9.1"
extra["androidxWebkitVersion"] = "1.17.1"
extra["junitVersion"] = "4.13.2"
extra["androidxJunitVersion"] = "1.3.0"
extra["androidxEspressoCoreVersion"] = "3.7.0"
