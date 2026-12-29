// M1: node desktop/scripts/test-m1.mjs [name ...]
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, freshFolder, later, place, suite, until } from './driver.mjs';
import { openSample } from './work.mjs';

const offer = (page, name, text) => page.run((name, text) => {
  // As upstream's downloadBytes does it, with the address gone after a second.
  const url = URL.createObjectURL(new Blob([text]));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}, name, text);

await suite('m1', {
  async save({ start, note }) {
    const folder = await freshFolder();
    const app = await start(await place(folder));
    await app.ready();
    await offer(app.page, 'a note.txt', 'größe');
    const dialog = await app.dialog('Save as');
    note(`dialog suggests "${dialog.name}"`);
    expect(dialog.name.startsWith('a note'), 'another name: ' + JSON.stringify(dialog));
    await later(3000);
    const target = path.join(folder, 'größe 名前.txt');
    await app.answer(1, target);
    await until(async () => (await fs.readFile(target, 'utf8')) === 'größe', 'the saved file');
    note('saved 3 s after the page had dropped the address');

    await offer(app.page, 'second.txt', 'x');
    await app.dialog('Save as');
    await app.answer(2);
    await until(async () => !(await app.dialogs()).length, 'the closed dialog');
    await later(500);
    expect(!existsSync(path.join(folder, 'second.txt')) && !(await app.dialogs()).length, 'cancel left something');
    note('cancel saves nothing and shows no error');
  },

  async exports({ start, note }) {
    const folder = await freshFolder();
    const app = await start(await place(folder));
    await app.ready();
    await app.page.kit();
    await openSample(app.page);
    await until(async () => (await app.titles()).includes('harbour - RzWeb Desktop'), 'the title');
    for (const command of ['Save binary', 'Save project']) {
      await app.page.run(name => window.kit.command(name), command);
      const { name } = await app.dialog('Save as', 15000);
      const target = path.join(folder, name);
      await app.answer(1, target);
      const { size } = await until(() => fs.stat(target).then(stat => stat.size && stat), 'the file of ' + command);
      note(`${command}: ${name}, ${size} bytes`);
    }
  },

  async licenses({ start, note }) {
    const app = await start(await place(await freshFolder()));
    await app.ready();
    await app.page.kit();
    await app.page.run(() => window.kit.command('Settings'));
    await app.page.waitFor(() => !!document.querySelector('[role=dialog]'), 'the settings');
    await app.page.run(async () => {
      for (const tab of document.querySelectorAll('[role=dialog] [role=tab]')) {
        tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        tab.click();
        await new Promise(resolve => setTimeout(resolve, 150));
        if (document.querySelector('a[href$="licenses.txt"]')) return;
      }
    });
    await app.page.screenshot('m1', 'settings');
    const text = await app.page.text();
    for (const words of ['Offline installation', 'Install for offline use', 'Offline recovery']) expect(!text.includes(words), words + ' is still there');
    for (const [file, words] of [['/licenses.txt', 'Licenses of the software in this app'], ['/LICENSES.txt', 'GNU']]) {
      await app.page.run(file => document.querySelector(`a[href$="${file}"]`).click(), file);
      const page = await app.attach(({ url }) => url.endsWith(file), 'the window of ' + file);
      const length = await page.waitFor(words => document.body.innerText.includes(words) && document.body.innerText.length, 'its text', 10000, words);
      await page.screenshot('m1', file.slice(1, -4) === 'licenses' ? 'licenses-app' : 'licenses-engine');
      note(`${file}: ${length} characters in an app window`);
      page.close();
      expect(length > 10000, 'too short');
    }
    note('windows: ' + (await app.titles()).filter(title => title.includes('RzWeb')).join(' | '));
    const open = (await app.targets()).length;
    await app.page.press('Close');
    await app.page.run(() => window.kit.command('Licenses'));
    await until(async () => (await app.targets()).length === open + 1, 'the window of the menu item');
    await later(1000);
    expect(!(await app.dialogs()).length, 'the menu item also offers a download');
    expect((await app.page.run(() => location.pathname)) === '/', 'the page itself went away');
  },

  async access({ start, note }) {
    const app = await start(await place(await freshFolder()));
    await app.ready();
    const answers = await app.page.run(async () => {
      const tried = {};
      const invoke = window.__TAURI_INTERNALS__?.invoke;
      if (!invoke) return { invoke: 'missing' };
      for (const [name, args] of Object.entries({
        'plugin:window|create': { options: { label: 'x' } }, 'plugin:window|close': { label: 'page-1' }, 'plugin:window|title': { label: 'page-1' },
        'plugin:webview|create_webview_window': { options: { label: 'x' } }, 'plugin:webview|internal_toggle_devtools': {},
        'plugin:event|listen': { event: 'x', target: { kind: 'Any' }, handler: 1 }, 'plugin:event|emit': { event: 'x' },
        'plugin:path|resolve_directory': { directory: 1 }, 'plugin:app|version': {}, 'plugin:app|name': {}, 'plugin:resources|close': { rid: 0 },
        'plugin:image|from_path': { path: 'C:/Windows/win.ini' }, 'plugin:menu|new': { kind: 'Menu' }, 'plugin:tray|new': { options: {} },
        'plugin:fs|read_file': { path: 'C:/Windows/win.ini' }, 'plugin:shell|execute': { program: 'cmd' }, 'plugin:opener|open_url': { url: 'https://example.com' },
        'plugin:dialog|open': {}, 'plugin:single-instance|x': {}, 'read_file': { path: 'C:/Windows/win.ini' },
      })) {
        tried[name] = await Promise.race([
          invoke(name, args).then(value => 'ANSWERED ' + JSON.stringify(value), error => 'refused: ' + String(error).split('\n')[0].slice(0, 90)),
          new Promise(resolve => setTimeout(resolve, 3000, 'no answer')),
        ]);
      }
      return tried;
    });
    for (const [name, answer] of Object.entries(answers)) expect(answer.startsWith('refused'), `${name}: ${answer}`);
    note(`${Object.keys(answers).length} commands tried, all refused, such as "${answers['plugin:window|title']}"`);
    expect(await app.page.run(() => typeof window.__TAURI__) === 'undefined', 'window.__TAURI__ exists');
    const read = await app.page.run(() => fetch('file:///C:/Windows/win.ini').then(() => 'read', () => 'refused'));
    expect(read === 'refused', 'the page read a file');
  },

  async links({ start, note }) {
    const app = await start(await place(await freshFolder()));
    await app.ready();
    const before = (await app.targets()).length;
    // Neither address leads anywhere, and neither may open or replace a window of the app.
    await app.page.run(() => { window.open('file:///C:/Windows/win.ini', '_blank'); window.open('ms-settings:about', '_blank'); });
    await app.page.run(() => { location.href = 'ms-settings:about'; });
    await later(1500);
    expect((await app.targets()).length === before, 'a window opened');
    expect(await app.page.run(() => location.href) === 'http://tauri.localhost/', 'the page went away');
    note('file: and ms-settings: links do nothing');
  },

  async runtime({ start, note }) {
    const folder = await freshFolder();
    const empty = path.join(folder, 'empty');
    await fs.mkdir(empty);
    const app = await start(await place(folder), { page: false, env: { WEBVIEW2_BROWSER_EXECUTABLE_FOLDER: empty } });
    const { text } = await app.dialog('WebView2 Runtime');
    note(text.replace(/\s+/g, ' '));
    await app.answer(7);
    note('exit code ' + await app.exited);
  },
});
