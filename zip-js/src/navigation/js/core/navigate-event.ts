import { applyScrollForURL } from './scroll';
import type { NavigationDestination, NavigationHistoryEntry } from './entry';
import type { NavigationTransition } from './transitions';
import type { NavigateEventInit, NavigateEventOptions } from './types';

export class NavigateEvent extends Event {
  declare __navigationType: string;
  declare __destination: NavigationDestination;
  declare __canIntercept: boolean;
  declare __cancelable: boolean;
  declare __userInitiated: boolean;
  declare __hashChange: boolean;
  declare __signal: AbortSignal;
  declare __formData: unknown;
  declare __downloadRequest: unknown;
  declare __info: unknown;
  declare __sourceElement: Element | null;
  declare __hasUAVisualTransition: boolean;
  declare __intercepted: boolean;
  declare __handled: Promise<unknown>;
  declare __handlers: Array<(...args: unknown[]) => unknown>;
  declare __precommitHandlers: Array<(...args: unknown[]) => unknown>;
  declare __precommitPromises: Array<Promise<unknown>>;
  declare __hasPrecommit: boolean;
  declare __precommitOpen: boolean;
  declare __focusReset: string;
  declare __focusGeneration: number;
  declare __fromAPI: boolean;
  declare __fromEntry: unknown;
  declare __redirectHistory: unknown;
  declare __scroll: (() => void) | null;
  declare __scrollMode: string;
  declare __scrollDone: boolean;
  declare __scrollRestore: unknown;
  declare __scrollGeneration: number;
  declare __dispatchComplete: boolean;
  declare __finished: boolean;
  declare __trusted: boolean;
  declare __zipWindow: Window | undefined;
  declare __zipController: AbortController | null | undefined;
  declare __zipAddress: string | undefined;
  declare __transitionReject: ((error: unknown) => void) | null;
  declare __transition?: NavigationTransition;
  declare __transitionResolve?: ((value: unknown) => void) | undefined;
  declare __transitionResolveCommitted?: ((entry: unknown) => void) | undefined;
  declare __transitionRejectCommitted?: ((error: unknown) => void) | undefined;
  declare __resolveCommitted?: ((entry: NavigationHistoryEntry) => void) | undefined;
  declare __rejectCommitted?: ((error: unknown) => void) | undefined;
  constructor(type: string, eventInitDict: NavigateEventInit) {
    if (
      eventInitDict === undefined ||
      eventInitDict === null ||
      typeof eventInitDict !== 'object'
    ) {
      throw new TypeError('NavigateEventInit is required');
    }
    if (eventInitDict.destination === undefined) {
      throw new TypeError('The destination member is required');
    }
    if (eventInitDict.signal === undefined) {
      throw new TypeError('The signal member is required');
    }
    var init = eventInitDict;
    var navigationType = init.navigationType === undefined ? 'push' : init.navigationType;
    if (
      navigationType !== 'push' &&
      navigationType !== 'replace' &&
      navigationType !== 'traverse' &&
      navigationType !== 'reload'
    ) {
      throw new TypeError('Invalid navigationType');
    }
    super(type, init as EventInit);
    this.__navigationType = navigationType;
    this.__destination = init.destination!;
    this.__canIntercept = init.canIntercept === true;
    this.__cancelable = init.cancelable === true;
    this.__userInitiated = init.userInitiated === true;
    this.__hashChange = init.hashChange === true;
    this.__signal = init.signal!;
    this.__formData = init.formData === undefined ? null : init.formData;
    this.__downloadRequest = init.downloadRequest === undefined ? null : init.downloadRequest;
    this.__info = init.info;
    this.__sourceElement = init.sourceElement === undefined ? null : init.sourceElement;
    this.__hasUAVisualTransition = init.hasUAVisualTransition === true;
    this.__intercepted = false;
    this.__handled = Promise.resolve();
    this.__handlers = [];
    this.__precommitHandlers = [];
    this.__precommitPromises = [];
    this.__hasPrecommit = false;
    this.__precommitOpen = false;
    this.__focusReset = 'after-transition';
    this.__focusGeneration = 0;
    this.__fromAPI = false;
    this.__fromEntry = null;
    this.__redirectHistory = null;
    this.__scroll = null;
    this.__scrollMode = 'auto';
    this.__scrollDone = false;
    this.__scrollRestore = undefined;
    this.__scrollGeneration = 0;
    this.__dispatchComplete = false;
    this.__finished = false;
    this.__trusted = false;
  }
  get navigationType() {
    return this.__navigationType;
  }
  get destination() {
    return this.__destination;
  }
  get canIntercept() {
    return this.__canIntercept;
  }
  get userInitiated() {
    return this.__userInitiated;
  }
  get hashChange() {
    return this.__hashChange;
  }
  get signal() {
    return this.__signal;
  }
  get formData() {
    return this.__formData;
  }
  get downloadRequest() {
    return this.__downloadRequest;
  }
  get info() {
    return this.__info;
  }
  get sourceElement() {
    return this.__sourceElement;
  }
  get hasUAVisualTransition() {
    return this.__hasUAVisualTransition;
  }
  intercept(options?: NavigateEventOptions) {
    if (this.__canIntercept !== true) {
      throw new DOMException('The navigation cannot be intercepted', 'SecurityError');
    }
    if (this.__dispatchComplete === true) {
      throw new DOMException(
        'The navigation event is no longer being dispatched',
        'InvalidStateError',
      );
    }
    var owner = this.__zipWindow;
    if (
      owner !== undefined &&
      owner !== null &&
      owner.frameElement !== undefined &&
      owner.frameElement !== null &&
      owner.frameElement.isConnected === false
    ) {
      throw new DOMException('The frame of the navigation is detached', 'InvalidStateError');
    }
    if (this.defaultPrevented) {
      throw new DOMException('The navigation is already canceled', 'InvalidStateError');
    }
    this.__intercepted = true;
    var init = options && typeof options === 'object' ? options : {};
    if ('handler' in init && init.handler === null) {
      throw new TypeError('The handler must be a function, "manual", or undefined');
    }
    if (typeof init.scroll === 'string') {
      this.__scrollMode = init.scroll;
    } else if (typeof init.scroll === 'function') {
      this.__scroll = init.scroll;
    }
    if (init.focusReset === 'manual' || init.focusReset === 'after-transition') {
      this.__focusReset = init.focusReset;
    } else if (init.focusReset !== undefined) {
      throw new TypeError('Invalid focusReset value');
    }
    if (init.precommitHandler !== undefined && init.precommitHandler !== null) {
      if (typeof init.precommitHandler !== 'function') {
        throw new TypeError('The precommitHandler must be a function');
      }
      if (this.__cancelable !== true) {
        throw new DOMException('The navigation cannot be intercepted', 'InvalidStateError');
      }
      this.__hasPrecommit = true;
      this.__precommitHandlers.push(init.precommitHandler as (...args: unknown[]) => unknown);
    }
    if (init.handler === 'manual') {
      var resolve: ((value: unknown) => void) | undefined;
      var manual = new Promise(function (done) {
        resolve = done;
      });
      this.__handlers.push(function () {
        return manual;
      });
      return resolve;
    }
    if (typeof init.handler === 'function') {
      this.__handlers.push(init.handler as (...args: unknown[]) => unknown);
    }
    return undefined;
  }
  scroll() {
    if (this.__trusted !== true) {
      throw new DOMException('The event is not trusted', 'SecurityError');
    }
    if (this.__intercepted !== true || this.defaultPrevented) {
      throw new DOMException('The navigation is not intercepted', 'InvalidStateError');
    }
    if (
      this.__dispatchComplete !== true ||
      this.__precommitOpen === true ||
      this.__scrollDone === true ||
      this.__finished === true
    ) {
      throw new DOMException('The navigation cannot scroll now', 'InvalidStateError');
    }
    this.__scrollDone = true;
    applyScrollForURL(this.__destination.url, this.__scrollRestore);
    if (this.__scroll !== null) {
      this.__scroll();
    }
  }
}

Object.defineProperty(NavigateEvent.prototype, Symbol.toStringTag, {
  value: 'NavigateEvent',
  configurable: true,
});

export function handlerProperty(prototype: object, type: string) {
  Object.defineProperty(prototype, 'on' + type, {
    get: function () {
      var table = this.__zipHandlers;
      return table && table[type] ? table[type] : null;
    },
    set: function (value) {
      if (this.__zipHandlers === undefined) {
        Object.defineProperty(this, '__zipHandlers', { value: {}, configurable: true });
      }
      var table = this.__zipHandlers;
      if (typeof table[type] === 'function') {
        this.removeEventListener(type, table[type]);
      }
      table[type] = typeof value === 'function' ? value : null;
      if (table[type] !== null) {
        this.addEventListener(type, table[type]);
      }
    },
    configurable: true,
    enumerable: true,
  });
}
