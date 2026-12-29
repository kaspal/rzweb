import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const repo = path.resolve(desktop, '..');
export const work = path.join(desktop, '.build');
export const engineDir = path.join(work, 'engine');
export const distDir = path.join(work, 'dist');
export const appDir = path.join(work, 'app');

export async function sha256File(file) {
  const hash = createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}

export function run(command, args, options = {}) {
  const { status, error } = spawnSync(command, args, { cwd: repo, stdio: 'inherit', ...options });
  if (error) throw error;
  if (status !== 0) throw new Error(`${path.basename(command)} ${args.join(' ')} ended with ${status}`);
}

// npm is a .cmd file on Windows, which only a shell starts. Every argument here is fixed text.
export const npm = args => run(`npm ${args}`, [], { shell: true });

export const mib = bytes => (bytes / 2 ** 20).toFixed(1) + ' MiB';

// Runs jobs a few at a time.
export async function pool(items, most, job) {
  const queue = [...items];
  await Promise.all(Array.from({ length: most }, async () => {
    while (queue.length) await job(queue.shift());
  }));
}
