// Downloads the engine that engine.json pins and arranges it for the offline build.
// The download itself stays in ~/.rzweb/engine, outside the repository.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { engineDir, mib, npm, pool, repo, sha256File } from './common.mjs';

const pin = JSON.parse(await fs.readFile(path.join(repo, 'engine.json'), 'utf8'));
const store = path.join(os.homedir(), '.rzweb', 'engine');
const id = pin.manifest.slice(0, 16);
const source = path.join(store, id);

const digest = data => createHash('sha256').update(data).digest('hex');
const good = async (file, { bytes, sha256 }) => {
  const stat = await fs.stat(file).catch(() => undefined);
  return stat?.size === bytes && await sha256File(file) === sha256;
};

if (!existsSync(path.join(repo, 'mcp', 'node_modules'))) npm('--prefix mcp ci');
npm('--prefix mcp run engine');

const raw = await fs.readFile(path.join(source, 'manifest.json'));
if (digest(raw) !== pin.manifest) throw new Error('manifest.json does not match engine.json.');
const manifest = JSON.parse(raw);

// The engine command leaves this one out.
const kit = path.join(source, 'plugin-kit.zip');
if (manifest.kit && !await good(kit, manifest.kit)) {
  const url = `${pin.url}/${id}/plugin-kit.zip`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length !== manifest.kit.bytes || digest(data) !== manifest.kit.sha256) throw new Error('plugin-kit.zip does not match the manifest.');
  await fs.writeFile(kit, data);
}

const files = [
  ['rizin.js', manifest.assets['rizin.js']],
  ['rizin.wasm', manifest.assets['rizin.wasm']],
  ['LICENSES.txt', manifest.licenses],
  ...manifest.kit ? [['plugin-kit.zip', manifest.kit]] : [],
].map(([name, asset]) => ({ from: path.join(source, name), to: path.join(engineDir, name), asset }));
const later = new Map(Object.values(manifest.later ?? {}).map(asset => [asset.sha256, asset]));
for (const [name, asset] of later) files.push({ from: path.join(store, 'data', name), to: path.join(engineDir, 'data', name), asset });

await fs.mkdir(path.join(engineDir, 'data'), { recursive: true });
let copied = 0;
await pool(files, 8, async ({ from, to, asset }) => {
  if (await good(to, asset)) return;
  await fs.copyFile(from, to);
  copied++;
  if (!await good(to, asset)) throw new Error(`${to} does not match the manifest.`);
});
await fs.writeFile(path.join(engineDir, 'manifest.json'), raw);
await fs.copyFile(path.join(source, 'inventory.bin'), path.join(engineDir, 'inventory.bin')).catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
// An older engine's files would end up in the .exe.
for (const name of await fs.readdir(path.join(engineDir, 'data'))) {
  if (!later.has(name)) await fs.rm(path.join(engineDir, 'data', name));
}
console.log(`Checked ${files.length} engine files, ${mib(files.reduce((sum, { asset }) => sum + asset.bytes, 0))}, copied ${copied}: ${engineDir}`);
