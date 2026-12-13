# Keep Kotlinx Serialization models
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class com.wavechord.shared.**$$serializer { *; }
-keepclassmembers class com.wavechord.shared.** { *** Companion; }

# Keep Media3 & Room
-keep class androidx.media3.** { *; }
-keep class androidx.room.** { *; }

# Keep Capacitor bridge plugins and annotated plugin methods
-keep class com.wavechord.app.bridge.** { *; }
