# Keep methods exposed to JavaScript via AndroidBridge
-keepclassmembers class com.studyshorts.app.MainActivity$JsBridge {
    public *;
}

# BuildConfig fields used at runtime
-keep class com.studyshorts.app.BuildConfig { *; }
