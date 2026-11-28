# Local fork

This checkout is Dennis' fork of T3 Code. `origin` is `D3nnis72/t3code`, `upstream` is `pingdotgg/t3code`.

`main` is upstream `main` plus the local commits on top. An update fetches upstream, rebases the local commits onto it and force-pushes `main` to the fork. Never merge upstream into `main`, because the local commits must stay a short stack on top.

## Local changes

- **macOS entitlements without passkey signing** (`scripts/build-desktop-artifact.ts`): unsigned local builds still get the entitlements they need, so the app runs without an Apple passkey setup.
- **Veyra Focus Mode** (`apps/web/src/veyra/`, hooks in `Sidebar.tsx` and `SettingsPanels.tsx`): the sidebar can show only the projects that match the current Veyra focus session.
- **This file and `scripts/local/update.sh`.**

Keep local changes in new files where possible. Edits to upstream files, such as the README, conflict whenever upstream touches the same lines.

## Update and build

```sh
scripts/local/update.sh            # fetch, rebase, install deps, test, push, build
scripts/local/update.sh --install  # same, then replace /Applications/T3 Code (Beta).app
```

The build is versioned `<upstream version>-local.<date>.<n>` and lands in `release/mac-arm64/`. `--install` quits the running app, so run it from a terminal, not from a T3 Code thread.

If the rebase stops on a conflict, resolve it, run `git rebase --continue` and rerun the script. Each run leaves a `backup/pre-update-*` branch at the old `main`.
