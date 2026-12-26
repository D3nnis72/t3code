#!/usr/bin/env bash
# Bring the Refined UI custom frontend (branch refined-ui, LOCAL.md) up to date and build it.
# Safe to run any time: it does nothing when the build is already current.
#
# The Mac that rebases the fork (no `git config t3update.source fork`) also merges the upstream
# commit that main is built on into refined-ui and pushes it. Every other Mac only takes the branch
# from the fork. Only upstream commits are merged, never main itself: main is rebased on every
# update, and merging rewritten local commits would conflict again each time.
set -euo pipefail

script="$(readlink -f "${BASH_SOURCE[0]}")"
repo="$(cd "$(dirname "$script")/../.." && pwd)"
tree="$(dirname "$repo")/t3code-refined"
dist="$tree/apps/web/dist"
command -v vp >/dev/null || export PATH="$HOME/.vite-plus/bin:$PATH"

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
quiet() { "$@" >"$log" 2>&1 || { tail -30 "$log" >&2; return 1; }; }

git -C "$repo" fetch --quiet origin refined-ui
if [[ ! -e "$tree/.git" ]]; then
  echo "Creating $tree (about 6 GB with dependencies)."
  git -C "$repo" show-ref --verify --quiet refs/heads/refined-ui ||
    git -C "$repo" branch --quiet --track refined-ui origin/refined-ui
  quiet git -C "$repo" worktree add "$tree" refined-ui
fi

cd "$tree"
if [[ -n "$(git status --porcelain)" ]]; then
  echo "$tree has uncommitted changes, left alone." >&2
  exit 1
fi
if ! git merge --quiet --ff-only origin/refined-ui 2>/dev/null &&
  ! git merge-base --is-ancestor origin/refined-ui HEAD; then
  echo "refined-ui here and on the fork have diverged. Ask an agent to merge them in $tree." >&2
  exit 1
fi

if [[ "$(git config --get t3update.source || true)" != fork ]]; then
  base="$(git merge-base main upstream/main)"
  if ! git merge-base --is-ancestor "$base" HEAD; then
    echo "Merging upstream $(git rev-parse --short "$base") into refined-ui."
    undo() { git merge --abort 2>/dev/null || git reset --quiet --hard HEAD; }
    if ! git merge --no-ff --no-commit "$base" >"$log" 2>&1; then
      grep '^CONFLICT' "$log" >&2 || tail -20 "$log" >&2
      undo
      echo "Conflicts. Ask an agent to merge $(git rev-parse --short "$base") in $tree (LOCAL.md, Refined UI)." >&2
      exit 1
    fi
    if ! { quiet vp i && quiet node_modules/.bin/effect-tsgo vp check apps/web/src; }; then
      undo
      echo "The merge does not type check. Ask an agent to redo it in $tree (LOCAL.md, Refined UI)." >&2
      exit 1
    fi
    git commit --quiet -m "chore: merge upstream $(git rev-parse --short "$base") into refined-ui" >"$log" 2>&1
  fi
  if [[ "$(git rev-parse HEAD)" != "$(git rev-parse origin/refined-ui)" ]]; then
    git push --quiet origin refined-ui
    echo "Pushed refined-ui."
  fi
fi

stamp="$(git rev-parse --absolute-git-dir)/refined-ui-built"
head="$(git rev-parse HEAD)"
if [[ -f "$dist/index.html" && "$(cat "$stamp" 2>/dev/null)" == "$head" ]]; then
  echo "Refined UI is current ($(git rev-parse --short HEAD))."
else
  echo "Building the Refined UI ($(git rev-parse --short HEAD))."
  quiet vp i
  (cd apps/web && quiet vp build)
  echo "$head" >"$stamp"
  echo "Built. A window that already uses it reloads."
fi

if ! grep -qF "\"$dist\"" "$HOME/.t3/userdata/desktop-settings.json" 2>/dev/null; then
  echo "Not selected in T3 Code yet. Once per Mac: View > Use Custom Frontend… > $dist"
fi
