const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
const { buildEnv } = require('./scripts/lib/build-env');

const STATIC = ['manifest.json', 'content.css', 'options', 'search', 'icons', 'fonts'];

/** Builds dist/. With `onRebuild`, also keeps it up to date and calls back after every change. */
async function build({ onRebuild } = {}) {
  fs.rmSync('dist', { recursive: true, force: true });
  const copy = (entry) => fs.cpSync(entry, path.join('dist', entry), { recursive: true });
  STATIC.forEach(copy);

  const shared = {
    bundle: true,
    outdir: 'dist',
    target: 'chrome133',
    sourcemap: Boolean(onRebuild),
    define: { 'process.env.TIDAL_CLIENT_ID': JSON.stringify(buildEnv().clientId) },
  };
  const contexts = await Promise.all([
    esbuild.context({
      ...shared,
      format: 'iife',
      entryPoints: { background: 'src/background.ts', content: 'src/content.ts', 'options/options': 'src/options/options.ts' },
    }),
    // A module, so the player can load on demand and use top-level await
    esbuild.context({
      ...shared,
      format: 'esm',
      splitting: true,
      chunkNames: 'search/[name]-[hash]',
      entryPoints: { 'search/search': 'src/search/search.ts' },
    }),
  ]);
  const rebuild = () => Promise.all(contexts.map((context) => context.rebuild()));

  await rebuild();
  if (!onRebuild) {
    await Promise.all(contexts.map((context) => context.dispose()));
    return;
  }

  let timer;
  for (const entry of ['src', ...STATIC]) {
    fs.watch(entry, { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          STATIC.forEach(copy);
          await rebuild();
          await onRebuild();
        } catch (err) {
          if (!err.errors) console.error(err); // esbuild already printed its own
        }
      }, 100);
    });
  }
}

module.exports = { build };

if (require.main === module) build().catch(() => process.exit(1));
