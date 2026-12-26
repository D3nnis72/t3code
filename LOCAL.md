# Local fork

This checkout is Dennis' fork of T3 Code. `origin` is `D3nnis72/t3code`, `upstream` is `pingdotgg/t3code`.

`main` is upstream `main` plus the local commits on top. An update fetches upstream, rebases the local commits onto it and force-pushes `main` to the fork. Never merge upstream into `main`, because the local commits must stay a short stack on top.

## Local changes

- **macOS entitlements without passkey signing** (`scripts/build-desktop-artifact.ts`): unsigned local builds still get the entitlements they need, so the app runs without an Apple passkey setup.
- **Veyra Focus Mode** (`apps/web/src/veyra/`, hooks in `Sidebar.tsx` and `SettingsPanels.tsx`): the sidebar can show only the projects that match the current Veyra focus session.
- **This file and `scripts/local/`.**

Keep local changes in new files where possible. Edits to upstream files, such as the README or the root `package.json`, conflict whenever upstream touches the same lines. That is also why the update command is a symlink and not a `package.json` script.

## Update, build and install

`t3-update` is a symlink in `~/.local/bin` to `scripts/local/update.sh`, so it works from any directory:

```sh
t3-update                          # fetch upstream, rebase, install deps, test, push the fork, build
t3-update --install                # same, then install and restart once no thread is running
t3-update --install --now          # do not wait for running threads
t3-update --install --skip-update  # install the current checkout without fetching upstream
```

To recreate the symlink: `ln -sf "$PWD/scripts/local/update.sh" ~/.local/bin/t3-update`. On both Macs, mac-setup creates it.

## Two Macs

Only the MacBook Pro rebases and pushes the fork. If the MacBook Air did the same, it would produce its own rebased `main` with other commit ids, and its push would be rejected because the Pro's push changed the fork in the meantime. So the Air's checkout has `git config t3update.source fork`, and there `t3-update` takes `main` from the fork (`origin`) instead: it fetches, keeps the old state as a `backup/pre-update-*` branch, resets to `origin/main`, installs dependencies and builds. Run `t3-update` on the Pro first, then on the Air. `--from-fork` does the same once on any Mac.

The build is versioned `<upstream version>-local.<date>.<n>` and lands in `release/` as a zip and dmg. It needs Rust (`rustup target add aarch64-apple-darwin`); the script puts `~/.cargo/bin` on `PATH` itself.

With `--install`, `scripts/local/install-when-idle.sh` runs detached and checks every 30 seconds whether any thread in any project is running. Once all are idle it quits T3 Code, keeps the old app in `~/.t3/previous-app/`, installs the new one and starts it. It gives up after three hours of busy threads. Progress goes to `~/Library/Logs/t3-local-update.log`, and macOS shows a notification at the end.

## Signing, so macOS permissions survive updates

macOS ties privacy permissions such as App Management or Full Disk Access to the app's designated requirement. The build is only ad hoc signed, and an ad hoc requirement is the app's own hash, so every build looks like a new app and loses all grants. `scripts/local/setup-signing.sh` creates a self-signed certificate "T3 Code Local Signing" in the login keychain once (it asks for the login password to trust it), and the installer re-signs every build with it. After the first install signed this way, grant the permissions one last time.

## From a T3 Code thread

An agent can run `t3-update --install` in a thread. The build runs in that thread; the install waits until the thread's own turn and every other running thread have finished, then restarts T3 Code. The agent should report the built version and stop, because its session ends with the restart.

If the rebase stops on a conflict, resolve it, run `git rebase --continue` and rerun `t3-update`. Each update leaves a `backup/pre-update-*` branch at the old `main`.

To undo a bad install: quit T3 Code, then `rm -rf "/Applications/T3 Code (Beta).app" && mv ~/.t3/previous-app/"T3 Code (Beta).app" /Applications/`.
