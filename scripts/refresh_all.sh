#!/usr/bin/env bash
set -euo pipefail
export PATH="/Users/jerielacosta/.nvm/versions/node/v25.2.1/bin:/opt/homebrew/bin:/Users/jerielacosta/.local/bin:$PATH"
export NO_UPDATE_NOTIFIER=1

DIR="/Users/jerielacosta/.gemini/antigravity/scratch/dining-rewards-app"
cd "$DIR"

echo "[dining-refresh] Fetching live Bilt & Seated NYC catalogs..."
node scripts/fetch_all_bilt.cjs
node scripts/fetch_all_seated.cjs
node scripts/generate_full_catalog.cjs

TODAY=$(TZ=America/New_York date +%Y-%m-%d)
# Only reached when both fetches and the generator succeeded (set -e). Moves checkedAt every
# clean run, and termsChangedAt only when the reward terms really changed (JER-1281).
node scripts/catalog_meta.mjs "$TODAY"

npm test
npm run build

if ! git diff --quiet src/data/venues.json src/data/catalog-meta.json; then
  if git diff --quiet src/data/venues.json; then
    MSG="data: weekly NYC catalog check ($TODAY), no venue changes"
  else
    MSG="data: scheduled weekly NYC catalog refresh ($TODAY)"
  fi
  git add src/data/venues.json src/data/catalog-meta.json
  git commit -m "$MSG

Verified: npm test passed; npm run build succeeded"
  git push origin main
  vercel --prod --yes
fi
echo "[dining-refresh] Complete ($TODAY)"
