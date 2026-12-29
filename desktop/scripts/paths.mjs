// Keeps the builder's folders out of the .exe, and looks whether that worked.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliDecompress } from 'node:zlib';
import { desktop, pool, repo, work } from './common.mjs';

const decompress = promisify(brotliDecompress);

// The environment for cargo in which the compiler writes short names for the folders that it finds here.
export function withoutPaths() {
  const home = os.homedir();
  const sysroot = execFileSync('rustc', ['--print', 'sysroot'], { cwd: desktop, encoding: 'utf8' }).trim();
  // Of several that fit, the compiler takes the last one.
  const folders = [
    [home, 'home'],
    [process.env.RUSTUP_HOME ?? path.join(home, '.rustup'), 'rustup'],
    [sysroot, 'rust'],
    [process.env.CARGO_HOME ?? path.join(home, '.cargo'), 'cargo'],
    [repo, 'rzweb'],
  ];
  const flags = folders.flatMap(([folder, name]) => {
    const rest = path.resolve(folder).slice(1);
    // A drive's letter comes in either case.
    return [folder[0].toUpperCase(), folder[0].toLowerCase()].map(drive => `--remap-path-prefix=${drive}${rest}=${name}`);
  });
  const { RUSTFLAGS, CARGO_ENCODED_RUSTFLAGS, ...env } = process.env;
  const given = CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ?? RUSTFLAGS?.split(' ').filter(Boolean) ?? [];
  return { ...env, CARGO_ENCODED_RUSTFLAGS: [...given, ...flags].join('\x1f') };
}

// Where the .exe or the page packed in it has the home folder or the account's folder name, as UTF-8 or UTF-16.
export async function findTraces(exe) {
  const home = os.homedir();
  const words = [home, home.replaceAll('\\', '/'), home.replaceAll('\\', '\\\\'), path.basename(home)];
  // One character for each byte, so that upper and lower case do not matter.
  const plain = data => data.toString('latin1').toLowerCase();
  const wanted = words.flatMap(word => ['utf8', 'utf16le'].map(code => plain(Buffer.from(word, code))));
  const found = [];
  const look = (where, data) => {
    const text = plain(data);
    for (const word of wanted) {
      const at = text.indexOf(word);
      if (at < 0) continue;
      found.push(`${where}, byte ${at}: ${text.slice(Math.max(0, at - 40), at + word.length + 60).replace(/[^\x20-\x7e]/g, '.')}`);
      break;
    }
  };

  const program = await fs.readFile(exe), pack = await fs.readFile(path.join(work, 'page.pack'));
  if (!program.includes(pack)) throw new Error(`${exe} does not contain the page in .build/page.pack.`);
  look('program', program);
  const index = await fs.readFile(path.join(work, 'page.index'), 'utf8');
  look('list of the page', Buffer.from(index));
  await pool(index.trim().split('\n'), 4, async line => {
    const [, offset, length, how, name] = /^(\d+) (\d+) \d+ (\w+) (.+)$/.exec(line);
    const data = pack.subarray(+offset, +offset + +length);
    look(name, how === 'br' ? await decompress(data) : data);
  });
  return found;
}
