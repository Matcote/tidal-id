#!/usr/bin/env node
// Builds dist/, opens Chrome with the extension loaded, and reloads both on every change.
// Usage: npm run dev [-- https://page-to-open]

const { spawn } = require('child_process');
const path = require('path');
const { build } = require('../build');

const CHROME = process.env.CHROME_PATH || {
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  win32: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
}[process.platform] || 'google-chrome';
const root = path.resolve(__dirname, '..');
process.chdir(root);

/** Starts Chrome and returns a function that sends it DevTools commands. */
function openChrome(url) {
  const chrome = spawn(CHROME, [
    `--user-data-dir=${path.join(root, '.tidl-chrome-profile')}`,
    '--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging', // Chrome no longer accepts --load-extension
    '--no-first-run',
    '--no-default-browser-check',
    url,
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  chrome.on('error', (err) => {
    console.error(`[dev] Could not start Chrome. Set CHROME_PATH. ${err.message}`);
    process.exit(1);
  });
  chrome.on('exit', () => process.exit());
  process.on('exit', () => chrome.kill());

  const [, , , input, output] = chrome.stdio;
  const pending = new Map();
  let buffer = '';
  let lastId = 0;
  output.setEncoding('utf8').on('data', (chunk) => {
    const messages = (buffer + chunk).split('\0');
    buffer = messages.pop();
    for (const { id, result, error } of messages.map((message) => JSON.parse(message))) {
      if (error) pending.get(id)?.reject(new Error(error.message));
      else pending.get(id)?.resolve(result);
      pending.delete(id);
    }
  });
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++lastId, { resolve, reject });
    input.write(`${JSON.stringify({ id: lastId, method, params, sessionId })}\0`);
  });
}

async function main() {
  let send;
  const loadExtension = () => send('Extensions.loadUnpacked', { path: path.join(root, 'dist') });

  await build({
    async onRebuild() {
      if (!send) return;
      await loadExtension();
      const { targetInfos } = await send('Target.getTargets');
      for (const { targetId } of targetInfos.filter(({ type, url }) => type === 'page' && url.startsWith('http'))) {
        const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
        await send('Page.reload', {}, sessionId);
        await send('Target.detachFromTarget', { sessionId });
      }
      console.log('[dev] Reloaded.');
    },
  });

  send = openChrome('about:blank');
  const { id } = await loadExtension();
  await send('Target.createTarget', { url: process.argv[2] || 'https://example.com/' });
  console.log(`[dev] Loaded extension ${id}. Watching for changes.`);
}

process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));
main().catch((err) => {
  console.error('[dev]', err);
  process.exit(1);
});
