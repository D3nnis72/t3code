#!/usr/bin/env bash
# Replace /Applications/T3 Code (Beta).app with a freshly built zip once no T3 Code thread is running,
# then start the new app. update.sh starts this detached, because quitting T3 Code ends every shell
# that T3 Code started, including the one of the thread that asked for the update.
# Usage: install-when-idle.sh <app zip> [--now]
set -euo pipefail

zip="$1"
now=false
[[ "${2-}" == "--now" ]] && now=true

app_name="T3 Code (Beta)"
target="/Applications/${app_name}.app"
t3="$HOME/.t3/bin/t3"
db="$HOME/.t3/userdata/statev2.sqlite"
poll_seconds=30
max_wait_seconds=$((3 * 60 * 60))

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
notify() { osascript -e "display notification \"$1\" with title \"T3 Code update\"" >/dev/null 2>&1 || true; }

# Titles of running threads in every project. The t3 CLI lists threads per project and cannot list
# projects, so the project ids come from a read-only query of the server's own database.
running_threads() {
  local id
  for id in $(sqlite3 -readonly "$db" \
    "select project_id from projection_projects where deleted_at is null and archived_at is null"); do
    "$t3" thread list --project "$id" --json 2>/dev/null | python3 -c '
import json, sys
try:
    threads = json.load(sys.stdin)
except Exception:
    sys.exit()
for t in threads:
    if t.get("status") == "running":
        print(t.get("title") or t.get("threadId"))
' || true
  done
}

[[ -f "$zip" ]] || { log "Missing $zip"; exit 1; }

if [[ "$now" != true ]]; then
  waited=0
  while true; do
    busy="$(running_threads)"
    [[ -z "$busy" ]] && break
    if ((waited >= max_wait_seconds)); then
      log "Gave up after $((waited / 60)) min. Still running:"$'\n'"$busy"
      notify "Update not installed: threads are still running. Run scripts/local/update.sh --install --now."
      exit 1
    fi
    log "Waiting for running threads:"$'\n'"$busy"
    sleep "$poll_seconds"
    waited=$((waited + poll_seconds))
  done
fi

staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
ditto -x -k "$zip" "$staging"
[[ -d "$staging/${app_name}.app" ]] || { log "Zip has no ${app_name}.app"; exit 1; }

# A fixed signing identity keeps macOS permissions across builds; see setup-signing.sh.
identity="T3 Code Local Signing"
if security find-identity -v -p codesigning | grep -q "\"${identity}\""; then
  if ! codesign --force --deep --preserve-metadata=entitlements --sign "$identity" \
    "$staging/${app_name}.app"; then
    log "Signing with ${identity} failed; not replacing the app."
    notify "Update not installed: signing failed."
    exit 1
  fi
  log "Signed with ${identity}"
else
  log "No '${identity}' certificate; installing ad hoc signed, so macOS permissions reset."
fi

log "Quitting ${app_name}"
osascript -e "quit app \"${app_name}\"" >/dev/null 2>&1 || true
for _ in $(seq 1 60); do
  pgrep -f "${target}/Contents/MacOS/" >/dev/null || break
  sleep 1
done
if pgrep -f "${target}/Contents/MacOS/" >/dev/null; then
  log "${app_name} did not quit; not replacing it."
  notify "Update not installed: T3 Code did not quit."
  exit 1
fi

# Keep the replaced app one step back, so a broken build can be undone by moving it back.
previous="$HOME/.t3/previous-app"
rm -rf "$previous"
mkdir -p "$previous"
mv "$target" "$previous/"
ditto "$staging/${app_name}.app" "$target"
version="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$target/Contents/Info.plist")"
open "$target"
log "Installed ${version} and restarted."
notify "Installed ${version}."
