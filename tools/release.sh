#!/bin/bash
# Build a new version of Study Buddy and publish it as a GitHub release.
#   1. Bump "version" in package.json (e.g. 0.1.0 -> 0.2.0)
#   2. npm run release
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p 'require("./package.json").version')
REPO=$(node -p 'require("./package.json").updateRepo || ""')
ZIP="release/Study-Buddy-$VERSION-mac-arm64.zip"

npm run package
mkdir -p release
rm -f "$ZIP"
ditto -c -k --sequesterRsrc --keepParent "dist/Study Buddy-darwin-arm64/Study Buddy.app" "$ZIP"
echo "Built $ZIP"

if command -v gh >/dev/null && [ -n "$REPO" ]; then
  gh release create "v$VERSION" "$ZIP" --repo "$REPO" --title "Study Buddy $VERSION" --generate-notes
  echo "Published v$VERSION to https://github.com/$REPO/releases"
else
  echo "To publish by hand: open https://github.com/${REPO:-<you>/<repo>}/releases/new, tag v$VERSION, attach $ZIP"
fi
