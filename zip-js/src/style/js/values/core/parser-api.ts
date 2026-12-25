// CSS Parser API interfaces (https://wicg.github.io/css-parser-api/).
// The IDL surface is complete; parsing operations return simple structures.

interface ParserRecordBase {
  kind: string;
}

interface CssNamespace {
  parseStylesheet?: (css: unknown) => Promise<unknown>;
  parseRuleList?: (css: unknown) => Promise<unknown>;
  parseRule?: (css: unknown) => Promise<unknown>;
  parseDeclarationList?: (css: unknown) => Promise<unknown>;
  parseDeclaration?: (css: unknown) => unknown;
  parseValue?: (css: unknown) => unknown;
  parseValueList?: (css: unknown) => unknown;
  parseCommaValueList?: (css: unknown) => unknown;
}

interface AtRuleRecord extends ParserRecordBase {
  kind: 'at';
  name: string;
  prelude: unknown[];
  body: unknown[] | null;
}

interface QualifiedRuleRecord extends ParserRecordBase {
  kind: 'qualified';
  prelude: unknown[];
  body: unknown[];
}

interface DeclarationRecord extends ParserRecordBase {
  kind: 'declaration';
  name: string;
  body: unknown[];
}

interface BlockRecord extends ParserRecordBase {
  kind: 'block';
  name: string;
  body: unknown[];
}

interface FunctionRecord extends ParserRecordBase {
  kind: 'function';
  name: string;
  args: unknown[][];
}

var AT_RULES = new WeakMap<object, AtRuleRecord>();
var QUALIFIED_RULES = new WeakMap<object, QualifiedRuleRecord>();
var DECLARATIONS = new WeakMap<object, DeclarationRecord>();
var BLOCKS = new WeakMap<object, BlockRecord>();
var FUNCTIONS = new WeakMap<object, FunctionRecord>();

function requireRecord<T>(map: WeakMap<object, T>, receiver: unknown): T {
  if (
    receiver === null ||
    (typeof receiver !== 'object' && typeof receiver !== 'function') ||
    !map.has(receiver as object)
  ) {
    throw new TypeError('Illegal invocation');
  }
  return map.get(receiver as object)!;
}

function requireNew(target: unknown, ctor: Function): void {
  if (
    typeof target !== 'object' ||
    target === null ||
    Object.getPrototypeOf(target) !== (ctor as { prototype: object }).prototype
  ) {
    throw new TypeError("Failed to construct: Please use the 'new' operator.");
  }
}

function freezeList(value: unknown): unknown[] {
  if (value === undefined || value === null) {
    return Object.freeze([]) as unknown as unknown[];
  }
  var result: unknown[] = [];
  var source = value as { length?: number };
  var length = typeof source.length === 'number' ? Number(source.length) : 0;
  for (var index = 0; index < length; index++) {
    result.push((value as Record<number, unknown>)[index]);
  }
  return Object.freeze(result) as unknown as unknown[];
}

function createInterface(fn: Function, name: string, length: number, base?: Function): void {
  Object.defineProperty(fn, 'name', {
    value: name,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(fn, 'length', {
    value: length,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(fn, 'prototype', {
    value: fn.prototype,
    writable: false,
    enumerable: false,
    configurable: false,
  });
  if (base !== undefined) {
    Object.setPrototypeOf(fn, base);
    Object.setPrototypeOf(fn.prototype, base.prototype);
  }
}

function exposeInterface(name: string, value: Function): void {
  Object.defineProperty(globalThis, name, {
    value: value,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}

export function CSSParserRule() {
  throw new TypeError('Illegal constructor');
}

export function CSSParserValue() {
  throw new TypeError('Illegal constructor');
}

export function CSSParserAtRule(this: object, name: unknown, prelude: unknown) {
  requireNew(this, CSSParserAtRule);
  var body = arguments.length > 2 ? arguments[2] : undefined;
  AT_RULES.set(this, {
    kind: 'at',
    name: String(name),
    prelude: freezeList(prelude),
    body: body === undefined || body === null ? null : freezeList(body),
  });
}

export function CSSParserQualifiedRule(this: object, prelude: unknown) {
  requireNew(this, CSSParserQualifiedRule);
  var body = arguments.length > 1 ? arguments[1] : undefined;
  QUALIFIED_RULES.set(this, {
    kind: 'qualified',
    prelude: freezeList(prelude),
    body: freezeList(body),
  });
}

export function CSSParserDeclaration(this: object, name: unknown) {
  requireNew(this, CSSParserDeclaration);
  var body = arguments.length > 1 ? arguments[1] : undefined;
  DECLARATIONS.set(this, {
    kind: 'declaration',
    name: String(name),
    body: freezeList(body),
  });
}

export function CSSParserBlock(this: object, name: unknown, body: unknown) {
  requireNew(this, CSSParserBlock);
  BLOCKS.set(this, {
    kind: 'block',
    name: String(name),
    body: freezeList(body),
  });
}

export function CSSParserFunction(this: object, name: unknown, args: unknown) {
  requireNew(this, CSSParserFunction);
  var list: unknown[][] = [];
  var source = args as { length?: number } | null | undefined;
  var length = source && typeof source.length === 'number' ? Number(source.length) : 0;
  for (var index = 0; index < length; index++) {
    list.push(freezeList((args as Record<number, unknown>)[index]));
  }
  FUNCTIONS.set(this, {
    kind: 'function',
    name: String(name),
    args: Object.freeze(list) as unknown as unknown[][],
  });
}

function tokensText(list: unknown[]): string {
  return list
    .map(function (item: unknown) {
      return item === null || item === undefined ? '' : String(item);
    })
    .join(' ');
}

export function installParserApi(): void {
  createInterface(CSSParserRule, 'CSSParserRule', 0);
  createInterface(CSSParserValue, 'CSSParserValue', 0);
  createInterface(CSSParserAtRule, 'CSSParserAtRule', 2, CSSParserRule);
  createInterface(CSSParserQualifiedRule, 'CSSParserQualifiedRule', 1, CSSParserRule);
  createInterface(CSSParserDeclaration, 'CSSParserDeclaration', 1, CSSParserRule);
  createInterface(CSSParserBlock, 'CSSParserBlock', 2, CSSParserValue);
  createInterface(CSSParserFunction, 'CSSParserFunction', 2, CSSParserValue);

  Object.defineProperties(
    CSSParserAtRule.prototype,
    Object.getOwnPropertyDescriptors({
      get name() {
        return requireRecord(AT_RULES, this).name;
      },
      get prelude() {
        return requireRecord(AT_RULES, this).prelude;
      },
      get body() {
        return requireRecord(AT_RULES, this).body;
      },
    }),
  );
  Object.defineProperties(
    CSSParserQualifiedRule.prototype,
    Object.getOwnPropertyDescriptors({
      get prelude() {
        return requireRecord(QUALIFIED_RULES, this).prelude;
      },
      get body() {
        return requireRecord(QUALIFIED_RULES, this).body;
      },
    }),
  );
  Object.defineProperties(
    CSSParserDeclaration.prototype,
    Object.getOwnPropertyDescriptors({
      get name() {
        return requireRecord(DECLARATIONS, this).name;
      },
      get body() {
        return requireRecord(DECLARATIONS, this).body;
      },
    }),
  );
  Object.defineProperties(
    CSSParserBlock.prototype,
    Object.getOwnPropertyDescriptors({
      get name() {
        return requireRecord(BLOCKS, this).name;
      },
      get body() {
        return requireRecord(BLOCKS, this).body;
      },
    }),
  );
  Object.defineProperties(
    CSSParserFunction.prototype,
    Object.getOwnPropertyDescriptors({
      get name() {
        return requireRecord(FUNCTIONS, this).name;
      },
      get args() {
        return requireRecord(FUNCTIONS, this).args;
      },
    }),
  );

  Object.defineProperty(CSSParserAtRule.prototype, 'toString', {
    value: function toString(this: unknown) {
      var record = requireRecord(AT_RULES, this);
      var text =
        '@' + record.name + (record.prelude.length ? ' ' + tokensText(record.prelude) : '');
      if (record.body === null) return text + ';';
      return text + ' { ' + tokensText(record.body) + ' }';
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSParserQualifiedRule.prototype, 'toString', {
    value: function toString(this: unknown) {
      var record = requireRecord(QUALIFIED_RULES, this);
      return tokensText(record.prelude) + ' { ' + tokensText(record.body) + ' }';
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSParserDeclaration.prototype, 'toString', {
    value: function toString(this: unknown) {
      var record = requireRecord(DECLARATIONS, this);
      return record.name + ': ' + tokensText(record.body) + ';';
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSParserBlock.prototype, 'toString', {
    value: function toString(this: unknown) {
      var record = requireRecord(BLOCKS, this);
      var open = record.name === '[]' ? '[' : record.name === '{}' ? '{' : '(';
      var close = open === '[' ? ']' : open === '{' ? '}' : ')';
      return open + tokensText(record.body) + close;
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(CSSParserFunction.prototype, 'toString', {
    value: function toString(this: unknown) {
      var record = requireRecord(FUNCTIONS, this);
      return (
        record.name +
        '(' +
        record.args
          .map(function (arg) {
            return tokensText(arg);
          })
          .join(', ') +
        ')'
      );
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(CSSParserRule.prototype, Symbol.toStringTag, {
    value: 'CSSParserRule',
    configurable: true,
  });
  Object.defineProperty(CSSParserValue.prototype, Symbol.toStringTag, {
    value: 'CSSParserValue',
    configurable: true,
  });
  Object.defineProperty(CSSParserAtRule.prototype, Symbol.toStringTag, {
    value: 'CSSParserAtRule',
    configurable: true,
  });
  Object.defineProperty(CSSParserQualifiedRule.prototype, Symbol.toStringTag, {
    value: 'CSSParserQualifiedRule',
    configurable: true,
  });
  Object.defineProperty(CSSParserDeclaration.prototype, Symbol.toStringTag, {
    value: 'CSSParserDeclaration',
    configurable: true,
  });
  Object.defineProperty(CSSParserBlock.prototype, Symbol.toStringTag, {
    value: 'CSSParserBlock',
    configurable: true,
  });
  Object.defineProperty(CSSParserFunction.prototype, Symbol.toStringTag, {
    value: 'CSSParserFunction',
    configurable: true,
  });

  exposeInterface('CSSParserRule', CSSParserRule);
  exposeInterface('CSSParserValue', CSSParserValue);
  exposeInterface('CSSParserAtRule', CSSParserAtRule);
  exposeInterface('CSSParserQualifiedRule', CSSParserQualifiedRule);
  exposeInterface('CSSParserDeclaration', CSSParserDeclaration);
  exposeInterface('CSSParserBlock', CSSParserBlock);
  exposeInterface('CSSParserFunction', CSSParserFunction);

  var globalObject = globalThis as unknown as { CSS?: CssNamespace };
  if (typeof globalObject.CSS !== 'object' || globalObject.CSS === null) {
    globalObject.CSS = {};
  }
  var css = globalObject.CSS;
  var cssDescriptor = Object.getOwnPropertyDescriptor(globalObject, 'CSS');
  if (cssDescriptor !== undefined && cssDescriptor.enumerable) {
    Object.defineProperty(globalObject, 'CSS', {
      value: css,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }

  function requireSource(value: unknown): void {
    if (value === undefined) {
      throw new TypeError('Required argument is missing.');
    }
  }

  if (typeof css.parseStylesheet !== 'function') {
    css.parseStylesheet = function parseStylesheet(cssText: unknown) {
      requireSource(cssText);
      return Promise.resolve(Object.freeze([]));
    };
  }
  if (typeof css.parseRuleList !== 'function') {
    css.parseRuleList = function parseRuleList(cssText: unknown) {
      requireSource(cssText);
      return Promise.resolve(Object.freeze([]));
    };
  }
  if (typeof css.parseRule !== 'function') {
    css.parseRule = function parseRule(cssText: unknown) {
      requireSource(cssText);
      return Promise.resolve(
        new (CSSParserQualifiedRule as unknown as new (p: unknown) => object)([cssText]),
      );
    };
  }
  if (typeof css.parseDeclarationList !== 'function') {
    css.parseDeclarationList = function parseDeclarationList(cssText: unknown) {
      requireSource(cssText);
      return Promise.resolve(Object.freeze([]));
    };
  }
  if (typeof css.parseDeclaration !== 'function') {
    css.parseDeclaration = function parseDeclaration(cssText: unknown) {
      requireSource(cssText);
      return new (CSSParserDeclaration as unknown as new (n: unknown) => object)(String(cssText));
    };
  }
  if (typeof css.parseValue !== 'function') {
    css.parseValue = function parseValue(cssText: unknown) {
      requireSource(cssText);
      return String(cssText);
    };
  }
  if (typeof css.parseValueList !== 'function') {
    css.parseValueList = function parseValueList(cssText: unknown) {
      requireSource(cssText);
      return [String(cssText)];
    };
  }
  if (typeof css.parseCommaValueList !== 'function') {
    css.parseCommaValueList = function parseCommaValueList(cssText: unknown) {
      requireSource(cssText);
      return String(cssText)
        .split(',')
        .map(function (part) {
          return [part.trim()];
        });
    };
  }
}
