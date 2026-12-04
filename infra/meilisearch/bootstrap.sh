#!/usr/bin/env sh
set -eu

MEILI_HOST="${MEILI_HOST:-http://localhost:7700}"
MEILI_MASTER_KEY="${MEILI_MASTER_KEY:-change_me_master_key}"
SETTINGS_FILE="$(dirname "$0")/courses-index.json"

echo "Applying Meilisearch index settings for 'courses' at ${MEILI_HOST}..."
curl -fsS -X POST "${MEILI_HOST}/indexes" \
  -H "Authorization: Bearer ${MEILI_MASTER_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"uid":"courses","primaryKey":"id"}' >/dev/null || true

curl -fsS -X PATCH "${MEILI_HOST}/indexes/courses/settings" \
  -H "Authorization: Bearer ${MEILI_MASTER_KEY}" \
  -H "Content-Type: application/json" \
  --data-binary "@${SETTINGS_FILE}"
echo ""
echo "Meilisearch 'courses' index settings applied."
