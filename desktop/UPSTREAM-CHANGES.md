# Changes to upstream files

Keep this list short. After merging upstream, check that each entry is still there and still needed.

| File | Change | Reason |
| --- | --- | --- |
| `src/pages/AnalysisPage.tsx` | The import of `shell/Places` names its extension: `shell/Places.tsx` | `Places.tsx` and `places.ts` differ only in case. On Windows the import finds `places.ts`, and neither the type check nor the build works. Not behind `VITE_RZWEB_DESKTOP`, because an import cannot be; the result is the same everywhere |
