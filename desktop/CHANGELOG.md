# Changes of RzWeb Desktop

RzWeb itself has [its own list](../CHANGELOG.md).

## 1.0.0

The first release, for Windows 10 and 11 on x64. It contains RzWeb at `b66516a` and the engine of rzwasi at `79ac42d`, with Rizin 0.10.0.

- One `.exe` with the page, the engine, the Ghidra, RetDec and jsdec decompilers and the signatures. No installer, no admin rights, no network needed.
- Files open by a drop on the window or the program's icon, from the command line, or with "Choose file". Starting the program again opens another window.
- Projects are saved in the user profile, or beside the program with a `portable.txt`.
- Exports go through a Windows save dialog. Closing asks when work is not saved.
- Web links open in the default browser.
- No telemetry and no update check. The background requests of WebView2 are switched off.
- The licenses of all parts are in the program, and the release has their source in one archive.
