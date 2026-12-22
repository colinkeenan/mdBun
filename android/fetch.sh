#!/usr/bin/env bash
# Fetches what the test app carries besides mdBun itself: Bun for 64-bit ARM Linux, in its
# build for musl (a C library small enough to carry along, unlike glibc), and from Alpine
# Linux, which is built on musl, the musl loader with the two libraries Bun's musl build
# needs, libstdc++ and libgcc. They are put in .cache/lib under the names the app is packed
# with: an APK only carries native code as lib*.so, and Android only lets an app run
# programs that came in its APK that way (see MainActivity for how they are put together).
#
#   BUN_VERSION=1.4.5 ALPINE=v3.22 bash fetch.sh     (defaults: this machine's Bun, v3.22)
set -euo pipefail
cd "$(dirname "$0")"

BUN_VERSION=${BUN_VERSION:-$(bun --version)}
ALPINE=${ALPINE:-v3.22}
dl=.cache/dl
lib=.cache/lib
rm -rf "$dl" "$lib"
mkdir -p "$dl" "$lib"

echo "Bun $BUN_VERSION (linux-aarch64-musl)"
curl -fsSL -o "$dl/bun.zip" \
  "https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION/bun-linux-aarch64-musl.zip"
unzip -q -o -j "$dl/bun.zip" '*/bun' -d "$dl/bun"
cp "$dl/bun/bun" "$lib/libbun.so"

repo="https://dl-cdn.alpinelinux.org/alpine/$ALPINE/main/aarch64"
curl -fsSL -o "$dl/APKINDEX.tar.gz" "$repo/APKINDEX.tar.gz"
tar -xzOf "$dl/APKINDEX.tar.gz" APKINDEX > "$dl/APKINDEX"
# The version of package $1 in the index: its "V:" line, in the block that starts "P:$1".
version() {
  awk -v p="P:$1" '$0 == p { f = 1 } f && /^V:/ { print substr($0, 3); exit }' "$dl/APKINDEX"
}
for p in musl libgcc libstdc++; do
  v=$(version "$p")
  echo "Alpine $ALPINE $p $v"
  curl -fsSL -o "$dl/$p.apk" "$repo/$p-$v.apk"
  mkdir -p "$dl/$p"
  # (an .apk is several gzipped tar streams one after another: -i reads past the first's end)
  tar -xzi -f "$dl/$p.apk" -C "$dl/$p" --exclude='.*' 2>/dev/null
done
cp -L "$dl/musl/lib/ld-musl-aarch64.so.1" "$lib/libmusl.so"
cp -L "$dl/libgcc/usr/lib/libgcc_s.so.1" "$lib/libgcc_s.so"
cp -L "$(ls "$dl"/libstdc++/usr/lib/libstdc++.so.6.* | head -1)" "$lib/libstdcxx.so"

echo "In $lib:"
ls -l "$lib"

# What the app carries of others' is passed on with their licences, and with where its source
# is (the GPL of libstdc++ and libgcc asks that; the LGPL of the WebKit in Bun too). The app
# shows them under Licences; build.sh packs .cache/licenses with mdBun's own.
lic=.cache/licenses
rm -rf "$lic"
mkdir -p "$lic"
musl_v=$(version musl)
gcc_v=$(version libstdc++)
musl_up=${musl_v%-r*}
gcc_up=${gcc_v%-r*}
aports="https://gitlab.alpinelinux.org/alpine/aports/-/tree/${ALPINE#v}-stable/main"
curl -fsSL -o "$lic/Bun-LICENSE.md" "https://raw.githubusercontent.com/oven-sh/bun/bun-v$BUN_VERSION/LICENSE.md"
curl -fsSL -o "$lic/musl-COPYRIGHT.txt" "https://git.musl-libc.org/cgit/musl/plain/COPYRIGHT?h=v$musl_up"
curl -fsSL -o "$lic/GCC-COPYING3.txt" "https://raw.githubusercontent.com/gcc-mirror/gcc/releases/gcc-$gcc_up/COPYING3"
curl -fsSL -o "$lic/GCC-COPYING.RUNTIME.txt" "https://raw.githubusercontent.com/gcc-mirror/gcc/releases/gcc-$gcc_up/COPYING.RUNTIME"
cat > "$lic/NOTICE.txt" <<EOF
mdBun for Android is free software under the GNU Affero General Public License, version 3 or
later (AGPL-3.0-or-later): its source is at https://github.com/colinkeenan/mdBun, and the
server it runs, server.ts, is carried in the app as written.

It also carries, unchanged, these programs of others, each under its own licence:

Bun $BUN_VERSION (lib/arm64-v8a/libbun.so), the build bun-linux-aarch64-musl
  Licence: MIT, and the LGPL 2 for the JavaScriptCore and WebKit in it: Bun-LICENSE.md
  Source: https://github.com/oven-sh/bun/tree/bun-v$BUN_VERSION
          (its WebKit: https://github.com/oven-sh/WebKit)

musl $musl_up (lib/arm64-v8a/libmusl.so), from Alpine Linux $ALPINE, package musl $musl_v
  Licence: MIT: musl-COPYRIGHT.txt
  Source: https://musl.libc.org/releases/musl-$musl_up.tar.gz
          (as Alpine builds it: $aports/musl)

libstdc++ and libgcc from GCC $gcc_up (lib/arm64-v8a/libstdcxx.so and libgcc_s.so), from
Alpine Linux $ALPINE, packages libstdc++ and libgcc $gcc_v
  Licence: the GNU General Public License, version 3, with the GCC Runtime Library
  Exception, version 3.1: GCC-COPYING3.txt and GCC-COPYING.RUNTIME.txt
  Source: https://ftp.gnu.org/gnu/gcc/gcc-$gcc_up/gcc-$gcc_up.tar.xz
          (as Alpine builds it: $aports/gcc)

The type in mdBun's pages is under the SIL Open Font License (OFL-STIXTwoText.txt,
OFL-CMUSerif.txt) and KaTeX's under the MIT licence (LICENSE-KaTeX.txt).
EOF
echo "Licences in $lic:"
ls "$lic"
