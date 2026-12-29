// Packs .build/app into one compressed file that the program embeds.
// Compressing takes minutes, so results stay in .build/compressed under the digest of their content.
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { appDir, mib, pool, work } from './common.mjs';

// Read by Node when its thread pool starts, which the first compression does. Leaves some cores to the user.
const threads = Math.max(2, Math.floor(availableParallelism() / 2));
process.env.UV_THREADPOOL_SIZE = String(threads);
const { brotliCompress, constants } = await import('node:zlib');
const compress = promisify(brotliCompress);

const cache = path.join(work, 'compressed');
await fs.mkdir(cache, { recursive: true });

const names = [];
for (const entry of await fs.readdir(appDir, { recursive: true, withFileTypes: true })) {
  if (entry.isFile()) names.push(path.relative(appDir, path.join(entry.parentPath, entry.name)));
}
const sized = await Promise.all(names.map(async name => ({ name, size: (await fs.stat(path.join(appDir, name))).size })));
// The largest first, so that no thread is left alone with one at the end.
sized.sort((a, b) => b.size - a.size);

const packed = new Map(), used = new Set();
await pool(sized, threads, async ({ name }) => {
  const data = await fs.readFile(path.join(appDir, name));
  const digest = createHash('sha256').update(data).digest('hex');
  used.add(digest);
  const kept = path.join(cache, digest);
  let small = await fs.readFile(kept).catch(() => undefined);
  if (!small) {
    small = await compress(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
    // Another file of the same content may be written at the same time.
    const temporary = `${kept}.${process.pid}.${packed.size}`;
    await fs.writeFile(temporary, small);
    await fs.rename(temporary, kept);
  }
  const worth = small.length < data.length * 0.95;
  packed.set(name.replaceAll('\\', '/'), { data: worth ? small : data, how: worth ? 'br' : 'raw', size: data.length });
});

const lines = [], parts = [];
let offset = 0, whole = 0;
for (const name of [...packed.keys()].sort()) {
  const { data, how, size } = packed.get(name);
  lines.push([offset, data.length, size, how, name].join(' '));
  parts.push(data);
  offset += data.length;
  whole += size;
}
// Unchanged files keep their time, so that cargo does not build again.
async function put(name, data) {
  const file = path.join(work, name);
  if (Buffer.compare(await fs.readFile(file).catch(() => Buffer.alloc(0)), data) !== 0) await fs.writeFile(file, data);
}
await put('page.pack', Buffer.concat(parts));
await put('page.index', Buffer.from(lines.join('\n') + '\n'));
for (const name of await fs.readdir(cache)) if (!used.has(name)) await fs.rm(path.join(cache, name));
console.log(`Packed ${packed.size} files, ${mib(whole)} into ${mib(offset)}`);
