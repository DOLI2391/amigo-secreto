#!/bin/sh
# Compila y publica la app en GitHub Pages (rama gh-pages)
set -e
cd "$(dirname "$0")"
npm run build
cd dist
touch .nojekyll
rm -rf .git
git init -q -b gh-pages
git add -A
git commit -qm "Deploy"
git push -q -f https://github.com/DOLI2391/amigo-secreto.git gh-pages
rm -rf .git
echo "Publicado en https://doli2391.github.io/amigo-secreto/"
