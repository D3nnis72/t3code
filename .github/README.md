# Refined UI

**An unofficial fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.**

It gives the desktop app a quieter interface, and only replaces what the app shows. Your installed app keeps running the server, the agents and your data.

![Pull requests in the refined UI](./readme/refined-ui.webp)

## Set it up with your agent

Paste this into an agent running on the same computer as the desktop app, for example in a T3 Code thread.

```text
Set up the Refined UI frontend for my T3 Code desktop app from
https://github.com/giovaborgogno/t3code (branch main). It is an unofficial fork.

1. Read .github/README.md in that repository first and follow its "Use it" steps.
2. Clone it to ~/t3code-refined-ui, or ask me where if that folder exists.
   Don't touch any other T3 Code checkout, the installed app or ~/.t3.
3. If Vite+ (`vp`) is missing, tell me what its installer does and ask before
   running it.
4. Install the dependencies, build apps/web, and check that
   apps/web/dist/index.html exists. Don't start a server.
5. Give me the full path of apps/web/dist and tell me to open
   View > Use Custom Frontend… in the app, paste it, and choose Trust and Use.
   Remind me that the frontend runs with the app's permissions, and that
   View > Restore Bundled Frontend goes back.
6. Then ask if I want a scheduled task that pulls and rebuilds it on workdays.
   Create it only if I say yes.
```

## What is different

- **Sidebar**: threads grouped by day, one line each, without project and machine names.
- **Pull requests**: reviews split into yours, your team's and the ones you already did, with one line per pull request and icons in place of status text.
- **Pull request page**: status, reviewers, checks and files in a side panel that stays put, events and comments in one activity list, and a comment box at the bottom.
- **Controls**: one style of tabs, buttons and menus across the app.

## Use it

You need the [T3 Code desktop app](https://t3.codes/download), ideally Nightly, since this follows its versions, and about 6 GB of free disk space.

1. Install [Vite+](https://viteplus.dev/guide/), then build the frontend.

   ```sh
   git clone --filter=blob:none https://github.com/giovaborgogno/t3code.git ~/t3code-refined-ui
   cd ~/t3code-refined-ui
   vp i
   cd apps/web
   vp build
   ```

2. In the desktop app, open **View → Use Custom Frontend…** and choose the `apps/web/dist` folder you just built.

A custom frontend runs with the desktop app's permissions: it can read your conversations and run commands. Only use this if you trust the code.

## Update it

When this fork has something new, pull it and build again from the root of your clone. The window reloads by itself.

```sh
git pull && vp i && cd apps/web && vp build
```

To keep your own copy on the exact version of your installed app, macOS can use `scripts/refined-ui-update.sh`. It merges that version, runs the checks and only then replaces the build.

## Go back

**View → Restore Bundled Frontend** returns to the original interface, even if the window is blank. Threads and settings stay as they are.

## License

The source code is under the [MIT License](../LICENSE). The T3 Code name and logos belong to T3 Tools, Inc.; see its [trademark policy](../TRADEMARK.md).
