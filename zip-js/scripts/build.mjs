// Compiles the TypeScript module graphs of zip-js into native ES modules that
// `src/js_modules.rs` loads with V8 modules.
//
// Each bundle in `scripts/bundles.json` is one entry module of a single ES
// module graph. Shared modules are emitted once as chunks and imported by
// every entry that uses them. `src/generated/esm/` holds the chunks, and
// `src/generated/js_modules.rs` lists them for `include_str!`;
// `js_modules::run(scope, out)` runs one entry per realm.
//
// Modes (in zip-js):
//   npm run build   build the registry script
//   npm run dev     rebuild on every change under `src/` (Ctrl+C stops)
//   npm run check   fail if the registry script is missing or out of date
//
// Syntax errors in a bundle stop the build.

import { existsSync, mkdirSync, readFileSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bundleAll, manifestPath, root } from './bundles.mjs';
import { ensureEditorTypes } from './editor-types.mjs';
import { defaultInterfacesDir, webidlParserPath } from './webidl-dts.mjs';

/** Runs one pass in the given mode; returns true when the pass passed. */
async function run(mode) {
  let results;
  try {
    results = await bundleAll();
  } catch (error) {
    console.error(String(error));
    return false;
  }
  let ok = true;
  let changed = 0;
  for (const item of results) {
    const path = join(root, item.out);
    if (mode === 'check') {
      let current = null;
      try {
        current = readFileSync(path, 'utf8');
      } catch {
        // A missing output is reported as stale below.
      }
      if (current !== item.code) {
        ok = false;
        console.error(`${item.out}: out of date, run "npm run build"`);
      }
      continue;
    }
    let previous = null;
    try {
      previous = readFileSync(path, 'utf8');
    } catch {
      // The first build writes every file.
    }
    if (previous !== item.code) {
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, item.code, 'utf8');
      changed += 1;
    }
  }
  if (mode === 'check') {
    if (ok) console.log(`checked ${results.length} generated files, all up to date`);
  } else if (mode === 'watch') {
    console.log(ok ? `rebuilt, ${changed} files changed` : 'build failed');
  } else {
    if (ok) {
      console.log(`wrote ${results.length} generated files (${changed} changed)`);
    }
  }
  return ok;
}

const mode = process.argv.includes('--watch')
  ? 'watch'
  : process.argv.includes('--check')
    ? 'check'
    : 'build';

if (mode !== 'check') {
  ensureEditorTypes();
}

if (mode === 'watch') {
  process.on('SIGINT', () => {
    process.exit(0);
  });
  let running = false;
  const trigger = () => {
    if (running) return;
    running = true;
    setTimeout(async () => {
      try {
        ensureEditorTypes();
        await run('watch');
      } catch (error) {
        console.error(String(error));
      }
      running = false;
    }, 100);
  };
  const watchTargets = [
    { path: join(root, 'src'), recursive: true },
    { path: manifestPath },
    { path: defaultInterfacesDir, recursive: true },
    { path: webidlParserPath },
    { path: join(root, 'scripts', 'webidl-dts.mjs') },
    { path: join(root, 'scripts', 'webidl-supplement.d.ts') },
    { path: join(root, 'scripts', 'editor-types.mjs') },
  ];
  for (const target of watchTargets) {
    if (!existsSync(target.path)) continue;
    watch(target.path, target.recursive ? { recursive: true } : {}, trigger);
  }
  console.log('watching src/, WebIDL interfaces and generator scripts (Ctrl+C stops)');
} else {
  const ok = await run(mode);
  if (!ok) {
    process.exit(1);
  }
}
