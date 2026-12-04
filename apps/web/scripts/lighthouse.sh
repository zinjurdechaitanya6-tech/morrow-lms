#!/usr/bin/env bash
set -euo pipefail

TARGET_URL="${1:-http://localhost:3001}"
OUTPUT_PATH="${LIGHTHOUSE_OUTPUT:-./lighthouse-report.json}"

npx lighthouse "$TARGET_URL" \
  --only-categories=performance,accessibility,best-practices,seo \
  --chrome-flags="--headless --no-sandbox" \
  --output=json \
  --output-path="$OUTPUT_PATH"

echo "Lighthouse report written to $OUTPUT_PATH"
