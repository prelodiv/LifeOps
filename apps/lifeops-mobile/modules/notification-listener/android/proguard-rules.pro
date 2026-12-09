# Vosk usa JNA, que llama código nativo por reflexión: R8 no debe renombrar ni quitar nada.
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-keep class org.vosk.** { *; }
# JNA trae soporte de escritorio (java.awt) que Android no tiene.
-dontwarn java.awt.**
