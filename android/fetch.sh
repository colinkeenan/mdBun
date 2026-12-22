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
