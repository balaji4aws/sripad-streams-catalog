#!/bin/zsh
#
# Monthly catalogue refresh for sripad-streams-catalog.
#
# Run unattended by a launchd agent (~/Library/LaunchAgents/com.venky.sripad-refresh.plist)
# once a month, or by hand at any time:  scripts/refresh.sh
#
# It fetches the channel, rebuilds the catalogue, sanity-checks the result, and
# — only if the data changed and did not suspiciously shrink — commits and pushes,
# which publishes via GitHub Pages. Everything is appended to the log below.
#
# Requirements (all already present on the maintainer's Mac):
#   - yt-dlp on PATH, and Chrome logged into YouTube (fetch borrows its cookies)
#   - python3.12
#   - git with push auth (osxkeychain) for the HTTPS origin
#
# What it does NOT do: step 3 of docs/REFRESH.md (the human review of how new
# videos were categorised/dated, and reconciling the doc counts). After a refresh
# that adds videos, `make check` fails on the pinned BASELINE on purpose — that is
# the reminder to do that pass. The live data is fresh regardless.

set -u

# launchd starts jobs with a bare PATH; put the real tools on it.
export PATH="/opt/homebrew/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

REPO="/Users/venkyb/Documents/balaji4aws/sripad-streams-catalog"
PY="/opt/homebrew/bin/python3.12"
LOG="$HOME/Library/Logs/sripad-refresh.log"
EMAIL="299866449+balaji4aws@users.noreply.github.com"
NAME="venky"

mkdir -p "$(dirname "$LOG")"
log() { print -r -- "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

cd "$REPO" 2>/dev/null || { log "FATAL: repo not found at $REPO"; exit 1; }
log "=== refresh start ==="

count_videos() { "$PY" -c "import json;print(json.load(open('output/catalog_meta.json'))['video_count'])" 2>/dev/null || echo 0; }

# --- 1. Only ever operate from a clean main that is in sync with origin -------
branch=$(git rev-parse --abbrev-ref HEAD 2>/dev/null)
if [[ "$branch" != "main" ]]; then log "ABORT: not on main (on '$branch'); leaving it alone"; exit 1; fi
if [[ -n "$(git status --porcelain)" ]]; then
  log "ABORT: working tree is dirty; not touching uncommitted work."
  git status --short >> "$LOG"
  exit 1
fi
if ! git fetch -q origin main; then log "ABORT: git fetch failed (offline?)"; exit 1; fi
if ! git merge-base --is-ancestor origin/main HEAD; then
  if git merge-base --is-ancestor HEAD origin/main; then
    git merge --ff-only -q origin/main && log "fast-forwarded to origin/main" \
      || { log "ABORT: fast-forward failed"; exit 1; }
  else
    log "ABORT: local main has diverged from origin/main; needs manual reconcile"
    exit 1
  fi
fi

prev=$(count_videos)
log "previous video_count=$prev"

# --- 2. Fetch (needs Chrome cookies) -----------------------------------------
if ! "$PY" src/fetch.py >> "$LOG" 2>&1; then
  log "ABORT: fetch failed (yt-dlp? Chrome not logged in / cookies locked?). Restoring data/."
  git checkout -- data/ 2>/dev/null
  exit 1
fi

# --- 3. Rebuild (offline, deterministic) -------------------------------------
# categorize -> fill any unresolved dates (cheap, no-op when none) -> categorize
# again so those dates flow through -> build watch order.
if ! { "$PY" src/categorize.py >> "$LOG" 2>&1 \
    && "$PY" src/fill_unknown_dates.py >> "$LOG" 2>&1 \
    && "$PY" src/categorize.py >> "$LOG" 2>&1 \
    && "$PY" src/build_sequences.py >> "$LOG" 2>&1; }; then
  log "ABORT: rebuild failed. Restoring data/ and output/."
  git checkout -- data/ output/ 2>/dev/null
  exit 1
fi

# --- 4. Sanity: never publish a suspiciously short list ----------------------
new=$(count_videos)
if (( new == 0 )) || (( new * 10 < prev * 9 )); then
  log "ABORT: video_count $prev -> $new looks like a throttled/partial fetch (>10% drop). Restoring, not publishing."
  git checkout -- data/ output/ 2>/dev/null
  exit 1
fi

if [[ -z "$(git status --porcelain -- data/ output/)" ]]; then
  log "no catalogue change (video_count $new); nothing to publish."
  log "=== refresh done ==="
  exit 0
fi

# A quick note for the human review that make-check will later prompt.
uncat=$("$PY" -c "import json;print(sum(1 for r in json.load(open('output/streams_master.json')) if r.get('category')=='Uncategorized / Other'))" 2>/dev/null || echo '?')
log "changes to publish: video_count $prev -> $new; uncategorized=$uncat (expected ~1 — more means a new title matched no rule)."

# --- 5. Commit and publish ---------------------------------------------------
git add data/ output/
git -c user.email="$EMAIL" -c user.name="$NAME" commit -q -m "data: monthly refresh — $new videos (was $prev)"
if git push -q origin main; then
  log "PUBLISHED: $new videos (was $prev). Live via GitHub Pages in ~a minute."
else
  log "WARN: committed locally but push failed (auth/keychain?). Run 'git push' by hand; next run retries."
fi
log "=== refresh done ==="
