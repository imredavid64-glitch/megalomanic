#!/bin/sh
# Megalomanic installer for macOS and Linux (x86_64).
# Usage:  curl -fsSL https://megalomanic.vercel.app/install.sh | sh
# Downloads the latest build from GitHub Releases.
#   macOS: downloads the .dmg and opens it.
#   Linux: installs the AppImage to ~/.local/bin/megalomanic.
# Set MEGALOMANIC_DRYRUN=1 to only print what would be downloaded.
set -eu
repo="imredavid64-glitch/megalomanic"
os="${MEGALOMANIC_OS:-$(uname -s)}"
arch="${MEGALOMANIC_ARCH:-$(uname -m)}"

case "$os" in
  Darwin) case "$arch" in arm64|aarch64) pat='-arm64\.dmg$' ;; *) pat='-x64\.dmg$' ;; esac ;;
  Linux)
    case "$arch" in x86_64|amd64) ;; *) echo "Only x86_64 Linux builds are published (you have $arch)." >&2; exit 1 ;; esac
    pat='x86_64\.AppImage$' ;;
  *) echo "Unsupported system: $os. On Windows use: irm https://megalomanic.vercel.app/install.ps1 | iex" >&2; exit 1 ;;
esac

json=$(curl -fsSL "https://api.github.com/repos/$repo/releases/latest")
url=$(printf '%s' "$json" | grep -o '"browser_download_url": *"[^"]*"' | sed 's/.*"\(https[^"]*\)"/\1/' | grep -E -e "$pat" | head -n 1)
[ -n "$url" ] || { echo "No matching build found in the latest release." >&2; exit 1; }
echo "Megalomanic: $url"
[ "${MEGALOMANIC_DRYRUN:-}" = "1" ] && { echo "Dry run. Nothing downloaded."; exit 0; }

if [ "$os" = "Darwin" ]; then
  out="${TMPDIR:-/tmp}/$(basename "$url")"
  curl -fL --progress-bar "$url" -o "$out"
  echo "Opening the disk image. Drag Megalomanic to Applications; the first time, right-click the app and choose Open (builds are unsigned)."
  open "$out"
else
  dest="$HOME/.local/bin"; mkdir -p "$dest"
  curl -fL --progress-bar "$url" -o "$dest/megalomanic"
  chmod +x "$dest/megalomanic"
  echo "Installed to $dest/megalomanic. Run: megalomanic (add $dest to PATH if needed; AppImages need FUSE 2)."
fi
