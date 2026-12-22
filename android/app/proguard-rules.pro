# Keep methods exposed to JavaScript via AndroidBridge
-keepclassmembers class com.studyshorts.app.MainActivity$JsBridge {
    public *;
}

# BuildConfig fields used at runtime
-keep class com.studyshorts.app.BuildConfig { *; }

# Google Sign-In reflects over annotations and inner parcelable classes.
-keepattributes Signature, InnerClasses, EnclosingMethod, *Annotation*
-keep class com.google.android.gms.auth.api.signin.** { *; }
-dontwarn com.google.android.gms.**
-dontwarn com.google.firebase.**

# Firebase Analytics serialises event params through Bundle reflection;
# the AAR ships consumer rules, this keeps the entry points stable anyway.
-keep class com.google.firebase.analytics.FirebaseAnalytics { *; }
-keepclassmembers class * {
    @com.google.android.gms.common.annotation.KeepName <methods>;
}
