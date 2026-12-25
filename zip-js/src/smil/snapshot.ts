// Active animated presentation values for the host snapshot.
//
// Each entry holds the raw node identifier, the lowercased attribute name and
// the value, with no duplicate for one node and attribute. The realm calls it
// before it closes so the host can paint the animated SVG tree.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface ElementLike {
    localName?: string;
    __node?: number;
    currentScale?: number;
    getAttribute?: (name: string) => string | null;
    getAttributeNS?: (namespace: string, name: string) => string | null;
    parentElement?: ElementLike | null;
    parentNode?: ElementLike | null;
  }

  interface DocumentLike {
    getElementsByTagName?: (
      name: string,
    ) => { length: number; [index: number]: ElementLike } | null;
    documentElement?: (ElementLike & { localName?: string }) | null;
    getElementById?: (id: string) => ElementLike | null;
  }

  interface SmilHost {
    __zipInstallSmilLazy?: () => void;
    __zipSvgAnimatedValue?: (target: ElementLike, name: string) => unknown;
  }

  var host = zipHost as unknown as SmilHost;

  function snapshot(): string {
    var doc = (globalThis as unknown as { document?: DocumentLike }).document;
    if (!doc || typeof doc.getElementsByTagName !== 'function') return '';
    var names = ['animate', 'set', 'animateMotion', 'animateTransform', 'animateColor'];
    var animations: ElementLike[] = [];
    for (var i = 0; i < names.length; i += 1) {
      var list = doc.getElementsByTagName(names[i]!);
      if (list && list.length) {
        for (var j = 0; j < list.length; j += 1) {
          var entry = list[j];
          if (entry) animations.push(entry);
        }
      }
    }
    var out: string[] = [];
    var root = doc.documentElement;
    if (root && typeof root.__node === 'number' && root.localName === 'svg') {
      var scale: unknown = null;
      try {
        scale = root.currentScale;
      } catch (error) {}
      if (typeof scale === 'number' && isFinite(scale) && scale !== 0 && scale !== 1) {
        out.push(root.__node + '\tcurrentscale\t' + encodeURIComponent(String(scale)));
      }
    }
    if (animations.length === 0) return out.join('\n');
    var ensure = host.__zipInstallSmilLazy;
    if (typeof ensure === 'function') {
      try {
        ensure();
      } catch (error) {}
    }
    var read = host.__zipSvgAnimatedValue;
    if (typeof read !== 'function') return out.join('\n');
    var seen: Record<string, boolean> = {};
    for (var a = 0; a < animations.length; a += 1) {
      var animation = animations[a]!;
      var name =
        animation.localName === 'animateMotion'
          ? 'transform'
          : animation.getAttribute
            ? animation.getAttribute('attributeName')
            : null;
      if (!name) continue;
      var href: string | null =
        animation.getAttribute && animation.getAttribute('href') !== null
          ? animation.getAttribute!('href')
          : null;
      if (href === null || href === undefined) {
        try {
          if (animation.getAttributeNS) {
            href = animation.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
          }
        } catch (error) {}
      }
      var target: ElementLike | null = null;
      if (href) {
        if (String(href).charAt(0) === '#') {
          var id = String(href).slice(1).replace(/\\(.)/g, '$1');
          target =
            typeof doc.getElementById === 'function'
              ? (doc.getElementById(id) as ElementLike | null)
              : null;
        }
      } else {
        target = animation.parentElement || animation.parentNode || null;
      }
      if (!target || typeof target.__node !== 'number') continue;
      var key = target.__node + '|' + String(name).toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      var value: unknown = null;
      try {
        value = read(target, name);
      } catch (error) {
        value = null;
      }
      if (value === null || value === undefined) continue;
      var text = String(value);
      if (text === '') continue;
      out.push(target.__node + '\t' + String(name).toLowerCase() + '\t' + encodeURIComponent(text));
    }
    return out.join('\n');
  }

  (zipHost as unknown as Record<string, unknown>)['__zipSmilSnapshotResult'] = snapshot;
})();
