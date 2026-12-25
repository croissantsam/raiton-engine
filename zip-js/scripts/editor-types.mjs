// Writes the declarations an editor or language server needs for the
// TypeScript sources: the WebIDL browser types from the pinned WPT interfaces
// and the `__zip*` host bridges. The output lives in `generated-types/`, which
// is ignored by Git and listed in `tsconfig.json`.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listTypeScriptFiles } from './bundles.mjs';
import {
  defaultInterfacesDir,
  generateWebIDLDeclarationFiles,
  webidlParserPath,
} from './webidl-dts.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = join(root, 'generated-types');
const hostGlobalsPath = join(outputDir, 'host-globals.d.ts');
const legacyWebidlPath = join(outputDir, 'webidl.d.ts');

/** Returns true when the generated declarations are already on disk. */
export function editorTypesPresent() {
  if (!existsSync(hostGlobalsPath)) return false;
  const webidl = readWebidlFiles();
  return webidl.length > 0 && webidl.every((name) => existsSync(join(outputDir, name)));
}

/** Returns true when an input is newer than the generated declarations. */
export function editorTypesStale() {
  if (!editorTypesPresent()) return true;
  const newestInput = newestMtime(inputFiles());
  const outputs = [hostGlobalsPath, ...readWebidlFiles().map((name) => join(outputDir, name))];
  const oldestOutput = Math.min(...outputs.map((path) => statSync(path).mtimeMs));
  return newestInput > oldestOutput;
}

/** Regenerates the editor declarations from the sources and WebIDL files. */
export function writeEditorTypes() {
  const hostNames = new Set();
  for (const file of listTypeScriptFiles('src')) {
    const text = readFileSync(join(root, file), 'utf8');
    for (const match of text.matchAll(/\b__zip[A-Za-z0-9_]*/g)) {
      hostNames.add(match[0]);
    }
  }
  const allGlobals = [...hostNames]
    .sort()
    .map((name) => `declare var ${name}: (...args: unknown[]) => unknown;`)
    .join('\n');
  mkdirSync(outputDir, { recursive: true });
  for (const name of readWebidlFiles()) {
    unlinkSync(join(outputDir, name));
  }
  if (existsSync(legacyWebidlPath)) {
    unlinkSync(legacyWebidlPath);
  }
  const files = generateWebIDLDeclarationFiles();
  files.forEach((text, index) => {
    const name = `webidl-${String(index + 1).padStart(2, '0')}.d.ts`;
    writeFileSync(join(outputDir, name), text, 'utf8');
  });
  writeFileSync(hostGlobalsPath, allGlobals, 'utf8');
}

/** Writes the editor declarations only when they are missing or stale. */
export function ensureEditorTypes() {
  if (editorTypesStale()) writeEditorTypes();
}

function readWebidlFiles() {
  try {
    return readdirSync(outputDir)
      .filter((name) => /^webidl-\d+\.d\.ts$/.test(name))
      .sort();
  } catch {
    return [];
  }
}

function inputFiles() {
  const files = [
    join(root, 'scripts', 'editor-types.mjs'),
    join(root, 'scripts', 'webidl-dts.mjs'),
    join(root, 'scripts', 'webidl-supplement.d.ts'),
    webidlParserPath,
  ];
  for (const file of listTypeScriptFiles('src')) {
    files.push(join(root, file));
  }
  try {
    for (const name of readdirSync(defaultInterfacesDir)) {
      if (name.endsWith('.idl')) files.push(join(defaultInterfacesDir, name));
    }
  } catch {
    // A missing WPT checkout makes writeEditorTypes fail with the real error.
  }
  return files;
}

function newestMtime(files) {
  let newest = 0;
  for (const path of files) {
    try {
      const time = statSync(path).mtimeMs;
      if (time > newest) newest = time;
    } catch {
      // Ignore optional inputs that are absent.
    }
  }
  return newest;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeEditorTypes();
  console.log('wrote generated-types/');
}
