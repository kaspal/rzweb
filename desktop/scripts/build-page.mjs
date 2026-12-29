// Builds the offline page into .build/dist and the copy that goes into the .exe into .build/app.
import fs from 'node:fs/promises';
import path from 'node:path';
import { appDir, distDir, engineDir, mib, repo, run } from './common.mjs';
import { completeLicenses } from './licenses.mjs';

run(process.execPath, ['scripts/build-offline.mjs'], {
  env: { ...process.env, RZWEB_WASM_DIR: engineDir, RZWEB_DIST: distDir, VITE_RZWEB_DESKTOP: '1' },
});

// Pictures for upstream's readme, files for web servers, and the service worker with its helpers.
const pictures = (await fs.readdir(path.join(repo, 'public'))).filter(name => /^[A-Z]\w+\.png$/.test(name));
const left = new Set([...pictures, '_headers', '_redirects', 'robots.txt', 'share.js', 'coi-serviceworker.min.js',
  'offline.js', 'register-offline.js', 'offline-recovery.html', 'offline-recovery.js', 'manifest.webmanifest']);

await fs.rm(appDir, { recursive: true, force: true });
await fs.cp(distDir, appDir, { recursive: true, filter: from => !left.has(path.relative(distDir, from)) });

const index = path.join(appDir, 'index.html');
let html = await fs.readFile(index, 'utf8');
for (const tag of [/\s*<script defer src="\/register-offline\.js"><\/script>/, /\s*<link rel="manifest"[^>]*>/]) {
  if (!tag.test(html)) throw new Error(`index.html no longer has ${tag}.`);
  html = html.replace(tag, '');
}
await fs.writeFile(index, html);
console.log(`Licenses of ${await completeLicenses(path.join(appDir, 'licenses.txt'))} Rust crates added`);

let files = 0, bytes = 0;
for (const entry of await fs.readdir(appDir, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  files++;
  bytes += (await fs.stat(path.join(entry.parentPath, entry.name))).size;
}
console.log(`Page for the .exe: ${files} files, ${mib(bytes)}: ${appDir}`);
