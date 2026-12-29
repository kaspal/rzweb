// From a clean checkout to the .exe, in one go. --check also runs every check, at the same time as the page is built.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { desktop, mib, npm, repo, run, sha256File, work } from './common.mjs';
import { findTraces, withoutPaths } from './paths.mjs';

const start = performance.now();
const took = () => Math.round((performance.now() - start) / 1000) + ' s';
const script = name => path.join(desktop, 'scripts', name);
const node = name => new Promise((resolve, reject) => {
  spawn(process.execPath, [script(name)], { cwd: repo, stdio: 'inherit' })
    .on('error', reject).on('close', code => code ? reject(new Error(`${name} ended with ${code}`)) : resolve());
});

const env = withoutPaths();
if (!existsSync(path.join(repo, 'node_modules'))) npm('ci');
await node('prepare-engine.mjs');

// While the page is built, cargo already compiles what does not contain it.
const crates = new Promise((resolve, reject) => {
  spawn('cargo', ['build', '--release', '--locked', '-p', 'tauri', '-p', 'tauri-plugin-single-instance', '-p', 'rfd', '-p', 'brotli', '-p', 'webview2-com'], { cwd: desktop, env, stdio: 'ignore' })
    .on('error', reject).on('close', resolve);
});
await node('build-page.mjs');
await node('pack-page.mjs');
await crates;
if (process.argv.includes('--check')) await node('check.mjs');
run('cargo', ['build', '--release', '--locked'], { cwd: desktop, env });

const built = path.join(desktop, 'target', 'release', 'rzweb-desktop.exe'), exe = path.join(work, 'RzWeb Desktop.exe');
const traces = await findTraces(built);
if (traces.length) {
  await fs.rm(exe, { force: true });
  throw new Error(`The .exe names this computer's account or home folder:\n${traces.join('\n')}`);
}
await fs.copyFile(built, exe);
console.log(`\n${exe}\n${mib((await fs.stat(exe)).size)}, SHA-256 ${await sha256File(exe)}\nBuilt in ${took()}`);
