// M3: node desktop/scripts/test-m3.mjs [name ...]
// RZWEB_EARLIER_EXE names another build of the app for the check "builds".
import { execFileSync } from 'node:child_process';
import { randomFillSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { repo } from './common.mjs';
import { expect, freshFolder, later, place, suite, until } from './driver.mjs';
import { entered, functionNames, openSample } from './work.mjs';

const identifier = 'io.github.rzweb-desktop';

// The usual data folder, below a LOCALAPPDATA of this test.
async function usual(folder) {
  const local = path.join(folder, 'local');
  await fs.mkdir(local, { recursive: true });
  return { env: { LOCALAPPDATA: local }, data: path.join(local, identifier) };
}

const saved = page => page.waitFor(() => /\bsaved \d/.test(document.body.innerText), 'the saved project');

// Closes the window as a user does and waits for the end of the app.
async function quit(app) {
  const [title] = (await app.titles()).filter(text => text.includes('RzWeb Desktop'));
  await app.closeWindow(title);
  const code = await Promise.race([app.exited, later(10000).then(() => 'still running')]);
  expect(code === 0, `closing: ${code}, dialogs ${JSON.stringify(await app.dialogs().catch(() => []))}`);
}

const listed = (page, name) => page.waitFor(name => !!document.querySelector(`[aria-label="Organize ${name}"]`), `${name} in the library`, 15000, name);

async function resume(page, name) {
  await listed(page, name);
  await page.run(name => document.querySelector(`[aria-label="Organize ${name}"]`).closest('li, tr').querySelector('button').click(), name);
  await entered(page, name);
}

// Opens the sample in one copy of the app and finds the project in another.
async function carryOver({ start }, from, to, options) {
  const first = await start(from, options);
  await first.ready();
  await openSample(first.page);
  await saved(first.page);
  await quit(first);
  const second = await start(to, options);
  await second.ready();
  await resume(second.page, 'harbour');
  await until(async () => (await functionNames(second.page)).length === 19, 'the functions of the project');
  await quit(second);
}

await suite('m3', {
  async moved(tools) {
    const folder = await freshFolder();
    const options = await usual(folder);
    const places = [path.join(folder, 'one'), path.join(folder, 'two é')];
    for (const place of places) await fs.mkdir(place);
    const [from, to] = await Promise.all(places.map(folder => place(folder, { portable: false })));
    await carryOver(tools, from, to, options);
    expect(!existsSync(path.join(places[0], 'RzWebDesktop-data')), 'data beside the program');
    tools.note('a project survives a restart with the program in another folder');
  },

  async builds(tools) {
    const earlier = process.env.RZWEB_EARLIER_EXE;
    if (!earlier) return tools.note('SKIPPED, RZWEB_EARLIER_EXE is not set');
    const folder = await freshFolder();
    const options = await usual(folder);
    const old = path.join(folder, 'old');
    await fs.mkdir(old);
    await carryOver(tools, await place(old, { portable: false, exe: earlier }), await place(folder, { portable: false }), options);
    tools.note('a project of another build opens: ' + earlier);
  },

  async portable(tools) {
    const folder = await freshFolder();
    const { env } = await usual(folder);
    const stick = path.join(folder, 'stick'), other = path.join(folder, 'other stick');
    await fs.mkdir(stick);
    const first = await tools.start(await place(stick), { env });
    await first.ready();
    await openSample(first.page);
    await saved(first.page);
    await quit(first);
    // WebView2's processes let go of the folder a moment later.
    await until(() => fs.rename(stick, other).then(() => true), 'the moved folder', 15000);
    const second = await tools.start(path.join(other, 'RzWeb Desktop.exe'), { env });
    await second.ready();
    await resume(second.page, 'harbour');
    expect(!existsSync(path.join(env.LOCALAPPDATA, identifier)), 'portable mode wrote to the user profile');
    tools.note('the project moves along with the portable folder, nothing goes to the user profile');
  },

  async readonly({ start, note }) {
    const folder = await freshFolder();
    const { env } = await usual(folder);
    const locked = path.join(folder, 'locked');
    await fs.mkdir(locked);
    const program = await place(locked);
    const user = os.userInfo().username;
    execFileSync('icacls', [locked, '/deny', `${user}:(WD,AD)`], { stdio: 'ignore' });
    try {
      const app = await start(program, { page: false, env });
      const { text } = await app.dialog('could not start');
      note(text.replace(/\s+/g, ' '));
      expect(text.includes('Portable mode is on'), 'the message does not name portable mode');
      await app.answer(1);
      expect(await app.exited === 1, 'exit code ' + app.code);
      expect(!existsSync(path.join(env.LOCALAPPDATA, identifier)), 'it switched to the user profile');
    } finally {
      execFileSync('icacls', [locked, '/remove:d', user], { stdio: 'ignore' });
    }
  },

  async closing({ start, note }) {
    const app = await start(await place(await freshFolder()));
    await app.ready();
    // A private workspace is never stored, so upstream warns about it.
    await app.page.run(() => document.querySelector('input[type=checkbox]').click());
    await openSample(app.page);
    const title = (await app.titles()).find(text => text.includes('RzWeb Desktop'));
    await app.closeWindow(title);
    const { text } = await app.dialog('not saved', 10000);
    note(text);
    await app.answer(7);
    await until(async () => !(await app.dialogs()).length, 'the closed question');
    expect((await functionNames(app.page)).length === 19, 'the work is gone after No');
    await app.closeWindow(title);
    await app.dialog('not saved', 10000);
    await app.answer(6);
    expect(await Promise.race([app.exited, later(10000)]) === 0, 'it did not close after Yes');
    note('No keeps the work, Yes closes');
  },

  async hanging({ start, note }) {
    const app = await start(await place(await freshFolder()));
    await app.ready();
    const title = (await app.titles()).find(text => text.includes('RzWeb Desktop'));
    app.page.run(() => { for (;;); }).catch(() => {});
    await later(300);
    await app.closeWindow(title);
    const { text } = await app.dialog('does not answer', 15000);
    await app.answer(6);
    expect(await Promise.race([app.exited, later(10000)]) === 0, 'it did not close');
    note(`a page that hangs can be closed: "${text}"`);
  },

  async large({ start, note }) {
    const folder = await freshFolder();
    const options = await usual(folder);
    const program = await place(folder, { portable: false });
    // A real program, and behind it bytes that do not compress.
    const file = path.join(folder, 'big.elf');
    const sample = await fs.readFile(path.join(repo, 'samples', 'harbour.elf'));
    const rest = randomFillSync(Buffer.alloc(150 * 2 ** 20));
    await fs.writeFile(file, Buffer.concat([sample, rest]));
    const { size } = await fs.stat(file);
    const first = await start(program, { ...options, args: [file] });
    await first.page.press('Analyze', 20000);
    await entered(first.page, 'big.elf');
    await until(async () => (await functionNames(first.page)).length > 3, 'functions');
    await saved(first.page);
    await quit(first);

    const second = await start(program, options);
    await second.ready();
    await resume(second.page, 'big.elf');
    await second.page.kit();
    for (const [command, name] of [['Save binary', 'copy.elf'], ['Save project', 'copy.rzwebprj']]) {
      await second.page.run(command => window.kit.command(command), command);
      await second.dialog('Save as', 40000);
      const target = path.join(folder, name);
      await second.answer(1, target);
      const written = await until(() => fs.stat(target).then(stat => stat.size >= size * 0.99 && stat.size), 'the file of ' + command, 40000);
      if (name === 'copy.elf') expect((await fs.readFile(target)).equals(await fs.readFile(file)), 'the saved binary differs');
      note(`${command}: ${written} bytes from a file of ${size}`);
    }
    note('kept over a restart, and the saved binary is identical');
  },
});
