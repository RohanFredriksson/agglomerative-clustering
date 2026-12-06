#!/usr/bin/env bash
# Builds variant <name>: a copy of src/ with variants/<name>.patch applied (none for "base"), compiled with the repo's
# native profile driver (native/profile.cpp, clang++ -O2 -g, as scripts/native.sh profile does) into build/<name>/profile,
# or with the shipped build:wasm flags into build/<name>/lib/ (TARGET=lib; make-dist.sh then makes a dist/ copy).
# Usage: build.sh <name> [<name>...]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; cd "$here"
root="$(cd ../../.. && pwd)"
for name in "$@"; do
  rm -rf build/$name; mkdir -p build/$name/src build/$name/native
  cp "$root"/src/*.cpp "$root"/src/*.hpp build/$name/src/
  if [ "$name" != base ]; then
    for p in ${name//+/ }; do (cd build/$name/src && patch -s -p1 < "$here/variants/$p.patch"); done
  fi
  cp "$root"/native/profile.cpp build/$name/native/
  if [ "${TARGET:-native}" = native ]; then
    clang++ -std=c++17 -O2 -g build/$name/native/profile.cpp -o build/$name/profile
  else
    mkdir -p build/$name/lib
    source ~/.local/share/emsdk/emsdk_env.sh >/dev/null 2>&1
    EXPORTS=$(node exports.mjs)
    em++ build/$name/src/clustering.cpp -O3 -msimd128 -s WASM=1 -s MODULARIZE=1 -s EXPORT_ES6=1 -s EXPORT_NAME='createWasmModule' -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=32MB -s MAXIMUM_MEMORY=2147483648 -s EXPORTED_FUNCTIONS="$EXPORTS" -s EXPORTED_RUNTIME_METHODS="['HEAPU8']" -o build/$name/lib/clustering.js
    ls -l build/$name/lib/clustering.wasm | awk '{print "'$name' wasm bytes", $5}'
  fi
done
