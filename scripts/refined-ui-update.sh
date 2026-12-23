#!/usr/bin/env bash
# Brings the refined-ui branch to the T3 Code version installed on this Mac, then rebuilds
# apps/web/dist, the folder the desktop app loads as its custom frontend.
#
#   scripts/refined-ui-update.sh          merge the installed version's tag, check, build
#   scripts/refined-ui-update.sh finish   continue after resolving conflicts or fixing a failure
#   scripts/refined-ui-update.sh status   say what an update would do
#
# The work happens in a worktree beside this checkout. The branch and dist only change once the
# checks, tests and build pass, so a failed update leaves the running frontend alone.
#
# T3CODE_REF=<ref>  merge this instead of the installed version's tag
# DRY_RUN=1         stop before changing the branch and dist
#
# Exit codes: 0 done or up to date, 10 conflicts to resolve, 11 needs a person, other: a step failed.
set -euo pipefail

BRANCH=refined-ui
NEXT=refined-ui-next
UPSTREAM=https://github.com/pingdotgg/t3code.git

say() { printf '[refined-ui] %s\n' "$*"; }
stop() {
  say "$1" >&2
  exit "${2:-11}"
}

installed_version() {
  local app
  for app in "/Applications/T3 Code (Nightly).app" "/Applications/T3 Code.app"; do
    if [ -d "$app" ]; then
      defaults read "$app/Contents/Info.plist" CFBundleShortVersionString
      return
    fi
  done
  return 1
}

use_node() {
  # Agents and cron start without nvm's shell setup.
  local major dir
  major=$(sed -n 's/.*"node": "\([0-9]*\)\..*/\1/p' "$ROOT/package.json" | head -1)
  if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" != "$major" ]; then
    dir=$(ls -d "$HOME/.nvm/versions/node/v$major."* 2>/dev/null | sort -V | tail -1 || true)
    [ -n "$dir" ] || stop "Node $major is needed."
    PATH="$dir/bin:$PATH"
  fi
}

install_in() {
  local manager
  manager=$(sed -n 's/.*"packageManager": "\([^"]*\)".*/\1/p' "$1/package.json")
  (cd "$1" && npx -y "$manager" install --frozen-lockfile)
}

main() {
  local base common command version ref
  common=$(cd "$(git rev-parse --git-common-dir)" && pwd -P)
  ROOT=$(dirname "$common")
  WORK="$(dirname "$ROOT")/$(basename "$ROOT")-refined-ui-next"
  DIST="$ROOT/apps/web/dist"
  STAMP="$common/refined-ui-built"
  command=${1:-update}
  use_node

  if [ -n "${T3CODE_REF:-}" ]; then
    ref=$T3CODE_REF
  else
    version=$(installed_version) || stop "No T3 Code app in /Applications."
    ref="v$version"
  fi

  [ "$(git -C "$ROOT" branch --show-current)" = "$BRANCH" ] || stop "$ROOT is not on $BRANCH."
  [ -z "$(git -C "$ROOT" status --porcelain)" ] || stop "$ROOT has uncommitted changes."

  git -C "$ROOT" remote get-url upstream >/dev/null 2>&1 ||
    git -C "$ROOT" remote add upstream "$UPSTREAM"
  git -C "$ROOT" fetch --quiet upstream --tags
  git -C "$ROOT" rev-parse --quiet --verify "$ref^{commit}" >/dev/null ||
    stop "$ref does not exist upstream; the installed app may be a local or preview build."

  if [ "$command" != finish ]; then
    if git -C "$ROOT" merge-base --is-ancestor "$ref" "$BRANCH"; then
      if [ -f "$DIST/index.html" ] && [ -f "$STAMP" ] &&
        git -C "$ROOT" diff --quiet "$(cat "$STAMP")" "$BRANCH" -- . ':!*.md' ':!.github' ':!scripts'; then
        say "Up to date: $BRANCH already has $ref and dist is built from it."
        return
      fi
      say "$BRANCH already has $ref; dist needs a build."
    else
      say "$ref brings $(git -C "$ROOT" rev-list --count "$BRANCH..$ref") commits."
    fi
    [ "$command" != status ] || return 0

    [ ! -e "$WORK" ] ||
      stop "$WORK is left from an earlier update. Run 'finish' in it, or remove it to start over."
    git -C "$ROOT" worktree add --quiet -B "$NEXT" "$WORK" "$BRANCH"
    if ! git -C "$WORK" merge --no-edit -m "chore: merge $ref into $BRANCH" "$ref"; then
      say "Conflicts in $WORK:"
      git -C "$WORK" diff --name-only --diff-filter=U
      say "Resolve and commit them there, then run '$0 finish'."
      exit 10
    fi
  fi

  [ -e "$WORK/.git" ] || stop "There is no update to finish."
  ! git -C "$WORK" rev-parse --quiet --verify MERGE_HEAD >/dev/null ||
    stop "The merge in $WORK is not committed yet." 10
  [ -z "$(git -C "$WORK" status --porcelain)" ] || stop "$WORK has uncommitted changes."
  git -C "$WORK" merge-base --is-ancestor "$ref" HEAD || stop "$WORK does not contain $ref."

  say "Installing"
  install_in "$WORK"
  export PATH="$WORK/node_modules/.bin:$PATH"
  # Only this fork's changes: the branch can already be ahead of the installed version.
  base=$(git -C "$WORK" merge-base HEAD upstream/main)
  say "Checking"
  (cd "$WORK" && vp run check:changed "$base" --compact)
  (cd "$WORK/apps/web" && vp test run --project browser \
    src/components/pullRequest src/components/issue src/components/sidebar src/components/Sidebar)
  say "Building"
  (cd "$WORK/apps/web" && vp build)
  [ -f "$WORK/apps/web/dist/index.html" ] || stop "The build has no index.html." 1

  if [ -n "${DRY_RUN:-}" ]; then
    say "Dry run passed for $ref; nothing was changed. The result is in $WORK."
    return
  fi

  git -C "$ROOT" merge --quiet --ff-only "$NEXT"
  # The app reloads when index.html changes, so it goes last, and files the old page may still load
  # go after that.
  mkdir -p "$DIST"
  rsync -a --exclude /index.html "$WORK/apps/web/dist/" "$DIST/"
  rsync -a "$WORK/apps/web/dist/index.html" "$DIST/index.html"
  sleep 5
  rsync -a --delete "$WORK/apps/web/dist/" "$DIST/"
  git -C "$ROOT" rev-parse "$BRANCH" >"$STAMP"
  git -C "$ROOT" worktree remove --force "$WORK"
  git -C "$ROOT" branch --quiet -D "$NEXT"
  install_in "$ROOT"
  say "Done: the desktop app now loads $BRANCH on $ref."
}

# One call, so a merge that rewrites this file cannot change a run halfway.
main "$@"
exit
