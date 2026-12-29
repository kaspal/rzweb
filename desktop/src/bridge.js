// Runs before the page. Gives it the file of the launch the way an installed web app gets one:
// a read-only handle to that one file, which the shell sends with a message.
(() => {
  const waiting = [];
  let take;
  const give = () => { while (take && waiting.length) take({ files: [waiting.shift()] }); };
  Object.defineProperty(window, 'launchQueue', { value: { setConsumer(consumer) { take = consumer; give(); } } });
  // The shell opens the app's own texts in a window that the page does not hold.
  // Without an answer here the page would offer the same text as a download.
  const { open } = window;
  window.open = (address, ...rest) => {
    const opened = open.call(window, address, ...rest);
    return opened ?? (new URL(address, location.href).origin === location.origin ? { closed: false } : null);
  };
  window.chrome?.webview?.addEventListener('message', event => {
    const [handle] = event.additionalObjects ?? [];
    if (event.data !== 'launch-file' || !handle) return;
    waiting.push(handle);
    give();
  });
})();
