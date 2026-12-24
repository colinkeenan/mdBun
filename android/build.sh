#!/usr/bin/env bash
# Builds build/mdbun.apk, mdBun for Android, without Gradle: with the Android SDK's own tools
# and a JDK. Needs, in $ANDROID_HOME (default ~/Android/Sdk), "platforms;android-35" and
# "build-tools;35.0.0", and javac and keytool (JDK 17 or later) on the PATH or in $JAVA_HOME.
# Run fetch.sh first, for Bun and its libraries.
set -euo pipefail
cd "$(dirname "$0")"

# The app's version: raise both for each release (Android installs an update only if its code
# is higher).
VERSION_NAME=0.2.8
VERSION_CODE=10

SDK=${ANDROID_HOME:-$HOME/Android/Sdk}
API=35
BT=$SDK/build-tools/${BUILD_TOOLS:-35.0.0}
JAR=$SDK/platforms/android-$API/android.jar
[ -n "${JAVA_HOME:-}" ] && export PATH="$JAVA_HOME/bin:$PATH"
for need in "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner" "$JAR"; do
  [ -e "$need" ] || { echo "Not found: $need (see the top of build.sh)" >&2; exit 1; }
done
[ -f .cache/lib/libbun.so ] && [ -f .cache/licenses/NOTICE.txt ] || { echo "Run fetch.sh first." >&2; exit 1; }

out=build
rm -rf "$out"
mkdir -p "$out/res/drawable" "$out/res/xml" "$out/assets/mdbun" "$out/assets/licenses" "$out/classes" "$out/dex" "$out/gen"

# Resources, and mdBun's files as the server reads them (see FONTS_DIR, ICON_FILE).
cp res/xml/network_security_config.xml "$out/res/xml/"
cp res/drawable/*.xml "$out/res/drawable/"
cp ../icon.png "$out/res/drawable/icon.png"
cp ../server.ts ../emojis.json ../favicon.svg "$out/assets/mdbun/"
cp -r ../fonts "$out/assets/mdbun/"
# mdBun's documents, laid out as here so that their links work: Help in the app's menu shows
# them (see HELP_URL in server.ts).
mkdir -p "$out/assets/mdbun/android"
cp ../README.md ../MANUAL.md ../LICENSE "$out/assets/mdbun/"
cp README.md "$out/assets/mdbun/android/"
cp -r ../screenshots "$out/assets/mdbun/"
# Licences, shown under Licences in the app's menu (see fetch.sh).
cp .cache/licenses/* "$out/assets/licenses/"
cp ../LICENSE "$out/assets/licenses/mdBun-LICENSE.txt"
cp ../fonts/*.txt "$out/assets/licenses/"

"$BT/aapt2" compile --dir "$out/res" -o "$out/res.zip"
"$BT/aapt2" link -o "$out/base.apk" -I "$JAR" --manifest AndroidManifest.xml -A "$out/assets" --java "$out/gen" \
  --min-sdk-version 29 --target-sdk-version "$API" --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" "$out/res.zip"

javac --release 17 -encoding UTF-8 -Xlint:-deprecation -classpath "$JAR" -d "$out/classes" $(find src "$out/gen" -name '*.java')
"$BT/d8" --release --min-api 29 --lib "$JAR" --output "$out/dex" $(find "$out/classes" -name '*.class')

# The code, and Bun with its libraries as native code for 64-bit ARM.
python3 - "$out/base.apk" "$out/dex/classes.dex" .cache/lib <<'EOF'
import os, sys, zipfile
apk, dex, lib = sys.argv[1:]
with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as z:
    z.write(dex, "classes.dex")
    for name in sorted(os.listdir(lib)):
        z.write(os.path.join(lib, name), "lib/arm64-v8a/" + name)
EOF

"$BT/zipalign" -P 16 -f 4 "$out/base.apk" "$out/aligned.apk"
# Signed with mdBun's own key: Android installs an update only if it has the same key as the
# app installed, so it is never made anew here. Kept outside the repository, with its password
# in a file beside it (or say where: MDBUN_KEYSTORE, MDBUN_KEYSTORE_PASSWORD_FILE). To make one:
#   keytool -genkeypair -keystore KEYSTORE -storetype PKCS12 -storepass:file PASSWORD_FILE \
#     -alias mdbun -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=mdBun"
ks=${MDBUN_KEYSTORE:-$HOME/.config/mdBun/android-release.keystore}
pass=${MDBUN_KEYSTORE_PASSWORD_FILE:-${ks%.keystore}.password}
for need in "$ks" "$pass"; do
  [ -f "$need" ] || { echo "Not found: $need (mdBun's signing key: see build.sh)" >&2; exit 1; }
done
"$BT/apksigner" sign --ks "$ks" --ks-pass "file:$pass" --out "$out/mdbun.apk" "$out/aligned.apk"
ls -l "$out/mdbun.apk"
