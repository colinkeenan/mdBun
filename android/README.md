# mdBun for Android

mdBun as an Android app, with no Termux. It is the same server: the app carries Bun and runs `server.ts` on the phone, and shows its pages in a browser view of its own. The [manual](../MANUAL.md) says what those pages do; this page says what is the app's own.

It is for 64-bit ARM phones (arm64-v8a) running Android 10 or later. The APK is about 52 MB, and about 140 MB once installed, most of it Bun.

## Use

* **The first time**, mdBun asks for Android's **All files access**. Bun reads and writes files by their paths on the phone, and only that permission allows it. Nothing leaves the phone: the server answers only the phone itself. It also asks to show a notification.
* **It starts on your Documents folder**, or on the last folder you opened. Everything works as in a browser: 📂, search, ＋ New, ✏️ editing, 🗑 Delete. Back goes back a page.
* **Open folder…** in the menu (⋮) lists where notes usually are: Documents, Downloads, the phone's storage (and a card's), and the folders you opened before. Go into a folder, and into its folders, until you are in the one you want, and choose **Open this folder**: mdBun starts on it from then on. A folder that has notes in it says how many. Back goes up a folder.
* **Text size…** in the menu makes the pages' text smaller or larger, in steps of a tenth, from half to twice the usual size. The page behind changes as you press. Formulas and the width of the lines change with the text, so lines break where they did; the buttons keep their size. It is remembered, for every page.
* **Open with**: a file manager offers mdBun for a `.md` file. mdBun needs to know where the file is on the phone; most file managers say so. If one doesn't, mdBun tells you, and you can open the file from 📂.
* **🗑 Delete** puts a file in Android's own trash, which file managers such as Files by Google show under **Trash**, where it can be put back for 30 days. An empty folder is simply removed: Android's trash takes only files.
* **Your name…** in the menu sets the name that the changes you make from a page are marked with, as `md --name` does on a computer. The app has no login name to use until then, so set one.
* **Editor…** in the menu picks the app that the page's **Editor** button opens a file in, as `md --editor` does on a computer. It lists the apps on the phone that offer to open a Markdown or a text file; **Forget** unsets the one picked. With none picked, the Editor button asks which, and keeps the answer. The editor is let read the file and write it. An app can't be told a line, so the file opens at its start. The button works in the app only: Android lets only the app in front open another, so a page shown in a browser can't.
* **An editor in Termux**, such as `nvim`: where Termux is installed, the list ends with **Termux, with nvim or another editor in it…**, which asks for the command. Termux then runs it on the file itself, in a new session of its terminal, at the line of what you selected. It needs two things, once: the line `allow-external-apps = true` in Termux's `~/.termux/termux.properties`, and Android's permission for mdBun to run commands in Termux, which Android asks for (it is under **Additional permissions** in Android's settings for the app). Termux also needs to reach the phone's files (`termux-setup-storage`). Termux is not listed as an app that opens a file, because opened that way it edits a copy of the file in its `~/downloads`.
* **Help** in the menu shows this page, with the [manual](../MANUAL.md) and the [README](../README.md) a link away. The app carries them, so they are those of the version you have. They are to read: their pages have no 📂 and no ✏️. Back takes you to where you were.
* **The server keeps running** when you leave the app, so pages come back at once. Its notification says so, and its **Stop** button, or **Stop mdBun** in the menu, ends it. The notification stays until then: swiped away, it comes back. **Server log** in the menu shows what the server printed.
* **Licences** in the menu shows the app's version, what it carries of others' (Bun, musl, GCC's libstdc++ and libgcc, the type) with each licence, and where the source of each is.
* Links to other sites open in your browser. **Open in browser** in the menu opens the page you are on in your browser too: the server is at `http://localhost:3123` while it runs. (Port 3000 is left to mdBun in Termux, which can run beside the app.)

## Build

Needs a JDK (17 or later) and, from the Android SDK, `platforms;android-35` and `build-tools;35.0.0`. No Gradle and no Android Studio.

```bash
bash android/fetch.sh     # Bun (this machine's version) and Alpine's libraries, into android/.cache
JAVA_HOME=~/Android/jdk ANDROID_HOME=~/Android/Sdk bash android/build.sh
```

The result is `android/build/mdbun.apk`, signed with mdBun's key from `~/.config/mdBun/android-release.keystore`, whose password is in `android-release.password` beside it (or set `MDBUN_KEYSTORE` and `MDBUN_KEYSTORE_PASSWORD_FILE`). Android installs an update only over an app signed with the same key, so `build.sh` never makes one: the command to make your own is at the place in `build.sh` where it signs. Keep a copy of both files somewhere other than this computer. Without them, a new build can only be installed after uninstalling mdBun, which forgets its settings.

Install it with `adb install -r android/build/mdbun.apk`, or copy it to the phone and open it there (Android asks you to allow installing apps from wherever you opened it).

## Release

Raise `VERSION_NAME` and `VERSION_CODE` at the top of `build.sh` (Android installs an update only if its code is higher), build, and attach the APK to a GitHub release named for it:

```bash
gh release create android-v0.2.6 android/build/mdbun.apk --title "mdBun for Android 0.2.6"
```

The README's install steps point to the latest release.

## How it works

* **Bun on Android.** Bun's builds are for Linux. The app carries the build for musl, and from Alpine Linux the musl loader with the two libraries Bun needs (`fetch.sh`). Android only lets an app run programs that came in its APK as native libraries, so they are packed as `lib*.so`. The loader is run as the program, with Bun as what it loads, and finds the libraries through links under the names Bun asks for (`ServerService.java`).
* **The server** runs under a foreground service, which keeps Android from stopping it while the app is out of sight. mdBun's files are copied out of the APK when the app is new or updated.
* **Help.** mdBun's documents are packed into the APK beside `server.ts`, laid out as in the repository, and the server shows them under `/__help/` whatever folder is open (`HELP_URL` in `server.ts`).
* **Open folder…** is a list of the app's own (`FolderPicker` in `MainActivity.java`), not Android's folder picker: that one starts among folders it then refuses, and its permission is for an app that reads files through Android, which Bun doesn't.
* **Text size.** Android's text zoom for a browser view enlarges letters only, which takes formulas apart. So the pages size themselves: the app writes a percentage where the pages keep it (`md-size`, beside the light or dark theme), and they set their prose, formulas and line width by it (`mdTextSize` in `server.ts`).
* **The notification** is an ongoing one, which Android 14 and later let you swipe away all the same, leaving the server running with nothing to say so. Android has no notification that stays, so the app shows it again when it is swiped away (`ServerService.java`).
* **The trash.** Only the app can put a file in Android's trash, so the server asks it: a line of the server's output asks, a line of its input answers (`MDBUN_APP=android`, see `askApp` in `server.ts`). The app marks the file trashed in Android's index of shared files (MediaStore).
* **The editor.** Only the app can start another app, so the server asks it in the same way. The editor is handed the file by an address of mdBun's own, `content://io.github.colinkeenan.mdbun.files/…`, which Android lets only that app read and write (`FileShare.java`). An editor in Termux is run by Termux, which the app asks with Termux's `RUN_COMMAND` (`runInTermux` in `MainActivity.java`); the server makes the command, with the line, as it does on a computer.
* **Your name and editor** are kept where `md --name` and `md --editor` keep them, in `.config/mdBun` of the app's own files, where the server reads them each time.
