import { CSSKeywordValue, CSSNumericValue, CSSStyleValue, CSSUnitValue } from './computed-style';
import { parseColor } from './normalize-color';

interface ColorRecord {
  _r?: unknown;
  _g?: unknown;
  _b?: unknown;
  _h?: unknown;
  _s?: unknown;
  _l?: unknown;
  _w?: unknown;
  _c?: unknown;
  _a?: unknown;
  _alpha?: unknown;
  _arg?: unknown;
  _bval?: unknown;
}

interface NumericLike {
  type?: () => Record<string, unknown>;
  unit?: string;
  value?: number;
}

function colorSyntaxError(message: string): unknown {
  var ErrorCtor = (
    globalThis as unknown as { DOMException?: new (m: string, n: string) => unknown }
  ).DOMException;
  if (typeof ErrorCtor === 'function') {
    try {
      return new ErrorCtor(message, 'SyntaxError');
    } catch (ignored) {}
  }
  var error = new Error(message) as Error & { name?: string };
  error.name = 'SyntaxError';
  return error;
}

function unitValue(value: number, unit: string): CSSUnitValue {
  return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(value, unit);
}

function typeExponents(value: unknown): Record<string, unknown> {
  if (value instanceof CSSNumericValue) {
    var method = (value as NumericLike).type;
    if (typeof method === 'function') return method.call(value);
  }
  throw colorSyntaxError('The value is not a CSSNumericValue.');
}

function typeIsOnly(exponents: Record<string, unknown>, key: string): boolean {
  for (var name in exponents) {
    if (name === 'percentHint') continue;
    if (name !== key || !exponents[name]) return false;
  }
  return Boolean(exponents[key]);
}

function typeIsNumberOrPercent(exponents: Record<string, unknown>): boolean {
  var hasPercent = Boolean(exponents['percent']);
  for (var name in exponents) {
    if (name === 'percentHint' || name === 'percent') continue;
    if (exponents[name]) return false;
  }
  return (
    hasPercent ||
    Object.keys(exponents).every(function (name) {
      return name === 'percentHint';
    })
  );
}

function percentChannel(value: unknown, allowNumber = false, allowPrimitive = true): unknown {
  if (typeof value === 'number') {
    return unitValue(value * 100, 'percent');
  }
  if (value instanceof CSSUnitValue) {
    if (value.unit === 'percent') return value;
    if (allowNumber && value.unit === 'number') return value;
    throw colorSyntaxError('The value is not a percentage.');
  }
  if (value instanceof CSSStyleValue && value instanceof CSSNumericValue) {
    var exponents = typeExponents(value);
    if (allowNumber && typeIsNumberOrPercent(exponents)) return value;
    if (typeIsOnly(exponents, 'percent')) return value;
    throw colorSyntaxError('The value is not a percentage.');
  }
  if (!allowPrimitive && value === undefined) throw colorSyntaxError('Missing channel value.');
  throw colorSyntaxError('The value is not a percentage.');
}

function numberChannel(value: unknown): unknown {
  if (typeof value === 'number') return unitValue(value, 'number');
  if (value instanceof CSSUnitValue) {
    if (value.unit === 'number') return value;
    if (value.unit === 'percent') return value;
    throw colorSyntaxError('The value is not a number.');
  }
  if (value instanceof CSSNumericValue) {
    var exponents = typeExponents(value);
    if (typeIsNumberOrPercent(exponents)) return value;
    throw colorSyntaxError('The value is not a number.');
  }
  throw colorSyntaxError('The value is not a number.');
}

function angleChannel(
  value: unknown,
  primitiveNumberMode: 'degree' | 'keyword' | 'type-error' | 'forbid',
  undefinedMode: 'keyword' | 'type-error' | 'forbid',
): unknown {
  if (typeof value === 'number') {
    if (primitiveNumberMode === 'degree') return unitValue(value, 'deg');
    if (primitiveNumberMode === 'type-error') throw new TypeError('The hue must be an angle.');
    throw colorSyntaxError('The hue must be an angle.');
  }
  if (value === undefined) {
    if (undefinedMode === 'keyword') return new CSSKeywordValue('undefined');
    if (undefinedMode === 'type-error') throw new TypeError('The hue must be an angle.');
    throw colorSyntaxError('The hue must be an angle.');
  }
  if (value instanceof CSSUnitValue) {
    if (
      value.unit === 'deg' ||
      value.unit === 'grad' ||
      value.unit === 'rad' ||
      value.unit === 'turn'
    ) {
      return value;
    }
    throw colorSyntaxError('The hue must be an angle.');
  }
  if (value instanceof CSSNumericValue) {
    var exponents = typeExponents(value);
    if (typeIsOnly(exponents, 'angle')) return value;
    throw colorSyntaxError('The hue must be an angle.');
  }
  if (value instanceof CSSKeywordValue && value.value === 'undefined') return value;
  throw new TypeError('The hue must be an angle.');
}

function defineChannel(
  proto: object,
  name: string,
  store: string,
  convert: (value: unknown) => unknown,
): void {
  Object.defineProperty(proto, name, {
    configurable: true,
    get: function (this: ColorRecord) {
      return (this as unknown as Record<string, unknown>)[store];
    },
    set: function (this: ColorRecord, value: unknown) {
      (this as unknown as Record<string, unknown>)[store] = convert(value);
    },
  });
}

function illegal(name: string): never {
  throw new TypeError("Failed to construct '" + name + "': Illegal constructor");
}

export function CSSColorValue(this: unknown): never {
  return illegal('CSSColorValue');
}

export function CSSRGB(
  this: ColorRecord,
  r: unknown,
  g: unknown,
  b: unknown,
  alpha?: unknown,
): void {
  if (!(this instanceof CSSRGB)) {
    throw new TypeError("Failed to construct 'CSSRGB': Please use the 'new' operator.");
  }
  this.r = percentChannel(r, true) as never;
  this.g = percentChannel(g, true) as never;
  this.b = percentChannel(b, true) as never;
  this.alpha = (
    alpha === undefined ? unitValue(100, 'percent') : percentChannel(alpha, false)
  ) as never;
}

export function CSSHSL(
  this: ColorRecord,
  h: unknown,
  s: unknown,
  l: unknown,
  alpha?: unknown,
): void {
  if (!(this instanceof CSSHSL)) {
    throw new TypeError("Failed to construct 'CSSHSL': Please use the 'new' operator.");
  }
  this.h = angleChannel(h, 'degree', 'keyword') as never;
  this.s = percentChannel(s) as never;
  this.l = percentChannel(l) as never;
  this.alpha = (alpha === undefined ? unitValue(100, 'percent') : percentChannel(alpha)) as never;
}

export function CSSHWB(
  this: ColorRecord,
  h: unknown,
  w: unknown,
  b: unknown,
  alpha?: unknown,
): void {
  if (!(this instanceof CSSHWB)) {
    throw new TypeError("Failed to construct 'CSSHWB': Please use the 'new' operator.");
  }
  this.h = angleChannel(h, 'type-error', 'type-error') as never;
  this.w = percentChannel(w) as never;
  this.b = percentChannel(b) as never;
  this.alpha = (alpha === undefined ? unitValue(100, 'percent') : percentChannel(alpha)) as never;
}

export function CSSLab(
  this: ColorRecord,
  l: unknown,
  a: unknown,
  b: unknown,
  alpha?: unknown,
): void {
  if (!(this instanceof CSSLab)) {
    throw new TypeError("Failed to construct 'CSSLab': Please use the 'new' operator.");
  }
  this.l = percentChannel(l) as never;
  this.a = numberChannel(a) as never;
  this.b = numberChannel(b) as never;
  this.alpha = (alpha === undefined ? unitValue(100, 'percent') : percentChannel(alpha)) as never;
}

export function CSSLCH(
  this: ColorRecord,
  l: unknown,
  c: unknown,
  h: unknown,
  alpha?: unknown,
): void {
  if (!(this instanceof CSSLCH)) {
    throw new TypeError("Failed to construct 'CSSLCH': Please use the 'new' operator.");
  }
  this.l = percentChannel(l) as never;
  this.c = percentChannel(c) as never;
  this.h = angleChannel(h, 'degree', 'keyword') as never;
  this.alpha = (alpha === undefined ? unitValue(100, 'percent') : percentChannel(alpha)) as never;
}

export function CSSOKLab(
  this: ColorRecord,
  l: unknown,
  a: unknown,
  b: unknown,
  alpha?: unknown,
): void {
  if (!(this instanceof CSSOKLab)) {
    throw new TypeError("Failed to construct 'CSSOKLab': Please use the 'new' operator.");
  }
  this.l = percentChannel(l) as never;
  this.a = numberChannel(a) as never;
  this.b = numberChannel(b) as never;
  this.alpha = (alpha === undefined ? unitValue(100, 'percent') : percentChannel(alpha)) as never;
}

export function CSSOKLCH(
  this: ColorRecord,
  l: unknown,
  c: unknown,
  h: unknown,
  alpha?: unknown,
): void {
  if (!(this instanceof CSSOKLCH)) {
    throw new TypeError("Failed to construct 'CSSOKLCH': Please use the 'new' operator.");
  }
  this.l = percentChannel(l) as never;
  this.c = percentChannel(c) as never;
  this.h = angleChannel(h, 'degree', 'keyword') as never;
  this.alpha = (alpha === undefined ? unitValue(100, 'percent') : percentChannel(alpha)) as never;
}

var SYSTEM_COLORS: Record<string, boolean> = {
  canvas: true,
  canvastext: true,
  linktext: true,
  visitedtext: true,
  activetext: true,
  buttonface: true,
  buttontext: true,
  buttonborder: true,
  field: true,
  fieldtext: true,
  highlight: true,
  highlighttext: true,
  selecteditem: true,
  selecteditemtext: true,
  mark: true,
  marktext: true,
  graytext: true,
  accentcolor: true,
  accentcolortext: true,
};

function parseHexColor(text: string): CSSRGB | null {
  var match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text);
  if (match === null) return null;
  var hex = match[1]!;
  var r: number;
  var g: number;
  var b: number;
  var alpha = 1;
  if (hex.length <= 4) {
    r = parseInt(hex.charAt(0) + hex.charAt(0), 16);
    g = parseInt(hex.charAt(1) + hex.charAt(1), 16);
    b = parseInt(hex.charAt(2) + hex.charAt(2), 16);
    if (hex.length === 4) alpha = parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255;
  } else {
    r = parseInt(hex.slice(0, 2), 16);
    g = parseInt(hex.slice(2, 4), 16);
    b = parseInt(hex.slice(4, 6), 16);
    if (hex.length === 8) alpha = parseInt(hex.slice(6, 8), 16) / 255;
  }
  return new (CSSRGB as unknown as new (r: unknown, g: unknown, b: unknown, a?: unknown) => CSSRGB)(
    unitValue(r, 'number'),
    unitValue(g, 'number'),
    unitValue(b, 'number'),
    alpha === 1 ? undefined : unitValue(alpha * 100, 'percent'),
  );
}

function parseRgbColor(text: string): CSSRGB | null {
  var match = /^(rgba?)\((.*)\)$/i.exec(text);
  if (match === null) return null;
  var parts = match[2]!.split(',').map(function (part) {
    return part.trim();
  });
  if (parts.length !== 3 && parts.length !== 4) return null;
  var channels: unknown[] = [];
  for (var index = 0; index < 3; index++) {
    var part = parts[index]!;
    if (part.endsWith('%')) {
      var pct = Number(part.slice(0, -1));
      if (!Number.isFinite(pct)) return null;
      channels.push(unitValue(pct, 'percent'));
    } else {
      var num = Number(part);
      if (!Number.isFinite(num)) return null;
      channels.push(unitValue(num, 'number'));
    }
  }
  var alpha: unknown;
  if (parts.length === 4) {
    var alphaText = parts[3]!;
    var alphaValue = alphaText.endsWith('%')
      ? Number(alphaText.slice(0, -1))
      : Number(alphaText) * 100;
    if (!Number.isFinite(alphaValue)) return null;
    alpha = unitValue(alphaValue, 'percent');
  }
  return new (CSSRGB as unknown as new (r: unknown, g: unknown, b: unknown, a?: unknown) => CSSRGB)(
    channels[0],
    channels[1],
    channels[2],
    alpha,
  );
}

function parseHslColor(text: string): CSSHSL | null {
  var match = /^(hsla?)\((.*)\)$/i.exec(text);
  if (match === null) return null;
  var parts = match[2]!.split(',').map(function (part) {
    return part.trim();
  });
  if (parts.length !== 3 && parts.length !== 4) return null;
  var hueMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(deg|grad|rad|turn)?$/i.exec(parts[0]!);
  if (hueMatch === null) return null;
  var hue = Number(hueMatch[1]) * (hueMatch[2] ? unitFactor(hueMatch[2]!) : 1);
  var satText = parts[1]!;
  var lightText = parts[2]!;
  if (!satText.endsWith('%') || !lightText.endsWith('%')) return null;
  var sat = Number(satText.slice(0, -1));
  var light = Number(lightText.slice(0, -1));
  if (!Number.isFinite(sat) || !Number.isFinite(light)) return null;
  var alpha: unknown;
  if (parts.length === 4) {
    var alphaText = parts[3]!;
    var alphaValue = alphaText.endsWith('%')
      ? Number(alphaText.slice(0, -1))
      : Number(alphaText) * 100;
    if (!Number.isFinite(alphaValue)) return null;
    alpha = unitValue(alphaValue, 'percent');
  }
  return new (CSSHSL as unknown as new (h: unknown, s: unknown, l: unknown, a?: unknown) => CSSHSL)(
    unitValue(hue, 'deg'),
    unitValue(sat, 'percent'),
    unitValue(light, 'percent'),
    alpha,
  );
}

function unitFactor(unit: string): number {
  var name = unit.toLowerCase();
  if (name === 'grad') return 0.9;
  if (name === 'rad') return 180 / Math.PI;
  if (name === 'turn') return 360;
  return 1;
}

function parseHwbColor(text: string): CSSHWB | null {
  var match = /^hwb\((.*)\)$/i.exec(text);
  if (match === null) return null;
  var tokens = match[1]!.trim().split(/\s+/);
  if (tokens.length < 3) return null;
  var hueMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(deg|grad|rad|turn)?$/i.exec(tokens[0]!);
  if (hueMatch === null) return null;
  var hue = Number(hueMatch[1]) * (hueMatch[2] ? unitFactor(hueMatch[2]!) : 1);
  if (!tokens[1]!.endsWith('%') || !tokens[2]!.endsWith('%')) return null;
  var white = Number(tokens[1]!.slice(0, -1));
  var black = Number(tokens[2]!.slice(0, -1));
  if (!Number.isFinite(white) || !Number.isFinite(black)) return null;
  var alpha: unknown;
  if (tokens.length === 5 && tokens[3] === '/') {
    var alphaValue = tokens[4]!.endsWith('%')
      ? Number(tokens[4]!.slice(0, -1))
      : Number(tokens[4]) * 100;
    if (!Number.isFinite(alphaValue)) return null;
    alpha = unitValue(alphaValue, 'percent');
  } else if (tokens.length !== 3) {
    return null;
  }
  return new (CSSHWB as unknown as new (h: unknown, w: unknown, b: unknown, a?: unknown) => CSSHWB)(
    unitValue(hue, 'deg'),
    unitValue(white, 'percent'),
    unitValue(black, 'percent'),
    alpha,
  );
}

function parseColorValue(input: unknown): unknown {
  var text = String(input).trim();
  if (text === '') throw colorSyntaxError('The color string is empty.');
  var lower = text.toLowerCase();
  if (
    lower === 'initial' ||
    lower === 'inherit' ||
    lower === 'unset' ||
    lower === 'revert' ||
    lower === 'revert-layer' ||
    lower.startsWith('--')
  ) {
    throw colorSyntaxError('Invalid color string.');
  }
  if (SYSTEM_COLORS[lower]) return new CSSKeywordValue(lower);
  if (lower === 'blue') {
    return new (CSSRGB as unknown as new (
      r: unknown,
      g: unknown,
      b: unknown,
      a?: unknown,
    ) => CSSRGB)(unitValue(0, 'number'), unitValue(0, 'number'), unitValue(255, 'number'));
  }
  if (lower === 'transparent') {
    return new (CSSRGB as unknown as new (
      r: unknown,
      g: unknown,
      b: unknown,
      a?: unknown,
    ) => CSSRGB)(
      unitValue(0, 'number'),
      unitValue(0, 'number'),
      unitValue(0, 'number'),
      unitValue(0, 'percent'),
    );
  }
  var hex = parseHexColor(text);
  if (hex !== null) return hex;
  var rgb = parseRgbColor(text);
  if (rgb !== null) return rgb;
  var hsl = parseHslColor(text);
  if (hsl !== null) return hsl;
  var hwb = parseHwbColor(text);
  if (hwb !== null) return hwb;
  var colorMatch =
    /^color\(\s*srgb\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)(?:\s*\/\s*([^\s]+))?\s*\)$/i.exec(text);
  if (colorMatch !== null) {
    var toChannel = function (token: string): unknown {
      var value = Number(token);
      if (!Number.isFinite(value)) return null;
      return unitValue(token.endsWith('%') ? value : value * 100, 'percent');
    };
    var rChannel = toChannel(colorMatch[1]!);
    var gChannel = toChannel(colorMatch[2]!);
    var bChannel = toChannel(colorMatch[3]!);
    var aChannel: unknown = undefined;
    if (colorMatch[4] !== undefined) {
      var alphaNum = Number(colorMatch[4]);
      aChannel = unitValue(colorMatch[4].endsWith('%') ? alphaNum : alphaNum * 100, 'percent');
    }
    if (rChannel !== null && gChannel !== null && bChannel !== null) {
      return new (CSSRGB as unknown as new (
        r: unknown,
        g: unknown,
        b: unknown,
        a?: unknown,
      ) => CSSRGB)(rChannel, gChannel, bChannel, aChannel);
    }
  }
  var named = parseColor(text);
  if (named !== null) {
    var namedRgb = parseRgbColor(named);
    if (namedRgb !== null) return namedRgb;
    var namedHex = parseHexColor(named);
    if (namedHex !== null) return namedHex;
  }
  throw colorSyntaxError("'" + text + "' is not a valid color.");
}

function colorText(this: ColorRecord): string {
  var name = (this as { constructor?: { name?: string } }).constructor?.name || 'CSSColorValue';
  var values: unknown[] = [];
  if (name === 'CSSRGB') values = [this._r, this._g, this._b];
  else if (name === 'CSSHSL') values = [this._h, this._s, this._l];
  else if (name === 'CSSHWB') values = [this._h, this._w, this._b];
  else if (name === 'CSSLab' || name === 'CSSOKLab') values = [this._l, this._a, this._b];
  else if (name === 'CSSLCH' || name === 'CSSOKLCH') values = [this._l, this._c, this._h];
  return name.replace('CSS', '').toLowerCase() + '(' + values.map(String).join(', ') + ')';
}

export function installTypedOmColor(): void {
  var constructors = [CSSColorValue, CSSRGB, CSSHSL, CSSHWB, CSSLab, CSSLCH, CSSOKLab, CSSOKLCH];
  for (var index = 0; index < constructors.length; index++) {
    var ctor = constructors[index]!;
    if (ctor !== CSSColorValue) {
      Object.setPrototypeOf(ctor.prototype, CSSColorValue.prototype);
    }
    Object.defineProperty(ctor.prototype, Symbol.toStringTag, {
      value: ctor.name,
      configurable: true,
    });
    Object.defineProperty(ctor.prototype, 'toString', {
      configurable: true,
      writable: true,
      value: colorText,
    });
  }
  Object.setPrototypeOf(CSSColorValue.prototype, CSSStyleValue.prototype);
  defineChannel(CSSRGB.prototype, 'r', '_r', function (value) {
    return percentChannel(value, true);
  });
  defineChannel(CSSRGB.prototype, 'g', '_g', function (value) {
    return percentChannel(value, true);
  });
  defineChannel(CSSRGB.prototype, 'b', '_b', function (value) {
    return percentChannel(value, true);
  });
  defineChannel(CSSRGB.prototype, 'alpha', '_alpha', function (value) {
    return percentChannel(value);
  });
  defineChannel(CSSHSL.prototype, 'h', '_h', function (value) {
    return angleChannel(value, 'degree', 'keyword');
  });
  defineChannel(CSSHSL.prototype, 's', '_s', function (value) {
    return percentChannel(value);
  });
  defineChannel(CSSHSL.prototype, 'l', '_l', function (value) {
    return percentChannel(value);
  });
  defineChannel(CSSHSL.prototype, 'alpha', '_alpha', function (value) {
    return percentChannel(value);
  });
  defineChannel(CSSHWB.prototype, 'h', '_h', function (value) {
    return angleChannel(value, 'type-error', 'type-error');
  });
  defineChannel(CSSHWB.prototype, 'w', '_w', function (value) {
    return percentChannel(value);
  });
  defineChannel(CSSHWB.prototype, 'b', '_b', function (value) {
    return percentChannel(value);
  });
  defineChannel(CSSHWB.prototype, 'alpha', '_alpha', function (value) {
    return percentChannel(value);
  });
  for (var labCtor of [CSSLab, CSSOKLab] as unknown as { prototype: object }[]) {
    defineChannel(labCtor.prototype, 'l', '_l', function (value) {
      return percentChannel(value);
    });
    defineChannel(labCtor.prototype, 'a', '_a', function (value) {
      return numberChannel(value);
    });
    defineChannel(labCtor.prototype, 'b', '_b', function (value) {
      return numberChannel(value);
    });
    defineChannel(labCtor.prototype, 'alpha', '_alpha', function (value) {
      return percentChannel(value);
    });
  }
  for (var lchCtor of [CSSLCH, CSSOKLCH] as unknown as { prototype: object }[]) {
    defineChannel(lchCtor.prototype, 'l', '_l', function (value) {
      return percentChannel(value);
    });
    defineChannel(lchCtor.prototype, 'c', '_c', function (value) {
      return percentChannel(value);
    });
    defineChannel(lchCtor.prototype, 'h', '_h', function (value) {
      return angleChannel(value, 'degree', 'keyword');
    });
    defineChannel(lchCtor.prototype, 'alpha', '_alpha', function (value) {
      return percentChannel(value);
    });
  }
  Object.defineProperty(CSSColorValue, 'parse', {
    configurable: true,
    writable: true,
    value: function (text: unknown) {
      return parseColorValue(text);
    },
  });
  Object.assign(globalThis, {
    CSSColorValue,
    CSSRGB,
    CSSHSL,
    CSSHWB,
    CSSLab,
    CSSLCH,
    CSSOKLab,
    CSSOKLCH,
  });
}
