# Changes to upstream files

Keep this list short. After merging upstream, check that each entry is still there and still needed.

| File | Change | Reason |
| --- | --- | --- |
| `src/pages/AnalysisPage.tsx` | The import of `shell/Places` names its extension: `shell/Places.tsx` | `Places.tsx` and `places.ts` differ only in case. On Windows the import finds `places.ts`, and neither the type check nor the build works. Not behind `VITE_RZWEB_DESKTOP`, because an import cannot be; the result is the same everywhere |
| `src/components/ui/InstallationSettings.tsx` | "Install for offline use" is left out with `VITE_RZWEB_DESKTOP` | Everything is in the `.exe` already |
| `src/components/ui/SettingsDialog.tsx` | The row with "Offline recovery" and "Remove offline files" is left out with `VITE_RZWEB_DESKTOP` | The same |
| `src/components/OfflineRecoveryLink.tsx` | No link with `VITE_RZWEB_DESKTOP` | The page behind it is not in the `.exe` |
| `src/components/assistant/AssistantSettings.tsx` | "Sign in with OpenRouter" is left out with `VITE_RZWEB_DESKTOP`. A pasted key still works | The sign-in ends in the default browser, which cannot open the app's internal address |
