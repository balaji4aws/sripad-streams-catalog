#!/usr/bin/env bash
#
# Deploy the Sripad K catalogue to PRODUCTION (https://madhwa16.com/sripad/).
#
# Two homes, by design:
#   - PROD  : a private S3 bucket (madhwa16-site-...) served by CloudFront at
#             https://madhwa16.com/sripad/  <- this script publishes here.
#   - DEV   : GitHub Pages (balaji4aws.github.io/sripad-streams-catalog),
#             published by `git push` (Pages), NOT by this script.
#
# It uploads the runtime files with the right content-types and invalidates
# CloudFront. It never deletes anything, so the sibling sites in the same
# bucket (daasoham/, reels/) are untouched.
#
# Usage:
#   scripts/deploy.sh              # test, then upload + invalidate
#   SKIP_TESTS=1 scripts/deploy.sh # skip the pre-deploy test gate
#
# Requires: awscli, and the AWS profile below (personal account 821269905606).

set -euo pipefail

# --- config ----------------------------------------------------------------
BUCKET="madhwa16-site-821269905606"   # private origin bucket
PREFIX="sripad"                       # path under the domain: madhwa16.com/sripad/
DIST_ID="E32DNL5SMDOY7U"              # CloudFront distribution serving madhwa16.com
ACCOUNT="821269905606"                # Venky's personal AWS account (verified before any write)

export AWS_SHARED_CREDENTIALS_FILE="${AWS_SHARED_CREDENTIALS_FILE:-$HOME/.aws/credentials}"
export AWS_CONFIG_FILE="${AWS_CONFIG_FILE:-$HOME/.aws/config}"
export AWS_PROFILE="${AWS_PROFILE:-personal-web}"
export AWS_REGION="${AWS_REGION:-us-east-1}"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"

say() { printf '==> %s\n' "$*"; }

# --- pre-deploy test gate ---------------------------------------------------
if [ "${SKIP_TESTS:-0}" = "1" ]; then
  say "SKIP_TESTS=1 set - skipping the test gate."
else
  say "Running test gate (make test) ..."
  make test >/dev/null && say "Tests green." || { echo "ABORT: tests failed - fix before deploying (or SKIP_TESTS=1 to override)." >&2; exit 1; }
fi

# --- safety: must be the personal account before any write ------------------
acct="$(aws sts get-caller-identity --query Account --output text)"
[ "$acct" = "$ACCOUNT" ] || { echo "ABORT: AWS account $acct is not the expected personal account $ACCOUNT." >&2; exit 1; }
say "AWS account $acct OK (profile $AWS_PROFILE)."

dst="s3://$BUCKET/$PREFIX"

put() { # put <local-path> <key-under-prefix> <content-type>
  aws s3 cp "$1" "$dst/$2" --content-type "$3" --only-show-errors
  printf '    %s\n' "$2"
}

say "Uploading to $dst/ ..."
put search.html           search.html           "text/html; charset=utf-8"
put search.js             search.js             "text/javascript"
put sw.js                 sw.js                 "text/javascript"
put manifest.webmanifest  manifest.webmanifest  "application/manifest+json"
put output/sequences.json output/sequences.json "application/json"
for png in icons/icon-192.png icons/icon-512.png icons/icon-512-maskable.png og-image.png; do
  put "$png" "$png" "image/png"
done

# A tiny /sripad/ -> search.html redirect so the bare directory URL works.
tmp="$(mktemp)"
cat > "$tmp" <<'HTML'
<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sripad K — Video Catalogue</title><meta http-equiv="refresh" content="0; url=search.html"><link rel="canonical" href="https://madhwa16.com/sripad/search.html"></head><body><p>Redirecting to <a href="search.html">the Sripad K catalogue</a>…</p></body></html>
HTML
aws s3 cp "$tmp" "$dst/index.html" --content-type "text/html; charset=utf-8" --only-show-errors
rm -f "$tmp"
printf '    index.html (redirect)\n'

# --- invalidate so the new files are served immediately ---------------------
say "Invalidating CloudFront $DIST_ID at /$PREFIX/* ..."
inv="$(aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/$PREFIX/*" --query 'Invalidation.Id' --output text)"
say "Invalidation $inv created (propagates in ~1 min)."
say "Deployed. Live at https://madhwa16.com/$PREFIX/search.html"
