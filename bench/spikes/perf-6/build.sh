#!/usr/bin/env bash
# Builds variant <name>: a copy of src/ with variants/<part>.patch applied for each +-joined part (none for "base"), compiled with the repo's
# native profile driver (native/profile.cpp, clang++ -O2 -g, as scripts/native.sh profile does) into build/<name>/profile,
# or with the shipped build:wasm flags into build/<name>/lib/ (TARGET=lib; make-dist.sh then makes a dist/ copy).
# A name may end in @<flags>, +-joined flag sets for the WebAssembly build (see `flagset`): base@noexc+nortti.
# Usage: build.sh <name> [<name>...]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; cd "$here"
root="$(cd ../../.. && pwd)"
flagset() {
  case $1 in
    noexc) echo -fno-exceptions ;;
    nortti) echo -fno-rtti ;;
    lto) echo -flto ;;
    *) ;;  # o4 and converge are wasm-opt passes, run after linking
  esac
}
for name in "$@"; do
  patches=${name%%@*}; flags=""; [ "$name" != "$patches" ] && flags=${name#*@}
  extra=""; for f in ${flags//+/ }; do extra="$extra $(flagset $f)"; done
  rm -rf build/$name; mkdir -p build/$name/src build/$name/native
  cp "$root"/src/*.cpp "$root"/src/*.hpp build/$name/src/
  if [ "$patches" != base ]; then
    for p in ${patches//+/ }; do (cd build/$name/src && patch -s -p1 < "$here/variants/$p.patch"); done
  fi
  cp "$root"/native/profile.cpp build/$name/native/
  if [ "${TARGET:-native}" = native ]; then
    clang++ -std=c++17 -O2 -g build/$name/native/profile.cpp -o build/$name/profile
  else
    mkdir -p build/$name/lib
    source ~/.local/share/emsdk/emsdk_env.sh >/dev/null 2>&1
    EXPORTS=$(node exports.mjs)
    em++ build/$name/src/clustering.cpp -O3 -msimd128 $extra -s WASM=1 -s MODULARIZE=1 -s EXPORT_ES6=1 -s EXPORT_NAME='createWasmModule' -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=32MB -s MAXIMUM_MEMORY=2147483648 -s EXPORTED_FUNCTIONS="$EXPORTS" -s EXPORTED_RUNTIME_METHODS="['HEAPU8']" -o build/$name/lib/clustering.js
    for f in ${flags//+/ }; do
      case $f in
        o4) "$EMSDK/upstream/bin/wasm-opt" --enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals -O4 build/$name/lib/clustering.wasm -o build/$name/lib/clustering.wasm ;;
        converge) "$EMSDK/upstream/bin/wasm-opt" --enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals -O3 --converge build/$name/lib/clustering.wasm -o build/$name/lib/clustering.wasm ;;
      esac
    done
    ls -l build/$name/lib/clustering.wasm | awk '{print "'$name' wasm bytes", $5}'
  fi
done
