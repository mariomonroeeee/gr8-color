#!/bin/bash
# Compila el efecto GR8 Color para macOS (Apple Silicon + Intel), lo firma
# localmente y arma el instalador .pkg y el panel .ccx en ./dist.
# Se corre en GitHub Actions; también funciona en una Mac con Xcode o las
# herramientas de línea de comandos y Rust instalados.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VERSION="$(grep '"version"' panel/manifest.json | head -1 | sed -E 's/.*"([0-9.]+)".*/\1/')"
BUNDLE="GR8 Color.plugin"
DIST="$ROOT/dist"
rm -rf "$DIST" && mkdir -p "$DIST"

rustup target add aarch64-apple-darwin x86_64-apple-darwin
cargo build --release -p gr8color --target aarch64-apple-darwin
cargo build --release -p gr8color --target x86_64-apple-darwin

ARM="target/aarch64-apple-darwin/release"
X86="target/x86_64-apple-darwin/release"

STAGE="$DIST/payload"
B="$STAGE/$BUNDLE"
mkdir -p "$B/Contents/MacOS" "$B/Contents/Resources"
lipo "$ARM/libgr8color.dylib" "$X86/libgr8color.dylib" -create -output "$B/Contents/MacOS/GR8 Color"
# Los archivos que genera build.rs (PiPL, PkgInfo, Info.plist) son iguales en ambas arquitecturas.
find target -maxdepth 4 \( -name 'gr8color.rsrc' -o -name 'gr8color_PkgInfo' -o -name 'gr8color_Info.plist' \) -print
pick() { find target -maxdepth 4 -name "$1" -print | head -1; }
RSRC="$(pick gr8color.rsrc)"; PKGINFO="$(pick gr8color_PkgInfo)"; PLIST="$(pick gr8color_Info.plist)"
[ -n "$RSRC" ] && [ -n "$PKGINFO" ] && [ -n "$PLIST" ] || { echo "No encontré los recursos del plugin"; exit 1; }
cp "$RSRC" "$B/Contents/Resources/GR8 Color.rsrc"
cp "$PKGINFO" "$B/Contents/PkgInfo"
cp "$PLIST" "$B/Contents/Info.plist"
PB=/usr/libexec/PlistBuddy
$PB -c "Set :CFBundleIdentifier com.gr8.color.effect" "$B/Contents/Info.plist"
$PB -c "Add :CFBundleExecutable string GR8 Color" "$B/Contents/Info.plist" || true
$PB -c "Add :CFBundleName string GR8 Color" "$B/Contents/Info.plist" || true
$PB -c "Add :CFBundleShortVersionString string $VERSION" "$B/Contents/Info.plist" || true
$PB -c "Add :CFBundleVersion string $VERSION" "$B/Contents/Info.plist" || true

# Desde Premiere 25.2 los plugins de Mac deben estar firmados; la firma local (ad-hoc) basta para uso propio.
codesign --force --sign - --timestamp=none "$B"
codesign --verify --verbose "$B"
lipo -info "$B/Contents/MacOS/GR8 Color"

# Que el instalador siempre lo ponga en la carpeta de Adobe (sin "reubicar" el bundle).
pkgbuild --analyze --root "$STAGE" "$DIST/component.plist"
plutil -replace 0.BundleIsRelocatable -bool NO "$DIST/component.plist"
pkgbuild \
  --root "$STAGE" \
  --component-plist "$DIST/component.plist" \
  --install-location "/Library/Application Support/Adobe/Common/Plug-ins/7.0/MediaCore" \
  --identifier com.gr8.color.effect \
  --version "$VERSION" \
  "$DIST/GR8Color-Efecto-$VERSION.pkg"

# Panel UXP: .ccx (doble clic para instalar) y .zip (para UXP Developer Tool).
(cd panel && zip -qr -X "$DIST/GR8Color-Panel-$VERSION.ccx" . -x "*.DS_Store")
(cd panel && zip -qr -X "$DIST/GR8Color-Panel-$VERSION.zip" . -x "*.DS_Store")
(cd "$STAGE" && zip -qry "$DIST/GR8Color-Efecto-$VERSION.zip" "$BUNDLE")
rm -rf "$STAGE" "$DIST/component.plist"
ls -la "$DIST"
