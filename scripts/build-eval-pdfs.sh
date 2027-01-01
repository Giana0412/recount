#!/bin/sh
# Print every eval deck (evals/decks/NN.html) to PDF with headless Chrome.
set -e
cd "$(dirname "$0")/.."
npx tsx evals/generate.ts
for f in evals/decks/*.html; do
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --no-pdf-header-footer --print-to-pdf="${f%.html}.pdf" "$f" 2>/dev/null
done
echo "built $(ls evals/decks/*.pdf | wc -l | tr -d " ") PDFs"
