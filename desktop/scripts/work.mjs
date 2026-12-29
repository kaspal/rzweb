// Steps in the page that several checks share.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { repo, work } from './common.mjs';
import { until } from './driver.mjs';

// Unpacks upstream's sample programs. They are only ever read.
export async function samples() {
  const folder = path.join(work, 'samples');
  if (!existsSync(path.join(folder, 'files', 'pe64.exe'))) {
    await fs.mkdir(folder, { recursive: true });
    // Windows' own tar reads xz.
    execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', path.join(repo, '.github', 'samples.tar.xz'), '-C', folder]);
  }
  return folder;
}

// Asks an address that allows every page to read it. Isolation would block others even with a network.
export const reach = page => page.run(() => fetch('https://raw.githubusercontent.com/IndAlok/rzweb/main/engine.json', { cache: 'no-store' })
  .then(({ status }) => 'reached, ' + status, error => 'blocked, ' + error.message));

export const entered = (page, name, limit = 60000) => page.waitFor(name => {
  const tab = [...document.querySelectorAll('button[aria-pressed="true"][title]')].find(node => node.title.split('\n')[0] === name);
  return !!tab && /^0x/.test(document.querySelector('[aria-label="Go to virtual address"]')?.placeholder ?? '');
}, `the workspace of ${name}`, limit, name);

export const functionNames = page => page.run(() => [...document.querySelectorAll('[data-function-name]')].map(node => node.dataset.functionName));

export async function openSample(page) {
  await page.press('Open the sample');
  await until(() => page.run(() => {
    // The sample may stop at the options first.
    [...document.querySelectorAll('button')].find(node => node.textContent.trim() === 'Analyze' && !node.disabled)?.click();
    return /^0x/.test(document.querySelector('[aria-label="Go to virtual address"]')?.placeholder ?? '');
  }), 'the sample', 60000);
  await until(async () => (await functionNames(page)).length > 3, 'the functions of the sample', 60000);
}

// Gives the file to the start page the way the file picker does.
export async function pick(page, file) {
  const { result } = await page.send('Runtime.evaluate', { expression: `document.querySelector('[aria-label="File upload"]')` });
  await page.send('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
  await page.press('Analyze');
  await entered(page, path.basename(file));
}

export async function openFunction(page, name) {
  await page.waitFor(name => {
    const row = [...document.querySelectorAll('[data-function-name]')].find(node => node.dataset.functionName.split('.').pop() === name);
    row?.querySelector('[aria-label^="Open function "]').click();
    return !!row;
  }, `the function ${name}`, 60000, name);
}

// Shows the current function in one decompiler and returns its text and the milliseconds it took.
export async function decompile(page, engine, limit = 60000) {
  await page.run(() => window.kit.openView('Decompiler'));
  await page.waitFor(engine => [...document.querySelector('[aria-label="Listing engine"]')?.options ?? []].some(({ value }) => value === engine), `the decompiler ${engine}`, limit, engine);
  const start = performance.now();
  await page.run(engine => {
    const list = document.querySelector('[aria-label="Listing engine"]');
    if (list.value === engine) return;
    list.value = engine;
    list.dispatchEvent(new Event('change', { bubbles: true }));
  }, engine);
  const code = await page.waitFor(engine => {
    const list = document.querySelector('[aria-label="Function listing"]');
    if (document.querySelector('[aria-label="Listing engine"]').value !== engine || list?.getAttribute('aria-busy') !== 'false') return;
    const failure = document.querySelector('[role=alert]')?.textContent;
    if (failure) return 'FAILED ' + failure;
    const text = [...list.querySelectorAll('[role=row]')].map(row => row.textContent).join('\n');
    return list.querySelector('[title^="Open instruction at "]') && !/\bpush\b/.test(text) && text;
  }, `the code of ${engine}`, limit, engine);
  if (code.startsWith('FAILED')) throw new Error(`${engine}: ${code}`);
  return { code, ms: Math.round(performance.now() - start) };
}
