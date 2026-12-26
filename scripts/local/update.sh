#!/usr/bin/env bash
# Bring Dennis' fork up to date with upstream T3 Code and build a local desktop app.
# Usage: scripts/local/update.sh [--install] [--now] [--skip-update] [--from-fork]
#   --install      after the build, replace /Applications/T3 Code (Beta).app and restart it as soon as
#                  no T3 Code thread is running. Safe to call from a T3 Code thread: the install runs
#                  detached and waits until that thread's turn has ended too.
#   --now          with --install, do not wait for running threads.
#   --skip-update  build and install the current checkout without fetching upstream.
#   --from-fork    take main as the fork (origin) has it instead of rebasing onto upstream and
#                  pushing. For a second Mac, so only one Mac rewrites the fork. Default when
#                  `git config t3update.source fork` is set in this checkout.
set -euo pipefail

# Resolve the checkout through a symlink such as ~/.local/bin/t3-update.
script="$(readlink -f "${BASH_SOURCE[0]}")"
cd "$(dirname "$script")/../.."

# The desktop build compiles native helpers with Rust; rustup installs it outside the default PATH.
[[ -d "$HOME/.cargo/bin" ]] && export PATH="$HOME/.cargo/bin:$PATH"
# vp is a shell function from the Vite+ env file, which a non-interactive bash does not inherit.
if ! command -v vp >/dev/null; then
  for vp_env in "$PWD/.git/tools/vite-plus/env" "$HOME/.config/vite-plus/env"; do
    [[ -f "$vp_env" ]] && { . "$vp_env"; break; }
  done
fi

install=false
now=false
skip_update=false
from_fork=false
[[ "$(git config --get t3update.source || true)" == fork ]] && from_fork=true
for arg in "$@"; do
  case "$arg" in
    --install) install=true ;;
    --now) now=true ;;
    --skip-update) skip_update=true ;;
    --from-fork) from_fork=true ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [[ "$install" == true ]] && ! security find-identity -v -p codesigning | grep -q '"T3 Code Local Signing"'; then
  echo "Warning: no 'T3 Code Local Signing' certificate, so macOS permissions reset with this install." >&2
  echo "Run scripts/local/setup-signing.sh once to keep them across updates." >&2
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree not clean. Commit or stash first." >&2
  exit 1
fi
if [[ "$(git branch --show-current)" != "main" ]]; then
  echo "Run this on main." >&2
  exit 1
fi

if [[ "$skip_update" != true && "$from_fork" == true ]]; then
  git fetch origin main
  git branch -f "backup/pre-update-$(date +%Y%m%d-%H%M%S)" HEAD
  # The other Mac force-pushes main after each rebase, so a merge or pull would never fit.
  git reset --hard origin/main
  vp i
elif [[ "$skip_update" != true ]]; then
  git fetch upstream main
  git branch -f "backup/pre-update-$(date +%Y%m%d-%H%M%S)" HEAD
  echo "Upstream has $(git rev-list --count HEAD..upstream/main) new commits."
  if ! git rebase upstream/main; then
    echo "Rebase stopped on a conflict. Resolve it, run 'git rebase --continue', then rerun this script." >&2
    exit 1
  fi
  vp i
  vp test run apps/web/src/veyra scripts/build-desktop-artifact.test.ts
  vp run check apps/web/src/veyra scripts/build-desktop-artifact.ts scripts/build-desktop-artifact.test.ts
  git push --force-with-lease origin main
fi

base_version=$(node -p "require('./apps/desktop/package.json').version")
day=$(date +%Y%m%d)
n=1
while ls release/*"${base_version}-local.${day}.${n}"* >/dev/null 2>&1; do n=$((n + 1)); done
version="${base_version}-local.${day}.${n}"
echo "Building T3 Code ${version}"
T3CODE_DESKTOP_VERSION="$version" vp run dist:desktop:dmg:arm64
# The build regenerates this stylesheet slightly differently from the committed copy and would
# make the next run stop on "Working tree not clean".
git checkout -- apps/desktop/src/preview/AnnotationStyles.generated.ts

zip="$PWD/release/T3-Code-${version}-arm64.zip"
[[ -f "$zip" ]] || { echo "Build finished but $zip is missing." >&2; exit 1; }

# The custom frontend follows the app on every Mac that has it. It never stops the app update.
if [[ -e ../t3code-refined/.git ]]; then
  scripts/local/refined-ui.sh || echo "Warning: the Refined UI stays on its old build, see above." >&2
fi

if [[ "$install" != true ]]; then
  echo "Built ${version}: $zip"
  echo "Install with: $0 --install --skip-update"
  exit 0
fi

log="$HOME/Library/Logs/t3-local-update.log"
installer="$PWD/scripts/local/install-when-idle.sh"
installer_args=("$zip")
[[ "$now" == true ]] && installer_args+=("--now")
# Start the installer in its own session so quitting T3 Code does not take it down.
python3 - "$log" "$installer" "${installer_args[@]}" <<'PY'
import os, subprocess, sys
log, cmd = sys.argv[1], sys.argv[2:]
with open(log, "a") as out:
    subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=out, stderr=out, start_new_session=True)
PY
echo "Built ${version}. The install starts once no T3 Code thread is running; progress in $log."
