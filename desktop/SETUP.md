# Set-up on Windows

For a new computer. One that already builds Tauri 2 apps needs nothing more.

Install once:

1. Git for Windows.
2. VS Code with the Claude Code extension.
3. Node 22.12 or newer.
4. Rust from https://rustup.rs, then `rustup default stable-msvc`.
5. Microsoft C++ Build Tools with "Desktop development with C++".

Tauri's own list: https://v2.tauri.app/start/prerequisites/

## Five-minute check

Open this folder in VS Code and give Claude Code this prompt:

> Read CLAUDE.md. Then only check this computer, without changing or installing anything: the versions of git, node, npm, rustc and cargo, the default Rust toolchain, whether the MSVC linker is found, the WebView2 Runtime version, and free disk space. List what is missing and stop.

Leave at least 15 GB free for Rust build files, as a cautious guess.

## Long sessions

In Windows Settings, System, Power, set sleep to "Never" while plugged in, and set it back afterwards.
