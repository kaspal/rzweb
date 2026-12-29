// M4: node desktop/scripts/test-m4.mjs [name ...]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { desktop } from './common.mjs';
import { findTraces } from './paths.mjs';
import { expect, freshFolder, later, place, suite, until } from './driver.mjs';
import { decompile, openFunction, openSample, reach } from './work.mjs';

const { version } = JSON.parse(readFileSync(path.join(desktop, 'tauri.conf.json'), 'utf8'));

await suite('m4', {
  async version({ note }) {
    const program = await place(await freshFolder());
    const read = `$v = (Get-Item -LiteralPath '${program.replaceAll("'", "''")}').VersionInfo; "$($v.ProductName) | $($v.ProductVersion) | $($v.FileVersion)"`;
    const shown = execFileSync('powershell', ['-NoProfile', '-Command', read], { encoding: 'utf8' }).trim();
    expect(shown === `RzWeb Desktop | ${version} | ${version}`, shown);
    for (const file of ['Cargo.toml', 'page/Cargo.toml']) {
      expect(readFileSync(path.join(desktop, file), 'utf8').includes(`\nversion = "${version}"`), file + ' has another version');
    }
    note('Windows shows ' + shown);
  },

  async licenses({ start, note }) {
    const app = await start(await place(await freshFolder()));
    await app.ready();
    await app.page.kit();
    await app.page.run(() => window.kit.command('Licenses'));
    const page = await app.attach(({ url }) => url.endsWith('/licenses.txt'), 'the licenses');
    await page.waitFor(() => document.body.innerText.includes('RUST CRATES'), 'the whole text');
    const text = await page.text();
    for (const words of [`RzWeb Desktop ${version}`, 'commit ', 'THE PAGE', 'react 19', 'GNU GENERAL PUBLIC LICENSE', 'tauri 2.13.1', 'Mozilla Public License']) {
      expect(text.includes(words), 'the list lacks ' + words);
    }
    await page.screenshot('m4', 'licenses');
    note(text.split('\n').filter(line => /commit/.test(line)).map(line => line.trim()).join(' | '));
  },

  // What the page says in a program, before and after it has started.
  async texts({ start, note }) {
    const app = await start(await place(await freshFolder()));
    await app.ready();
    const first = await app.page.run(async () => (await fetch('/index.html')).text());
    const shown = await app.page.text();
    for (const [where, text] of [['index.html', first], ['the start page', shown]]) {
      expect(!/simafri|inside this browser|in this browser|the tab closes/i.test(text), `${where}: ${text}`);
      expect(text.includes('The Rizin engine runs inside this program. Your files stay on this computer.'), where + ' lacks the sentence about the engine');
    }
    expect(shown.includes('keep nothing when the window closes'), 'the choice of a private workspace');
    expect(shown.includes('Projects are saved on this computer.'), 'its hint');
    const source = await app.page.run(() => [...document.querySelectorAll('footer a')].find(link => link.textContent === 'Source').href);
    expect(source === 'https://github.com/kaspal/rzweb', source);
    await app.page.screenshot('m4', 'start');
    note('Source opens ' + source);
  },

  async traces({ note }) {
    const found = await findTraces(await place(await freshFolder()));
    expect(!found.length, found.join('\n'));
    note('neither the account nor the home folder is named');
  },

  // The switch against background requests must not cut off what the user asks for.
  async online({ start, note }) {
    const app = await start(await place(await freshFolder()), { network: true });
    await app.ready();
    const online = await reach(app.page);
    await app.stop();
    const cut = await start(await place(await freshFolder()));
    await cut.ready();
    const offline = await reach(cut.page);
    expect(online === 'reached, 200' && offline.startsWith('blocked'), `with network: ${online}, without: ${offline}`);
    note(`with network: ${online}. As the other tests run: ${offline}`);
  },

  // Records every address that the page and WebView2 ask for while someone works with the sample.
  async network({ start, note }) {
    const folder = await freshFolder();
    const log = path.join(folder, 'net.json');
    const app = await start(await place(folder), { network: true, flags: [`--log-net-log="${log}"`] });
    await app.ready();
    await app.page.kit();
    await openSample(app.page);
    await openFunction(app.page, 'main');
    await decompile(app.page, 'pdg');
    // WebView2's own requests come some seconds after the start.
    await later(15000);
    await app.closeWindow('harbour');
    await Promise.race([app.exited, later(10000)]);
    const text = await until(async () => {
      const text = await fs.readFile(log, 'utf8');
      return text.trimEnd().endsWith('}') && text;
    }, 'the network log');
    const asked = [...new Set([...text.matchAll(/"url":"(\w+:\/\/[^/"]+)/g)].map(([, address]) => address))].sort();
    note('asked for: ' + (asked.join(', ') || 'nothing'));
    const outside = asked.filter(address => address !== 'http://tauri.localhost' && !/^(chrome|edge|data|blob)/.test(address));
    expect(asked.length && !outside.length, 'connections to ' + outside);
  },
});
