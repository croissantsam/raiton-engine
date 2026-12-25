// The geometry interfaces: `DOMPointReadOnly`, `DOMPoint`, `DOMRectReadOnly`,
// `DOMRect` and `DOMQuad`. The module installs lazily in a realm and every
// class it makes belongs to that realm, so a method called from another realm
// builds its `[Default] toJSON` result in the realm of the function.

function numberOr(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  return Number(value);
}

function pointInit(value: unknown): { x: number; y: number; z: number; w: number } {
  if (value === null || typeof value !== 'object') {
    return { x: 0, y: 0, z: 0, w: 1 };
  }
  const record = value as Record<string, unknown>;
  return {
    x: numberOr(record['x'], 0),
    y: numberOr(record['y'], 0),
    z: numberOr(record['z'], 0),
    w: numberOr(record['w'], 1),
  };
}

function rectInit(value: unknown): { x: number; y: number; width: number; height: number } {
  if (value === null || typeof value !== 'object') {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const record = value as Record<string, unknown>;
  return {
    x: numberOr(record['x'], 0),
    y: numberOr(record['y'], 0),
    width: numberOr(record['width'], 0),
    height: numberOr(record['height'], 0),
  };
}

class DOMRectReadOnly {
  private _x: number;
  private _y: number;
  private _width: number;
  private _height: number;

  constructor(x?: unknown, y?: unknown, width?: unknown, height?: unknown) {
    this._x = numberOr(x, 0);
    this._y = numberOr(y, 0);
    this._width = numberOr(width, 0);
    this._height = numberOr(height, 0);
  }

  get x(): number {
    return this._x;
  }
  get y(): number {
    return this._y;
  }
  get width(): number {
    return this._width;
  }
  get height(): number {
    return this._height;
  }
  get top(): number {
    return this._y;
  }
  get left(): number {
    return this._x;
  }
  get right(): number {
    return this._x + this._width;
  }
  get bottom(): number {
    return this._y + this._height;
  }
  toJSON(): Record<string, number> {
    return {
      x: this._x,
      y: this._y,
      width: this._width,
      height: this._height,
      top: this.top,
      right: this.right,
      bottom: this.bottom,
      left: this.left,
    };
  }
  static fromRect(other?: unknown): DOMRectReadOnly {
    const r = rectInit(other);
    return new DOMRectReadOnly(r.x, r.y, r.width, r.height);
  }
}

class DOMRect extends DOMRectReadOnly {
  // A setter alone on the subclass would shadow the getter of the base class
  // prototype, so each mutable coordinate keeps both accessors here.
  override get x(): number {
    return (this as unknown as Record<string, number>)['_x']!;
  }
  override set x(value: number) {
    (this as unknown as Record<string, number>)['_x'] = value;
  }
  override get y(): number {
    return (this as unknown as Record<string, number>)['_y']!;
  }
  override set y(value: number) {
    (this as unknown as Record<string, number>)['_y'] = value;
  }
  override get width(): number {
    return (this as unknown as Record<string, number>)['_width']!;
  }
  override set width(value: number) {
    (this as unknown as Record<string, number>)['_width'] = value;
  }
  override get height(): number {
    return (this as unknown as Record<string, number>)['_height']!;
  }
  override set height(value: number) {
    (this as unknown as Record<string, number>)['_height'] = value;
  }
  static override fromRect(other?: unknown): DOMRect {
    const r = rectInit(other);
    return new DOMRect(r.x, r.y, r.width, r.height);
  }
}

class DOMPointReadOnly {
  private _x: number;
  private _y: number;
  private _z: number;
  private _w: number;

  constructor(x?: unknown, y?: unknown, z?: unknown, w?: unknown) {
    this._x = numberOr(x, 0);
    this._y = numberOr(y, 0);
    this._z = numberOr(z, 0);
    this._w = numberOr(w, 1);
  }

  get x(): number {
    return this._x;
  }
  get y(): number {
    return this._y;
  }
  get z(): number {
    return this._z;
  }
  get w(): number {
    return this._w;
  }
  toJSON(): Record<string, number> {
    return { x: this._x, y: this._y, z: this._z, w: this._w };
  }
  matrixTransform(matrix?: unknown): DOMPoint {
    const m = (matrix === null || typeof matrix !== 'object' ? {} : matrix) as Record<
      string,
      unknown
    >;
    const a = numberOr(m['a'], 1);
    const b = numberOr(m['b'], 0);
    const c = numberOr(m['c'], 0);
    const d = numberOr(m['d'], 1);
    const e = numberOr(m['e'], 0);
    const f = numberOr(m['f'], 0);
    const result = new DOMPoint(
      a * this._x + c * this._y + e,
      b * this._x + d * this._y + f,
      this._z,
      this._w,
    );
    return this instanceof DOMPoint
      ? result
      : new DOMPointReadOnly(result.x, result.y, result.z, result.w);
  }
  static fromPoint(other?: unknown): DOMPointReadOnly {
    const p = pointInit(other);
    return new DOMPointReadOnly(p.x, p.y, p.z, p.w);
  }
}

class DOMPoint extends DOMPointReadOnly {
  override get x(): number {
    return (this as unknown as Record<string, number>)['_x']!;
  }
  override set x(value: number) {
    (this as unknown as Record<string, number>)['_x'] = value;
  }
  override get y(): number {
    return (this as unknown as Record<string, number>)['_y']!;
  }
  override set y(value: number) {
    (this as unknown as Record<string, number>)['_y'] = value;
  }
  override get z(): number {
    return (this as unknown as Record<string, number>)['_z']!;
  }
  override set z(value: number) {
    (this as unknown as Record<string, number>)['_z'] = value;
  }
  override get w(): number {
    return (this as unknown as Record<string, number>)['_w']!;
  }
  override set w(value: number) {
    (this as unknown as Record<string, number>)['_w'] = value;
  }
  static override fromPoint(other?: unknown): DOMPoint {
    const p = pointInit(other);
    return new DOMPoint(p.x, p.y, p.z, p.w);
  }
}

function pointOf(value: unknown): DOMPoint {
  const p = pointInit(value);
  return new DOMPoint(p.x, p.y, p.z, p.w);
}

class DOMQuad {
  private _p1: DOMPoint;
  private _p2: DOMPoint;
  private _p3: DOMPoint;
  private _p4: DOMPoint;

  constructor(p1?: unknown, p2?: unknown, p3?: unknown, p4?: unknown) {
    this._p1 = pointOf(p1);
    this._p2 = pointOf(p2);
    this._p3 = pointOf(p3);
    this._p4 = pointOf(p4);
  }

  get p1(): DOMPoint {
    return this._p1;
  }
  get p2(): DOMPoint {
    return this._p2;
  }
  get p3(): DOMPoint {
    return this._p3;
  }
  get p4(): DOMPoint {
    return this._p4;
  }
  toJSON(): Record<string, DOMPoint> {
    return { p1: this._p1, p2: this._p2, p3: this._p3, p4: this._p4 };
  }
  getBounds(): DOMRect {
    const xs = [this._p1.x, this._p2.x, this._p3.x, this._p4.x];
    const ys = [this._p1.y, this._p2.y, this._p3.y, this._p4.y];
    const left = Math.min.apply(null, xs);
    const right = Math.max.apply(null, xs);
    const top = Math.min.apply(null, ys);
    const bottom = Math.max.apply(null, ys);
    return new DOMRect(left, top, right - left, bottom - top);
  }
  static fromRect(other?: unknown): DOMQuad {
    const r = rectInit(other);
    return new DOMQuad(
      { x: r.x, y: r.y },
      { x: r.x + r.width, y: r.y },
      { x: r.x + r.width, y: r.y + r.height },
      { x: r.x, y: r.y + r.height },
    );
  }
  static fromQuad(other?: unknown): DOMQuad {
    const record =
      other === null || typeof other !== 'object' ? {} : (other as Record<string, unknown>);
    return new DOMQuad(record['p1'], record['p2'], record['p3'], record['p4']);
  }
}

Object.defineProperty(DOMRectReadOnly.prototype, Symbol.toStringTag, {
  value: 'DOMRectReadOnly',
  configurable: true,
});
Object.defineProperty(DOMRect.prototype, Symbol.toStringTag, {
  value: 'DOMRect',
  configurable: true,
});
Object.defineProperty(DOMPointReadOnly.prototype, Symbol.toStringTag, {
  value: 'DOMPointReadOnly',
  configurable: true,
});
Object.defineProperty(DOMPoint.prototype, Symbol.toStringTag, {
  value: 'DOMPoint',
  configurable: true,
});
Object.defineProperty(DOMQuad.prototype, Symbol.toStringTag, {
  value: 'DOMQuad',
  configurable: true,
});

const classes: [string, unknown][] = [
  ['DOMRectReadOnly', DOMRectReadOnly],
  ['DOMRect', DOMRect],
  ['DOMPointReadOnly', DOMPointReadOnly],
  ['DOMPoint', DOMPoint],
  ['DOMQuad', DOMQuad],
];
for (const [name, value] of classes) {
  Object.defineProperty(globalThis, name, {
    value: value,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}
