#!/usr/bin/env bash
# Fetches forge-std (the Foundry test library) at a pinned commit into lib/forge-std.
# Foundry itself: https://book.getfoundry.sh/getting-started/installation (free, open source).
set -euo pipefail
cd "$(dirname "$0")/../.."
REV=0f3a88a9538104c733032f353a1b29d91efc727d
if [ ! -d lib/forge-std/.git ]; then
  git clone --quiet https://github.com/foundry-rs/forge-std lib/forge-std
fi
git -C lib/forge-std fetch --quiet --depth 1 origin "$REV" 2>/dev/null || true
git -C lib/forge-std checkout --quiet "$REV"
echo "forge-std at $REV"
