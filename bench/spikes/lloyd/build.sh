#!/usr/bin/env bash
# Builds lloyd.cpp to build/lloyd.mjs + .wasm with the library's optimisation flags. Needs em++ on PATH.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build
em++ -std=c++17 -O3 -msimd128 lloyd.cpp -o build/lloyd.mjs \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=node -sALLOW_MEMORY_GROWTH=1 \
  -sEXPORTED_FUNCTIONS=_refine,_allocate,_release -sEXPORTED_RUNTIME_METHODS=HEAPF32
