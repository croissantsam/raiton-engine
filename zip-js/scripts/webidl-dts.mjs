// Generates TypeScript declarations from the WPT WebIDL files.
//
// The normative source is `tests/wpt/interfaces/*.idl` (pinned upstream,
// read-only), parsed with the `webidl2` copy that ships with WPT. The output
// replaces TypeScript's `lib.dom.d.ts`, so the types that `npm run typecheck`
// checks against come from the same specifications as the conformance suite.
//
// A few names that the DOM library adds but WebIDL does not model are
// supplemented at the end (see SUPPLEMENT). Unknown identifiers fall back to
// `unknown` with a comment, so a new WPT file never breaks the build silently.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const defaultInterfacesDir = resolve(root, '../../../tests/wpt/interfaces');
export const webidlParserPath = resolve(root, '../../../tests/wpt/resources/webidl2/lib/webidl2.js');

const PRIMITIVES = {
  boolean: 'boolean',
  byte: 'number',
  octet: 'number',
  short: 'number',
  'unsigned short': 'number',
  long: 'number',
  'unsigned long': 'number',
  'long long': 'number',
  'unsigned long long': 'number',
  float: 'number',
  'unrestricted float': 'number',
  double: 'number',
  'unrestricted double': 'number',
  bigint: 'bigint',
  DOMString: 'string',
  ByteString: 'string',
  USVString: 'string',
  CSSOMString: 'string',
  undefined: 'undefined',
  void: 'void',
  any: 'any',
  object: 'object',
  symbol: 'symbol',
};

// Names that TypeScript's built-in ES libraries already declare. A WebIDL type
// that matches one of these is left as-is instead of being reported missing.
const BUILTIN_TYPES = new Set([
  'ArrayBuffer',
  'SharedArrayBuffer',
  'DataView',
  'ArrayBufferView',
  'ArrayBufferLike',
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float16Array',
  'Float32Array',
  'Float64Array',
  'BigInt64Array',
  'BigUint64Array',
  'Promise',
  'Record',
  'Iterable',
  'AsyncIterable',
  'Array',
  'String',
  'Number',
  'Boolean',
  'BigInt',
  'Symbol',
  'Object',
  'Function',
  'Date',
  'RegExp',
  'Error',
  'TypeError',
  'RangeError',
]);

// Identifiers that WebIDL uses but no file in `tests/wpt/interfaces` declares.
const TYPE_FALLBACKS = {
  WindowProxy: null, // emitted as an interface below
  SVGRect: 'DOMRect',
  SVGMatrix: 'DOMMatrix',
  SVGPoint: 'DOMPoint',
  Observer: 'unknown',
  Ads: 'unknown',
  AuctionAdConfig: 'unknown',
};

// Trusted Types appear in HTML IDL unions around DOMString. TypeScript's DOM
// library types those attributes as plain string, so the union keeps the
// string part and drops the object alternative.
const TRUSTED_STRING_TYPES = new Set([
  'TrustedHTML',
  'TrustedScript',
  'TrustedScriptURL',
  'TrustedType',
]);

const supplementPath = resolve(dirname(fileURLToPath(import.meta.url)), 'webidl-supplement.d.ts');

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RESERVED = new Set([
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'as',
  'implements',
  'interface',
  'let',
  'package',
  'private',
  'protected',
  'public',
  'static',
  'yield',
  'await',
  'arguments',
  'eval',
]);

function hasExtAttrs(extAttrs, name) {
  return (extAttrs ?? []).some((a) => a.name === name);
}

function extAttr(extAttrs, name) {
  return (extAttrs ?? []).find((a) => a.name === name);
}

function memberName(name) {
  return IDENTIFIER.test(name) ? name : JSON.stringify(name);
}

function paramName(name, index, used) {
  let result = name;
  if (
    typeof result !== 'string' ||
    !IDENTIFIER.test(result) ||
    RESERVED.has(result) ||
    used.has(result)
  ) {
    result = `arg${index}`;
    let suffix = index;
    while (used.has(result)) {
      suffix += 1;
      result = `arg${suffix}`;
    }
  }
  used.add(result);
  return result;
}

function constType(constant) {
  const value = constant.value;
  if (!value) return 'unknown';
  if (value.type === 'boolean') return value.value ? 'true' : 'false';
  if (value.type === 'string') return JSON.stringify(value.value);
  if (value.type === 'number') {
    const text = String(value.value);
    if (/^-?\d+(\.\d+)?$/.test(text) && !Number.isNaN(Number(text))) {
      return text;
    }
    return 'number';
  }
  return 'number';
}

/** Builds the model of every WebIDL declaration in the interfaces folder. */
function buildModel(interfacesDir, parserPath) {
  const require = createRequire(import.meta.url);
  const WebIDL2 = require(parserPath);
  const files = readdirSync(interfacesDir)
    .filter((name) => name.endsWith('.idl'))
    .map((name) => ({ name, rank: name.includes('.tentative.') ? 1 : 0 }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));

  const maps = {
    interface: new Map(),
    'interface mixin': new Map(),
    dictionary: new Map(),
    enum: new Map(),
    typedef: new Map(),
    callback: new Map(),
    'callback interface': new Map(),
    namespace: new Map(),
  };
  const includes = [];
  const partials = [];

  for (const file of files) {
    const ast = WebIDL2.parse(readFileSync(join(interfacesDir, file.name), 'utf8'));
    for (const decl of ast) {
      if (decl.type === 'includes') {
        includes.push({ target: decl.target, mixin: decl.includes });
        continue;
      }
      const bucket = maps[decl.type];
      if (!bucket) continue;
      if (decl.partial) {
        partials.push({ decl, rank: file.rank });
        continue;
      }
      // A tentative file that repeats a declaration from an earlier file is
      // dropped, so the pinned specification version wins.
      if (!bucket.has(decl.name)) {
        bucket.set(decl.name, {
          decl,
          rank: file.rank,
          members: [...(decl.members ?? [])],
          extAttrs: [...(decl.extAttrs ?? [])],
        });
      }
    }
  }

  for (const { decl } of partials) {
    const bucket = maps[decl.type];
    const entry = bucket.get(decl.name);
    if (entry) {
      entry.members.push(...(decl.members ?? []));
      entry.extAttrs.push(...(decl.extAttrs ?? []));
    } else {
      bucket.set(decl.name, {
        decl,
        rank: 1,
        members: [...(decl.members ?? [])],
        extAttrs: [...(decl.extAttrs ?? [])],
      });
    }
  }

  // `A includes M` copies the mixin members into the interface.
  for (const { target, mixin } of includes) {
    const iface = maps.interface.get(target);
    const source = maps['interface mixin'].get(mixin);
    if (!iface || !source) continue;
    iface.members.push(...source.members);
  }

  const model = {
    interfaces: maps['interface'],
    callbackInterfaces: maps['callback interface'],
    mixins: maps['interface mixin'],
    dictionaries: maps.dictionary,
    enums: maps.enum,
    typedefs: maps.typedef,
    callbacks: maps.callback,
    namespaces: maps.namespace,
    parser: WebIDL2,
  };
  return model;
}

/**
 * Splits one oversized `interface` declaration into several merged
 * declarations of the same name, each under `limit` lines. Other top-level
 * declarations are kept whole.
 */
function splitInterface(chunk, limit) {
  const lines = chunk.split('\n');
  if (lines.length <= limit) return [chunk];
  const header = lines[0];
  if (!/^interface [A-Za-z0-9_$]+[^{]*\{$/.test(header)) return [chunk];
  const end = lines.indexOf('}');
  if (end === -1) return [chunk];
  const body = lines.slice(1, end);
  const size = Math.max(1, limit - 2);
  const pieces = [];
  for (let index = 0; index < body.length; index += size) {
    pieces.push(`${header}\n${body.slice(index, index + size).join('\n')}\n}`);
  }
  const rest = lines
    .slice(end + 1)
    .join('\n')
    .trim();
  if (rest === '') return pieces;
  return [...pieces, ...splitInterface(rest, limit)];
}

/** Splits top-level declarations into files of at most `limit` lines. */
export function splitDeclarationFiles(output, limit = 900) {
  const files = [];
  let current = [];
  let lines = 0;
  for (const original of output) {
    for (const chunk of splitInterface(original, limit)) {
      const chunkLines = chunk.split('\n').length;
      if (current.length > 0 && lines + chunkLines > limit) {
        files.push(`${current.join('\n')}\n`);
        current = [];
        lines = 0;
      }
      current.push(chunk);
      lines += chunkLines;
    }
  }
  if (current.length > 0) files.push(`${current.join('\n')}\n`);
  return files;
}

/** Generates the global `.d.ts` text from a WebIDL interfaces folder. */
export function generateWebIDLDeclarations(
  interfacesDir = defaultInterfacesDir,
  parserPath = webidlParserPath,
) {
  return generateWebIDLDeclarationFiles(interfacesDir, parserPath).join('\n');
}

/**
 * Generates the global `.d.ts` files from a WebIDL interfaces folder. Each
 * file stays under 1000 lines and holds whole top-level declarations.
 */
export function generateWebIDLDeclarationFiles(
  interfacesDir = defaultInterfacesDir,
  parserPath = webidlParserPath,
) {
  const model = buildModel(interfacesDir, parserPath);

  function tsType(node) {
    if (!node) return 'unknown';
    let text;
    if (node.generic) {
      const nodes = Array.isArray(node.idlType) ? node.idlType : [node.idlType];
      const args = nodes.map(tsType);
      switch (node.generic) {
        case 'sequence':
          text = arrayType(node.idlType[0]);
          break;
        case 'FrozenArray':
          text = `ReadonlyArray<${tsType(node.idlType[0])}>`;
          break;
        case 'ObservableArray':
          text = arrayType(node.idlType[0]);
          break;
        case 'Promise':
          text = `Promise<${args.join(', ')}>`;
          break;
        case 'record':
          text = `Record<${args.join(', ')}>`;
          break;
        case 'async_sequence':
          text = `AsyncIterable<${args[0]}>`;
          break;
        default:
          text = args.length === 0 ? 'unknown' : `${node.generic}<${args.join(', ')}>`;
      }
    } else if (node.union || Array.isArray(node.idlType)) {
      const nodes = Array.isArray(node.idlType) ? node.idlType : [node];
      const mapped = nodes.map(tsType);
      const filtered = mapped.filter((part) => !TRUSTED_STRING_TYPES.has(part));
      const parts = [...new Set(filtered.length > 0 ? filtered : ['string'])];
      text = parts.length === 1 ? parts[0] : parts.join(' | ');
    } else if (typeof node.idlType === 'string') {
      text = PRIMITIVES[node.idlType] ?? node.idlType;
    } else if (node.idlType) {
      text = tsType(node.idlType);
    } else {
      text = 'unknown';
    }
    if (node.nullable) {
      text = text.includes(' | ') ? `${text} | null` : `${text} | null`;
    }
    return text;
  }

  function arrayType(node) {
    const text = tsType(node);
    return node.union || node.nullable || node.generic === 'sequence' ? `(${text})[]` : `${text}[]`;
  }

  function params(args) {
    const list = args ?? [];
    const used = new Set();
    return list
      .map((arg, index) => {
        const name = paramName(arg.name, index, used);
        let type = tsType(arg.idlType);
        if (hasExtAttrs(arg.extAttrs, 'LegacyNullToEmptyString') && !type.includes('null')) {
          type = `${type} | null`;
        }
        if (arg.variadic) return `...${name}: ${arrayType(arg.idlType)}`;
        if (arg.optional) {
          const requiredLater = list
            .slice(index + 1)
            .some((later) => !later.optional && !later.variadic);
          if (requiredLater) return `${name}: ${type} | undefined`;
          return `${name}?: ${type}`;
        }
        return `${name}: ${type}`;
      })
      .join(', ');
  }

  function returnType(node) {
    const type = tsType(node);
    return type === 'undefined' ? 'void' : type;
  }

  function signature(decl, name, returnOverride) {
    const result = returnOverride ?? returnType(decl.idlType);
    return `${memberName(name)}(${params(decl.arguments)}): ${result};`;
  }

  // Collects the attributes and operation return types of every ancestor
  // interface, so an override that differs from the base can be widened to
  // `any` (as TypeScript's DOM library does for BeforeUnloadEvent, SVGElement,
  // HTMLFormControlsCollection and HTMLScriptElement).
  function inheritedInfo(entry) {
    const attrs = new Map();
    const returns = new Map();
    const visited = new Set();
    let base = entry.decl.inheritance;
    while (base && model.interfaces.has(base) && !visited.has(base)) {
      visited.add(base);
      const ancestor = model.interfaces.get(base);
      for (const member of ancestor.members) {
        if (member.type === 'attribute' && member.special !== 'static') {
          if (!attrs.has(member.name)) attrs.set(member.name, tsType(member.idlType));
        } else if (
          member.type === 'operation' &&
          member.special !== 'static' &&
          member.name &&
          !returns.has(member.name)
        ) {
          returns.set(member.name, returnType(member.idlType));
        }
      }
      base = ancestor.decl.inheritance;
    }
    return { attrs, returns };
  }

  function nonNull(type) {
    return type.replace(/\s*\|\s*null$/, '');
  }

  function indexKeyType(arg) {
    const base = arg?.idlType?.idlType;
    if (typeof base === 'string' && PRIMITIVES[base] === 'string') return 'string';
    if (typeof base === 'string' && PRIMITIVES[base] === 'number') return 'number';
    return 'number';
  }

  function iterableMembers(member, lines, parent) {
    const nodes = member.idlType;
    const async = member.async === true;
    const pair = nodes.length === 2;
    const value = tsType(nodes[pair ? 1 : 0]);
    const key = pair ? tsType(nodes[0]) : 'number';
    const entry = pair ? `[${key}, ${value}]` : value;
    const iterator = async ? 'AsyncIterableIterator' : 'IterableIterator';
    const symbol = async ? 'Symbol.asyncIterator' : 'Symbol.iterator';
    if (async) {
      lines.push(`[${symbol}](): ${iterator}<${entry}>;`);
      lines.push(`entries(): ${iterator}<${entry}>;`);
      lines.push(`keys(): ${iterator}<${key}>;`);
      lines.push(`values(): ${iterator}<${value}>;`);
      return;
    }
    lines.push(`[${symbol}](): ${iterator}<${entry}>;`);
    lines.push(`entries(): ${iterator}<${entry}>;`);
    lines.push(`keys(): ${iterator}<${key}>;`);
    lines.push(`values(): ${iterator}<${value}>;`);
    lines.push(
      `forEach(callbackfn: (value: ${value}, key: ${key}, parent: ${parent}) => void, thisArg?: any): void;`,
    );
  }

  function maplikeMembers(member, lines, parent) {
    const nodes = member.idlType;
    const async = member.async === true;
    const key = tsType(nodes[0]);
    const value = tsType(nodes[1]);
    const iterator = async ? 'AsyncIterableIterator' : 'IterableIterator';
    lines.push(`readonly size: number;`);
    lines.push(`get(key: ${key}): ${value} | undefined;`);
    lines.push(`has(key: ${key}): boolean;`);
    lines.push(`entries(): ${iterator}<[${key}, ${value}]>;`);
    lines.push(`keys(): ${iterator}<${key}>;`);
    lines.push(`values(): ${iterator}<${value}>;`);
    lines.push(
      `forEach(callbackfn: (value: ${value}, key: ${key}, parent: ${parent}) => void, thisArg?: any): void;`,
    );
    lines.push(`[Symbol.iterator](): ${iterator}<[${key}, ${value}]>;`);
    if (!member.readonly) {
      lines.push(`set(key: ${key}, value: ${value}): this;`);
      lines.push(`delete(key: ${key}): boolean;`);
      lines.push(`clear(): void;`);
    }
  }

  function setlikeMembers(member, lines, parent) {
    const nodes = member.idlType;
    const async = member.async === true;
    const value = tsType(nodes[0]);
    const iterator = async ? 'AsyncIterableIterator' : 'IterableIterator';
    lines.push(`readonly size: number;`);
    lines.push(`has(value: ${value}): boolean;`);
    lines.push(`entries(): ${iterator}<[${value}, ${value}]>;`);
    lines.push(`keys(): ${iterator}<${value}>;`);
    lines.push(`values(): ${iterator}<${value}>;`);
    lines.push(
      `forEach(callbackfn: (value: ${value}, value2: ${value}, parent: ${parent}) => void, thisArg?: any): void;`,
    );
    lines.push(`[Symbol.iterator](): ${iterator}<${value}>;`);
    if (!member.readonly) {
      lines.push(`add(value: ${value}): this;`);
      lines.push(`delete(value: ${value}): boolean;`);
      lines.push(`clear(): void;`);
    }
  }

  function constMember(member) {
    return `readonly ${memberName(member.name)}: ${constType(member)};`;
  }

  function attributeMember(member) {
    const putForwards = hasExtAttrs(member.extAttrs, 'PutForwards');
    const readonly = member.readonly && !putForwards ? 'readonly ' : '';
    return `${readonly}${memberName(member.name)}: ${tsType(member.idlType)};`;
  }

  function interfaceStatics(entry) {
    const lines = [];
    for (const member of entry.members) {
      if (member.type === 'const') {
        lines.push(constMember(member));
      } else if (member.type === 'attribute' && member.special === 'static') {
        lines.push(attributeMember(member));
      } else if (member.type === 'operation' && member.special === 'static') {
        lines.push(signature(member, member.name));
      }
    }
    return lines;
  }

  function interfaceMembers(entry, inherited) {
    const lines = [];
    const getters = [];
    const setters = [];
    const baseReturn = (member) => {
      if (entry.decl.name === 'Window' && member.name === 'getComputedStyle') {
        return 'CSSStyleDeclaration';
      }
      return returnType(member.idlType);
    };
    const methodReturn = (member) => {
      if (
        member.name &&
        inherited.returns.has(member.name) &&
        inherited.returns.get(member.name) !== baseReturn(member)
      ) {
        return 'any';
      }
      const base = baseReturn(member);
      return base === returnType(member.idlType) ? undefined : base;
    };
    for (const member of entry.members) {
      if (member.type === 'constructor') continue;
      if (member.type === 'attribute') {
        if (member.special === 'static') continue;
        let type = tsType(member.idlType);
        if (entry.decl.name === 'Node' && member.name === 'ownerDocument') {
          // TypeScript's DOM library keeps ownerDocument non-null.
          type = nonNull(type);
        }
        const declaredType = tsType(member.idlType);
        const override =
          inherited.attrs.has(member.name) && inherited.attrs.get(member.name) !== declaredType;
        if (override) {
          const putForwards = hasExtAttrs(member.extAttrs, 'PutForwards');
          const readonly = member.readonly && !putForwards ? 'readonly ' : '';
          lines.push(`${readonly}${memberName(member.name)}: any;`);
        } else {
          const putForwards = hasExtAttrs(member.extAttrs, 'PutForwards');
          const readonly = member.readonly && !putForwards ? 'readonly ' : '';
          lines.push(`${readonly}${memberName(member.name)}: ${type};`);
        }
        if (member.special === 'stringifier') lines.push('toString(): string;');
      } else if (member.type === 'operation') {
        if (member.special === 'static') continue;
        if (member.special === 'getter') {
          getters.push(member);
          if (member.name) lines.push(signature(member, member.name, methodReturn(member)));
        } else if (member.special === 'setter') {
          setters.push(member);
          if (member.name) lines.push(signature(member, member.name, methodReturn(member)));
        } else if (member.special === 'deleter') {
          if (member.name) lines.push(signature(member, member.name, methodReturn(member)));
        } else if (member.special === 'stringifier') {
          lines.push(
            member.name
              ? signature(member, member.name, methodReturn(member))
              : 'toString(): string;',
          );
        } else if (member.special === 'legacycaller' || !member.name) {
          lines.push(`(${params(member.arguments)}): ${returnType(member.idlType)};`);
        } else {
          lines.push(signature(member, member.name, methodReturn(member)));
        }
      } else if (member.type === 'const') {
        lines.push(constMember(member));
      } else if (member.type === 'iterable' || member.type === 'async_iterable') {
        iterableMembers(member, lines, entry.decl.name);
      } else if (member.type === 'maplike') {
        maplikeMembers(member, lines, entry.decl.name);
      } else if (member.type === 'setlike') {
        setlikeMembers(member, lines, entry.decl.name);
      }
    }
    const seen = new Set();
    const indexLine = (key, value) =>
      key === 'string' ? `[index: string]: any;` : `[index: ${key}]: ${value};`;
    for (const getter of getters) {
      const arg = getter.arguments?.[0];
      const key = indexKeyType(arg);
      const value = nonNull(tsType(getter.idlType));
      const line = indexLine(key, value);
      if (!seen.has(line)) {
        seen.add(line);
        lines.push(line);
      }
    }
    if (getters.length === 0) {
      for (const setter of setters) {
        const args = setter.arguments ?? [];
        const key = indexKeyType(args[0]);
        const value = tsType(args[1]?.idlType);
        const line = indexLine(key, value);
        if (!seen.has(line)) {
          seen.add(line);
          lines.push(line);
        }
      }
    }
    // Partial interfaces or mixins from different specs can repeat an
    // attribute name; keep the first declaration.
    const result = [];
    const seenAttributes = new Set();
    for (const line of [...new Set(lines)]) {
      const match = /^(?:readonly )?([A-Za-z_$][A-Za-z0-9_$]*)\??:/.exec(line);
      if (match) {
        if (seenAttributes.has(match[1])) continue;
        seenAttributes.add(match[1]);
      }
      result.push(line);
    }
    return result;
  }

  function emitInterface(entry) {
    const decl = entry.decl;
    const name = decl.name;
    const isCallback = decl.type === 'callback interface';
    const noInterfaceObject = hasExtAttrs(entry.extAttrs, 'LegacyNoInterfaceObject');
    const lines = [];
    const extendsClause = decl.inheritance ? ` extends ${decl.inheritance}` : '';
    const members = interfaceMembers(entry, inheritedInfo(entry));
    lines.push(`interface ${name}${extendsClause} {`);
    let callbackOperation = null;
    if (isCallback) {
      const operations = entry.members.filter(
        (m) => m.type === 'operation' && m.special !== 'static' && m.special !== 'stringifier',
      );
      if (operations.length === 1 && !operations[0].name.includes('?')) {
        callbackOperation = operations[0];
        lines.push(`  (${params(operations[0].arguments)}): ${returnType(operations[0].idlType)};`);
      }
    }
    for (const member of members) {
      if (member.startsWith('(')) continue;
      if (
        callbackOperation !== null &&
        member.startsWith(`${memberName(callbackOperation.name)}(`)
      ) {
        continue;
      }
      lines.push(`  ${member}`);
    }
    lines.push('}');

    if (!noInterfaceObject) {
      const statics = [];
      statics.push(`prototype: ${name};`);
      const constructors = entry.members.filter((m) => m.type === 'constructor');
      if (constructors.length > 0) {
        for (const ctor of constructors) {
          if (name === 'URL') {
            // TypeScript's DOM library accepts URL objects wherever USVString is
            // converted, because WebIDL string conversion calls toString.
            statics.push('new(url: string | URL, base?: string | URL): URL;');
            continue;
          }
          const html = hasExtAttrs(ctor.extAttrs, 'HTMLConstructor');
          const list = html && (ctor.arguments ?? []).length === 0 ? '' : params(ctor.arguments);
          statics.push(`new(${list}): ${name};`);
        }
      } else {
        // TypeScript's DOM library gives every interface object a construct
        // signature, so `typeof X === 'function'` narrows to X instead of never.
        statics.push(`new(): ${name};`);
      }
      statics.push(...interfaceStatics(entry));
      lines.push(`declare var ${name}: {`);
      for (const member of [...new Set(statics)]) {
        lines.push(`  ${member}`);
      }
      lines.push('};');
    }
    return lines.join('\n');
  }

  function emitDictionary(entry) {
    const decl = entry.decl;
    const extendsClause = decl.inheritance ? ` extends ${decl.inheritance}` : '';
    const lines = [`interface ${decl.name}${extendsClause} {`];
    const seen = new Set();
    for (const member of entry.members) {
      if (member.type !== 'field') continue;
      const optional = member.required ? '' : '?';
      const line = `${memberName(member.name)}${optional}: ${tsType(member.idlType)};`;
      if (seen.has(line)) continue;
      seen.add(line);
      lines.push(`  ${line}`);
    }
    lines.push('}');
    return lines.join('\n');
  }

  function emitNamespace(entry) {
    const lines = [`declare namespace ${entry.decl.name} {`];
    const seen = new Set();
    for (const member of entry.members) {
      let line;
      if (member.type === 'operation') {
        if (!IDENTIFIER.test(member.name) || RESERVED.has(member.name)) {
          lines.push(`  // ${member.name} is a reserved word and cannot be declared here.`);
          continue;
        }
        line = `function ${signature(member, member.name)}`;
      } else if (member.type === 'attribute') {
        const keyword = member.readonly ? 'const' : 'var';
        line = `${keyword} ${memberName(member.name)}: ${tsType(member.idlType)};`;
      } else if (member.type === 'const') {
        line = `const ${memberName(member.name)}: ${constType(member)};`;
      } else {
        continue;
      }
      if (seen.has(line)) continue;
      seen.add(line);
      lines.push(`  ${line}`);
    }
    lines.push('}');
    return lines.join('\n');
  }

  const output = [];
  output.push(
    '// Generated from tests/wpt/interfaces/*.idl by scripts/webidl-dts.mjs.',
    '// Do not edit: edit the WebIDL in WPT or the generator.',
  );

  const collidesWithLib = (name) => BUILTIN_TYPES.has(name);
  for (const name of [...model.enums.keys()].sort()) {
    if (collidesWithLib(name)) continue;
    const entry = model.enums.get(name);
    const values = entry.decl.values.map((value) => JSON.stringify(value.value)).join(' | ');
    output.push(`type ${name} = ${values};`);
  }
  for (const name of [...model.typedefs.keys()].sort()) {
    if (collidesWithLib(name)) continue;
    const entry = model.typedefs.get(name);
    output.push(`type ${name} = ${tsType(entry.decl.idlType)};`);
  }
  for (const name of [...model.callbacks.keys()].sort()) {
    if (collidesWithLib(name)) continue;
    const entry = model.callbacks.get(name);
    const decl = entry.decl;
    output.push(`type ${name} = (${params(decl.arguments)}) => ${returnType(decl.idlType)};`);
  }
  for (const name of [...model.dictionaries.keys()].sort()) {
    if (collidesWithLib(name)) continue;
    output.push(emitDictionary(model.dictionaries.get(name)));
  }
  for (const name of [...model.callbackInterfaces.keys()].sort()) {
    if (collidesWithLib(name)) continue;
    output.push(emitInterface(model.callbackInterfaces.get(name)));
  }
  for (const name of [...model.interfaces.keys()].sort()) {
    if (collidesWithLib(name)) continue;
    output.push(emitInterface(model.interfaces.get(name)));
  }
  for (const name of [...model.namespaces.keys()].sort()) {
    if (collidesWithLib(name)) continue;
    output.push(emitNamespace(model.namespaces.get(name)));
  }
  // The hand-written supplement goes after the generated declarations so its
  // merged interface overloads take priority in TypeScript's overload order.
  output.push(readFileSync(supplementPath, 'utf8').trimEnd());

  // Global names come from the members of `Window`, its mixins and its
  // inherited interfaces (EventTarget supplies addEventListener and friends).
  const windowEntry = model.interfaces.get('Window');
  if (windowEntry) {
    const attributes = new Map();
    const operations = new Map();
    const chain = [];
    const visited = new Set();
    let current = windowEntry;
    while (current && !visited.has(current.decl.name)) {
      visited.add(current.decl.name);
      chain.push(current);
      current = current.decl.inheritance
        ? model.interfaces.get(current.decl.inheritance)
        : undefined;
    }
    for (const entry of chain) {
      for (const member of entry.members) {
        if (member.type === 'attribute' && member.special !== 'static') {
          if (!IDENTIFIER.test(member.name)) continue;
          if (!attributes.has(member.name)) attributes.set(member.name, member);
        } else if (
          member.type === 'operation' &&
          member.special !== 'static' &&
          member.special !== 'getter' &&
          member.special !== 'setter' &&
          member.special !== 'deleter' &&
          member.special !== 'stringifier' &&
          member.name &&
          IDENTIFIER.test(member.name)
        ) {
          if (!operations.has(member.name)) operations.set(member.name, []);
          operations.get(member.name).push(member);
        }
      }
    }
    for (const name of [...attributes.keys()].sort()) {
      const member = attributes.get(name);
      let type = tsType(member.idlType);
      if (name === 'window' || name === 'self') {
        type = 'Window & typeof globalThis';
      } else if (name === 'parent') {
        // TypeScript's DOM library keeps `parent` non-null; the WebIDL
        // attribute is nullable for a detached window.
        type = nonNull(type);
      }
      output.push(`declare var ${name}: ${type};`);
    }
    for (const name of [...operations.keys()].sort()) {
      for (const operation of operations.get(name)) {
        const result =
          name === 'getComputedStyle' ? 'CSSStyleDeclaration' : returnType(operation.idlType);
        output.push(`declare function ${name}(${params(operation.arguments)}): ${result};`);
      }
    }
  }

  // Legacy factory functions such as `Image(width, height)` and `new Audio()`.
  for (const name of [...model.interfaces.keys()].sort()) {
    const entry = model.interfaces.get(name);
    for (const attr of entry.extAttrs) {
      if (attr.name !== 'LegacyFactoryFunction') continue;
      const factory = attr.rhs?.value;
      if (typeof factory !== 'string' || !IDENTIFIER.test(factory)) continue;
      output.push(`declare var ${factory}: {`);
      output.push(`  new(${params(attr.arguments)}): ${name};`);
      output.push('};');
    }
  }

  // Fallbacks for identifiers that no WPT file declares.
  const declared = new Set([
    ...model.interfaces.keys(),
    ...model.callbackInterfaces.keys(),
    ...model.mixins.keys(),
    ...model.dictionaries.keys(),
    ...model.enums.keys(),
    ...model.typedefs.keys(),
    ...model.callbacks.keys(),
    ...model.namespaces.keys(),
    ...Object.keys(PRIMITIVES),
    ...BUILTIN_TYPES,
    'WindowProxy',
    'EventListenerObject',
    'EventListenerOrEventListenerObject',
  ]);
  const missing = new Set();
  const visit = (node) => {
    if (!node) return;
    if (typeof node === 'string') {
      if (!declared.has(node) && !PRIMITIVES[node]) missing.add(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (node.generic) {
      if (Array.isArray(node.idlType)) visit(node.idlType);
      else if (node.idlType) visit(node.idlType);
      return;
    }
    if (typeof node.idlType === 'string') {
      if (!declared.has(node.idlType) && !PRIMITIVES[node.idlType]) {
        missing.add(node.idlType);
      }
    } else if (node.idlType) {
      visit(node.idlType);
    }
  };
  for (const entry of [
    ...model.typedefs.values(),
    ...model.callbacks.values(),
    ...model.dictionaries.values(),
    ...model.callbackInterfaces.values(),
    ...model.interfaces.values(),
  ]) {
    const decl = entry.decl;
    visit(decl.idlType);
    for (const member of entry.members) {
      visit(member.idlType);
      for (const arg of member.arguments ?? []) visit(arg.idlType);
    }
  }
  for (const node of [...missing].sort()) {
    if (node in TYPE_FALLBACKS) {
      const target = TYPE_FALLBACKS[node];
      if (target !== null) output.push(`type ${node} = ${target};`);
    } else {
      output.push(`// ${node} is not declared by any WPT file.`);
      output.push(`type ${node} = unknown;`);
    }
  }

  return splitDeclarationFiles(output);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = generateWebIDLDeclarations();
  const out = process.argv[2];
  if (out) {
    writeFileSync(out, text, 'utf8');
    console.log(`wrote ${out}`);
  } else {
    process.stdout.write(text);
  }
}
