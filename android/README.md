# mdBun test app for Android

A test, not the app yet: does mdBun's server run in Bun carried inside an Android app, with no Termux?

The app carries Bun's build for 64-bit ARM Linux with musl, and from Alpine Linux the musl loader and the libraries Bun needs. Android only lets an app run programs that come in its APK as native libraries, so they are packed as `lib*.so`. When the app starts, it runs `bun --version` and then mdBun's server on a note of its own, on port 3123 (not 3000, so mdBun in Termux can keep running). The top of the screen shows each step and what Bun prints. The bottom shows the server's page once it answers.

It is for 64-bit ARM phones (arm64-v8a) running Android 10 or later.

## Build

Needs a JDK (17 or later) and, from the Android SDK, `platforms;android-35` and `build-tools;35.0.0`. No Gradle and no Android Studio.

```bash
bash android/fetch.sh     # Bun (this machine's version) and Alpine's libraries, into android/.cache
JAVA_HOME=~/Android/jdk ANDROID_HOME=~/Android/Sdk bash android/build.sh
```

The result is `android/build/mdbun-test.apk` (about 52 MB; about 140 MB once installed). `build.sh` makes a signing key in `android/.cache` the first time and reuses it, so a new build installs over the last one.

## Try it

Copy the APK to the phone and open it. Android asks you to allow installing apps from wherever you opened it. Then start **mdBun test**.

* If the page appears at the bottom, Bun runs inside an app.
* If not, the lines at the top say how far it got: whether Android let the app run Bun at all, what Bun printed, and how the server ended.

Each start copies mdBun's files out of the APK again. The note in the app's own folder is kept.
