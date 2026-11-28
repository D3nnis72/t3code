#!/usr/bin/env bash
# Bring Dennis' fork up to date with upstream T3 Code and build a local desktop app.
# Usage: scripts/local/update.sh [--install]
#   --install  quit T3 Code and replace /Applications/T3 Code (Beta).app with the new build.
#              Do not use from inside a T3 Code thread, it ends that thread's session.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

# The desktop build compiles native helpers with Rust; rustup installs it outside the default PATH.
[[ -d "$HOME/.cargo/bin" ]] && export PATH="$HOME/.cargo/bin:$PATH"

install=false
[[ "${1-}" == "--install" ]] && install=true

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree not clean. Commit or stash first." >&2
  exit 1
fi
if [[ "$(git branch --show-current)" != "main" ]]; then
  echo "Run this on main." >&2
  exit 1
fi

git fetch upstream main
git branch -f "backup/pre-update-$(date +%Y%m%d-%H%M%S)" HEAD
behind=$(git rev-list --count HEAD..upstream/main)
echo "Upstream has $behind new commits."

if ! git rebase upstream/main; then
  echo "Rebase stopped on a conflict. Resolve it, run 'git rebase --continue', then rerun this script." >&2
  exit 1
fi

vp i
vp test run apps/web/src/veyra scripts/build-desktop-artifact.test.ts
(cd apps/web && vp run typecheck)

git push --force-with-lease origin main

base_version=$(node -p "require('./apps/desktop/package.json').version")
day=$(date +%Y%m%d)
n=1
while ls release/*"${base_version}-local.${day}.${n}"* >/dev/null 2>&1; do n=$((n + 1)); done
version="${base_version}-local.${day}.${n}"
echo "Building T3 Code ${version}"
T3CODE_DESKTOP_VERSION="$version" vp run dist:desktop:dmg:arm64

app="release/mac-arm64/T3 Code (Beta).app"
if [[ ! -d "$app" ]]; then
  echo "Build finished but $app is missing." >&2
  exit 1
fi

if [[ "$install" == true ]]; then
  osascript -e 'quit app "T3 Code (Beta)"' || true
  while pgrep -f "/Applications/T3 Code (Beta).app/Contents/MacOS/" >/dev/null; do sleep 1; done
  rm -rf "/Applications/T3 Code (Beta).app"
  cp -R "$app" "/Applications/"
  open "/Applications/T3 Code (Beta).app"
  echo "Installed ${version}."
else
  echo "Built ${version}. Install with: scripts/local/update.sh --install, or copy \"$app\" to /Applications."
fi
