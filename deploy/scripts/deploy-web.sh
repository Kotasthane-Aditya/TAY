#!/usr/bin/env bash
# Builds the React client and publishes it to S3 + CloudFront.
# Run from anywhere on a machine with the AWS CLI configured (CI or a workstation):
#   WEB_BUCKET=tay-web-prod CLOUDFRONT_DISTRIBUTION_ID=E123ABC bash deploy/scripts/deploy-web.sh
# Required env: WEB_BUCKET, CLOUDFRONT_DISTRIBUTION_ID
# Optional env: VITE_API_BASE_URL (default https://api.tay.co.in/api/v1), WEB_DIR (default <repo>/web)
set -euo pipefail

: "${WEB_BUCKET:?Set WEB_BUCKET (S3 bucket that holds the web build)}"
: "${CLOUDFRONT_DISTRIBUTION_ID:?Set CLOUDFRONT_DISTRIBUTION_ID}"
WEB_DIR="${WEB_DIR:-$(cd "$(dirname "$0")/../.." && pwd)/web}"
export VITE_API_BASE_URL="${VITE_API_BASE_URL:-https://api.tay.co.in/api/v1}"

echo "==> Building web ($WEB_DIR) against $VITE_API_BASE_URL"
cd "$WEB_DIR"
# web/ uses npm (package-lock.json)
npm ci
npm run build
DIST="$WEB_DIR/dist"
test -f "$DIST/index.html" || { echo "build produced no dist/index.html" >&2; exit 1; }

# Files whose names never change must not be cached for long; Vite's hashed assets can be cached forever.
NO_CACHE=(index.html site.webmanifest manifest.webmanifest sw.js registerSW.js robots.txt)
EXCLUDES=()
for f in "${NO_CACHE[@]}"; do EXCLUDES+=(--exclude "$f"); done

echo "==> Uploading hashed assets (immutable, 1 year)"
aws s3 sync "$DIST" "s3://$WEB_BUCKET" --delete "${EXCLUDES[@]}" --exclude "brand/*" --exclude "*.png" --exclude "*.svg" \
  --cache-control "public, max-age=31536000, immutable"
echo "==> Uploading un-hashed static files (brand assets, icons: 1 day)"
aws s3 sync "$DIST" "s3://$WEB_BUCKET" --exclude "*" --include "brand/*" --include "*.png" --include "*.svg" --exclude "assets/*" \
  --cache-control "public, max-age=86400"

echo "==> Uploading entry points (no-cache)"
for f in "${NO_CACHE[@]}"; do
  if [ -f "$DIST/$f" ]; then
    case "$f" in
      *.html) type="text/html; charset=utf-8" ;;
      *.js) type="application/javascript" ;;
      *.txt) type="text/plain; charset=utf-8" ;;
      *) type="application/manifest+json" ;;
    esac
    aws s3 cp "$DIST/$f" "s3://$WEB_BUCKET/$f" --cache-control "no-cache, no-store, must-revalidate" --content-type "$type"
  fi
done

echo "==> Invalidating CloudFront"
aws cloudfront create-invalidation --distribution-id "$CLOUDFRONT_DISTRIBUTION_ID" \
  --paths "/" "/index.html" "/site.webmanifest" "/sw.js" "/registerSW.js" "/robots.txt" "/brand/*" \
  --query 'Invalidation.Id' --output text

echo "==> Web deployed to s3://$WEB_BUCKET"
