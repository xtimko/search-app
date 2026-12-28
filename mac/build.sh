#!/bin/bash
# Собирает «Наличие.app» в mac/dist. Нужны Xcode и npm-пакеты проекта.
# Если есть mac/seed (каталог с данными), он вкладывается в приложение.
set -euo pipefail
cd "$(dirname "$0")"
APP="dist/Наличие.app"
BIN=../node_modules/.bin
rm -rf build "$APP"
mkdir -p build/icon.iconset "$APP/Contents/MacOS" "$APP/Contents/Resources"

"$BIN/tsc" -p . & P1=$!
"$BIN/vite" build --config vite.config.ts --logLevel warn & P2=$!
"$BIN/esbuild" src/engine.ts --bundle --format=iife --target=safari17 --log-level=warning --outfile=build/engine.js & P3=$!
swiftc -O -target arm64-apple-macos14.0 -o build/sklad Sources/*.swift & P4=$!
swift icon.swift build/icon.iconset & P5=$!
for p in $P1 $P2 $P3 $P4 $P5; do wait $p; done

iconutil -c icns -o "$APP/Contents/Resources/icon.icns" build/icon.iconset
cp build/sklad "$APP/Contents/MacOS/sklad"
cp build/engine.js "$APP/Contents/Resources/"
cp -R build/web "$APP/Contents/Resources/web"
[ -d seed ] && cp -R seed "$APP/Contents/Resources/seed"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>ru.search-app.sklad</string>
<key>CFBundleName</key><string>Наличие</string>
<key>CFBundleDisplayName</key><string>Наличие</string>
<key>CFBundleExecutable</key><string>sklad</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleDevelopmentRegion</key><string>ru</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.business</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --force --sign - "$APP"
echo "Готово: mac/$APP"
