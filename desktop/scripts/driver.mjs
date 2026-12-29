// Starts a copy of the .exe and drives its page through WebView2's remote debugging.
// The debugging port comes from the environment of this test only. The app never opens one.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { desktop, repo } from './common.mjs';

export const later = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function until(probe, what, limit = 30000) {
  const end = performance.now() + limit;
  for (;;) {
    let value, failure;
    try { value = await probe(); } catch (error) { failure = error; }
    if (value) return value;
    if (performance.now() > end) throw new Error(`Waited ${limit / 1000} s for ${what}. ${failure?.message ?? ''}`);
    await later(50);
  }
}

// Names resolve to nothing and addresses go to a closed proxy, so the page has no network.
const offline = ['--host-resolver-rules="MAP * ~NOTFOUND"', '--proxy-server=127.0.0.1:9', '--proxy-bypass-list=<-loopback>'];

// Folders that this process made. They go away with it.
const made = [];
process.once('exit', () => {
  for (const folder of made) {
    try { rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (error) { console.warn(`Left ${folder}: ${error.message}`); }
  }
});

export async function freshFolder(name = 'plain') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'rzweb-desktop-'));
  made.push(root);
  const folder = path.join(root, name);
  await fs.mkdir(folder);
  return folder;
}

// RZWEB_EXE names the exact file to test.
export const releaseExe = process.env.RZWEB_EXE || path.join(desktop, 'target', 'release', 'rzweb-desktop.exe');

// A folder of its own, with only the program and the portable marker, so tests never touch the user's data.
export async function place(folder, { exe = releaseExe, portable = true } = {}) {
  const program = path.join(folder, 'RzWeb Desktop.exe');
  await fs.copyFile(exe, program);
  if (portable) await fs.writeFile(path.join(folder, 'portable.txt'), '');
  return program;
}

export class Page {
  #socket; #next = 1; #waiting = new Map(); events = [];

  static async open(address) {
    const page = new Page();
    page.#socket = new WebSocket(address);
    await new Promise((resolve, reject) => {
      page.#socket.onopen = resolve;
      page.#socket.onerror = () => reject(new Error('No debugging connection.'));
    });
    page.#socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (!message.id) return void page.events.push(message);
      const { resolve, reject } = page.#waiting.get(message.id);
      page.#waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    };
    page.#socket.onclose = () => {
      for (const { reject } of page.#waiting.values()) reject(new Error('The page went away.'));
      page.#waiting.clear();
    };
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    return page;
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      // Sending on a closed connection would wait for ever.
      if (this.#socket.readyState !== WebSocket.OPEN) return void reject(new Error('The page is closed.'));
      const id = this.#next++;
      this.#waiting.set(id, { resolve, reject });
      this.#socket.send(JSON.stringify({ id, method, params }));
    });
  }

  // Runs a function in the page. Arguments go over as JSON.
  async run(code, ...args) {
    const expression = `(${code})(${args.map(arg => JSON.stringify(arg) ?? 'undefined').join(', ')})`;
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  // Upstream's own helpers for its page tests, as window.kit.
  async kit() {
    const source = await fs.readFile(path.join(repo, 'scripts', 'frame-kit.mjs'), 'utf8');
    const names = [...source.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(([, name]) => name);
    await this.run(`() => { ${source.replace(/^export /gm, '')}\n window.kit = { ${names.join(', ')} }; }`);
  }

  // A menu closes when its window loses the focus, which another test's window can cause. Then once more.
  async command(name) {
    for (let left = 3; ; left--) {
      try { return await this.run(name => window.kit.command(name), name); } catch (error) {
        if (!left || !/no .+ menu/.test(error.message)) throw error;
      }
    }
  }

  waitFor(code, what, limit, ...args) {
    return until(() => this.run(code, ...args), what, limit);
  }

  press(name, limit) {
    return this.waitFor(name => {
      const found = [...document.querySelectorAll('button, a')].find(node =>
        (node.getAttribute('aria-label') ?? node.textContent).trim() === name && !node.matches(':disabled, [aria-disabled=true]'));
      found?.click();
      return !!found;
    }, `the button ${name}`, limit, name);
  }

  text() { return this.run(() => document.body.innerText); }

  async screenshot(milestone, name) {
    const folder = path.join(repo, '.handoff', 'screenshots', milestone);
    await fs.mkdir(folder, { recursive: true });
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.join(folder, name + '.png'), Buffer.from(data, 'base64'));
  }

  close() { this.#socket.close(); }
}

export class App {
  static async start(program, { args = [], network = false, flags: more = [], data, env = {}, page = true } = {}) {
    const app = new App();
    app.program = program;
    app.data = data ?? path.join(path.dirname(program), 'RzWebDesktop-data');
    app.portFile = path.join(app.data, 'EBWebView', 'DevToolsActivePort');
    await fs.rm(app.portFile, { force: true });
    const flags = ['--remote-debugging-port=0', ...network ? [] : offline, ...more].join(' ');
    app.started = performance.now();
    app.process = spawn(program, args, {
      cwd: path.dirname(program), stdio: 'ignore',
      env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: flags, ...env },
    });
    app.exited = new Promise(resolve => app.process.once('exit', code => { app.code = code; resolve(code); }));
    if (page) app.page = await app.attach();
    return app;
  }

  async port() {
    return this.debugPort ??= await until(async () => (await fs.readFile(this.portFile, 'utf8')).split('\n')[0], 'the debugging port');
  }

  async targets() {
    return (await (await fetch(`http://127.0.0.1:${await this.port()}/json/list`)).json()).filter(({ type }) => type === 'page');
  }

  // Connects to the first page that the test accepts.
  async attach(accept = () => true, what = 'a page', limit) {
    const target = await until(async () => (await this.targets()).find(target => /^http/.test(target.url) && accept(target)), what, limit);
    const page = await Page.open(target.webSocketDebuggerUrl);
    page.id = target.id;
    return page;
  }

  ready(page = this.page) {
    return page.waitFor(() => !!document.querySelector('[aria-label="File upload"]:enabled'), 'the start page');
  }

  // Working set and private bytes of the program and everything it started.
  memory() {
    const script = `$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, WorkingSetSize, PrivatePageCount
      $ids = @(${this.process.pid}); do { $n = $ids.Count; $ids = @($all | Where-Object { $ids -contains $_.ProcessId -or $ids -contains $_.ParentProcessId } | ForEach-Object ProcessId | Sort-Object -Unique) } while ($ids.Count -gt $n)
      $mine = $all | Where-Object { $ids -contains $_.ProcessId }
      @{ processes = $mine.Count; workingSet = ($mine | Measure-Object WorkingSetSize -Sum).Sum; privateBytes = ($mine | Measure-Object PrivatePageCount -Sum).Sum } | ConvertTo-Json -Compress`;
    return JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }));
  }

  async #dialogs(...args) {
    const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(desktop, 'scripts', 'dialog.ps1'), '-OfProcess', String(this.process.pid), ...args], { encoding: 'utf8' });
    return JSON.parse(stdout.trim() || '[]');
  }

  // Waits for a native dialog whose text or title has the words.
  dialog(words, limit) {
    return until(async () => (await this.#dialogs()).find(({ title, text }) => `${title} ${text}`.includes(words)), `a dialog with "${words}"`, limit);
  }
  dialogs() { return this.#dialogs(); }
  // Buttons: 1 is OK or Save, 2 is Cancel, 6 is Yes, 7 is No.
  answer(button, file) { return this.#dialogs('-Action', 'answer', '-Button', String(button), ...file ? ['-File', file] : []); }
  titles() { return this.#dialogs('-Action', 'windows'); }
  // The same as a click on the X of the window.
  closeWindow(title) { return this.#dialogs('-Action', 'close', '-File', title); }

  // Private bytes of the shell alone, without WebView2's processes.
  shellMemory() {
    return Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${this.process.pid}).PrivateMemorySize64`], { encoding: 'utf8' }));
  }

  // Ends only the program that this test started, with its own child processes.
  async stop() {
    this.page?.close();
    if (this.code === undefined && this.process.exitCode === null) {
      try { execFileSync('taskkill', ['/PID', String(this.process.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* it ended by itself */ }
      await this.exited;
    }
    await later(300);
  }
}

export function expect(ok, message) {
  if (!ok) throw new Error(message);
}

// Runs the checks named on the command line, or all, a few at a time. Each starts its own copy of the app.
export async function suite(milestone, checks, most = 4) {
  const names = process.argv.slice(2);
  const queue = Object.entries(checks).filter(([name]) => !names.length || names.includes(name));
  let bad = 0;
  await Promise.all(Array.from({ length: most }, async () => {
    for (let next; (next = queue.shift());) {
      const [name, check] = next, apps = [], notes = [], start = performance.now();
      let state = 'ok';
      const tools = {
        note: text => notes.push(text),
        async start(...args) { const app = await App.start(...args); apps.push(app); return app; },
      };
      try { await check(tools); } catch (error) {
        bad++;
        state = 'FAILED ' + error.message;
        for (const [i, app] of apps.entries()) await app.page?.screenshot(milestone, `failed-${name}-${i}`).catch(() => {});
      }
      for (const app of apps) await app.stop();
      console.log(`${milestone} ${name}: ${state} (${((performance.now() - start) / 1000).toFixed(1)} s)${notes.map(text => '\n    ' + text).join('')}`);
    }
  }));
  process.exitCode = bad ? 1 : 0;
}
