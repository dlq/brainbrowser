#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Matched x64 release artifacts from https://github.com/VSCodium/vscodium/releases/tag/1.143.17232
set -euo pipefail
cd "$(dirname "$0")/.."
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
version=1.143.17232

fetch_codium_release() {
  local name="$1-linux-x64-$version.tar.gz" digest="$2" dir="$temp/$1"
  curl --fail --silent --show-error --location --proto '=https' --retry 2 --max-time 150 \
    --output "$dir.tar.gz" "https://github.com/VSCodium/vscodium/releases/download/$version/$name"
  printf '%s  %s\n' "$digest" "$dir.tar.gz" | sha256sum --check -
  mkdir "$dir"
  tar --extract --gzip --no-same-owner --directory "$dir" --file "$dir.tar.gz"
}

fetch_codium_release VSCodium ca1895aa040bd91a09c709d79eac7862d8c1aa0237fdc25b503deeb8bcd87efd
fetch_codium_release vscodium-reh 7ac6cec1343f2734be8ccf34bc8dbf5176e315295cec78ad34712f254d7f40ef
BB_CODE_OSS_SERVER="$temp/vscodium-reh" BB_VSCODE_EXECUTABLE="$temp/VSCodium/codium" \
  xvfb-run -a npm run test:vscode
