// Packs the source of everything inside the .exe: node desktop/scripts/pack-source.mjs [commit]
// The commit of this repository is the one the .exe was built from, HEAD if none is given.
// Every part comes at its pinned version and is checked against the digest that its user pins.
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { desktop, engineDir, mib, pool, repo, sha256File, work } from './common.mjs';

const start = performance.now();
const store = path.join(work, 'source');
const bare = path.join(store, 'git'), loads = path.join(store, 'files'), scratch = path.join(store, 'scratch');
const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe'); // This one also reads and writes .zip.
const exec = promisify(execFile);
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 2 ** 28 }).trim();
const json = (...name) => JSON.parse(readFileSync(path.join(...name), 'utf8'));
const { version } = json(desktop, 'tauri.conf.json');
const commit = git('rev-parse', '--verify', `${process.argv[2] ?? 'HEAD'}^{commit}`);
const top = `RzWeb-Desktop-${version}-source`, out = path.join(store, top);

for (const folder of [scratch, out]) await fs.rm(folder, { recursive: true, force: true });
for (const folder of [bare, loads, scratch, out]) await fs.mkdir(folder, { recursive: true });

async function again(job) {
  for (let left = 4; ; left--) {
    try { return await job(); } catch (error) {
      if (!left) throw error;
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
}

// A bare repository that holds one commit. Git checks its content against the hash.
async function fetchCommit({ name, url, commit }) {
  const folder = path.join(bare, `${name}-${commit.slice(0, 12)}.git`);
  const git = (...args) => exec('git', ['-C', folder, ...args]);
  const there = () => git('rev-parse', '--verify', `${commit}^{tree}`).then(() => true, () => false);
  if (!existsSync(path.join(folder, 'HEAD'))) await exec('git', ['init', '--quiet', '--bare', folder]);
  if (!await there()) {
    await again(() => git('fetch', '--quiet', '--depth', '1', url, commit));
    if (!await there()) throw new Error(`${url} did not give ${commit}.`);
  }
  // The files as they are in the repository: none left out, none changed.
  await fs.mkdir(path.join(folder, 'info'), { recursive: true });
  await fs.writeFile(path.join(folder, 'info', 'attributes'), '* -export-ignore -export-subst -text -ident -filter\n');
  return folder;
}

async function pack(folder, { name, commit }, target) {
  const title = `${name}-${commit.slice(0, 12)}`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  await exec('git', ['-C', folder, '-c', 'core.autocrlf=false', 'archive', '--format=tar.gz', `--prefix=${title}/`, '-o', target, commit]);
}

// Downloads a file once. `good` answers whether its content is the pinned one.
async function load(file, urls, good) {
  const target = path.join(loads, file);
  if (existsSync(target) && await good(target)) return target;
  let last;
  for (const url of urls.filter(Boolean)) {
    try {
      await again(async () => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        await fs.writeFile(target, Buffer.from(await response.arrayBuffer()));
      });
      if (await good(target)) return target;
      last = new Error('not the pinned content');
    } catch (error) { last = error; }
  }
  await fs.rm(target, { force: true });
  throw new Error(`${file}: ${last?.message}`);
}
const sha256 = wanted => async file => await sha256File(file) === wanted;
const sha512 = wanted => async file => createHash('sha512').update(await fs.readFile(file)).digest('base64') === wanted;

const rows = { app: [], engine: [], library: [], plugin: [], go: [], crate: [], npm: [] };
const row = (kind, ...cells) => rows[kind].push(cells);
const place = async (from, folder, name) => {
  await fs.mkdir(path.join(out, folder), { recursive: true });
  await fs.copyFile(from, path.join(out, folder, name));
};

// This repository.
{
  const upstream = JSON.parse(git('show', `${commit}:desktop/upstream.json`));
  git('merge-base', '--is-ancestor', upstream.commit, commit);
  await fs.mkdir(path.join(out, 'app'));
  await pack(repo, { name: 'rzweb-desktop', commit }, path.join(out, 'app', `rzweb-desktop-${commit.slice(0, 12)}.tar.gz`));
  row('app', 'RzWeb Desktop', 'https://github.com/kaspal/rzweb', commit, 'GPL-3.0-only in desktop/');
  row('app', 'RzWeb, contained in it', upstream.repository, upstream.commit, 'see LICENSE there');
}

// The engine's own repository, and the digests that the engine's manifest gives for the files it was built with.
const engine = JSON.parse(git('show', `${commit}:engine.json`));
const manifest = json(engineDir, 'manifest.json');
if (await sha256File(path.join(engineDir, 'manifest.json')) !== engine.manifest) throw new Error('The engine in .build is not the pinned one. Run prepare-engine.mjs.');
const rzwasi = { name: 'rzwasi', url: 'https://github.com/IndAlok/rzwasi.git', commit: engine.commit };
const rzwasiGit = await fetchCommit(rzwasi);
await pack(rzwasiGit, rzwasi, path.join(out, 'engine', `rzwasi-${rzwasi.commit.slice(0, 12)}.tar.gz`));
row('engine', 'rzwasi', rzwasi.url, rzwasi.commit, 'LGPL-3.0-only and others, see LICENSE and LICENSES/');
execFileSync(tar, ['-xf', path.join(out, 'engine', `rzwasi-${rzwasi.commit.slice(0, 12)}.tar.gz`), '-C', scratch]);
const rzwasiFiles = path.join(scratch, `rzwasi-${rzwasi.commit.slice(0, 12)}`);
const inputs = Object.entries(manifest.provenance.inputs);
for (const [name, digest] of inputs) {
  if (await sha256File(path.join(rzwasiFiles, name)) !== digest) throw new Error(`rzwasi's ${name} is not what the engine was built with.`);
}

// Rizin, its signatures, and the plugins with what they need.
const rizin = { name: 'rizin', url: 'https://github.com/rizinorg/rizin.git', commit: manifest.source, license: 'LGPL-3.0-only and others, see REUSE.toml and LICENSES/' };
const sigdb = { name: 'sigdb', url: 'https://github.com/rizinorg/sigdb.git', commit: manifest.provenance.dependencies.sigdb, license: 'LGPL-3.0' };
const repositories = new Map();
const want = (part, kind, user) => {
  const known = repositories.get(part.commit);
  if (known) {
    // rizin-extras holds several plugins, each under its own license.
    if (!known.license.split(', ').includes(part.license)) known.license += `, ${part.license}`;
    return known.users.push(user);
  }
  repositories.set(part.commit, { ...part, kind, users: [user] });
};
want(rizin, 'engine', '');
want(sigdb, 'engine', '');
const plugins = path.join(rzwasiFiles, 'plugins');
for (const file of (await fs.readdir(plugins)).sort()) {
  const plugin = json(plugins, file);
  (function follow(part) {
    want({ ...part, name: path.basename(part.url, '.git') }, 'plugin', plugin.name);
    part.needs?.forEach(follow);
  })(plugin);
}
const pinned = new Set(repositories.keys());
for (const [name, hash] of Object.entries(manifest.provenance.plugins)) {
  if (!pinned.has(hash)) throw new Error(`The manifest names ${name} ${hash}, but rzwasi's plugins do not.`);
}

// The libraries that Rizin names in its .wrap files. rzwasi's build.sh leaves out the same ones.
await fetchCommit(rizin);
const show = (folder, name) => execFileSync('git', ['-C', folder, 'show', name], { encoding: 'utf8' });
const rizinGit = path.join(bare, `rizin-${rizin.commit.slice(0, 12)}.git`);
const licenses = json(desktop, 'licenses', 'libraries.json');
const archives = [];
for (const [name, digest] of Object.entries(manifest.provenance.dependencies)) {
  if (name === 'sigdb') continue;
  const wrap = Object.fromEntries(show(rizinGit, `${rizin.commit}:subprojects/${name}.wrap`).split('\n')
    .map(line => /^(\w+)\s*=\s*(.+?)\s*$/.exec(line)?.slice(1)).filter(Boolean));
  const license = licenses[name];
  if (!license) throw new Error(`Name the license of ${name} in desktop/licenses/libraries.json.`);
  if (wrap.source_hash) {
    if (wrap.source_hash !== digest) throw new Error(`${name} differs between Rizin and the manifest.`);
    archives.push({ name, file: `${wrap.directory ?? name}${/\.(tar\.\w+|tgz)$/.exec(wrap.source_filename)[0]}`, urls: [wrap.source_url, wrap.source_fallback_url], digest, license });
  } else {
    // Rizin names some by a tag. The manifest has the commit.
    if (/^[0-9a-f]{40}$/.test(wrap.revision) && wrap.revision !== digest) throw new Error(`${name} differs between Rizin and the manifest.`);
    want({ name: name.replace('_cross_native', ''), url: wrap.url, commit: digest, license }, 'library', name);
  }
}

const jobs = [
  ...[...repositories.values()].map(part => async () => {
    const file = `${part.name}-${part.commit.slice(0, 12)}.tar.gz`;
    await pack(await fetchCommit(part), part, path.join(out, part.kind === 'library' ? 'libraries' : part.kind === 'plugin' ? 'plugins' : 'engine', file));
    row(part.kind, part.name, part.url, part.commit, part.license, ...part.kind === 'plugin' ? [[...new Set(part.users)].join(', ')] : []);
  }),
  ...archives.map(({ name, file, urls, digest, license }) => async () => {
    await place(await load(file, urls, sha256(digest)), 'libraries', file);
    row('library', name, urls[0], `SHA-256 ${digest}`, license);
  }),
];

// The Go modules of GoReSym, checked the way go.sum does.
const goresym = [...repositories.values()].find(({ name }) => name === 'GoReSym');
const goresymGit = await fetchCommit(goresym);
async function goodModule(file, wanted) {
  const folder = await fs.mkdtemp(path.join(scratch, 'go-'));
  await exec(tar, ['-xf', file, '-C', folder]);
  const names = (await fs.readdir(folder, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile())
    .map(entry => path.relative(folder, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).sort();
  const lines = [];
  for (const name of names) lines.push(`${await sha256File(path.join(folder, name))}  ${name}\n`);
  return createHash('sha256').update(lines.join('')).digest('base64') === wanted;
}
const needed = show(goresymGit, `${goresym.commit}:go.mod`);
for (const [, name, version, digest] of show(goresymGit, `${goresym.commit}:go.sum`).matchAll(/^(\S+) (\S+) h1:(\S+)$/gm)) {
  if (version.endsWith('/go.mod') || !needed.includes(`${name} ${version}`)) continue;
  const file = `${name.replaceAll('/', '-')}-${version}.zip`;
  jobs.push(async () => {
    await place(await load(file, [`https://proxy.golang.org/${name}/@v/${version}.zip`], file => goodModule(file, digest)), 'go-modules', file);
    row('go', name, `https://pkg.go.dev/${name}@${version}`, version, 'see its LICENSE');
  });
}

// The Rust crates for Windows, with those that only the build uses.
const cargo = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc'],
  { cwd: desktop, encoding: 'utf8', maxBuffer: 2 ** 28, stdio: ['ignore', 'pipe', 'inherit'] }));
const sums = new Map([...readFileSync(path.join(desktop, 'Cargo.lock'), 'utf8').matchAll(/name = "(.+)"\r?\nversion = "(.+)"\r?\nsource = ".+"\r?\nchecksum = "(\w+)"/g)]
  .map(([, name, version, sum]) => [`${name} ${version}`, sum]));
const used = new Set(cargo.resolve.nodes.map(({ id }) => id));
for (const { id, name, version, license, source, license_file } of cargo.packages) {
  if (!source || !used.has(id)) continue;
  const file = `${name}-${version}.crate`, digest = sums.get(`${name} ${version}`);
  if (!digest) throw new Error(`Cargo.lock has no checksum of ${name} ${version}.`);
  jobs.push(async () => {
    await place(await load(file, [`https://static.crates.io/crates/${name}/${file}`], sha256(digest)), 'crates', file);
    row('crate', name, `https://crates.io/crates/${name}/${version}`, version, license ?? license_file);
  });
}

// The npm packages in the page, as its list of licenses names them.
const lock = JSON.parse(git('show', `${commit}:package-lock.json`)).packages;
const listed = await fs.readFile(path.join(work, 'dist', 'licenses.txt'), 'utf8');
const packages = new Set([...listed.matchAll(/^((?:@[\w.-]+\/)?[\w.-]+) (\d+\.\d+\.\d+\S*?):? /gm)].map(([, name, version]) => `${name} ${version}`));
let found = 0;
for (const title of packages) {
  const [name, version] = title.split(' ');
  const entry = Object.entries(lock).find(([key, value]) => key.endsWith(`node_modules/${name}`) && value.version === version)?.[1];
  if (!entry) { console.log(`Not in package-lock.json: ${title}`); continue; }
  found++;
  const file = `${name.replace('@', '').replace('/', '-')}-${version}.tgz`;
  jobs.push(async () => {
    await place(await load(file, [entry.resolved], sha512(/sha512-(\S+)/.exec(entry.integrity)[1])), 'npm', file);
    row('npm', name, `https://www.npmjs.com/package/${name}/v/${version}`, version, entry.license);
  });
}
if (!found) throw new Error('licenses.txt names no npm package.');

const failed = [];
await pool(jobs, Math.min(12, os.availableParallelism()), job => job().catch(error => failed.push(error.message)));
if (failed.length) throw new Error(`These could not be collected:\n${failed.join('\n')}`);

const table = (head, kind) => [head, head.map(() => '---'), ...rows[kind].sort((a, b) => kind === 'app' ? 0 : a[0].localeCompare(b[0]) || a[2].localeCompare(b[2]))]
  .map(cells => `| ${cells.join(' | ')} |`).join('\n');
const { compiler } = manifest.provenance;
const go = /\bgo1\.[\d.]*\d/.exec(readFileSync(path.join(plugins, 'goresym.json'), 'utf8'))[0];
await fs.writeFile(path.join(out, 'SOURCES.md'), `# Source of RzWeb Desktop ${version}

This archive holds the source of what is inside \`RzWeb-Desktop-${version}-x64.exe\`, at the exact versions. Each file was checked against the commit or digest that is pinned for it. Nothing in it was changed; the patches that the engine's build applies are in rzwasi, in \`patches/\`.

The files contain their license texts. The program also shows them: the page's list and the engine's list.

## The program and the page: \`app/\`

${table(['Part', 'Address', 'Commit', 'License'], 'app')}

To build it, follow \`desktop/README.md\` in it. That build downloads the finished engine, whose source is in the other folders.

## The engine: \`engine/\`

${table(['Part', 'Address', 'Commit', 'License'], 'engine')}

rzwasi holds the scripts and patches that turn Rizin and the plugins into the engine; start with its \`docs/building.md\`. The engine's manifest lists digests of ${inputs.length} of these files, and all ${inputs.length} match.

## Libraries of Rizin: \`libraries/\`

Rizin pins these in \`subprojects/*.wrap\`. Its other libraries, and its additions to these, are part of its own source.

${table(['Part', 'Address', 'Commit or digest', 'License'], 'library')}

## Decompilers and other plugins: \`plugins/\`

${table(['Part', 'Address', 'Commit', 'License', 'Used by the plugin'], 'plugin')}

A few of these repositories name submodules for their own tests. Those are not in the engine and not here.

### Go modules of GoReSym: \`go-modules/\`

${table(['Module', 'Address', 'Version', 'License'], 'go')}

## Rust crates of the Windows program: \`crates/\`

${table(['Crate', 'Address', 'Version', 'License'], 'crate')}

## Packages of the page: \`npm/\`

As published on npm. \`package-lock.json\` in the program's source pins these and the build tools.

${table(['Package', 'Address', 'Version', 'License'], 'npm')}

## Not in this archive

These are tools, or libraries that come with them:

- Emscripten ${compiler.version}, with its C and C++ libraries (MIT, NCSA, Apache-2.0 with LLVM exceptions): https://github.com/emscripten-core/emscripten/tree/${compiler.version}
- The Go toolchain and standard library (BSD-3-Clause), ${go}: https://github.com/golang/go/tree/${go}
- The Rust toolchain and standard library (MIT OR Apache-2.0): https://github.com/rust-lang/rust
- The WebView2 loader, a small file by Microsoft that has no public source (BSD-3-Clause), from the Microsoft.Web.WebView2 SDK: https://www.nuget.org/packages/Microsoft.Web.WebView2
- Microsoft's C runtime, which comes with Visual Studio's build tools.
`);

const zip = path.join(work, `${top}.zip`);
await fs.rm(zip, { force: true });
const made = spawnSync(tar, ['-a', '-cf', zip, '-C', store, top], { stdio: 'inherit' });
if (made.status !== 0) throw new Error('The archive could not be written.');
const kinds = Object.entries(rows).map(([kind, { length }]) => `${kind} ${length}`).join(', ');
console.log(`${zip}\n${mib((await fs.stat(zip)).size)}, SHA-256 ${await sha256File(zip)}\nCommit ${commit}\nParts: ${kinds}\nTook ${Math.round((performance.now() - start) / 1000)} s`);
