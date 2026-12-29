# RzWeb Desktop

A fork of RzWeb that adds one self-contained Windows `.exe`. RzWeb is a React and Vite page around Rizin compiled to WebAssembly. The desktop app is a thin Tauri 2 shell around its offline build. Linux comes in 1.1.

## Read first

1. `.handoff/README.md`: how the planning chat and Claude Code exchange work. Local only, so it is missing in a fresh clone.
2. `.handoff/next-prompt.md`: the current task.
3. `desktop/spec/findings.md`: what was learned from reading the upstream code. Check a point before relying on it.
4. `docs/development.md` and `docs/guide.md`: upstream's own documentation.

## Working rules

- Do the milestones in order. After each: run the checks, build, commit, update `.handoff/STATUS.md`. The last finished milestone keeps working.
- Work on the branch `desktop`. Push it with `git push -u origin desktop` as the last step of a run, not between milestones; the user approves the prompt and merges on GitHub. Never push to `main` and never force-push.
- All new code goes into `desktop/`. Upstream files stay as they are, so that updates merge cleanly. When an upstream edit is unavoidable, keep it to a few lines behind `VITE_RZWEB_DESKTOP` and list it with its reason in `desktop/UPSTREAM-CHANGES.md`.
- Do not update upstream code or `engine.json` in the middle of a milestone.
- Use current stable versions of Tauri and its plugins. Look them up; do not recall them. Pin new dependencies exactly, to releases at least two weeks old.
- Report what was measured or seen. If something was not tested, say so.
- Never run a program that is being analyzed. Test samples are data.
- Steps that need accounts, keys, admin rights or installers go into `.handoff/maintainer-steps.md` for the user.

## Decisions

| Topic | Decision |
| --- | --- |
| Shell | Tauri 2, Windows x64, MSVC toolchain |
| Output | One `.exe` that runs without an installer or admin rights |
| Contents | Page, engine, decompilers and signatures all inside. Only if that cannot be built, RetDec and the signatures move to one pack file beside the `.exe` |
| WebView | The system's WebView2 Runtime. If it is missing, show a message with Microsoft's download link; install nothing silently |
| Internal address | `http://tauri.localhost`, with `useHttpsScheme` false. **Frozen** since M0: it is a secure context and isolated there. Projects are stored per address, so a change hides them all |
| App identifier | `io.github.rzweb-desktop`. Frozen after M1, because it names the data folder |
| Data | WebView data in the app's folder under `%LOCALAPPDATA%`. With a `portable.txt` beside the `.exe`, in `RzWebDesktop-data` beside it |
| Second launch | Opens a new window in the running app and passes its file along |
| Page's access to the shell | One thing: read the file the user launched the app with. No general file, shell or process access. `withGlobalTauri` stays off |
| Links | Web links open in the default browser. License pages open in an app window |
| Saving | A Windows save dialog. If that proves unreliable, save to Downloads and say where |
| Service worker | Removed from the desktop build. The files are already in the `.exe` |
| Telemetry, automatic updates | None |
| Signing | Unsigned |
| License | GPL-3.0-only for `desktop/`. Upstream parts keep theirs |
| Name and icon | "RzWeb Desktop", a working title, with upstream's `public/icon-512.png` |

## Milestones

| | Work | Done when |
| --- | --- | --- |
| M0 Proof | Engine download, offline build on Windows, bare Tauri window | A bare `.exe` opens the built-in sample with the network off. Size, start time, build time and isolation state are in the report |
| M1 Real app | One build command, save dialog, links, icon, title, missing-WebView2 message, offline-install settings hidden | One command turns a clean checkout into the `.exe`. Export, licenses and links work |
| M2 Files in | Drop on the window, drop on the icon, command line, second launch | A PE and an ELF file open each way, also with spaces and accents in the path. A 500 MB file does not crash the app |
| M3 Storage | Data folder, portable mode, closing with unsaved work, large files | A project survives a restart, a moved `.exe` and a newer build. A file above 100 MiB opens and saves |
| M4 Release 1.0 | Licenses in the app, source offer, `desktop/README.md`, checksum, clean-machine test | The `.exe` runs on Windows 10 and 11 without developer tools |
| M5 Linux 1.1 | WebKitGTK build, AppImage | Planned after 1.0. Until then, keep Windows-only code in its own module |

## Commands

| Command | Does |
| --- | --- |
| `node desktop/scripts/build.mjs` | Everything from a clean checkout to `desktop/.build/RzWeb Desktop.exe`, with its size and SHA-256. `--check` also runs the checks. The next four are its parts |
| `node desktop/scripts/prepare-engine.mjs` | Downloads the engine that `engine.json` pins and arranges it for the offline build |
| `node desktop/scripts/build-page.mjs` | The offline page, and its copy without the service worker |
| `node desktop/scripts/pack-page.mjs` | Compresses that copy into the pack that the program embeds |
| `node desktop/scripts/pack-source.mjs [commit]` | The source of everything inside the `.exe`, in one archive for the release, at the commit that the `.exe` was built from |
| `cargo build --release` in `desktop/` | The `.exe`: `desktop/target/release/rzweb-desktop.exe` |
| `node desktop/scripts/check.mjs` | Every check at once: types, lint, upstream's tests against the known failures on Windows (`desktop/spec/baseline-failures.txt`), and `cargo fmt`, `clippy` and `test`. `--no-page` leaves out upstream's tests |
| `node desktop/scripts/test-m0.mjs start\|sample\|signatures` | Drives the release `.exe`, without network and with its own data folder |
| `node desktop/scripts/test-m1.mjs [name ...]` and so on | The checks of each later milestone, all or by name, the same way. `RZWEB_EXE` names the exact file to test, `RZWEB_EARLIER_EXE` another build for `test-m3.mjs builds` |
| `npm run typecheck`, `npm run lint`, `npm test` | Upstream's checks |
