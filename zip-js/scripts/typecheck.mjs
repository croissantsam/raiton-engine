// Typechecks the TypeScript sources of zip-js.
//
// The sources under `src/` are real modules with `import` and `export`. The
// project's `tsconfig.json` includes them and `generated-types/*.d.ts`, so the
// checker runs directly on the project and reports diagnostics at the source
// file, line and column the caller edits. Browser declarations come from the
// pinned WebIDL in `tests/wpt/interfaces`, not from TypeScript's DOM library.
// `npm run lint` rejects the `any` keyword.
//
// Usage (in zip-js):
//   npm run typecheck                 every source file
//   npm run typecheck -- <substring>  only report files whose path matches, or
//                                     that belong to a bundle whose output
//                                     path matches

import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBundles } from './bundles.mjs';
import { ensureEditorTypes } from './editor-types.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configPath = join(root, 'tsconfig.json');
const filter = process.argv[2] ?? '';

ensureEditorTypes();

const binary = join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsrs.cmd' : 'tsrs',
);
const result = spawnSync(binary, ['--noEmit', '--fast', '-p', configPath, '--pretty', 'false'], {
  cwd: root,
  encoding: 'utf8',
});
if (result.error) {
  console.error(`tsrs: ${result.error.message}`);
  process.exit(1);
}

const bundleDirs =
  filter === ''
    ? []
    : loadBundles()
        .filter((bundle) => bundle.out.includes(filter))
        .map((bundle) => `${dirname(bundle.entry)}/`);

const diagnostics = parseDiagnostics(`${result.stdout}${result.stderr}`).filter((diagnostic) => {
  if (filter === '' || diagnostic.file === undefined) return true;
  const file = relative(root, resolve(root, diagnostic.file));
  return file.includes(filter) || bundleDirs.some((dir) => file.startsWith(dir));
});

for (const diagnostic of diagnostics) {
  if (diagnostic.file === undefined) {
    console.error(`typecheck: ${diagnostic.message}`);
    continue;
  }
  const file = relative(root, resolve(root, diagnostic.file));
  console.error(`${file}:${diagnostic.line}:${diagnostic.column} ${diagnostic.message}`);
}

if (diagnostics.length > 0) {
  console.error(`typecheck failed: ${diagnostics.length} errors`);
  process.exit(1);
}
console.log('typecheck passed');

function parseDiagnostics(output) {
  const diagnostics = [];
  let current = null;
  const location = /^(.*)\((\d+),(\d+)\): (?:error|warning|message|suggestion) TS\d+: (.*)$/;
  const global = /^(?:error|warning|message|suggestion) TS\d+: (.*)$/;
  for (const line of output.split('\n')) {
    const match = location.exec(line);
    if (match !== null) {
      current = {
        file: match[1],
        line: Number(match[2]),
        column: Number(match[3]),
        message: match[4],
      };
      diagnostics.push(current);
      continue;
    }
    if (current === null) {
      const globalMatch = global.exec(line);
      if (globalMatch !== null) {
        current = { file: undefined, line: 0, column: 0, message: globalMatch[1] };
        diagnostics.push(current);
      }
      continue;
    }
    if (line.trim() !== '') {
      current.message += `\n${line}`;
    }
  }
  return diagnostics;
}
