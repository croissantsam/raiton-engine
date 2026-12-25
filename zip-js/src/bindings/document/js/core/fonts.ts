import { host as zipHost } from 'zip:host';
import { Document } from './document-class';
import type { FontDescriptors, FontDocumentLike, FontFaceRecord, FontFaceSetRecord } from './types';

export function installFonts(): void {
  var FONT_SETS = new WeakMap<object, FontFaceSetRecord>();
  var MATH_FONT_REQUESTS: Record<string, Promise<unknown>> = {};
  function fontFamilyKey(family: unknown) {
    return String(family)
      .replace(/^[\s"']+|[\s"']+$/g, '')
      .toLowerCase();
  }
  function fontSourceUrl(face: {
    __zipSource?: unknown;
    __zipDocument?: FontDocumentLike;
  }): string | null {
    var source = String(face.__zipSource || '');
    var match = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/i.exec(source);
    if (match === null) return null;
    var raw = (
      match[1] !== undefined ? match[1] : match[2] !== undefined ? match[2] : match[3]
    )!.trim();
    if (raw === '' || raw.slice(0, 5).toLowerCase() === 'data:') return null;
    var doc: FontDocumentLike | undefined = face.__zipDocument || globalThis.document;
    var base = ((doc && (doc.baseURI || doc.URL)) ||
      (globalThis.location && globalThis.location.href) ||
      '') as string;
    try {
      return new URL(raw, base).href;
    } catch (error) {
      return raw;
    }
  }
  function parseLoadedFont(face: FontFaceRecord, buffer: ArrayBuffer | null) {
    if (
      buffer === null ||
      buffer === undefined ||
      typeof zipHost.__zipParseMathFont !== 'function'
    ) {
      return;
    }
    try {
      var metrics = zipHost.__zipParseMathFont(new Uint8Array(buffer));
      if (metrics === null || metrics === undefined) return;
      if (!(zipHost as unknown as { __zipMathFonts?: unknown }).__zipMathFonts)
        (zipHost as unknown as { __zipMathFonts: unknown }).__zipMathFonts = {};
      (zipHost as unknown as { __zipMathFonts: Record<string, unknown> }).__zipMathFonts[
        fontFamilyKey(face.family)
      ] = metrics;
      var url = fontSourceUrl(face);
      if (url !== null) MATH_FONT_REQUESTS[url] = Promise.resolve(metrics);
    } catch (error) {}
  }
  // `FontFace` and `FontFaceSet`: the font faces of a document. A face starts
  // unloaded; its `load()` settles after a microtask and asks the host to
  // register the face when a hook exists. The set is iterable, so `loadAllFonts`
  // can map over `document.fonts`.
  function loadFace(face: FontFaceRecord): Promise<FontFaceRecord> {
    if (face.status === 'loaded') return face.loaded;
    if (face.__zipLoading !== undefined) return face.__zipLoading;
    face.status = 'loading';
    face.__zipLoading = new Promise<FontFaceRecord>(function (resolve) {
      var settled = false;
      function finish() {
        if (settled) return;
        settled = true;
        face.status = 'loaded';
        if (typeof zipHost.__zipFontFaceLoaded === 'function') {
          try {
            zipHost.__zipFontFaceLoaded(face);
          } catch (error) {}
        }
        if (face.__zipResolveLoaded) face.__zipResolveLoaded(face);
        resolve(face);
      }
      if (face.__zipBuffer) {
        void Promise.resolve().then(function () {
          parseLoadedFont(face, face.__zipBuffer);
          finish();
        });
        return;
      }
      var url = fontSourceUrl(face);
      if (url === null || typeof fetch !== 'function') {
        void Promise.resolve().then(finish);
        return;
      }
      var pending = MATH_FONT_REQUESTS[url];
      if (pending !== undefined) {
        pending.then(finish, finish);
        return;
      }
      var request: Promise<ArrayBuffer>;
      try {
        request = fetch(url).then(function (response) {
          if (!response || !response.ok) throw new Error('font fetch failed');
          return response.arrayBuffer();
        });
      } catch (error) {
        void Promise.resolve().then(finish);
        return;
      }
      MATH_FONT_REQUESTS[url] = request;
      request.then(function (buffer) {
        parseLoadedFont(face, buffer);
        finish();
      }, finish);
    });
    return face.__zipLoading;
  }
  function FontFace(
    this: FontFaceRecord,
    family: unknown,
    source: unknown,
    descriptors?: FontDescriptors | null,
  ) {
    if (!(this instanceof FontFace)) {
      throw new TypeError("Failed to construct 'FontFace': Please use the 'new' operator.");
    }
    if (arguments.length < 2) {
      throw new TypeError("Failed to construct 'FontFace': 2 arguments are required.");
    }
    var name = String(family).replace(/^[\s"']+|[\s"']+$/g, '');
    if (name === '') {
      throw new SyntaxError("Failed to construct 'FontFace': family is empty.");
    }
    var text = '';
    var buffer = null;
    if (typeof source === 'string') {
      text = source;
    } else if (
      source !== null &&
      typeof source === 'object' &&
      (typeof (source as { byteLength?: unknown }).byteLength === 'number' ||
        source instanceof ArrayBuffer)
    ) {
      if (source instanceof ArrayBuffer) buffer = source;
      else if ((source as { buffer?: unknown }).buffer instanceof ArrayBuffer) {
        buffer = new Uint8Array(
          (source as { buffer: ArrayBuffer }).buffer,
          (source as { byteOffset?: number }).byteOffset || 0,
          (source as { byteLength: number }).byteLength,
        ).slice().buffer;
      }
      text = 'url(data:font/woff;base64,)';
    } else {
      throw new TypeError("Failed to construct 'FontFace': source is not a valid source.");
    }
    this.family = name;
    this.__zipSource = text;
    this.__zipBuffer = buffer;
    var desc: FontDescriptors =
      descriptors !== null && typeof descriptors === 'object' ? descriptors : {};
    this.style = desc.style !== undefined ? String(desc.style) : 'normal';
    this.weight = desc.weight !== undefined ? String(desc.weight) : 'normal';
    this.stretch = desc.stretch !== undefined ? String(desc.stretch) : 'normal';
    this.unicodeRange = desc.unicodeRange !== undefined ? String(desc.unicodeRange) : 'U+0-10FFFF';
    this.variant = desc.variant !== undefined ? String(desc.variant) : 'normal';
    this.featureSettings =
      desc.featureSettings !== undefined ? String(desc.featureSettings) : 'normal';
    this.variationSettings =
      desc.variationSettings !== undefined ? String(desc.variationSettings) : 'normal';
    this.display = desc.display !== undefined ? String(desc.display) : 'auto';
    this.ascentOverride =
      desc.ascentOverride !== undefined ? String(desc.ascentOverride) : 'normal';
    this.descentOverride =
      desc.descentOverride !== undefined ? String(desc.descentOverride) : 'normal';
    this.lineGapOverride =
      desc.lineGapOverride !== undefined ? String(desc.lineGapOverride) : 'normal';
    this.status = 'unloaded';
    this.__zipLoading = undefined;
    var resolveLoaded: ((face: FontFaceRecord) => void) | null = null;
    var self = this;
    this.loaded = new Promise<FontFaceRecord>(function (resolve) {
      resolveLoaded = resolve;
      if (self.status === 'loaded') resolve(self);
    });
    this.__zipResolveLoaded = resolveLoaded;
  }
  FontFace.prototype.load = function (this: FontFaceRecord) {
    return loadFace(this);
  };
  Object.defineProperty(FontFace.prototype, Symbol.toStringTag, {
    value: 'FontFace',
    configurable: true,
  });
  if (typeof globalThis.FontFace !== 'function')
    (globalThis as unknown as { FontFace: unknown }).FontFace = FontFace;
  function FontFaceSet(this: FontFaceSetRecord) {
    this.__zipFaces = [];
    this.__zipReady = Promise.resolve(this);
    this.status = 'loaded';
  }
  Object.defineProperty(FontFaceSet.prototype, 'size', {
    get: function (this: FontFaceSetRecord) {
      return this.__zipFaces.length;
    },
    configurable: true,
  });
  Object.defineProperty(FontFaceSet.prototype, 'ready', {
    get: function (this: FontFaceSetRecord) {
      if (this.__zipFaces.length === 0) return Promise.resolve(this);
      return this.load().then(function (this: FontFaceSetRecord) {
        return this;
      });
    },
    configurable: true,
  });
  FontFaceSet.prototype.__zipScanDocument = function (
    this: FontFaceSetRecord,
    doc: FontDocumentLike,
  ) {
    var nodes = doc.querySelectorAll ? doc.querySelectorAll('style') : [];
    for (var index = 0; index < nodes.length; index++) {
      var text = typeof nodes[index]!.textContent === 'string' ? nodes[index]!.textContent! : '';
      var facePattern = /@font-face\s*\{([^}]*)\}/gi;
      var faceMatch;
      while ((faceMatch = facePattern.exec(text)) !== null) {
        var body = faceMatch[1]!;
        var familyMatch = /font-family\s*:\s*([^;]+)/i.exec(body);
        var sourceMatch = /src\s*:\s*([^;]+)/i.exec(body);
        if (familyMatch === null || sourceMatch === null) continue;
        var family: string | null = familyMatch[1]!.replace(/^[\s"']+|[\s"']+$/g, '');
        if (family === '') continue;
        var urlMatch = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/i.exec(sourceMatch[1]!);
        if (urlMatch === null) continue;
        var raw = (
          urlMatch[1] !== undefined
            ? urlMatch[1]
            : urlMatch[2] !== undefined
              ? urlMatch[2]
              : urlMatch[3]
        )!.trim();
        if (raw === '') continue;
        var base = (doc.baseURI ||
          doc.URL ||
          (globalThis.location && globalThis.location.href) ||
          '') as string;
        var resolved;
        try {
          resolved = new URL(raw, base).href;
        } catch (error) {
          resolved = raw;
        }
        for (var old = 0; old < this.__zipFaces.length; old++) {
          if (
            this.__zipFaces[old]!.family === family &&
            this.__zipFaces[old]!.__zipSource === 'url("' + resolved + '")'
          ) {
            family = null;
            break;
          }
        }
        if (family === null) continue;
        var face = new (FontFace as unknown as new (
          family: string,
          source: string,
        ) => FontFaceRecord)(family, 'url("' + resolved + '")');
        face.__zipDocument = doc;
        this.add(face);
      }
    }
  };
  FontFaceSet.prototype.add = function (this: FontFaceSetRecord, face: FontFaceRecord) {
    if (face !== null && typeof face === 'object' && this.__zipFaces.indexOf(face) < 0) {
      this.__zipFaces.push(face);
    }
    return this;
  };
  FontFaceSet.prototype.delete = function (this: FontFaceSetRecord, face: FontFaceRecord) {
    var at = this.__zipFaces.indexOf(face);
    if (at < 0) return false;
    this.__zipFaces.splice(at, 1);
    return true;
  };
  FontFaceSet.prototype.has = function (this: FontFaceSetRecord, face: FontFaceRecord) {
    return this.__zipFaces.indexOf(face) >= 0;
  };
  FontFaceSet.prototype.clear = function (this: FontFaceSetRecord) {
    this.__zipFaces.length = 0;
  };
  FontFaceSet.prototype.forEach = function (
    this: FontFaceSetRecord,
    callback: (face: FontFaceRecord, key: FontFaceRecord, set: FontFaceSetRecord) => void,
    thisArg?: unknown,
  ) {
    var faces = this.__zipFaces.slice();
    for (var index = 0; index < faces.length; index += 1) {
      callback.call(thisArg, faces[index]!, faces[index]!, this);
    }
  };
  FontFaceSet.prototype.values = function (this: FontFaceSetRecord) {
    return this.__zipFaces.slice()[Symbol.iterator]();
  };
  FontFaceSet.prototype.keys = FontFaceSet.prototype.values;
  FontFaceSet.prototype.entries = function (this: FontFaceSetRecord) {
    var out: Array<[FontFaceRecord, FontFaceRecord]> = [];
    var faces = this.__zipFaces;
    for (var index = 0; index < faces.length; index += 1) {
      out.push([faces[index]!, faces[index]!]);
    }
    return out[Symbol.iterator]();
  };
  FontFaceSet.prototype[Symbol.iterator] = FontFaceSet.prototype.values;
  FontFaceSet.prototype.load = function (this: FontFaceSetRecord) {
    var faces = this.__zipFaces.slice();
    var loads: Array<Promise<FontFaceRecord>> = [];
    for (var index = 0; index < faces.length; index += 1) {
      loads.push(loadFace(faces[index]!));
    }
    return Promise.all(loads);
  };
  FontFaceSet.prototype.check = function () {
    return true;
  };
  FontFaceSet.prototype.addEventListener = function () {};
  FontFaceSet.prototype.removeEventListener = function () {};
  FontFaceSet.prototype.dispatchEvent = function () {
    return true;
  };
  // `document.fonts` is the font face set of the document. Fonts are
  // available as soon as the document loads, so `ready` is resolved.
  Object.defineProperty(Document.prototype, 'fonts', {
    get: function (this: FontDocumentLike) {
      var existing = FONT_SETS.get(this);
      if (existing !== undefined) {
        if (typeof existing.__zipScanDocument === 'function') existing.__zipScanDocument(this);
        return existing;
      }
      var faceSet = new (FontFaceSet as unknown as new () => FontFaceSetRecord)();
      if (typeof faceSet.__zipScanDocument === 'function') faceSet.__zipScanDocument(this);
      FONT_SETS.set(this, faceSet);
      return faceSet;
    },
    enumerable: true,
    configurable: true,
  });
}
