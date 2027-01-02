#!/bin/bash
# Публикует страницу для айфона: собирает phone/dist и кладёт в ветку gh-pages.
# Данных поставщиков в сборке быть не должно: репозиторий и страница открыты всем.
set -euo pipefail
cd "$(dirname "$0")"
../node_modules/.bin/tsc -p .
../node_modules/.bin/vite build --logLevel warn
if grep -rqE 'docs\.google\.com/spreadsheets/d/[A-Za-z0-9_-]{20,}|vk\.me/[a-z0-9]' dist || find dist \( -name 'data*.json' -o -name '*.jpg' -o -name '*.webp' -o -name '*.zip' \) | grep -q .; then
  echo "В сборку попали данные поставщиков, не публикую"; exit 1
fi
touch dist/.nojekyll
URL=$(git remote get-url origin)
NAME=$(git config user.name); MAIL=$(git log -1 --format=%ae)
TMP=$(mktemp -d)
cp -R dist/. "$TMP"
cd "$TMP"
git init -q -b gh-pages
git add -A
git -c user.name="$NAME" -c user.email="$MAIL" commit -qm "Страница «Наличие» для айфона"
git push -qf "$URL" gh-pages
rm -rf "$TMP"
echo "Готово: https://xtimko.github.io/search-app/"
