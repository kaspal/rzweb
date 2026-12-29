# RzWeb Desktop

[RzWeb](https://github.com/IndAlok/rzweb) as one Windows program: a reverse engineering interface for [Rizin](https://rizin.re), with the engine, the Ghidra, RetDec and jsdec decompilers and the signatures inside. It works without a network, an installer or admin rights.

This is a fork by other people than RzWeb's authors. Report problems of the Windows program here, not there.

## Run it

1. Download `RzWeb-Desktop-1.0.0-x64.exe` and `SHA256SUMS.txt` from the [latest release](https://github.com/kaspal/rzweb/releases/latest).
2. Compare the checksum in PowerShell: `Get-FileHash .\RzWeb-Desktop-1.0.0-x64.exe`
3. Start the program. You may rename it.

It needs Windows 10 or 11, 64-bit, and Microsoft's WebView2 Runtime. Windows 11 has the runtime. If it is missing, the program says so and offers Microsoft's download page.

**The program is unsigned.** The first time you start it, Windows SmartScreen may show "Windows protected your PC". After comparing the checksum, click **More info**, then **Run anyway**. A managed computer may not offer that.

## Open files

- Drop a file on the window, or use "Choose file".
- Drop up to five files on the program's icon. Each gets a window.
- Name files on the command line: `.\RzWeb-Desktop-1.0.0-x64.exe program.exe library.dll`

Starting the program again opens another window of the running app. Programs that you open are only read, never run.

## Where your work is

Projects are saved as you work, in `%LOCALAPPDATA%\io.github.rzweb-desktop`. They stay when you move or replace the `.exe`. To remove everything, delete that folder and the `.exe`. For a backup, export projects from the library or with "Save project".

**Portable mode.** Put an empty file named `portable.txt` beside the `.exe`. Projects then go to `RzWebDesktop-data` beside it and move along with the folder. If that folder cannot be written, the program says so and stops; it never switches to the user profile by itself. Projects do not move between the two places by themselves: export and import them.

## Network

The program sends nothing by itself: it has no telemetry and no update check. It connects when you ask for it, such as for debug symbols or the AI assistant with your own key. The background requests of the WebView2 Runtime to Microsoft are switched off, too. Windows itself keeps the runtime up to date.

## Known limits

- Live debugging is not possible, because the engine is WebAssembly.
- "Sign in with OpenRouter" is left out. A pasted API key works.
- Some texts of the page still speak of "this browser". They mean this program.
- The program is unsigned, and it does not update itself.
- Windows on ARM and Linux are not supported yet.

## Build it

On Windows, with Node 22.12 or newer, Rust (`stable-msvc`), Git and Microsoft's C++ Build Tools. [SETUP.md](SETUP.md) has the details.

```
git clone --branch desktop https://github.com/kaspal/rzweb
cd rzweb
node desktop/scripts/build.mjs
```

The program is then `desktop\.build\RzWeb Desktop.exe`. The first build downloads the engine, about 210 MB, and checks it against the digests in `engine.json`.

The build fails if the program contains the name of your account or your home folder. `node desktop/scripts/pack-source.mjs` packs the source of everything inside.

`node desktop/scripts/check.mjs` runs all checks, and `node desktop/scripts/test-m1.mjs`, `test-m2.mjs` and `test-m3.mjs` drive the finished program. Edits to upstream files are listed in [UPSTREAM-CHANGES.md](UPSTREAM-CHANGES.md). After merging upstream, enter the merged commit in `upstream.json`.

## License

GPL-3.0-only for this folder, see [LICENSE](LICENSE). RzWeb, Rizin and the other parts keep their own licenses. The program shows all of them, with the exact source versions, under Help, Licenses. Each release has the source of all parts in one archive, `RzWeb-Desktop-1.0.0-source.zip`, with a list in `SOURCES.md`.

Please report vulnerabilities [privately](../SECURITY.md).
