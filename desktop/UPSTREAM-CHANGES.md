# Changes to upstream files

Keep this list short. After merging upstream, check that each entry is still there and still needed.

| File | Change | Reason |
| --- | --- | --- |
| `src/pages/AnalysisPage.tsx` | The import of `shell/Places` names its extension: `shell/Places.tsx` | `Places.tsx` and `places.ts` differ only in case. On Windows the import finds `places.ts`, and neither the type check nor the build works. Not behind `VITE_RZWEB_DESKTOP`, because an import cannot be; the result is the same everywhere |
| `src/components/ui/InstallationSettings.tsx` | "Install for offline use" is left out with `VITE_RZWEB_DESKTOP` | Everything is in the `.exe` already |
| `src/components/ui/SettingsDialog.tsx` | The row with "Offline recovery" and "Remove offline files" is left out with `VITE_RZWEB_DESKTOP` | The same |
| `src/components/OfflineRecoveryLink.tsx` | No link with `VITE_RZWEB_DESKTOP` | The page behind it is not in the `.exe` |
| `src/components/assistant/AssistantSettings.tsx` | "Sign in with OpenRouter" is left out with `VITE_RZWEB_DESKTOP`. A pasted key still works | The sign-in ends in the default browser, which cannot open the app's internal address |
| `src/pages/HomePage.tsx` | With `VITE_RZWEB_DESKTOP`: "The Rizin engine runs inside this program. Your files stay on this computer." | There is no browser |
| `src/components/file/PrivateChoice.tsx` | With `VITE_RZWEB_DESKTOP`: "when the window closes" and "saved on this computer" | There are no tabs and no browser |
| `src/components/home/HomeFoot.tsx` | With `VITE_RZWEB_DESKTOP`: no "Hosting sponsored by Simafri", and "Source" opens this fork | Nobody hosts the program, and its source is here |
| `README.md` | A part about RzWeb Desktop at the top, and a line that says where upstream's text starts | Visitors of the fork |
| `SECURITY.md` | A part about the Windows program at the top | Its reports belong here |
| `.github/ISSUE_TEMPLATE/config.yml` | A link to upstream's issues | Problems of the page and the engine belong there |
| `.github/ISSUE_TEMPLATE/01-windows-program.yml` | New | A form for the Windows program |

`index.html` has two of these texts for the time before the page starts. `scripts/build-page.mjs` changes them in the copy for the `.exe`, not in the file.
