// M2: node desktop/scripts/test-m2.mjs [name ...]
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { repo } from './common.mjs';
import { expect, freshFolder, later, place, suite, until } from './driver.mjs';
import { entered, functionNames, samples } from './work.mjs';

const harbour = path.join(repo, 'samples', 'harbour.elf');
const pe = async () => path.join(await samples(), 'files', 'imports.exe');

// The start page shows the file with its header, ready to analyze.
const offered = (page, name, limit = 30000) => page.waitFor(name => {
  const text = document.body.innerText;
  return text.includes(name) && [...document.querySelectorAll('button')].some(node => node.textContent.trim() === 'Analyze' && !node.disabled);
}, `${name} on the start page`, limit, name);

async function analyze(page, name) {
  await offered(page, name);
  await page.press('Analyze');
  await entered(page, name);
}

async function launchAgain(program, args, cwd = path.dirname(program)) {
  const child = spawn(program, args, { cwd, stdio: 'ignore' });
  const start = performance.now();
  const code = await new Promise((resolve, reject) => child.once('exit', resolve).once('error', reject));
  return { code, ms: Math.round(performance.now() - start) };
}

const pages = async app => {
  const all = (await app.targets()).filter(({ url }) => url.startsWith('http://tauri.localhost'));
  return Promise.all(all.map(({ id }) => app.attach(target => target.id === id)));
};

await suite('m2', {
  async command({ start, note }) {
    for (const [source, name, args] of [
      [await pe(), 'Prüfung é ñ 名前.exe', file => [file]],
      [harbour, 'harbour mit Leerzeichen.elf', file => [path.basename(file)]],
    ]) {
      const folder = await freshFolder('Ordner mit Größe 名前');
      const file = path.join(folder, name);
      await fs.copyFile(source, file);
      const app = await start(await place(folder), { args: args(file) });
      await analyze(app.page, name);
      await until(async () => (await functionNames(app.page)).length > 0, 'functions');
      expect((await app.titles()).some(title => title.startsWith(name)), 'the title lacks the name');
      note(`${args(file)[0] === file ? 'whole' : 'relative'} path, "${name}": ${(await functionNames(app.page)).length} functions`);
      await app.page.screenshot('m2', 'command-' + path.extname(name).slice(1));
      await app.stop();
    }
  },

  async project({ start, note }) {
    const folder = await freshFolder();
    const program = await place(folder);
    const first = await start(program, { args: [harbour] });
    await analyze(first.page, 'harbour.elf');
    await until(async () => (await functionNames(first.page)).length > 3, 'functions');
    await first.page.kit();
    await first.page.run(() => window.kit.command('Save project'));
    await first.dialog('Save as');
    const file = path.join(folder, 'mein projekt.rzwebprj');
    await first.answer(1, file);
    await until(() => fs.stat(file).then(({ size }) => size), 'the project file');
    await first.stop();
    // A new data folder, so that the project can only come from the file.
    const other = await freshFolder();
    const second = await start(await place(other), { args: [file] });
    await until(() => second.page.run(() => {
      [...document.querySelectorAll('[role=dialog] button')].find(node => /^(Open|Import)/.test(node.textContent.trim()) && !node.disabled)?.click();
      return /^0x/.test(document.querySelector('[aria-label="Go to virtual address"]')?.placeholder ?? '');
    }), 'the project', 30000);
    note(`a saved project opens from the command line: ${(await functionNames(second.page)).length} functions`);
  },

  async many({ start, note }) {
    const folder = await freshFolder();
    const files = [];
    for (let i = 0; i < 7; i++) {
      files.push(path.join(folder, `file ${i}.elf`));
      await fs.copyFile(harbour, files[i]);
    }
    const app = await start(await place(folder), { args: files });
    const { text } = await app.dialog('left out');
    note(text);
    await app.answer(1);
    await until(async () => (await pages(app)).length === 5, 'five windows');
    const names = await Promise.all((await pages(app)).map(async page => {
      await page.waitFor(() => /file \d\.elf/.test(document.body.innerText), 'its file');
      return page.run(() => /file \d\.elf/.exec(document.body.innerText)[0]);
    }));
    expect(new Set(names).size === 5, 'the windows show ' + names);
    note('five windows: ' + names.sort().join(', '));
  },

  async wrong({ start, note }) {
    const folder = await freshFolder();
    await fs.mkdir(path.join(folder, 'a folder'));
    const app = await start(await place(folder), { args: ['gibt es nicht.exe', 'a folder'] });
    await app.ready();
    const { text } = await app.dialog('was not found');
    expect(text.includes('is a folder'), text);
    note(text.replace(/\s+/g, ' '));
    await app.answer(1);
    await until(async () => !(await app.dialogs()).length, 'the closed message');
    expect((await pages(app)).length === 1, 'not one window');
  },

  async second({ start, note }) {
    const folder = await freshFolder();
    const program = await place(folder);
    const file = path.join(folder, 'zweite datei é.elf');
    await fs.copyFile(harbour, file);
    const app = await start(program);
    await app.ready();
    const plain = await launchAgain(program, []);
    await until(async () => (await pages(app)).length === 2, 'a second window');
    // Relative to the folder of the second launch.
    const given = await launchAgain(program, [path.basename(file)]);
    expect(plain.code === 0 && given.code === 0, 'the second launches ended with ' + [plain.code, given.code]);
    await until(async () => (await pages(app)).length === 3, 'a third window');
    const third = await until(async () => {
      for (const page of await pages(app)) if ((await page.text()).includes('zweite datei')) return page;
    }, 'the window with the file');
    await analyze(third, path.basename(file));
    await third.run(() => location.reload());
    await later(2500);
    expect(!await third.run(() => [...document.querySelectorAll('button')].some(node => node.textContent.trim() === 'Analyze')), 'a reload opened the file again');
    const wrong = await launchAgain(program, ['weg.bin']);
    await app.dialog('was not found');
    await app.answer(1);
    expect(wrong.code === 0 && (await pages(app)).length === 3, 'a missing file opened a window');
    note(`second launches ended after ${plain.ms} and ${given.ms} ms, their windows are in the first process`);
  },

  async drop({ start, note }) {
    const folder = await freshFolder();
    const file = path.join(folder, 'gezogen ü.exe');
    await fs.copyFile(await pe(), file);
    const app = await start(await place(folder));
    await app.ready();
    const data = { items: [], files: [file], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await app.page.send('Input.dispatchDragEvent', { type, x: 230, y: 240, data });
    await analyze(app.page, path.basename(file));
    note('a dropped PE file opens');
  },

  async large({ start, note }) {
    const folder = await freshFolder();
    const file = path.join(folder, 'large.elf');
    // A real program with zeros behind it.
    await fs.copyFile(harbour, file);
    await fs.truncate(file, 500 * 2 ** 20);
    const app = await start(await place(folder), { args: [file] });
    await offered(app.page, 'large.elf');
    const shell = app.shellMemory();
    note(`the shell holds ${Math.round(shell / 2 ** 20)} MiB with a 500 MiB file handed over`);
    expect(shell < 300 * 2 ** 20, 'the shell copied the file');
    const begun = performance.now();
    await app.page.press('Analyze');
    await entered(app.page, 'large.elf', 90000);
    await until(async () => (await functionNames(app.page)).length > 3, 'functions', 60000);
    const { privateBytes } = app.memory();
    note(`open after ${((performance.now() - begun) / 1000).toFixed(1)} s, all processes ${Math.round(privateBytes / 2 ** 20)} MiB private, ${(await functionNames(app.page)).length} functions`);
    await app.page.screenshot('m2', 'large');
  },
});
