// Runs upstream's checks and the shell's own at the same time. Logs go to .build/checks.
// --no-page leaves out upstream's tests, for a change that touches no upstream file.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { desktop, repo, work } from './common.mjs';

const logs = path.join(work, 'checks');
await fs.mkdir(logs, { recursive: true });
const workers = Math.max(1, Math.floor(availableParallelism() / 6));

function job(name, command, cwd = repo) {
  return new Promise(resolve => {
    const start = performance.now();
    const child = spawn(command, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output += data; });
    child.on('close', async code => {
      const text = output.replace(/\x1b\[[0-9;]*m/g, '');
      await fs.writeFile(path.join(logs, name + '.log'), text);
      resolve({ name, code, text, seconds: Math.round((performance.now() - start) / 1000) });
    });
  });
}

const cargo = async () => {
  const done = [await job('fmt', 'cargo fmt --all --check', desktop)];
  // One after the other, as both want the same folder of build files.
  done.push(await job('clippy', 'cargo clippy --workspace --all-targets --target-dir target/check -- -D warnings', desktop));
  done.push(await job('cargo-test', 'cargo test --workspace --target-dir target/check', desktop));
  return done;
};
// Both keep what they read, and check again whatever changed or depends on a change.
const kept = name => ` --incremental --tsBuildInfoFile desktop/.build/checks/${name}.tsbuildinfo`;
const upstream = !process.argv.includes('--no-page');
const jobs = [
  job('typecheck-app', 'npx tsc' + kept('app')),
  job('typecheck-node', 'npx tsc -p tsconfig.node.json' + kept('node')),
  job('typecheck-test', 'npx tsc --noEmit -p tsconfig.test.json' + kept('test')),
  job('lint', 'npx eslint src mcp/src --max-warnings 0 --cache --cache-strategy content --cache-location desktop/.build/checks/eslint'),
  ...upstream ? [1, 2].map(part => job(`npm-test-${part}`, `npx vitest run --shard=${part}/2 --maxWorkers=${workers}`)) : [],
  cargo(),
];

const known = new Set((await fs.readFile(path.join(desktop, 'spec', 'baseline-failures.txt'), 'utf8')).split(/\r?\n/).filter(Boolean));
let bad = 0;
for (const { name, code, text, seconds } of (await Promise.all(jobs)).flat()) {
  let state = code ? 'FAILED' : 'ok';
  if (name.startsWith('npm-test') && code) {
    const failures = [...new Set([...text.matchAll(/^ FAIL +(.*?)(?: \[ .*)?$/gm)].map(([, what]) => what.trim()))];
    const fresh = failures.filter(what => !known.has(what));
    if (failures.length && !fresh.length) state = `ok, only the ${failures.length} failures of the baseline`;
    else state += '\n  new: ' + fresh.join('\n  new: ');
    state += ' |' + (/^ +Tests .*$/m.exec(text)?.[0] ?? '');
  } else if (code) state += '\n' + text.split('\n').slice(-30).join('\n');
  if (state.startsWith('FAILED')) bad++;
  console.log(`${name}: ${state} (${seconds} s)`);
}
process.exitCode = bad ? 1 : 0;
