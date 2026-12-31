#!/usr/bin/env bash
#
# Deploy the Sripad K catalogue to PRODUCTION (https://madhwa16.com/sripad/).
#
# Production is published ONLY by the madhwa16 hosting repo, so every page gets the shared
# madhwa16.com site navigation, version.txt and the sitemap, and only what is PUSHED to GitHub
# main goes live (never uncommitted work). This script just runs that deploy.
#
#   1. commit and push to main (GitHub Pages = dev updates by itself)
#   2. scripts/deploy.sh            -> runs madhwa16/hosting/deploy_sripad.sh
#      scripts/deploy.sh --build    -> build and check only, no upload
#
# Do not upload files to the bucket directly: a direct upload drops the site navigation.
set -euo pipefail
HOSTING="${MADHWA16_REPO:-/Users/venkyb/Documents/balaji4aws/madhwa16}/hosting/deploy_sripad.sh"
[ -f "$HOSTING" ] || { echo "madhwa16 hosting repo not found at $HOSTING (set MADHWA16_REPO)"; exit 1; }
exec bash "$HOSTING" "$@"
