#!/bin/bash
# Compile the OCR helper (Apple Vision) into bin/ocr. Runs before `npm start` and `npm run package`.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p bin
if [ bin/ocr -nt ocr/main.swift ]; then exit 0; fi
swiftc -O -target arm64-apple-macos13 ocr/main.swift -o bin/ocr
echo "Built bin/ocr"
