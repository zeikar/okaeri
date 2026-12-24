#!/bin/bash
# First install of okaeri:
#   curl -fsSL https://raw.githubusercontent.com/zeikar/okaeri/main/install.sh | bash
#
# Fetching with curl leaves no quarantine flag, so the self-signed app opens
# without a word from Gatekeeper. An app already in place is left alone: it
# updates itself.

set -euo pipefail

FEED="${OKAERI_FEED:-https://github.com/zeikar/okaeri/releases/latest/download/latest.json}"

fail() {
  echo "okaeri: $*" >&2
  exit 1
}

# All in a function, so a download cut short runs nothing.
main() {
  [[ "$(uname -s)" == Darwin ]] || fail "okaeri runs on macOS only."
  # uname -m says x86_64 in a shell under Rosetta; this does not.
  [[ "$(sysctl -n hw.optional.arm64 2>/dev/null)" == 1 ]] || fail "okaeri runs on Apple silicon only."

  local dest="${OKAERI_INSTALL_DIR:-/Applications}"
  [[ -w "$dest" ]] || fail "$dest isn't writable. Set OKAERI_INSTALL_DIR to another folder."
  [[ ! -e "$dest/okaeri.app" ]] || fail "$dest/okaeri.app is already installed, and it updates itself. To replace it by hand, quit okaeri and delete the app first; her memory is kept elsewhere."

  # Copied beside its final place and renamed when complete, so a copy cut
  # short never looks like an installed app.
  local tmp staging="$dest/.okaeri.app.installing-$$"
  tmp="$(mktemp -d)"
  # Expanded now: these are local, and gone by the time EXIT fires.
  # shellcheck disable=SC2064
  trap "rm -rf '$tmp' '$staging'" EXIT

  curl -fsSL "$FEED" -o "$tmp/latest.json" || fail "could not find a release."
  local version url sha256
  version="$(plutil -extract currentRelease raw -o - "$tmp/latest.json")"
  url="$(plutil -extract releases.0.updateTo.url raw -o - "$tmp/latest.json")"
  sha256="$(plutil -extract sha256 raw -o - "$tmp/latest.json")"

  echo "Downloading okaeri $version..."
  curl -fSL --progress-bar "$url" -o "$tmp/okaeri.zip"
  echo "$sha256  $tmp/okaeri.zip" | shasum -a 256 -c - >/dev/null || fail "the download does not match its checksum."

  ditto -xk "$tmp/okaeri.zip" "$tmp/out"
  ditto "$tmp/out/okaeri.app" "$staging"
  mv "$staging" "$dest/okaeri.app"

  echo "Installed okaeri $version in $dest."
  open "$dest/okaeri.app"
}

main "$@"
