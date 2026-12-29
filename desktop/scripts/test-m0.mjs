// M0: node desktop/scripts/test-m0.mjs start|sample|signatures
import path from 'node:path';
import { App, freshFolder, later, place, until } from './driver.mjs';
import { decompile, functionNames, openFunction, openSample, pick, samples } from './work.mjs';

const checks = {
  async start() {
    const program = await place(await freshFolder());
    for (const round of [1, 2, 3]) {
      const app = await App.start(program);
      await app.ready();
      const usable = Math.round(performance.now() - app.started);
      // The page's own clock says how much of that was the page.
      const state = await app.page.run(() => ({ origin: location.origin, secure: isSecureContext, isolated: crossOriginIsolated, sab: typeof SharedArrayBuffer, painted: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1) }));
      console.log(`start ${round}: ${usable} ms`, JSON.stringify(state));
      if (round === 1) {
        await app.page.screenshot('m0', 'start');
        console.log('network:', await app.page.run(() => fetch('https://example.com/', { mode: 'no-cors' }).then(() => 'REACHED', error => 'blocked, ' + error.message)));
      }
      await app.stop();
    }
  },
  async sample() {
    const app = await App.start(await place(await freshFolder()));
    try {
      await app.ready();
      await app.page.kit();
      const start = performance.now();
      await openSample(app.page);
      console.log(`sample open with functions after ${Math.round(performance.now() - start)} ms:`, (await functionNames(app.page)).slice(0, 12).join(' '));
      await later(2000);
      const { processes, workingSet, privateBytes } = app.memory();
      console.log(`memory with the sample: ${processes} processes, working set ${Math.round(workingSet / 2 ** 20)} MiB, private ${Math.round(privateBytes / 2 ** 20)} MiB`);
      await openFunction(app.page, 'main');
      for (const engine of ['pdg', 'pdz']) {
        const { code, ms } = await decompile(app.page, engine);
        console.log(`${engine} in ${ms} ms, ${code.split('\n').length} rows:\n${code.slice(0, 500)}`);
        await app.page.screenshot('m0', engine);
      }
    } finally {
      await app.page.screenshot('m0', 'sample-end').catch(() => {});
      await app.stop();
    }
  },
  async signatures() {
    const file = path.join(await samples(), 'files', 'pe64.exe');
    const app = await App.start(await place(await freshFolder()));
    try {
      await app.ready();
      await app.page.kit();
      await pick(app.page, file);
      const held = await app.page.waitFor(async () => {
        const keys = await (await caches.open('rzweb-engine-data')).keys();
        return keys.length > 5 && !/Loading signatures/.test(document.body.innerText) && keys.length;
      }, 'signature files', 60000);
      await until(async () => (await functionNames(app.page)).length > 0, 'the functions');
      const text = await app.page.text();
      if (/Library functions may have no names/.test(text)) throw new Error('The page says that signatures are missing.');
      console.log(`signatures: ${held} data files loaded, ${(await functionNames(app.page)).length} functions`);
    } finally {
      await app.page.screenshot('m0', 'signatures').catch(() => {});
      await app.stop();
    }
  },
};
await checks[process.argv[2]]();
