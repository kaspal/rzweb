// Completes the page's licenses.txt with this app, its source and its Rust crates.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { desktop, repo } from './common.mjs';

const read = (...name) => readFileSync(path.join(desktop, ...name), 'utf8').replaceAll('\r\n', '\n').trim();
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const rule = '='.repeat(80);
const section = (names, text) => `\n${rule}\n${names.join('\n')}\n${rule}\n\n${text}\n`;

// Crates that carry no license file, with the text from their repository.
const missing = {
  'alloc-stdlib': 'alloc-stdlib.txt',
  'webview2-com': 'webview2-rs.txt', 'webview2-com-macros': 'webview2-rs.txt', 'webview2-com-sys': 'webview2-rs.txt',
};

// Every crate whose code can end up in the .exe, which leaves out build tools and tests.
function crates() {
  const { packages, resolve } = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc'],
    { cwd: desktop, encoding: 'utf8', maxBuffer: 2 ** 28, stdio: ['ignore', 'pipe', 'inherit'] }));
  const nodes = new Map(resolve.nodes.map(node => [node.id, node]));
  const seen = new Set();
  const follow = id => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const { pkg, dep_kinds } of nodes.get(id).deps) if (dep_kinds.some(({ kind }) => kind === null)) follow(pkg);
  };
  follow(packages.find(({ name }) => name === 'rzweb-desktop').id);
  return packages.filter(({ id, source }) => seen.has(id) && source).sort((a, b) => a.name.localeCompare(b.name));
}

async function crateTexts() {
  const texts = new Map(), later = [];
  let mozilla;
  const add = (name, text) => texts.set(text, [...texts.get(text) ?? [], name]);
  const all = crates();
  for (const { name, version, license, manifest_path } of all) {
    const folder = path.dirname(manifest_path), title = `${name} ${version} (${license})`;
    const files = (await fs.readdir(folder, { withFileTypes: true })).filter(file => file.isFile() && /^(licen[cs]e|copying|notice|copyright|unlicense)/i.test(file.name));
    for (const file of files) {
      const text = (await fs.readFile(path.join(folder, file.name), 'utf8')).replaceAll('\r\n', '\n').trim();
      if (text.startsWith('Mozilla Public License Version 2.0')) mozilla = text;
      add(title, text);
    }
    if (files.length) continue;
    if (missing[name]) add(title, read('licenses', missing[name]));
    else if (license === 'MPL-2.0') later.push(title);
    else throw new Error(`${title} has no license file. Add its text to desktop/licenses and name it in licenses.mjs.`);
  }
  for (const title of later) {
    if (!mozilla) throw new Error('No crate brings the text of the MPL-2.0.');
    add(title, mozilla);
  }
  return { count: all.length, texts };
}

export async function completeLicenses(file) {
  const { version } = JSON.parse(read('tauri.conf.json'));
  const upstream = JSON.parse(read('upstream.json')), engine = JSON.parse(readFileSync(path.join(repo, 'engine.json'), 'utf8'));
  try { git('merge-base', '--is-ancestor', upstream.commit, 'HEAD'); } catch {
    throw new Error('desktop/upstream.json names a commit that this branch does not contain. Enter the last merged one.');
  }
  const changed = git('status', '--porcelain') ? ', with changes that are not committed' : '';
  const { count, texts } = await crateTexts();
  const page = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, `RzWeb Desktop ${version}
${rule}

The Windows program around the page is free software under the GNU General Public
License, version 3. It comes without any warranty. The text is further down.

Source code, at the exact versions of this program:

  RzWeb Desktop  https://github.com/kaspal/rzweb
                 commit ${git('rev-parse', 'HEAD')}${changed}
  RzWeb          ${upstream.repository}
                 commit ${upstream.commit}
  Engine         https://github.com/IndAlok/rzwasi
                 commit ${engine.commit}
                 which names the exact versions of Rizin and its plugins

The source code is there at no charge. The release of this program has all of it in
one archive, RzWeb-Desktop-${version}-source.zip, with the exact versions. If an address does not work, ask in an
issue of the first one.

This list has three parts: the page, the Windows program, and the ${count} Rust
crates in it. The source of each crate is at https://crates.io/crates/NAME/VERSION.
The engine has its own list: Settings, Storage, "Licenses of the app and the engine".


THE PAGE

${page.trim()}


THE WINDOWS PROGRAM
${section([`RzWeb Desktop ${version} (GPL-3.0-only)`], read('LICENSE'))}${
  section(['Rust standard library (MIT OR Apache-2.0), https://github.com/rust-lang/rust'], read('licenses', 'rust.txt'))}${
  section(['WebView2 loader of the Microsoft.Web.WebView2 SDK 1.0.3800.47'], read('licenses', 'webview2-loader.txt'))}

RUST CRATES
${[...texts].map(([text, names]) => section(names, text)).join('')}`);
  return count;
}
