plugins {
    id("com.android.application")
    kotlin("android")
}

android {
    namespace = "com.studyshorts.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.studyshorts.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("com.google.android.gms:play-services-auth:21.3.0")
}
