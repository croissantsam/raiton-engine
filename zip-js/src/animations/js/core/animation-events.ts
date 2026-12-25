import { Animation } from './animation-class';
import type { AnimationInternal } from './animation-types';

export function defineAnimationEvents(): void {
  Animation.prototype.addEventListener = function (
    this: AnimationInternal,
    type: unknown,
    listener: unknown,
  ): void {
    if (typeof listener !== 'function' && (listener === null || typeof listener !== 'object'))
      return;
    if (this._listeners === undefined) this._listeners = Object.create(null);
    var listeners = this._listeners as Record<string, Array<(event: unknown) => void>>;
    var key = String(type);
    var list = listeners[key];
    if (list === undefined) {
      list = [];
      listeners[key] = list;
    }
    if (list.indexOf(listener as (event: unknown) => void) === -1)
      list.push(listener as (event: unknown) => void);
  };

  Animation.prototype.removeEventListener = function (
    this: AnimationInternal,
    type: unknown,
    listener: unknown,
  ): void {
    if (this._listeners === undefined) return;
    var listeners = this._listeners as Record<string, Array<(event: unknown) => void>>;
    var list = listeners[String(type)];
    if (list === undefined) return;
    var index = list.indexOf(listener as (event: unknown) => void);
    if (index !== -1) list.splice(index, 1);
  };

  Animation.prototype.dispatchEvent = function (
    this: AnimationInternal,
    event: { type?: unknown; target?: unknown; currentTarget?: unknown },
  ): boolean {
    var key = String(event && event.type !== undefined ? event.type : '');
    try {
      if (event.target === undefined || event.target === null)
        Object.defineProperty(event, 'target', { value: this, configurable: true });
      Object.defineProperty(event, 'currentTarget', { value: this, configurable: true });
    } catch (error) {}
    var handler = (this as unknown as Record<string, unknown>)['on' + key];
    if (typeof handler === 'function') {
      try {
        (handler as (this: unknown, event: unknown) => void).call(this, event);
      } catch (error) {}
    }
    if (this._listeners !== undefined) {
      var listeners = this._listeners;
      var list = listeners[key];
      if (list !== undefined) {
        var copy = list.slice();
        for (var i = 0; i < copy.length; i++) {
          try {
            var entry = copy[i] as unknown;
            if (typeof entry === 'function') (entry as (event: unknown) => void).call(this, event);
            else if (
              entry &&
              typeof (entry as { handleEvent?: unknown }).handleEvent === 'function'
            )
              (entry as { handleEvent: (event: unknown) => void }).handleEvent.call(entry, event);
          } catch (error) {}
        }
      }
    }
    return true;
  };

  Object.defineProperty(Animation.prototype, Symbol.toStringTag, {
    value: 'Animation',
    configurable: true,
  });
}
