# The voice library is called from native code, which the shrinker cannot see
-keep class com.google.mediapipe.** { *; }
-dontwarn com.google.mediapipe.**
# PDFBox finds its fonts and filters by name; JPEG 2000 pictures are not read
-keep class com.tom_roush.** { *; }
-dontwarn com.gemalto.jp2.**
