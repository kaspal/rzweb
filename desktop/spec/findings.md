# Findings in the upstream code

Read at commit `b66516a` on 2026-12-29. Nothing was built or run, so each point is a starting place, not a result.

## Engine

- `cd mcp && npm run engine` runs `mcp/src/fetchEngine.ts`. It downloads the engine that `engine.json` pins, checks the digests and writes to `~/.rzweb/engine/<first 16 digits of the manifest digest>/`.
- Signatures and larger tools (`later` in the manifest) go to the sibling folder `~/.rzweb/engine/data/<sha256>`.
- `scripts/build-offline.mjs` reads one folder, `RZWEB_WASM_DIR`, and expects `data/<sha256>` **inside** it. `prepare-engine.mjs` has to copy both into one folder under `desktop/.build/`.
- `build-offline.mjs` also needs `plugin-kit.zip` when the manifest has a `kit` entry. `fetchEngine.ts` does not download it. Take it from `<engine.json url>/<id>/plugin-kit.zip` and check size and sha256 against the manifest.
- The engine host belongs to upstream. After the first good download, keep a copy outside the repository.

## Page build

- `npm run build:offline` takes `RZWEB_WASM_DIR` and `RZWEB_DIST`. Upstream documents the full build only on Ubuntu 24.04, so expect path or shell problems on Windows.
- `npm ci` runs `scripts/postinstall.cjs`, which copies `coi-serviceworker.min.js` into `public/`.
- The offline build puts `<script defer src="/register-offline.js">` into `index.html`. Remove that tag from the copy that goes into the `.exe`. The script also prints a message when the page has not started after 15 seconds; keep that idea in the shell if it is useful.
- `src/components/ui/InstallationSettings.tsx` offers "Install for offline use", and `SettingsDialog.tsx` links to "Offline recovery". Both make no sense in the desktop app. This is the expected case for a `VITE_RZWEB_DESKTOP` edit.

## Isolation

- `src/lib/rizin/RizinInstance.ts` uses `SharedArrayBuffer` to stop a running command, only when `crossOriginIsolated` is true. Otherwise a stop restarts the engine from the last save.
- Upstream serves `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Tauri has `app.security.headers` since 2.1: https://v2.tauri.app/security/http-headers/
- `vite.config.ts` writes a content policy into the page. Leave Tauri's own `csp` unset so that it does not alter it.

## Files

- `src/hooks/useHandedFile.ts` takes launch files from `window.launchQueue`: `setConsumer(({ files: [handle] }) => handle.getFile())`. A script that runs before the page can provide this object, with `getFile()` returning a normal `File`. No upstream edit needed.
- Dropping onto the window is ordinary HTML drag and drop. Tauri intercepts drops by default, so set `dragDropEnabled` to false.
- `src/lib/utils/download.ts` saves through a blob URL and a link with `download`.
- `src/pages/AnalysisPage.tsx` warns on `beforeunload`. Closing a native window may skip it. Test in M3.

## Known limits to check

- "Sign in with OpenRouter" returns to the page's own address, which an outside browser cannot open. Pasting an API key should still work.
- The local MCP server's tab link accepts only the page address it was started with (`mcp/src/tabPort.ts`). It may work with the app's internal address.
- Live debugging is impossible: the engine is WebAssembly.

## Sizes from upstream's guide

Core about 40 MB. Loaded at first use on the web: signatures 50 MB, RetDec 22 MB and up to 47 MB for Windows programs, Go support 6.8, Keystone 4.4, Ghidra 3.6, YARA 2.9, jsdec 2.8.
