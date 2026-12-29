#!/usr/bin/env bash
# Weekly: refresh the restaurant catalog, then publish. Works in a fresh copy of the latest main: it used to run in
# whatever branch this folder was on, and for two weeks replaced the live app with code from Dec 6.
# DRY_RUN=1 stops before committing, pushing or publishing.
set -euo pipefail
export PATH="/Users/jerielacosta/.nvm/versions/node/v26.15.0/bin:/opt/homebrew/bin:/Users/jerielacosta/.local/bin:$PATH"
export NO_UPDATE_NOTIFIER=1

REPO="/Users/jerielacosta/.gemini/antigravity/scratch/dining-rewards-app"
COPY="$(dirname "$REPO")/dining-refresh-copy"  # next to the app: the scripts keep their downloads in ../dining-rewards-re
cleanup() { cd "$REPO"; git worktree remove --force "$COPY" 2>/dev/null || true; }
cleanup  # left over from a run that was cut off
trap cleanup EXIT
git fetch --quiet origin main
git worktree add --quiet --detach "$COPY" origin/main
cp -R "$REPO/.vercel" "$COPY/.vercel"  # which Vercel project to publish to
cd "$COPY"
npm ci --silent --no-audit --no-fund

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
git diff --stat
if [ -n "${DRY_RUN:-}" ]; then echo "[dining-refresh] Dry run: nothing published"; exit 0; fi

if ! git diff --quiet src/data/venues.json src/data/catalog-meta.json; then
  if git diff --quiet src/data/venues.json; then
    MSG="data: weekly NYC catalog check ($TODAY), no venue changes"
  else
    MSG="data: scheduled weekly NYC catalog refresh ($TODAY)"
  fi
  git add src/data/venues.json src/data/catalog-meta.json
  git commit -m "$MSG

Verified: npm test passed; npm run build succeeded"
  git push origin HEAD:main
fi
vercel --prod --yes  # even when the data is unchanged: nothing else publishes merged code here
sleep 20  # the old version can still answer for a few seconds
npm run verify:prod
echo "[dining-refresh] Complete ($TODAY)"
