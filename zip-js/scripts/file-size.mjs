// Fails when a TypeScript source file has more than 1000 lines.
//
// `scripts/file-size-baseline.json` lists the files that were already over the
// limit when the rule started. Such a file may not grow, and its entry must be
// removed once the file is split under the limit. `generated-types/` is
// generated and is not checked here; the generator writes files under the
// limit on its own.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './bundles.mjs';

const LIMIT = 1000;
const baselinePath = join(root, 'scripts', 'file-size-baseline.json');

/** Counts the lines of `path`; a trailing newline does not add a line. */
function lineCount(path) {
  const text = readFileSync(path, 'utf8');
  if (text === '') return 0;
  const lines = text.split('\n');
  return lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
}

/** Lists the checked `.ts` files under `dir`, relative to the project root. */
function listFiles(dir) {
  const files = [];
  const walk = (current, prefix) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const relativePath = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(join(current, entry.name), relativePath);
      } else if (entry.name.endsWith('.ts')) {
        files.push(relativePath);
      }
    }
  };
  walk(join(root, dir), dir);
  return files.sort();
}

let baseline = {};
try {
  baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
} catch {
  // No baseline yet: every file must be under the limit.
}

const failures = [];
const checked = [...listFiles('src'), ...listFiles('scripts')];
for (const file of checked) {
  const lines = lineCount(join(root, file));
  const allowed = baseline[file];
  if (allowed !== undefined) {
    if (lines > allowed) {
      failures.push(`${file}: ${lines} lines, grew past the baseline of ${allowed}`);
    }
    if (lines <= LIMIT) {
      failures.push(`${file}: ${lines} lines, remove it from the baseline`);
    }
    continue;
  }
  if (lines > LIMIT) {
    failures.push(`${file}: ${lines} lines, split it under ${LIMIT}`);
  }
}

for (const file of Object.keys(baseline)) {
  if (!checked.includes(file)) {
    failures.push(`${file}: in the baseline but missing, remove the entry`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`file-size: ${failure}`);
  console.error(`file-size: ${failures.length} problems`);
  process.exit(1);
}
console.log(`file-size: ${checked.length} TypeScript files under ${LIMIT} lines (or at baseline)`);
