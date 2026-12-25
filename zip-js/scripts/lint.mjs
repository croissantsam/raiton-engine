// Lints the TypeScript sources of zip-js with Oxc (oxlint) and its type-aware
// backend tsrs-lint.
//
// Every `.ts` file under `src/` is linted, so imports between modules are
// checked like any other TypeScript source. Diagnostics point at the file,
// line and column the caller edits. `--type-aware` lets type-aware lint rules
// run, and `--type-check` reports TypeScript errors from the same tsrs-lint
// pass.
//
// Usage (in zip-js):
//   npm run lint                 every source file
//   npm run lint -- <substring>  only files whose path matches, or that belong
//                                to a bundle whose output path matches

import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listTypeScriptFiles, loadBundles } from './bundles.mjs';
import { ensureEditorTypes } from './editor-types.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configPath = join(root, '.oxlintrc.json');
const filter = process.argv[2] ?? '';

let files = listTypeScriptFiles('src');
if (filter !== '') {
  const bundleDirs = loadBundles()
    .filter((bundle) => bundle.out.includes(filter))
    .map((bundle) => `${dirname(bundle.entry)}/`);
  files = files.filter(
    (file) => file.includes(filter) || bundleDirs.some((dir) => file.startsWith(dir)),
  );
}
const absoluteFiles = files.map((file) => join(root, file));
ensureEditorTypes();

const binary = join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'oxlint.cmd' : 'oxlint',
);
const result = spawnSync(
  binary,
  [
    '--config',
    configPath,
    '--format',
    'json',
    '--deny-warnings',
    '--type-aware',
    '--type-check',
    ...absoluteFiles,
  ],
  { cwd: root, encoding: 'utf8' },
);
if (result.error) {
  console.error(`oxlint: ${result.error.message}`);
  process.exit(1);
}

let diagnostics = [];
if (result.stdout.trim() !== '') {
  try {
    diagnostics = JSON.parse(result.stdout).diagnostics ?? [];
  } catch {
    process.stderr.write(result.stdout);
    process.stderr.write(result.stderr);
    process.exit(result.status ?? 1);
  }
}

for (const diagnostic of diagnostics) {
  const label = diagnostic.labels?.[0];
  const span = label?.span;
  const where = diagnostic.filename
    ? `${relative(root, diagnostic.filename)}:${span?.line ?? 1}:${span?.column ?? 1}`
    : 'oxlint';
  console.error(`${where} ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`);
  if (label?.label) console.error(`  ${label.label}`);
}

if (diagnostics.length > 0) {
  console.error(`lint failed: ${diagnostics.length} diagnostics in ${files.length} files`);
  process.exit(1);
}
console.log(`lint passed: ${files.length} files, no warnings or errors`);
