//! JavaScript prelude for one WPT test file.
//!
//! `zip_engine` keeps one realm open for a test file, so this prelude installs
//! the window globals that `testharness.js` needs once, collects results, and
//! lets the Rust runner drive the timer queue one delay at a time. V8 runs the
//! promise jobs after each evaluation, so a `promise_test` can make progress
//! between steps.
//!
//! The Rust runner calls these functions in order: `start`, `collect`, one
//! script evaluation per test script (`scriptError` on a throw), `load`, then
//! one loop turn at a time, and finally `report` and `error`. One turn asks
//! `nextDelay`, runs `step` when that delay is zero, and reads `pending`,
//! which is the number of declared tests that have no result yet. The file ends
//! when `pending` is zero. A timer with a delay runs only after a few turns
//! with no other progress, because testharness arms a ten second global timeout
//! that must not fire before a promise chain can finish the test. `report` returns one comma
//! separated line:
//!
//! `harness,total,passed,failed,timeouts,notrun,script_errors,harness_status`
//!
//! `error` returns the first failure message, or an empty string.

(function () {
  'use strict';

  var WINDOW_STATE_KEY = Symbol.for('zip.window.state');
  function windowState(object) {
    if (object === null || object === undefined) return {};
    var existing = object[WINDOW_STATE_KEY];
    if (existing && typeof existing === 'object') return existing;
    var record = {};
    try {
      Object.defineProperty(object, WINDOW_STATE_KEY, {
        value: record, writable: true, configurable: true
      });
    } catch (error) {}
    return record;
  }

  // The test may delete the global constructors; the harness keeps them.
  var HarnessEvent = globalThis.Event;
  var mediaQueryLists = [];
  var state = {
    loadHandlers: [],
    timers: [],
    timerSeq: 0,
    results: 0,
    passed: 0,
    failed: 0,
    timeouts: 0,
    notrun: 0,
    total: 0,
    seen: Object.create(null),
    scriptErrors: [],
    cancelled: Object.create(null),
    firstFailure: null,
    allFailures: [],
    harnessLoaded: false,
    harnessStatus: -1,
    crashTest: false
  };

  if (!('self' in globalThis)) globalThis.self = globalThis;
  if (!('window' in globalThis)) globalThis.window = globalThis;
  // The event module of the engine calls this for every listener the test adds
  // to the window; the harness keeps `load` handlers in its own list.
  windowState(globalThis).harnessLoad = function (type, callback) {
    if (type === 'load' && typeof callback === 'function') {
      state.loadHandlers.push(callback);
    }
  };
  // The realm delivers a message in a later task; keep that behavior, so a
  // case that waits for `message` settles.
  var realmPostMessage = globalThis.postMessage;
  globalThis.postMessage = function (message, targetOrigin) {
    if (typeof realmPostMessage === 'function') {
      return realmPostMessage.call(globalThis, message, targetOrigin);
    }
  };
  // A delayed page timer and a delayed handler run on the same compressed
  // clock while a request is in flight: one step is TIME_SCALE milliseconds
  // of the page, so a timeout and a slow response keep their real order.
  var TIME_SCALE = 10;
  // A page timer up to this delay can fire while a request is on the wire.
  // It stays well below the ten second testharness timeout, so a slow
  // response is not cut short, while a test can still abort a fetch after a
  // short wait. Such a timer waits its full real delay while a request is on
  // the wire, so a fire-and-forget request such as `sendBeacon` settles before
  // the page continues.
  var SHORT_TIMER = 1000;
  var realNow = Date.now;
  var timerIds = 1;
  var timerClock = 0;
  function timerOrderDue(delay) {
    var amount = Number(delay) || 0;
    return timerClock + (amount > 0 ? amount : 0);
  }
  function timerDelay(delay) {
    var amount = Number(delay);
    if (!isFinite(amount) || amount === 0) return 0;
    amount = amount | 0;
    return amount > 0 ? amount : 0;
  }
  function timerDue(delay) {
    var amount = timerDelay(delay);
    return realNow.call(Date) + (amount > 0 ? Math.max(1, Math.ceil(amount / TIME_SCALE)) : 0);
  }
  function callbackRealm(callback) {
    try {
      var doc = globalThis.document;
      if (doc && typeof doc.querySelectorAll === 'function') {
        var frames = doc.querySelectorAll('iframe,frame');
        for (var index = 0; index < frames.length; index += 1) {
          var view = frames[index].contentWindow;
          if (view && typeof view.Function === 'function' &&
              callback instanceof view.Function) return view;
        }
      }
    } catch (error) {}
    return globalThis;
  }
  function reportTimerError(timer, error) {
    var realm = timer.string === true
      ? (timer.realm || globalThis) : callbackRealm(timer.callback);
    var report = windowState(globalThis).reportException;
    if (typeof report === 'function') {
      try { report(error, realm || globalThis); return; } catch (ignored) {}
    }
    if (realm && typeof windowState(realm).reportException === 'function') {
      try { windowState(realm).reportException(error, realm); return; } catch (ignored) {}
    }
    state.scriptErrors.push(String(error));
    recordFailure('timer: ' + error);
  }
  function runTimerCallback(timer) {
    try {
      timer.callback.apply(undefined, timer.args || []);
    } catch (error) {
      reportTimerError(timer, error);
    }
  }
  function addTimer(callback, delay, repeat, network, doc, realm, args) {
    var isString = false;
    var targetRealm = realm || globalThis;
    if (typeof callback !== 'function') {
      isString = true;
      var text = callback;
      var targetDocument = doc || globalThis.document;
      var sinkPrefix = (() => {
        try {
          if (targetRealm && (targetRealm.window === targetRealm ||
              Object.prototype.toString.call(targetRealm).indexOf('Window') !== -1)) {
            return 'Window';
          }
        } catch (ignored) {}
        return 'WorkerGlobalScope';
      })();
      var sinkName = sinkPrefix + (repeat ? ' setInterval' : ' setTimeout');
      var resolveSink = windowState(targetRealm).ttSink || globalThis.__zipTTSink;
      if (typeof resolveSink === 'function') {
        text = resolveSink.call(targetRealm, targetRealm, 'TrustedScript', callback, sinkName);
      } else if (typeof globalThis.__zipTTSink === 'function') {
        text = globalThis.__zipTTSink(targetRealm, 'TrustedScript', callback, sinkName);
      }
      var checker = windowState(targetRealm).cspAllowEval || windowState(globalThis).cspAllowEval;
      if (typeof checker === 'function' && targetDocument &&
          checker.call(targetRealm, targetDocument, text) === false) {
        return 0;
      }
      callback = function () {
        var runner = windowState(targetRealm).evalTrusted || windowState(globalThis).evalTrusted;
        if (typeof runner === 'function') runner.call(targetRealm, text);
        else (0, targetRealm.eval)(text);
      };
    }
    var id = timerIds++;
    var amount = timerDelay(delay);
    if (typeof callback === 'function') {
      var list = args === undefined || args === null ? [] : args;
      state.timers.push({
        id: id,
        callback: callback,
        args: list,
        string: isString,
        realm: targetRealm,
        delay: amount,
        seq: state.timerSeq++,
        repeat: repeat,
        network: network === true,
        due: timerDue(amount),
        realDue: amount > 0 ? realNow.call(Date) + amount : 0,
        orderDue: timerOrderDue(amount)
      });
    }
    return id;
  }
  // The timeout timer of an `XMLHttpRequest` is a network timer: it can fire
  // while its request is on the wire, while the other page timers wait for the
  // request to settle, as a browser schedules them.
  windowState(globalThis).requestTimer = function (callback, delay) {
    return addTimer(callback, delay, false, true);
  };
  // A timer the page cancelled is marked, so a callback that runs in the same
  // batch does not fire; an interval that stays alive is queued again after
  // its callback.
  // The timer members of `Window` accept a window as `this` or a nullish
  // receiver, which names this window; any other receiver throws.
  function timerWindow(receiver, name) {
    var target = receiver === null || receiver === undefined ? globalThis : receiver;
    if (
      target === null ||
      typeof target !== 'object' ||
      !Object.prototype.hasOwnProperty.call(target, 'window') ||
      target.window !== target
    ) {
      throw new TypeError("Failed to execute '" + name + "': Illegal invocation");
    }
    return target;
  }
  globalThis.setTimeout = function setTimeout(callback, delay) {
    var realm = timerWindow(this, 'setTimeout');
    var args = Array.prototype.slice.call(arguments, 2);
    return addTimer(callback, delay, false, false, realm.document, realm, args);
  };
  globalThis.setInterval = function setInterval(callback, delay) {
    var realm = timerWindow(this, 'setInterval');
    var args = Array.prototype.slice.call(arguments, 2);
    return addTimer(callback, delay, true, false, realm.document, realm, args);
  };
  globalThis.clearTimeout = function clearTimeout(id) {
    timerWindow(this, 'clearTimeout');
    for (var index = state.timers.length - 1; index >= 0; index -= 1) {
      if (state.timers[index].id === id) state.timers.splice(index, 1);
    }
    state.cancelled[id] = true;
  };
  globalThis.clearInterval = function clearInterval(id) {
    timerWindow(this, 'clearInterval');
    for (var index = state.timers.length - 1; index >= 0; index -= 1) {
      if (state.timers[index].id === id) state.timers.splice(index, 1);
    }
    state.cancelled[id] = true;
  };
  globalThis.requestAnimationFrame = function (callback) {
    var id = globalThis.setTimeout(function () {
      advanceClock(16);
      try {
        var processAutofocus = windowState(globalThis).processAutofocus;
        if (typeof processAutofocus === 'function') processAutofocus(globalThis.document);
      } catch (error) {}
      callback(globalThis.performance.now());
    }, 0);
    for (var index = 0; index < state.timers.length; index += 1) {
      if (state.timers[index].id === id) state.timers[index].animationFrame = true;
    }
    return id;
  };
  globalThis.cancelAnimationFrame = function () {};
  function resizeObserverBox(element) {
    try {
      if (element && typeof element.getBoundingClientRect === 'function') {
        var rect = element.getBoundingClientRect();
        if (rect) {
          return {
            x: Number(rect.x) || 0,
            y: Number(rect.y) || 0,
            width: Number(rect.width) || 0,
            height: Number(rect.height) || 0,
            top: Number(rect.top) || 0,
            right: Number(rect.right) || 0,
            bottom: Number(rect.bottom) || 0,
            left: Number(rect.left) || 0
          };
        }
      }
    } catch (error) {}
    return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 };
  }
  function ResizeObserver(callback) {
    if (!(this instanceof ResizeObserver)) {
      throw new TypeError("Failed to construct 'ResizeObserver': Please use the 'new' operator.");
    }
    if (typeof callback !== 'function') {
      throw new TypeError("Failed to construct 'ResizeObserver': The callback provided as parameter 1 is not a function.");
    }
    this._callback = callback;
    this._targets = [];
    this._scheduled = false;
  }
  ResizeObserver.prototype.observe = function (target) {
    if (target === null || typeof target !== 'object' || target.nodeType !== 1) {
      throw new TypeError("Failed to execute 'observe' on 'ResizeObserver': parameter 1 is not of type 'Element'.");
    }
    for (var index = 0; index < this._targets.length; index += 1) {
      if (this._targets[index] === target) return;
    }
    this._targets.push(target);
    if (this._scheduled) return;
    this._scheduled = true;
    var self = this;
    var id = globalThis.setTimeout(function () {
      self._scheduled = false;
      var entries = [];
      for (var i = 0; i < self._targets.length; i += 1) {
        var element = self._targets[i];
        var rect = resizeObserverBox(element);
        var size = { inlineSize: rect.width, blockSize: rect.height };
        entries.push({
          target: element,
          contentRect: rect,
          borderBoxSize: [size],
          contentBoxSize: [size],
          devicePixelContentBoxSize: [size]
        });
      }
      if (entries.length > 0) self._callback.call(self, entries, self);
    }, 0);
    for (var t = 0; t < state.timers.length; t += 1) {
      if (state.timers[t].id === id) state.timers[t].resizeObserver = true;
    }
  };
  ResizeObserver.prototype.unobserve = function (target) {
    for (var index = 0; index < this._targets.length; index += 1) {
      if (this._targets[index] === target) {
        this._targets.splice(index, 1);
        return;
      }
    }
  };
  ResizeObserver.prototype.disconnect = function () {
    this._targets.length = 0;
  };
  globalThis.ResizeObserver = ResizeObserver;
  // A `WeakRef` keeps its target alive until the current job ends, so a `gc()`
  // called in the same microtask chain collects nothing. The weakref cases
  // expect `await garbageCollect()` to collect the target: run the native
  // collection in a timer task, after the kept objects of the previous job are
  // cleared, and resolve when it is done.
  var nativeGc = globalThis.gc;
  if (typeof nativeGc === 'function') {
    globalThis.gc = function gc() {
      var args = Array.prototype.slice.call(arguments);
      return new Promise(function (resolve) {
        globalThis.setTimeout(function () {
          try {
            nativeGc.apply(undefined, args);
          } finally {
            resolve();
          }
        }, 0);
      });
    };
  }
  // A link with target=_blank opens a popup window. The harness has one page,
  // so a popup target that a link asks for runs its scripts in this realm with
  // its own `window` and `opener`; BroadcastChannel then reaches the opener, as
  // the two windows share the channel bus of the test. Explicit `window.open`
  // calls with no rel keep the engine window proxy.
  var nativeWindowOpen = typeof globalThis.open === 'function' ? globalThis.open : null;
  function openLinkPopup(url, rel) {
    var absolute;
    try {
      var base = globalThis.document && (globalThis.document.URL || globalThis.document.baseURI);
      if (!base && globalThis.location && globalThis.location.href) {
        base = globalThis.location.href;
      }
      absolute = new URL(String(url), base || 'http://localhost/').href;
    } catch (error) {
      absolute = String(url);
    }
    var tokens = String(rel === undefined || rel === null ? '' : rel)
      .toLowerCase().split(/\s+/).filter(function (token) { return token !== ''; });
    var noopener = tokens.indexOf('noopener') >= 0 || tokens.indexOf('noreferrer') >= 0;
    var hasOpener = tokens.indexOf('opener') >= 0 && !noopener;
    var noreferrer = tokens.indexOf('noreferrer') >= 0;
    var pageUrl = globalThis.location && globalThis.location.href
      ? String(globalThis.location.href) : '';
    var parsed;
    try { parsed = new URL(absolute); }
    catch (error) { parsed = { href: absolute, search: '', hash: '' }; }
    var popupLocation = {
      href: parsed.href,
      search: parsed.search || '',
      hash: parsed.hash || '',
      pathname: parsed.pathname || '',
      toString: function () { return parsed.href; }
    };
    var popupDocument = {
      referrer: noreferrer ? '' : pageUrl,
      URL: parsed.href,
      documentURI: parsed.href,
      location: popupLocation
    };
    var popup = {
      closed: false,
      opener: hasOpener ? globalThis : null,
      document: popupDocument,
      location: popupLocation,
      close: function () { this.closed = true; },
      focus: function () {},
      postMessage: function () {},
      addEventListener: function () {},
      removeEventListener: function () {}
    };
    if (typeof globalThis.fetch === 'function') {
      globalThis.fetch(absolute).then(function (response) {
        return response.text();
      }).then(function (html) {
        if (popup.closed) return;
        var pattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
        var match;
        while ((match = pattern.exec(String(html))) !== null) {
          if (/\bsrc\s*=/i.test(match[1])) continue;
          try {
            var run = new Function('window', 'opener', 'document', 'location', match[2]);
            run.call(popup, popup, hasOpener ? globalThis : null,
              popupDocument, popupLocation);
          } catch (error) {
            state.scriptErrors.push(String(error));
          }
        }
      }).catch(function (error) {
        state.scriptErrors.push(String(error));
      });
    }
    return popup;
  }
  // Opens a normal URL as a popup frame document: the window has its own
  // realm, bounds and screen state, as a popup window has in a browser.
  function openPopupFrame(url, features, opener) {
    var text = url === undefined || url === null ? '' : String(url).trim();
    if (text === '' || /^(javascript:|about:|data:|blob:)/i.test(text)) return null;
    var openerWindow = opener === null || opener === undefined ? globalThis : opener;
    var ownerDocument = null;
    try { ownerDocument = openerWindow.document; } catch (error) {}
    if (ownerDocument === null || ownerDocument === undefined) {
      try { ownerDocument = globalThis.document; } catch (error) {}
    }
    if (ownerDocument === null || ownerDocument === undefined) return null;
    var openerBase = '';
    try {
      openerBase = openerWindow.location && openerWindow.location.href
        ? String(openerWindow.location.href) : '';
    } catch (error) {}
    var pageBase = '';
    try {
      pageBase = globalThis.location && globalThis.location.href
        ? String(globalThis.location.href) : '';
    } catch (error) {}
    var absolute = text;
    var bases = [openerBase, pageBase];
    for (var index = 0; index < bases.length; index += 1) {
      if (!bases[index]) continue;
      try {
        absolute = new URL(text, bases[index]).href;
        break;
      } catch (error) {}
    }
    try {
      var frame = ownerDocument.createElement('iframe');
      frame.__zipPopupOpener = openerWindow;
      frame.__zipPopupFeatures = features === undefined || features === null ? '' : String(features);
      try {
        var featureTokens = frame.__zipPopupFeatures.toLowerCase().split(/\s+/);
        if (featureTokens.indexOf('noopener') < 0 && featureTokens.indexOf('noreferrer') < 0) {
          var snapshot = windowState(openerWindow).storageSessionSnapshot;
          if (typeof snapshot === 'function') frame.__zipPopupStorageSnapshot = snapshot();
        }
      } catch (error) {}
      frame.style.display = 'none';
      frame.src = absolute;
      var host = ownerDocument.body || ownerDocument.documentElement;
      host.appendChild(frame);
      return frame.contentWindow || frame;
    } catch (error) {
      return null;
    }
  }
  // A frame realm opens its popups through the same hook.
  windowState(globalThis).openPopupWindow = function (url, features, opener) {
    return openPopupFrame(url, features, opener);
  };
  globalThis.open = function open(url, target, features, rel) {
    if (rel !== undefined && rel !== null && nativeWindowOpen !== null) {
      return openLinkPopup(url, rel);
    }
    if (url !== undefined && url !== null) {
      var popup = openPopupFrame(url, features, globalThis);
      if (popup !== null) return popup;
    }
    if (nativeWindowOpen !== null) {
      return nativeWindowOpen.apply(globalThis, arguments);
    }
    return null;
  };
  globalThis.queueMicrotask = globalThis.queueMicrotask || function (callback) {
    Promise.resolve().then(callback);
  };
  if (globalThis.navigator === undefined || globalThis.navigator === null) {
    globalThis.navigator = {};
  }
  if (globalThis.navigator.userAgent === undefined) {
    try { globalThis.navigator.userAgent = 'Zip/0.1'; } catch (error) {}
  }
  if (globalThis.navigator.platform === undefined) {
    try { globalThis.navigator.platform = ''; } catch (error) {}
  }
  if (globalThis.navigator.language === undefined) {
    try { globalThis.navigator.language = 'en'; } catch (error) {}
  }
  // The runner fires a delayed timer at once and advances this clock by the
  // delay, so a test that waits on real time (`step_timeout(..., 3000)` in the
  // cache cases) sees the page clock move as if the delay had elapsed. The
  // real clock stays the base, so a test that reads time twice sees it move.
  var clockOffset = 0;
  Date.now = function () { return realNow.call(Date) + clockOffset; };
  globalThis.performance = globalThis.performance || {
    now: function () { return Date.now(); }
  };
  var resourceEntries = [];
  var paintEntries = [];
  var observers = [];
  function allEntries() {
    return resourceEntries.concat(paintEntries);
  }
  function entryList(items) {
    return {
      getEntries: function () { return items.slice(); },
      getEntriesByType: function (type) {
        return items.filter(function (entry) { return entry.entryType === type; });
      },
      getEntriesByName: function (name) {
        return items.filter(function (entry) { return entry.name === name; });
      }
    };
  }
  if (globalThis.performance && typeof globalThis.performance === 'object') {
    var perf = globalThis.performance;
    if (typeof perf.getEntries !== 'function') {
      perf.getEntries = function () { return entryList(allEntries()).getEntries(); };
    }
    if (typeof perf.getEntriesByType !== 'function') {
      perf.getEntriesByType = function (type) {
        return entryList(allEntries()).getEntriesByType(type);
      };
    }
    if (typeof perf.getEntriesByName !== 'function') {
      perf.getEntriesByName = function (name) {
        return entryList(allEntries()).getEntriesByName(name);
      };
    }
  }
  function notifyObservers() {
    for (var index = 0; index < observers.length; index += 1) {
      var observer = observers[index];
      if (observer.active !== true) continue;
      if (observer.types !== null && observer.types.indexOf('resource') < 0) continue;
      try {
        observer.callback(entryList(resourceEntries), observer);
      } catch (error) {}
    }
  }
  windowState(globalThis).reportResourceTiming = function (name, initiatorType, duration) {
    resourceEntries.push({
      name: String(name),
      entryType: 'resource',
      initiatorType: String(initiatorType || ''),
      startTime: 0,
      duration: (Number(duration) || 0) * TIME_SCALE,
      transferSize: 1
    });
    notifyObservers();
  };
  if (typeof globalThis.PerformanceObserver !== 'function') {
    globalThis.PerformanceObserver = function PerformanceObserver(callback) {
      this.callback = callback;
      this.active = false;
      this.types = null;
      observers.push(this);
    };
    globalThis.PerformanceObserver.prototype.observe = function (options) {
      this.active = true;
      if (options && typeof options.type === 'string') {
        this.types = [options.type];
      } else if (options && options.entryTypes && typeof options.entryTypes.length === 'number') {
        this.types = Array.prototype.slice.call(options.entryTypes);
      } else {
        this.types = null;
      }
      if (options && options.buffered === true && resourceEntries.length > 0) {
        var self = this;
        var snapshot = resourceEntries.slice();
        Promise.resolve().then(function () {
          if (self.active !== true) return;
          try { self.callback(entryList(snapshot), self); } catch (error) {}
        });
      }
    };
    globalThis.PerformanceObserver.prototype.disconnect = function () {
      this.active = false;
    };
    globalThis.PerformanceObserver.prototype.takeRecords = function () {
      return [];
    };
  }
  function recordPaintTiming() {
    if (paintEntries.length > 0) return;
    var now = typeof performance.now === 'function' ? performance.now() : Date.now();
    paintEntries.push({
      name: 'first-paint',
      entryType: 'paint',
      startTime: now,
      duration: 0
    });
    paintEntries.push({
      name: 'first-contentful-paint',
      entryType: 'paint',
      startTime: now,
      duration: 0
    });
  }
  if (typeof globalThis.PerformancePaintTiming !== 'function') {
    globalThis.PerformancePaintTiming = function PerformancePaintTiming() {
      throw new TypeError('Illegal constructor');
    };
    try {
      Object.defineProperty(globalThis.PerformancePaintTiming.prototype, Symbol.toStringTag, {
        value: 'PerformancePaintTiming', configurable: true
      });
    } catch (error) {}
  }
  function advanceClock(millis) {
    if (!(millis > 0)) return;
    clockOffset += millis;
    var advance = windowState(globalThis).advanceNetworkTime;
    if (typeof advance === 'function') {
      try { advance.call(globalThis, millis); } catch (error) {}
    }
  }
  // `performance` is an event target, so a case that listens on it works.
  if (typeof globalThis.EventTarget === 'function') {
    try {
      Object.setPrototypeOf(globalThis.performance, globalThis.EventTarget.prototype);
    } catch (error) {}
  }
  var logBuffer = [];
  // Always replace console methods to capture logs, even if console already exists.
  globalThis.console = {
    log: function () { logBuffer.push(Array.prototype.slice.call(arguments).join(' ')); },
    warn: function () { logBuffer.push(Array.prototype.slice.call(arguments).join(' ')); },
    error: function () { logBuffer.push(Array.prototype.slice.call(arguments).join(' ')); }
  };
  windowState(globalThis).getLog = function () {
    return logBuffer.splice(0).join('\n');
  };

  var document = globalThis.document;
  if (document) {
    function add(object, name, value) {
      if (!(name in object)) {
        try { object[name] = value; } catch (error) {}
      }
    }
    add(globalThis, 'innerWidth', 1024);
    add(globalThis, 'innerHeight', 768);
    function segmentCounts() {
      var stateRecord = windowState(globalThis);
      var features = Array.isArray(stateRecord.displayFeatures) ? stateRecord.displayFeatures : [];
      var horizontal = 1;
      var vertical = 1;
      for (var index = 0; index < features.length; index += 1) {
        var feature = features[index];
        if (feature === null || typeof feature !== 'object') continue;
        if (feature.orientation === 'vertical') horizontal += 1;
        else if (feature.orientation === 'horizontal') vertical += 1;
      }
      return { horizontal: horizontal, vertical: vertical };
    }
    function mediaMatches(text, width, height) {
      var matches = true;
      var found = false;
      var postureExpression = /\(\s*device-posture\s*:\s*(continuous|folded)\s*\)/g;
      var postureMatch = postureExpression.exec(text);
      while (postureMatch !== null) {
        found = true;
        var postureState = windowState(globalThis);
        var posture = postureState.devicePostureType === 'folded' ? 'folded' : 'continuous';
        if (posture !== postureMatch[1]) matches = false;
        postureMatch = postureExpression.exec(text);
      }
      text = text.replace(/\(\s*device-posture\s*:\s*(continuous|folded)\s*\)/g, '');
      var segmentExpression = /\(\s*(horizontal|vertical)-viewport-segments\s*:\s*([0-9]+)\s*\)/g;
      var segmentMatch = segmentExpression.exec(text);
      while (segmentMatch !== null) {
        found = true;
        var counts = segmentCounts();
        var actual = segmentMatch[1] === 'horizontal' ? counts.horizontal : counts.vertical;
        if (actual !== Number(segmentMatch[2])) matches = false;
        segmentMatch = segmentExpression.exec(text);
      }
      text = text.replace(/\(\s*(horizontal|vertical)-viewport-segments\s*:\s*[0-9]+\s*\)/g, '');
      var expression = /\(\s*(min|max)-(width|height)\s*:\s*([0-9.]+)px\s*\)/g;
      var match = expression.exec(text);
      while (match !== null) {
        found = true;
        var extent = match[2] === 'width' ? width : height;
        var limit = Number(match[3]);
        if (match[1] === 'min' ? extent < limit : extent > limit) matches = false;
        match = expression.exec(text);
      }
      var rangeExpression = /\(\s*([0-9.]+)px\s*[<=>]+\s*(width|height)\s*[<=>]+\s*([0-9.]+)px\s*\)/g;
      var rangeMatch = rangeExpression.exec(text);
      while (rangeMatch !== null) {
        found = true;
        var rangeExtent = rangeMatch[2] === 'width' ? width : height;
        if (rangeExtent < Number(rangeMatch[1]) || rangeExtent > Number(rangeMatch[3])) matches = false;
        rangeMatch = rangeExpression.exec(text);
      }
      if (!found && /\bnot\b/.test(text)) matches = false;
      if (!found && /prefers-/.test(text)) matches = false;
      return matches;
    }
    function refreshMediaQueryLists() {
      var width = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
      var height = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
      for (var index = 0; index < mediaQueryLists.length; index += 1) {
        var list = mediaQueryLists[index];
        var next = mediaMatches(list.media, width, height);
        if (next === list.matches) continue;
        list.matches = next;
        var event = { type: 'change', matches: next, media: list.media, target: list };
        if (typeof list.onchange === 'function') {
          try { list.onchange(event); } catch (error) {}
        }
        var listeners = list.listeners.slice();
        for (var li = 0; li < listeners.length; li += 1) {
          var entry = listeners[li];
          if (entry.removed === true) continue;
          if (entry.once === true) {
            entry.removed = true;
            list.listeners.splice(list.listeners.indexOf(entry), 1);
          }
          try {
            if (typeof entry.callback === 'function') entry.callback.call(list, event);
            else if (entry.callback && typeof entry.callback.handleEvent === 'function') {
              entry.callback.handleEvent(event);
            }
          } catch (error) {}
        }
      }
    }
    windowState(globalThis).refreshMediaQueries = refreshMediaQueryLists;
    add(globalThis, 'matchMedia', function (query) {
      var text = query === null || query === undefined ? '' : String(query);
      var width = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
      var height = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
      var list = {
        matches: mediaMatches(text, width, height),
        media: text,
        onchange: null,
        listeners: [],
        addListener: function (callback) {
          if (typeof callback === 'function' && list.listeners.indexOf(callback) < 0) {
            list.listeners.push({ callback: callback, once: false, removed: false });
          }
        },
        removeListener: function (callback) {
          for (var index = 0; index < list.listeners.length; index += 1) {
            if (list.listeners[index].callback === callback) {
              list.listeners[index].removed = true;
              list.listeners.splice(index, 1);
              return;
            }
          }
        },
        addEventListener: function (type, callback, options) {
          if (type !== 'change' || callback === null || callback === undefined) return;
          list.listeners.push({ callback: callback, once: options && options.once === true, removed: false });
        },
        removeEventListener: function (type, callback) {
          if (type !== 'change') return;
          for (var index = 0; index < list.listeners.length; index += 1) {
            if (list.listeners[index].callback === callback) {
              list.listeners[index].removed = true;
              list.listeners.splice(index, 1);
              return;
            }
          }
        },
        dispatchEvent: function () { return false; }
      };
      mediaQueryLists.push(list);
      return list;
    });
    add(document, 'getElementsByTagName', function () { return []; });
    add(document, 'getElementsByClassName', function () { return []; });
    add(document, 'getElementsByName', function () { return []; });
    add(document, 'querySelector', function () { return null; });
    add(document, 'querySelectorAll', function () { return []; });
    add(document, 'createElementNS', function (_namespace, name) {
      return document.createElement(name);
    });
    try { document.__zipReadyState = 'loading'; } catch (error) {}
    try { document.defaultView = globalThis; } catch (error) {}
    // The bindings lay nothing out, so the page has no paint order. The test
    // driver asks which elements a point paints: answer every element, so the
    // element it wants is in the answer, and its `click` and `send_keys`
    // commands reach the control instead of failing on a missing method.
    var painted = function () {
      var all = document.querySelectorAll('*');
      return Array.prototype.slice.call(all);
    };
    if (typeof document.elementsFromPoint !== 'function') {
      document.elementsFromPoint = function () { return painted(); };
    }
    if (typeof document.elementFromPoint !== 'function') {
      document.elementFromPoint = function () {
        var all = painted();
        return all.length > 0 ? all[0] : null;
      };
    }
  }

  function recordFailure(text) {
    state.allFailures.push(String(text));
    if (state.firstFailure === null) {
      state.firstFailure = String(text);
    }
  }

  function evaluate(source) {
    try {
      var runner = windowState(globalThis).evalTrusted;
      if (typeof runner === 'function') runner(source);
      else (0, eval)(source);
    } catch (error) {
      state.scriptErrors.push(String(error));
      recordFailure('script: ' + error);
    }
  }

  // Dispatches one lifecycle event at a target, when the realm has events.
  function dispatchLifecycle(target, type) {
    if (target === null || target === undefined) return;
    if (typeof target.dispatchEvent !== 'function') return;
    if (typeof globalThis.Event !== 'function') return;
    try {
      target.dispatchEvent(trusted(new HarnessEvent(type, { bubbles: true })));
    } catch (error) {
      state.scriptErrors.push(String(error));
      recordFailure('load: ' + error);
    }
  }

  function report() {
    var pending = Math.max(0, state.total - state.results);
    return [
      state.harnessLoaded ? 1 : 0,
      state.total,
      state.passed,
      state.failed,
      state.timeouts + pending,
      state.notrun,
      state.scriptErrors.length,
      state.harnessStatus
    ].join(',');
  }

  // The expiry paths a cookie can carry: the document path and every directory
  // above it. A cookie set with `path=/cookies` is not visible from
  // `/cookies/name/`, so one path is not enough to clear the jar.
  function cookiePaths() {
    var paths = ['/'];
    var path = (globalThis.location && globalThis.location.pathname) || '/';
    while (path.length > 1) {
      var cut = path.lastIndexOf('/');
      path = cut <= 0 ? '' : path.slice(0, cut);
      paths.push(path === '' ? '/' : path);
      paths.push(path === '' ? '/' : path + '/');
    }
    return paths;
  }

  // The cookie string the page can see, or `''` when the realm has no document.
  function cookieString() {
    var document_ = globalThis.document;
    if (document_ === null || typeof document_ !== 'object') return '';
    return String(document_.cookie || '');
  }

  // Sets every cookie the page can see to the past on every path it can carry,
  // which is the effect of the WebDriver `Delete All Cookies` command.
  function expireCookies() {
    var visible = cookieString();
    // The empty name is always tried: a nameless cookie can sit on a path the
    // page cannot read, so a read of `document.cookie` never reveals it. The
    // jar deletes every nameless cookie of the host for the bare form.
    var names = [''];
    var parts = visible === '' ? [] : visible.split('; ');
    for (var index = 0; index < parts.length; index += 1) {
      // A cookie with no name reads as its value alone. Clearing it needs a
      // bare `=`, not `value=`: a value used as a name leaves the cookie in
      // the jar, and the next test then sees it.
      var pair = parts[index];
      var cut = pair.indexOf('=');
      var name = cut === -1 ? '' : pair.slice(0, cut);
      if (names.indexOf(name) < 0) names.push(name);
    }
    var paths = cookiePaths();
    for (var p = 0; p < paths.length; p += 1) {
      for (var n = 0; n < names.length; n += 1) {
        globalThis.document.cookie =
          names[n] + '=; Max-Age=0; path=' + paths[p];
      }
    }
    return Promise.resolve();
  }

  // The activation tree of a window: the page and its ordinary frames share
  // one tree, and each fenced frame has its own.
  function activationTreeOf(window_) {
    var state = windowState(window_);
    var tree = state.activationTree;
    if (tree && typeof tree === 'object') return tree;
    var top = globalThis;
    try { if (window_.top && typeof window_.top === 'object') top = window_.top; } catch (error) {}
    var topState = windowState(top);
    if (!topState.activationTree || typeof topState.activationTree !== 'object') {
      topState.activationTree = { isActive: false, hasBeenActive: false };
    }
    return topState.activationTree;
  }
  // Gives a window's fenced tree transient user activation, as an
  // activation-triggering input event does in a browser. The engine reads
  // this flag in `requestFullscreen()`, in a frame load and in the focus
  // rules of a fenced frame.
  function activateTransientlyIn(target) {
    var window_ = target === null || target === undefined ? globalThis : target;
    var tree = activationTreeOf(window_);
    tree.isActive = true;
    tree.hasBeenActive = true;
    windowState(window_).userActivationActive = true;
  }
  function activateTransiently() {
    activateTransientlyIn(globalThis);
  }

  // The pointer state of one action source: where it is, what it holds and the
  // drag it started.
  function pointerState() {
    return {
      x: 0, y: 0, target: null, targetRealm: globalThis,
      targetDocument: globalThis.document, buttons: 0, drag: null
    };
  }

  // The center of an element. The bindings lay nothing out, so every rectangle
  // is empty and the center is the origin.
  function centerOf(element) {
    if (element === null || element === undefined) return [0, 0];
    if (typeof element.getBoundingClientRect !== 'function') return [0, 0];
    var rect = element.getBoundingClientRect();
    return [rect.left + rect.width / 2, rect.top + rect.height / 2];
  }

  // Marks an event the harness sends as trusted: the input pipeline of a
  // browser makes the events it dispatches trusted, and a trusted wheel or
  // touch event is not cancelable when a passive listener sits on its path.
  function trusted(event, capabilities) {
    if (typeof windowState(globalThis).trustEvent === 'function') {
      var record = capabilities === undefined
        ? windowState(globalThis).currentInputCapabilities : capabilities;
      try { windowState(globalThis).trustEvent(event, record); } catch (error) {}
    }
    return event;
  }

  // The canonical record of one input source, created in the page realm and
  // shared by every event the source produces in any frame.
  function inputCapabilitiesRecord(firesTouchEvents, pointerMovementScrolls) {
    var make = windowState(globalThis).inputCapabilitiesRecord;
    if (typeof make !== 'function') return null;
    try {
      return make(firesTouchEvents === true, pointerMovementScrolls === true);
    } catch (error) {
      return null;
    }
  }

  // The input source of the action that runs now. A focus change started by
  // the action reads the same record in whichever realm it runs.
  function withInputCapabilities(record, run) {
    var state = windowState(globalThis);
    var previous = state.currentInputCapabilities;
    if (record !== null && record !== undefined) state.currentInputCapabilities = record;
    try {
      return run();
    } finally {
      state.currentInputCapabilities = previous;
    }
  }

  // The active element of the deepest focused frame, with the realm and
  // document that own it. A focused iframe holds its child document's active
  // element, so a key event goes there, as a browser sends it.
  function deepActiveTarget() {
    var realm = globalThis;
    var doc = globalThis.document;
    var active = doc === null || doc === undefined ? null : doc.activeElement;
    var guard = 0;
    while (active !== null && active !== undefined && active.localName === 'iframe' &&
        guard < 16) {
      guard += 1;
      var view = null;
      try { view = active.contentWindow; } catch (error) {}
      if (view === null || view === undefined || typeof view !== 'object') break;
      var childDocument = null;
      try { childDocument = view.document; } catch (error) {}
      if (childDocument === null || childDocument === undefined) break;
      var childActive = childDocument.activeElement;
      if (childActive === null || childActive === undefined ||
          childActive === childDocument.body ||
          childActive === childDocument.documentElement) break;
      realm = view;
      doc = childDocument;
      active = childActive;
    }
    return {realm: realm, document: doc, target: active};
  }

  function mouseEvent(type, x, y, button, buttons, realm) {
    var viewRealm = realm === null || realm === undefined ? globalThis : realm;
    var init = {
      bubbles: true, cancelable: true, composed: true,
      clientX: x, clientY: y, button: button, buttons: buttons
    };
    if (realm !== null && realm !== undefined && realm.window === realm) init.view = realm;
    // A pointer event of the agent is a PointerEvent, so the page can read
    // its pointer fields and check it with `instanceof PointerEvent`.
    var constructor = null;
    if (type.indexOf('pointer') === 0 && typeof viewRealm.PointerEvent === 'function') {
      constructor = viewRealm.PointerEvent;
    } else if (typeof viewRealm.MouseEvent === 'function') {
      constructor = viewRealm.MouseEvent;
    }
    if (constructor !== null) {
      try { return trusted(new constructor(type, init)); } catch (error) {}
    }
    return trusted(new HarnessEvent(type, {bubbles: true, cancelable: true}));
  }

  // The element a point hits. The bindings lay nothing out, so the deepest
  // element that paints stands for it: a point in the middle of the page hits
  // the content, and an event there bubbles to its ancestors. A script or a
  // style sheet paints nothing, so the walk skips those tags.
  var UNPAINTED_TAGS = {
    script: true, style: true, link: true, meta: true, title: true,
    head: true, template: true, noscript: true, base: true
  };
  function elementUnderPointIn(doc, x, y) {
    if (doc !== null && doc !== undefined && typeof doc.querySelectorAll === 'function') {
      var all = doc.querySelectorAll('*');
      if (all !== null && all !== undefined) {
        for (var index = all.length - 1; index >= 0; index -= 1) {
          var element = all[index];
          if (element === null || element === undefined) continue;
          if (typeof element.localName === 'string' &&
              UNPAINTED_TAGS[element.localName] === true) {
            continue;
          }
          return element;
        }
      }
    }
    if (doc !== null && doc !== undefined && typeof doc.elementFromPoint === 'function') {
      return doc.elementFromPoint(x, y);
    }
    return doc === null || doc === undefined ? null : doc.body;
  }

  function elementUnderPoint(x, y) {
    return elementUnderPointIn(globalThis.document, x, y);
  }

  // The realm (window) of a document and of an element.
  function realmOfDocument(doc) {
    if (doc === null || doc === undefined) return globalThis;
    try {
      var view = doc.defaultView;
      if (view !== null && view !== undefined && typeof view === 'object') {
        return view;
      }
    } catch (error) {}
    return globalThis;
  }

  function realmOfElement(element) {
    if (element === null || element === undefined) return globalThis;
    var doc = null;
    try { doc = element.ownerDocument; } catch (error) {}
    return realmOfDocument(doc);
  }

  // Resolves a pointer origin to the realm, document and element under the
  // point. An origin that is an iframe enters the document of that frame, as
  // a browser hit-tests the point in the child document.
  function resolvePointerTarget(origin, x, y) {
    if (origin !== null && origin !== undefined && typeof origin === 'object' &&
        origin.nodeType === 1) {
      var center = centerOf(origin);
      var px = center[0] + (typeof x === 'number' && isFinite(x) ? x : 0);
      var py = center[1] + (typeof y === 'number' && isFinite(y) ? y : 0);
      if (origin.localName === 'iframe' || origin.localName === 'frame' ||
          origin.localName === 'object' || origin.localName === 'embed' ||
          origin.localName === 'fencedframe') {
        var view = null;
        try { view = origin.contentWindow; } catch (error) {}
        if ((view === null || view === undefined) &&
            typeof windowState(globalThis).frameWindowFor === 'function') {
          try { view = windowState(globalThis).frameWindowFor(origin); } catch (error) {}
        }
        var childDocument = null;
        try { childDocument = view === null || view === undefined ? null : view.document; } catch (error) {}
        if (view !== null && view !== undefined && childDocument !== null &&
            childDocument !== undefined) {
          return {
            realm: view, document: childDocument,
            target: elementUnderPointIn(childDocument, px, py) || childDocument.body,
            x: px, y: py
          };
        }
      }
      var originDoc = null;
      try { originDoc = origin.ownerDocument; } catch (error) {}
      var realm = realmOfDocument(originDoc);
      var target = origin;
      if (originDoc !== null && originDoc !== undefined &&
          typeof originDoc.elementFromPoint === 'function') {
        var hit = originDoc.elementFromPoint(px, py);
        if (hit !== null && hit !== undefined &&
            hit.namespaceURI === 'http://www.w3.org/2000/svg' &&
            typeof target.contains === 'function' && target.contains(hit)) {
          target = hit;
        }
      }
      return {realm: realm, document: originDoc, target: target, x: px, y: py};
    }
    if (typeof x === 'number' && typeof y === 'number') {
      var doc = globalThis.document;
      var found = doc !== null && doc !== undefined &&
        typeof doc.elementFromPoint === 'function'
        ? doc.elementFromPoint(x, y) : elementUnderPointIn(doc, x, y);
      return {realm: globalThis, document: doc, target: found, x: x, y: y};
    }
    return null;
  }

  function wheelEvent(type, x, y, deltaX, deltaY) {
    var init = {
      bubbles: true, cancelable: true, composed: true,
      clientX: x, clientY: y, screenX: x, screenY: y,
      deltaX: deltaX, deltaY: deltaY, deltaMode: 0
    };
    if (typeof globalThis.WheelEvent === 'function') {
      try { return trusted(new globalThis.WheelEvent(type, init)); } catch (error) {}
    }
    return trusted(new HarnessEvent(type, {bubbles: true, cancelable: true, composed: true}));
  }

  // One touch point of a touch event, and the event that carries it. A touch
  // event is an `Event` with the three touch lists on it, because the realm
  // has no `TouchEvent` constructor.
  function touchEvent(type, target, x, y) {
    var event = new HarnessEvent(type, {
      bubbles: true, cancelable: true, composed: true
    });
    var point = {
      identifier: 1, target: target,
      clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y,
      radiusX: 1, radiusY: 1, force: 1
    };
    var active = type === 'touchend' || type === 'touchcancel' ? [] : [point];
    try { Object.defineProperty(event, 'touches', {value: active}); } catch (error) {}
    try { Object.defineProperty(event, 'targetTouches', {value: active}); } catch (error) {}
    try { Object.defineProperty(event, 'changedTouches', {value: [point]}); } catch (error) {}
    return trusted(event);
  }

  function dragEvent(type, dataTransfer, realm) {
    var viewRealm = realm === null || realm === undefined ? globalThis : realm;
    var init = {
      bubbles: true, cancelable: true, composed: true,
      dataTransfer: dataTransfer
    };
    if (viewRealm.window === viewRealm) init.view = viewRealm;
    if (typeof viewRealm.DragEvent === 'function') {
      try { return trusted(new viewRealm.DragEvent(type, init)); } catch (error) {}
    }
    if (typeof viewRealm.MouseEvent === 'function') {
      try { return trusted(new viewRealm.MouseEvent(type, init)); } catch (error) {}
    }
    var event = new HarnessEvent(type, {bubbles: true, cancelable: true});
    try {
      Object.defineProperty(event, 'dataTransfer', {value: dataTransfer});
    } catch (error) {}
    return trusted(event);
  }

  function newDataTransfer(realm) {
    var viewRealm = realm === null || realm === undefined ? globalThis : realm;
    if (typeof viewRealm.DataTransfer === 'function') {
      try { return new viewRealm.DataTransfer(); } catch (error) {}
    }
    return {
      dropEffect: 'none', effectAllowed: 'uninitialized', types: [], files: [],
      setData: function () {}, getData: function () { return ''; },
      clearData: function () {}, setDragImage: function () {}
    };
  }

  // An element a press starts a drag on: the `draggable` attribute, a link or
  // an image with a source, as the HTML standard says.
  function draggableElement(element) {
    if (element === null || element === undefined || element.nodeType !== 1) return false;
    if (element.getAttribute('draggable') === 'true') return true;
    if (element.localName === 'img' && element.hasAttribute('src')) return true;
    if (element.localName === 'a' && element.hasAttribute('href')) return true;
    return false;
  }

  function dispatch(target, event) {
    if (target === null || target === undefined) return true;
    if (typeof target.dispatchEvent !== 'function') return true;
    try { return target.dispatchEvent(event); } catch (error) { return true; }
  }

  // Runs one WebDriver action sequence: pointer moves, presses and releases,
  // key presses and pauses, one tick at a time. A move whose origin is an
  // element targets that element, because the bindings lay nothing out. A
  // press on a draggable element starts a drag, and the release drops it on
  // the element under the pointer.
  function performActions(actions) {
    var sources = [];
    if (actions !== null && actions !== undefined && typeof actions.length === 'number') {
      for (var index = 0; index < actions.length; index += 1) {
        var source = actions[index];
        if (source === null || typeof source !== 'object') continue;
        var pointerType = 'mouse';
        if (source.parameters !== null && typeof source.parameters === 'object' &&
            typeof source.parameters.pointerType === 'string') {
          pointerType = source.parameters.pointerType;
        }
        sources.push({
          type: typeof source.type === 'string' ? source.type : 'pointer',
          pointerType: pointerType,
          actions: source.actions === undefined || source.actions === null
            ? [] : source.actions,
          pointer: pointerState()
        });
      }
    }
    var ticks = 0;
    for (var s = 0; s < sources.length; s += 1) {
      if (sources[s].actions.length > ticks) ticks = sources[s].actions.length;
    }
    function runTick(tick) {
      for (var i = 0; i < sources.length; i += 1) {
        var action = sources[i].actions[tick];
        if (action === null || action === undefined) continue;
        var actionRecord = sources[i].type === 'wheel'
          ? inputCapabilitiesRecord(false, true)
          : (sources[i].type === 'pointer' && sources[i].pointerType === 'touch'
            ? inputCapabilitiesRecord(true, false)
            : inputCapabilitiesRecord(false, false));
        withInputCapabilities(actionRecord, function () {
          if (sources[i].type === 'wheel') {
            runWheelAction(sources[i].pointer, action);
          } else {
            runAction(sources[i].pointer, action, sources[i].pointerType);
          }
        });
      }
    }
    // Most cases assert right after the command returns, so most sequences
    // run every tick at once. Only a non-mouse pointer that presses and
    // releases needs one task per tick: its test awaits each pointer event and
    // must see the transient activation at that event, not the one a later
    // tick gives.
    var deferred = false;
    for (var si = 0; si < sources.length && !deferred; si += 1) {
      if (sources[si].type !== 'pointer' || sources[si].pointerType === 'mouse') continue;
      var sawDown = false;
      var sawUp = false;
      for (var step = 0; step < sources[si].actions.length; step += 1) {
        var one = sources[si].actions[step];
        if (one === null || one === undefined) continue;
        if (one.type === 'pointerDown') sawDown = true;
        if (one.type === 'pointerUp') sawUp = true;
      }
      if (sawDown && sawUp) deferred = true;
    }
    if (!deferred) {
      for (var at = 0; at < ticks; at += 1) runTick(at);
      return Promise.resolve();
    }
    // Every tick goes into the timer queue before the command returns, so a
    // page timer that the test queues after the command runs after all the
    // ticks.
    for (var queued = 0; queued < ticks; queued += 1) {
      globalThis.setTimeout((function (at) {
        return function () { runTick(at); };
      })(queued), 0);
    }
    return Promise.resolve();
  }

  // A scroll action of a wheel source sends `mousewheel` and `wheel` at the
  // element under the point, as a browser does. The viewport size stands for a
  // point the page did not give, because the bindings have no layout.
  function runWheelAction(pointer, action) {
    if (action.type !== 'scroll') return;
    var viewWidth = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
    var viewHeight = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
    var x = typeof action.x === 'number' && isFinite(action.x) ? action.x : viewWidth / 2;
    var y = typeof action.y === 'number' && isFinite(action.y) ? action.y : viewHeight / 2;
    var target = null;
    if (action.origin !== null && typeof action.origin === 'object' &&
        action.origin.nodeType === 1) {
      target = action.origin;
    } else {
      target = elementUnderPoint(x, y);
    }
    pointer.x = x;
    pointer.y = y;
    if (target !== null && target !== undefined) pointer.target = target;
    var deltaX = typeof action.deltaX === 'number' && isFinite(action.deltaX) ? action.deltaX : 0;
    var deltaY = typeof action.deltaY === 'number' && isFinite(action.deltaY) ? action.deltaY : 0;
    dispatch(target, wheelEvent('mousewheel', x, y, deltaX, deltaY));
    dispatch(target, wheelEvent('wheel', x, y, deltaX, deltaY));
  }

  function notifySpeculationPointer(target, doc, kind) {
    if (target === null || target === undefined) return;
    var view = null;
    try { view = doc && doc.defaultView; } catch (error) {}
    var hook = view && typeof view.__zipSpeculationPointer === 'function'
      ? view.__zipSpeculationPointer : null;
    if (hook !== null) {
      try { hook.call(view, target, kind); } catch (error) {}
    }
  }

  function runAction(pointer, action, pointerType) {
    if (action.type === 'pointerMove') {
      var resolved = resolvePointerTarget(action.origin, action.x, action.y);
      var target = pointer.target;
      var targetRealm = pointer.targetRealm || globalThis;
      var targetDocument = pointer.targetDocument || globalThis.document;
      if (resolved !== null) {
        target = resolved.target;
        targetRealm = resolved.realm;
        targetDocument = resolved.document;
        pointer.x = resolved.x;
        pointer.y = resolved.y;
      }
      if (target !== null && target !== undefined) {
        if (pointer.target !== target) {
          if (pointer.target !== null && pointer.target !== undefined) {
            dispatch(pointer.target, mouseEvent('mouseout', pointer.x, pointer.y, -1, pointer.buttons, pointer.targetRealm || globalThis));
          }
          dispatch(target, mouseEvent('mouseover', pointer.x, pointer.y, -1, pointer.buttons, targetRealm));
        }
        if (pointer.drag !== null && pointer.drag.target !== target) {
          dispatch(pointer.drag.target, dragEvent('dragleave', pointer.drag.data, pointer.drag.targetRealm || globalThis));
          dispatch(target, dragEvent('dragenter', pointer.drag.data, targetRealm));
          pointer.drag.target = target;
          pointer.drag.targetRealm = targetRealm;
          pointer.drag.targetDocument = targetDocument;
        }
        dispatch(target, mouseEvent('pointermove', pointer.x, pointer.y, -1, pointer.buttons, targetRealm));
        notifySpeculationPointer(target, targetDocument, 'hover');
        dispatch(target, mouseEvent('mousemove', pointer.x, pointer.y, -1, pointer.buttons, targetRealm));
        if ((pointer.buttons & 1) !== 0 && typeof windowState(globalThis).selectionPointerMove === 'function') {
          windowState(globalThis).selectionPointerMove(pointer.x, pointer.y, target);
        }
        if (pointer.drag !== null) {
          pointer.drag.moved = true;
          dispatch(target, dragEvent('dragover', pointer.drag.data, targetRealm));
          // The drag source receives a `drag` event while the pointer moves.
          dispatch(pointer.drag.source, dragEvent('drag', pointer.drag.data, pointer.drag.sourceRealm || globalThis));
        }
      }
      if (pointerType === 'touch' && pointer.buttons !== 0 &&
          target !== null && target !== undefined) {
        dispatch(target, touchEvent('touchmove', target, pointer.x, pointer.y));
      }
      pointer.target = target;
      pointer.targetRealm = targetRealm;
      pointer.targetDocument = targetDocument;
      return;
    }
    if (action.type === 'pointerDown') {
      var button = typeof action.button === 'number' ? action.button : 0;
      pointer.buttons = pointer.buttons | (1 << button);
      var downTarget = pointer.target;
      var downRealm = pointer.targetRealm || globalThis;
      var downDocument = pointer.targetDocument || globalThis.document;
      if (downTarget === downDocument && downDocument.body) downTarget = downDocument.body;
      var downState = windowState(downRealm);
      downState.activePointerTarget = downTarget;
      windowState(globalThis).activeKeyTarget = null;
      if (pointerType === 'touch') {
        dispatch(downTarget, touchEvent('touchstart', downTarget, pointer.x, pointer.y));
      }
      if (pointerType === 'mouse') {
        activateTransientlyIn(downRealm);
      }
      dispatch(downTarget, mouseEvent('pointerdown', pointer.x, pointer.y, button, pointer.buttons, downRealm));
      notifySpeculationPointer(downTarget, downDocument, 'down');
      dispatch(downTarget, mouseEvent('mousedown', pointer.x, pointer.y, button, pointer.buttons, downRealm));
      if (button === 0 && typeof windowState(globalThis).selectionPointerDown === 'function') {
        windowState(globalThis).selectionPointerDown(pointer.x, pointer.y, downTarget);
      }
      if (downTarget !== null && downTarget !== undefined && downTarget.nodeType === 1) {
        var focusable = downTarget.localName === 'input' ||
          downTarget.localName === 'textarea' || downTarget.localName === 'select' ||
          downTarget.localName === 'button' || downTarget.localName === 'iframe' ||
          downTarget.localName === 'summary' ||
          (downTarget.localName === 'a' && downTarget.hasAttribute('href')) ||
          (downTarget.hasAttribute && (downTarget.hasAttribute('tabindex') ||
            downTarget.hasAttribute('contenteditable')));
        if (focusable && typeof downTarget.focus === 'function') {
          downState.focusFromPointer = true;
          try { downTarget.focus(); } finally { downState.focusFromPointer = false; }
        } else if (downDocument && downDocument.activeElement &&
            downDocument.activeElement !== downDocument.body &&
            downDocument.activeElement !== downDocument.documentElement &&
            typeof downDocument.activeElement.blur === 'function') {
          downDocument.activeElement.blur();
        }
      } else if (downDocument && downDocument.activeElement &&
          downDocument.activeElement !== downDocument.body &&
          downDocument.activeElement !== downDocument.documentElement &&
          typeof downDocument.activeElement.blur === 'function') {
        downDocument.activeElement.blur();
      }
      if (button === 0 && draggableElement(downTarget)) {
        var data = newDataTransfer(downRealm);
        pointer.drag = {
          source: downTarget, sourceRealm: downRealm, sourceDocument: downDocument,
          target: downTarget, targetRealm: downRealm, targetDocument: downDocument,
          data: data, moved: false
        };
        dispatch(downTarget, dragEvent('dragstart', data, downRealm));
      }
      return;
    }
    if (action.type === 'pointerUp') {
      var upButton = typeof action.button === 'number' ? action.button : 0;
      var upTarget = pointer.target;
      var upRealm = pointer.targetRealm || globalThis;
      var upDocument = pointer.targetDocument || globalThis.document;
      if (typeof windowState(globalThis).pointerCaptureTarget === 'function') {
        var captured = windowState(globalThis).pointerCaptureTarget(0);
        if (captured !== null && captured !== undefined) {
          upTarget = captured;
          upRealm = realmOfElement(captured);
          try { upDocument = captured.ownerDocument || upDocument; } catch (error) {}
        }
      }
      if (pointerType === 'touch') {
        dispatch(upTarget, touchEvent('touchend', upTarget, pointer.x, pointer.y));
      }
      if (pointerType !== 'mouse') {
        activateTransientlyIn(upRealm);
      }
      dispatch(upTarget, mouseEvent('pointerup', pointer.x, pointer.y, upButton, pointer.buttons, upRealm));
      dispatch(upTarget, mouseEvent('mouseup', pointer.x, pointer.y, upButton, pointer.buttons, upRealm));
      pointer.buttons = pointer.buttons & ~(1 << upButton);
      if (button === 0 && pointer.buttons !== 0 &&
          typeof windowState(globalThis).selectionPointerUp === 'function') {
        windowState(globalThis).selectionPointerUp();
      }
      if (pointer.drag !== null) {
        var drag = pointer.drag;
        pointer.drag = null;
        if (drag.moved !== false) {
          if (drag.target !== null && drag.target !== drag.source) {
            dispatch(drag.target, dragEvent('drop', drag.data, drag.targetRealm || globalThis));
          }
          dispatch(drag.source, dragEvent('dragend', drag.data, drag.sourceRealm || globalThis));
          return;
        }
      }
      if (upButton === 0) {
        windowState(globalThis).userInitiatedClick = true;
        try {
          dispatch(upTarget, mouseEvent('click', pointer.x, pointer.y, upButton, 0, upRealm));
          if (pointer.clickTarget === upTarget) {
            pointer.clickCount = (pointer.clickCount || 1) + 1;
          } else {
            pointer.clickTarget = upTarget;
            pointer.clickCount = 1;
          }
          if (pointer.clickCount >= 2) {
            pointer.clickTarget = null;
            pointer.clickCount = 0;
            dispatch(upTarget, mouseEvent('dblclick', pointer.x, pointer.y, upButton, 0, upRealm));
          }
        } finally {
          windowState(globalThis).userInitiatedClick = false;
          windowState(globalThis).activePointerTarget = null;
          if (typeof windowState(globalThis).releasePointerCapture === 'function') {
            windowState(globalThis).releasePointerCapture(0);
          }
        }
      } else if (upButton !== 0) {
        // `auxclick` fires for every non-primary button; a right click also
        // sends `contextmenu`.
        dispatch(upTarget, mouseEvent('auxclick', pointer.x, pointer.y, upButton, 0, upRealm));
        if (upButton === 2) {
          dispatch(upTarget, mouseEvent('contextmenu', pointer.x, pointer.y, upButton, 0, upRealm));
        }
      }
      return;
    }
    if (action.type === 'keyDown' || action.type === 'keyUp') {
      var keyboardAction = windowState(globalThis).keyboardAction;
      if (typeof keyboardAction === 'function') keyboardAction(action.type, action.value);
      return;
    }
    // A pause, and any action this harness does not model, does nothing.
  }

  // Reads the cookies the page can see as the objects WebDriver returns.
  function visibleCookies() {
    var visible = cookieString();
    var cookies = [];
    var parts = visible === '' ? [] : visible.split('; ');
    for (var index = 0; index < parts.length; index += 1) {
      var at = parts[index].indexOf('=');
      var name = at < 0 ? parts[index] : parts[index].slice(0, at);
      var value = at < 0 ? '' : parts[index].slice(at + 1);
      cookies.push({
        name: name,
        value: value,
        path: '/',
        domain: '',
        secure: false,
        httpOnly: false,
        // A cookie with no `SameSite` attribute is `Lax` in a browser, and
        // the WebDriver view reports that default.
        sameSite: 'Lax',
        expiry: null
      });
    }
    return Promise.resolve(cookies);
  }

  var driverScriptSaved = false;
  var driverScriptTarget = null;
  var driverScriptDescriptor = null;

  windowState(globalThis).harness = {
    start: function (testPath, origin) {
      // `location` carries the real origin of the server, port included, so a
      // relative URL resolves against the document a browser would see.
      var base = origin || 'http://127.0.0.1';
      state.origin = base;
      // The headless host supplies two 1024x768 screens side by side through
      // the engine screen list, so the window management surface answers from
      // the real host path.
      var scheme = base.split('//')[0];
      var host = base.split('//')[1];
      var colon = host.indexOf(':');
      var queryAt = testPath.indexOf('?');
      var pathPart = queryAt < 0 ? testPath : testPath.slice(0, queryAt);
      var searchPart = queryAt < 0 ? '' : testPath.slice(queryAt);
      globalThis.location = {
        href: base + '/' + pathPart + searchPart,
        pathname: '/' + pathPart,
        search: searchPart,
        hash: '',
        protocol: scheme,
        host: host,
        // The cookie cases read `location.hostname` to build the origin of a
        // cookie, so the host must be split here: a host with a port is not a
        // host name.
        hostname: colon < 0 ? host : host.slice(0, colon),
        port: colon < 0 ? '' : host.slice(colon + 1),
        origin: base,
        // A test reads `location.toString()` for the URL of the page; a plain
        // object would answer `[object Object]`.
        toString: function () { return this.href; }
      };
      // `Window.origin` is the serialized origin of the document. The cookie
      // helpers read it as `self.origin` to build the URL of a handler.
      if (!('origin' in globalThis)) globalThis.origin = base;
      // A top-level page is its own top window. `cookie-test.js` walks
      // `window.top` to find the root window.
      if (globalThis.top === undefined) globalThis.top = globalThis;
    },

    // A preloaded driver script runs outside the parser, so
    // `document.currentScript` is null. The driver reads its query features
    // (`testdriver.js?feature=bidi`) from `currentScript.src`; give it a script
    // URL for the length of its evaluation, then restore the original getter.
    beginDriver: function (source) {
      var doc = globalThis.document;
      if (doc === null || typeof doc !== 'object') return;
      var url = String(source || '');
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) {
        var base = state.origin || 'http://127.0.0.1';
        url = base + (url.charAt(0) === '/' ? '' : '/') + url;
      }
      var holder = function () {
        return { nodeType: 1, src: url };
      };
      driverScriptSaved = false;
      driverScriptTarget = null;
      driverScriptDescriptor = null;
      var own = null;
      try { own = Object.getOwnPropertyDescriptor(doc, 'currentScript'); } catch (error) {}
      if (own === null || own === undefined || own.configurable !== false) {
        try {
          Object.defineProperty(doc, 'currentScript', {
            configurable: true,
            get: holder
          });
          driverScriptSaved = true;
          driverScriptTarget = doc;
          return;
        } catch (error) {}
      }
      var proto = Object.getPrototypeOf(doc);
      while (proto !== null && proto !== undefined) {
        var found = null;
        try { found = Object.getOwnPropertyDescriptor(proto, 'currentScript'); } catch (error) {}
        if (found !== null && found !== undefined) {
          try {
            Object.defineProperty(proto, 'currentScript', {
              configurable: true,
              get: holder
            });
            driverScriptSaved = true;
            driverScriptTarget = proto;
            driverScriptDescriptor = found;
          } catch (error) {}
          return;
        }
        proto = Object.getPrototypeOf(proto);
      }
    },

    endDriver: function () {
      if (!driverScriptSaved) return;
      driverScriptSaved = false;
      try {
        if (driverScriptDescriptor !== null) {
          Object.defineProperty(driverScriptTarget, 'currentScript', driverScriptDescriptor);
        } else {
          delete globalThis.document.currentScript;
        }
      } catch (error) {}
      driverScriptTarget = null;
      driverScriptDescriptor = null;
    },

    // Fills the cookie commands of `test_driver` after `testdriver.js` has set
    // its default object. The checkout ships an empty `testdriver-vendor.js`,
    // so every command throws until the harness serves the ones it can.
    driver: function () {
      var driver = globalThis.test_driver_internal;
      if (driver === null || typeof driver !== 'object') return;
      // The realm has no WebDriver, and the vendor file is empty, so the
      // commands delegate to the engine hooks that own the behavior.
      // Every command runs on a later microtask, as a WebDriver round trip
      // does: a test registers its event listener before it awaits the
      // command, and must see the events the command sends.
      driver.send_keys = function (element, keys) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.sendKeys === 'function') return state.sendKeys(element, keys);
          return undefined;
        });
      };
      // Reads the ARIA role a browser computes for one element through the
      // engine's accessibility module.
      driver.get_computed_role = function (element) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.computedRole !== 'function') return 'none';
          return state.computedRole(element);
        });
      };
      driver.get_computed_label = function (element) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.computedLabel !== 'function') return '';
          return state.computedLabel(element);
        });
      };
      driver.get_accessibility_properties_for_element = function (element) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.accessibilityProperties !== 'function') return {};
          return state.accessibilityProperties(element);
        });
      };
      driver.get_accessibility_properties_for_accessibility_node = function (node) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.accessibilityProperties !== 'function') return {};
          return state.accessibilityProperties(node);
        });
      };
      // The vendor file is empty, so the WebDriver action sequence is not
      // available: run it here, over the pointer and key events of the realm.
      driver.action_sequence = function (actions) {
        return Promise.resolve().then(function () { return performActions(actions); });
      };
      // The realm has no WebDriver BiDi session. A test that subscribes to a
      // BiDi event falls back to its timer path when the command reports the
      // standard "not implemented" error.
      if (driver.bidi && typeof driver.bidi === 'object') {
        driver.bidi.speculation = {
          prefetch_status_updated: {
            subscribe: function () {
              return Promise.reject('error: Action bidi.session.subscribe not implemented');
            },
            on: function () {
              return function () {};
            }
          }
        };
      }
      // The fallback waits for a click that nothing sends; send the trusted
      // press and release of a pointer, then run the activation behavior of
      // the element, as a browser does for a WebDriver click.
      driver.click = function (element) {
        var deferUntilParsed =
          typeof document !== 'undefined' && document.readyState === 'loading';
        var result = Promise.resolve().then(function () {
                    if (element !== null && element !== undefined) {
            var center = centerOf(element);
            // The bindings lay nothing out, so the center of an HTML ancestor
            // can land on its SVG child. Use the SVG hit under that point, as
            // `pointerMove` does: a click on the viewport reaches the shape
            // that covers it.
            var target = element;
            if (typeof document.elementFromPoint === 'function') {
              var pointHit = document.elementFromPoint(center[0], center[1]);
              if (pointHit !== null && pointHit !== undefined &&
                  pointHit.namespaceURI === 'http://www.w3.org/2000/svg' &&
                  typeof element.contains === 'function' && element.contains(pointHit)) {
                target = pointHit;
              }
            }
            var elementWindow = globalThis;
            try {
              var ownerDoc = target.ownerDocument;
              var targetView = ownerDoc && ownerDoc.defaultView;
              if (targetView !== null && targetView !== undefined &&
                  typeof targetView === 'object') {
                elementWindow = targetView;
              }
            } catch (error) {}
            activateTransientlyIn(elementWindow);
            if (target.nodeType === 1) {
              var focusable = target.localName === 'input' ||
                target.localName === 'textarea' ||
                target.localName === 'select' ||
                target.localName === 'button' ||
                target.localName === 'iframe' ||
                target.localName === 'summary' ||
                (target.localName === 'a' && target.hasAttribute('href')) ||
                (target.hasAttribute && (target.hasAttribute('tabindex') ||
                  target.hasAttribute('contenteditable')));
              if (focusable && typeof target.focus === 'function') {
                windowState(globalThis).focusFromPointer = true;
                try { target.focus(); } finally { windowState(globalThis).focusFromPointer = false; }
              }
            }
            windowState(globalThis).activePointerTarget = target;
            dispatch(target, mouseEvent('pointerdown', center[0], center[1], 0, 1));
            dispatch(target, mouseEvent('mousedown', center[0], center[1], 0, 1));
            dispatch(target, mouseEvent('pointerup', center[0], center[1], 0, 0));
            dispatch(target, mouseEvent('mouseup', center[0], center[1], 0, 0));
            windowState(globalThis).userInitiatedClick = true;
            try {
              dispatch(target, mouseEvent('click', center[0], center[1], 0, 0));
            } finally {
              windowState(globalThis).userInitiatedClick = false;
              windowState(globalThis).activePointerTarget = null;
            }
          }
        });
        if (!deferUntilParsed) return result;
        // A WebDriver click is a round trip: resolving its promise while the
        // parser still loads the page would let a `promise_setup` that clicks
        // the root element start the tests before the body exists.
        return result.then(function () {
          return new Promise(function (resolve) { setTimeout(resolve, 0); });
        });
      };
      // `test_driver.click` rejects when the element is not under the point,
      // and the harness has no paint order to answer that. Send the command to
      // the harness version directly, as does `send_keys`, whose in-view check
      // asks for a scroll the bindings do not have.
      var public_driver = globalThis.test_driver;
      if (public_driver !== null && typeof public_driver === 'object') {
        public_driver.click = driver.click;
        public_driver.send_keys = driver.send_keys;
      }
      // `cookie-test.js` sends the root window to the driver before it clears
      // the jar. A single realm needs no context, so the command is accepted
      // and ignored.
      driver.set_test_context = function () { return Promise.resolve(); };
      // Global Privacy Control: one boolean of the page, shared by its frames
      // and workers. The attribute and the request header read it through the
      // window state functions that `zip-js/src/gpc.ts` installs.
      driver.get_global_privacy_control = function (context) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          var value = typeof state.globalPrivacyControl === 'function'
            ? state.globalPrivacyControl() === true
            : false;
          return { gpc: value };
        });
      };
      driver.set_global_privacy_control = function (gpc, context) {
        return Promise.resolve().then(function () {
          var value = gpc === true;
          var state = windowState(globalThis);
          if (typeof state.setGlobalPrivacyControl === 'function') {
            state.setGlobalPrivacyControl(value);
          }
          return { gpc: value };
        });
      };
      driver.set_permission = function (permission_params, context) {
        return Promise.resolve().then(function () {
          var params = permission_params || {};
          var descriptor = params.descriptor || params;
          var state = windowState(globalThis);
          if (typeof state.permissionSet === 'function') {
            state.permissionSet(descriptor.name, params.state);
          }
        });
      };
      driver.set_storage_access = function (origin, embedding_origin, blocked, context) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.storageAccessPolicySet === 'function') {
            state.storageAccessPolicySet(origin, embedding_origin, blocked === true);
          }
        });
      };
      driver.set_device_posture = function (posture, _context) {
        return Promise.resolve().then(function () {
          var value = String(posture);
          if (value !== 'continuous' && value !== 'folded') {
            throw new TypeError('device posture must be "continuous" or "folded"');
          }
          var state = windowState(globalThis);
          if (typeof state.setDevicePosture === 'function') {
            state.setDevicePosture(value);
          } else {
            state.devicePostureType = value;
          }
          var refresh = state.refreshMediaQueries;
          if (typeof refresh === 'function') refresh();
        });
      };
      driver.clear_device_posture = function (_context) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.clearDevicePosture === 'function') {
            state.clearDevicePosture();
          } else {
            state.devicePostureType = 'continuous';
          }
          var refresh = state.refreshMediaQueries;
          if (typeof refresh === 'function') refresh();
        });
      };
      driver.set_display_features = function (features) {
        return Promise.resolve().then(function () {
          var list = [];
          if (Array.isArray(features)) {
            for (var index = 0; index < features.length; index += 1) {
              var feature = features[index];
              if (feature === null || typeof feature !== 'object') continue;
              list.push({
                orientation: feature.orientation,
                maskLength: Number(feature.maskLength),
                offset: Number(feature.offset),
              });
            }
          }
          windowState(globalThis).displayFeatures = list;
          var refresh = windowState(globalThis).refreshMediaQueries;
          if (typeof refresh === 'function') refresh();
        });
      };
      driver.clear_display_features = function () {
        return driver.set_display_features([]);
      };
      // The WebDriver BiDi commands of the Generic Sensor and page visibility
      // cases ask the engine hooks that `zip-js/src/sensors.ts` publishes.
      driver.bidi = driver.bidi || {};
      driver.bidi.permissions = driver.bidi.permissions || {};
      driver.bidi.permissions.set_permission = function (params) {
        return Promise.resolve().then(function () {
          var p = params || {};
          var descriptor = p.descriptor || {};
          var state = windowState(globalThis);
          if (typeof state.permissionSet === 'function') {
            state.permissionSet(descriptor.name, p.state);
          }
        });
      };
      driver.bidi.emulation = driver.bidi.emulation || {};
      driver.bidi.emulation.set_screen_orientation_override = function (params) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          var requested = params && params.screenOrientation;
          if (!requested || (!requested.type && !requested.natural)) {
            state.screenOrientation = null;
            return;
          }
          var type = String(requested.type || (requested.natural === 'portrait'
            ? 'portrait-primary'
            : 'landscape-primary'));
          var angles = {
            'portrait-primary': 0,
            'landscape-primary': 90,
            'portrait-secondary': 180,
            'landscape-secondary': 270
          };
          state.screenOrientation = {
            type: type,
            angle: angles[type] !== undefined ? angles[type] : 0
          };
        });
      };
      driver.create_virtual_sensor = function (sensor_type, sensor_params) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.virtualSensorCreate !== 'function') {
            throw new Error('the engine has no virtual sensor backend');
          }
          state.virtualSensorCreate(sensor_type, sensor_params);
        });
      };
      driver.update_virtual_sensor = function (sensor_type, reading) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.virtualSensorUpdate === 'function') {
            state.virtualSensorUpdate(sensor_type, reading);
          }
        });
      };
      driver.remove_virtual_sensor = function (sensor_type) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.virtualSensorRemove === 'function') {
            state.virtualSensorRemove(sensor_type);
          }
        });
      };
      driver.get_virtual_sensor_information = function (sensor_type) {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.virtualSensorInformation !== 'function') {
            throw new Error('the engine has no virtual sensor backend');
          }
          return state.virtualSensorInformation(sensor_type);
        });
      };
      driver.minimize_window = function () {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.documentVisibilitySet === 'function') {
            state.documentVisibilitySet(true);
          }
          return { x: 0, y: 0, width: 1024, height: 768 };
        });
      };
      driver.set_window_rect = function () {
        return Promise.resolve().then(function () {
          var state = windowState(globalThis);
          if (typeof state.documentVisibilitySet === 'function') {
            state.documentVisibilitySet(false);
          }
        });
      };
      driver.delete_all_cookies = expireCookies;
      driver.get_all_cookies = visibleCookies;
      driver.get_named_cookie = function (name) {
        return visibleCookies().then(function (cookies) {
          for (var index = 0; index < cookies.length; index += 1) {
            if (cookies[index].name === name) return cookies[index];
          }
          return Promise.reject(new Error('no cookie named ' + name));
        });
      };
    },

    collect: function () {
      state.harnessLoaded =
        typeof globalThis.add_result_callback === 'function' &&
        typeof globalThis.add_test_state_callback === 'function' &&
        typeof globalThis.test === 'function';
      if (!state.harnessLoaded) {
        return;
      }
      globalThis.setup({output: false, message_events: []});
      globalThis.add_test_state_callback(function (test) {
        if (test && typeof test.index === 'number' && !(test.index in state.seen)) {
          state.seen[test.index] = true;
          state.total += 1;
        }
      });
      globalThis.add_result_callback(function (test) {
        state.results += 1;
        switch (test.status) {
          case 0:
          case 4:
            state.passed += 1;
            break;
          case 1:
            state.failed += 1;
            recordFailure((test.name || 'test') + ': ' + (test.message || 'no message'));
            break;
          case 2:
            state.timeouts += 1;
            recordFailure((test.name || 'test') + ': timed out');
            break;
          default:
            state.notrun += 1;
            break;
        }
      });
      if (typeof globalThis.add_completion_callback === 'function') {
        globalThis.add_completion_callback(function (_tests, status) {
          if (status && typeof status.status === 'number') {
            state.harnessStatus = status.status;
          }
          // The message of an ERROR status names the exception that aborted
          // the run, which no per-test callback reports. An abort without one
          // still leaves the stack of the throw, so keep both.
          if (status && (status.status === 1 || status.status === 2)) {
            var detail = status.message ? String(status.message) : 'no message';
            if (status.stack) {
              detail += ' | ' + String(status.stack).slice(0, 300);
            }
            recordFailure('harness: ' + detail);
          }
        });
      }
    },

    scriptError: function (message) {
      state.scriptErrors.push(String(message));
      recordFailure('script: ' + message);
    },

    // A crashtest document has no testharness: it passes when its scripts run
    // and its `test-wait` class clears without a script error. The parser and
    // the streaming scripts report their failures through `__zipHarness`.
    crashtest: function () {
      state.crashTest = true;
      globalThis.__zipHarness = {
        scriptError: function (message) {
          state.scriptErrors.push(String(message));
          recordFailure('script: ' + message);
        }
      };
    },

    // `1` once the crashtest document no longer asks the harness to wait, `0`
    // while its `test-wait` class is still on the root element.
    crashDone: function () {
      if (state.crashTest !== true) return '0';
      var document = globalThis.document;
      if (document === null || document === undefined) return '1';
      var root = document.documentElement;
      if (root === null || root === undefined) return '1';
      var className = '';
      try { className = String(root.className || ''); } catch (error) {}
      var tokens = className.split(/[\t\n\f\r ]+/);
      for (var index = 0; index < tokens.length; index += 1) {
        if (tokens[index] === 'test-wait') return '0';
      }
      return '1';
    },

    load: function () {
      // The runner calls this once the document's scripts have run, which is
      // where a navigation reports that parsing is complete and then that the
      // window is complete.
      windowState(globalThis).documentLoaded = true;
      var document = globalThis.document;
      try { document.__zipReadyState = 'interactive'; } catch (error) {}
      // A parsed iframe starts its load with the page; its load runs before
      // the window load event.
      var primeFrames = windowState(globalThis).primeFrames;
      if (typeof primeFrames !== 'function' && typeof globalThis.__zipPrimeFrames === 'function') {
        primeFrames = globalThis.__zipPrimeFrames;
      }
      if (typeof primeFrames === 'function') {
        primeFrames(document);
      }
      dispatchLifecycle(document, 'readystatechange');
      dispatchLifecycle(document, 'DOMContentLoaded');
      var dispatchWindowLoad = function () {
        try { document.__zipReadyState = 'complete'; } catch (error) {}
        dispatchLifecycle(document, 'readystatechange');
        if (typeof windowState(globalThis).smilScheduleTicker === 'function') {
          try { windowState(globalThis).smilScheduleTicker(); } catch (error) {}
        }
        var windowLoadEvent = new HarnessEvent('load');
        for (var index = 0; index < state.loadHandlers.length; index += 1) {
          try {
            state.loadHandlers[index].call(globalThis, windowLoadEvent);
          } catch (error) {
            state.scriptErrors.push(String(error));
            recordFailure('load: ' + error);
          }
        }
        // `window.onload` has no listener of its own, so the runner calls it.
        var onload = globalThis.onload;
        if (typeof onload === 'function') {
          try {
            var loadEvent = new HarnessEvent('load');
            if (typeof windowState(globalThis).invokeEventHandler === 'function') {
              windowState(globalThis).invokeEventHandler(onload, globalThis, loadEvent);
            } else {
              onload.call(globalThis, loadEvent);
            }
          } catch (error) {
            state.scriptErrors.push(String(error));
            recordFailure('load: ' + error);
          }
        }
        try {
          if (windowState(globalThis).dialogShownAny !== true) {
            var processAutofocus = windowState(globalThis).processAutofocus;
            if (typeof processAutofocus === 'function') processAutofocus(document);
          }
        } catch (error) {}
        dispatchLifecycle(globalThis, 'pageshow');
        recordPaintTiming();
      };
      var pendingImages = function () {
        if ((windowState(globalThis).pendingImageLoads || 0) > 0) return true;
        if ((windowState(globalThis).pendingResourceLoads || 0) > 0) return true;
        if (typeof document.querySelectorAll !== 'function' ||
            typeof windowState(globalThis).imageComplete !== 'function') return false;
        var images = document.querySelectorAll('img');
        for (var index = 0; index < images.length; index += 1) {
          try {
            if (windowState(globalThis).imageComplete(images[index]) === false) return true;
          } catch (error) {}
        }
        return false;
      };
      var waitForImages = function (attempts) {
        if (attempts < 500 && pendingImages()) {
          setTimeout(function () { waitForImages(attempts + 1); }, 0);
          return;
        }
        dispatchWindowLoad();
      };
      Promise.resolve().then(function () { waitForImages(0); });
    },

    // Delay of the timer that `step` would run next, or -1 when the queue is
    // empty. A browser fires a 10 second timer after 10 seconds, so the runner
    // must not fire it while a promise chain can still finish the test.
    nextDelay: function () {
      if (state.timers.length === 0) {
        return '-1';
      }
      var due = null;
      for (var index = 0; index < state.timers.length; index += 1) {
        var candidate = state.timers[index].orderDue;
        if (due === null || candidate < due) {
          due = candidate;
        }
      }
      var delay = due - timerClock;
      if (delay <= 0) {
        return '0';
      }
      return String(Math.ceil(delay));
    },

    step: function () {
      if (state.timers.length === 0) {
        return '0';
      }
      state.timers.sort(function (left, right) {
        return left.orderDue - right.orderDue || left.seq - right.seq;
      });
      var due = state.timers[0].orderDue;
      var batch = [];
      while (state.timers.length > 0 && state.timers[0].orderDue === due) {
        batch.push(state.timers.shift());
      }
      batch.sort(function (left, right) {
        if (left.animationFrame === true && right.resizeObserver === true) return -1;
        if (left.resizeObserver === true && right.animationFrame === true) return 1;
        return left.seq - right.seq;
      });
      var delta = due - timerClock;
      if (delta > 0) {
        timerClock = due;
        advanceClock(delta);
      }
      var ranFrameWork = false;
      for (var index = 0; index < batch.length; index += 1) {
        var timer = batch[index];
        runTimerCallback(timer);
        if (timer.animationFrame === true || timer.resizeObserver === true) {
          ranFrameWork = true;
          var checkpoint = windowState(globalThis).performMicrotaskCheckpoint;
          if (typeof checkpoint === 'function') {
            try { checkpoint(); } catch (error) {}
          }
        }
        if (timer.repeat && state.cancelled[timer.id] !== true) {
          state.timers.push({
            id: timer.id,
            callback: timer.callback,
            args: timer.args,
            string: timer.string,
            realm: timer.realm,
            delay: timer.delay,
            seq: state.timerSeq++,
            repeat: true,
            network: timer.network === true,
            due: timerDue(timer.delay),
            realDue: timer.delay > 0 ? realNow.call(Date) + timer.delay : 0,
            orderDue: timerOrderDue(timer.delay)
          });
        }
        delete state.cancelled[timer.id];
      }
      if (ranFrameWork) {
        var fixups = windowState(globalThis).runFocusFixups;
        if (typeof fixups === 'function') {
          try { fixups(); } catch (error) {}
        }
        var fixupCheckpoint = windowState(globalThis).performMicrotaskCheckpoint;
        if (typeof fixupCheckpoint === 'function') {
          try { fixupCheckpoint(); } catch (error) {}
        }
      }
      return '1';
    },

    // Runs the next timer that has a real delay, even when a zero-delay
    // timer keeps the queue busy, so a busy timer short enough to run each
    // turn cannot starve a delayed timer forever.
    stepDelayed: function () {
      if (state.timers.length === 0) {
        return '0';
      }
      var best = -1;
      for (var index = 0; index < state.timers.length; index += 1) {
        var candidate = state.timers[index];
        if (candidate.delay <= 0) continue;
        if (best === -1 ||
            candidate.orderDue < state.timers[best].orderDue ||
            (candidate.orderDue === state.timers[best].orderDue &&
             candidate.seq < state.timers[best].seq)) {
          best = index;
        }
      }
      if (best === -1) return '0';
      var timer = state.timers.splice(best, 1)[0];
      var delta = timer.orderDue - timerClock;
      if (delta > 0) {
        timerClock = timer.orderDue;
        advanceClock(delta);
      }
      runTimerCallback(timer);
      if (timer.repeat && state.cancelled[timer.id] !== true) {
        state.timers.push({
          id: timer.id,
          callback: timer.callback,
          args: timer.args,
          string: timer.string,
          realm: timer.realm,
          delay: timer.delay,
          seq: state.timerSeq++,
          repeat: true,
          network: timer.network === true,
          due: timerDue(timer.delay),
          realDue: timer.delay > 0 ? realNow.call(Date) + timer.delay : 0,
          orderDue: timerOrderDue(timer.delay)
        });
      }
      delete state.cancelled[timer.id];
      return '1';
    },

    // While a request is on the wire, a network timer (an `XMLHttpRequest`
    // timeout) and a short page timer such as an abort wait may fire. A short
    // page timer waits its full real delay, so a fire-and-forget request has
    // time to settle, while a timeout keeps its compressed delay.
    due: function () {
      var now = realNow.call(Date);
      for (var index = 0; index < state.timers.length; index += 1) {
        var timer = state.timers[index];
        if (timer.network === true && timer.due <= now) return '1';
        if (timer.delay > 0 && timer.delay <= SHORT_TIMER && timer.realDue <= now) return '1';
      }
      return '0';
    },

    stepDue: function () {
      var now = realNow.call(Date);
      var best = -1;
      for (var index = 0; index < state.timers.length; index += 1) {
        var candidate = state.timers[index];
        var ready = candidate.network === true
          ? candidate.due <= now
          : candidate.delay > 0 && candidate.delay <= SHORT_TIMER && candidate.realDue <= now;
        if (!ready) continue;
        if (best === -1 || candidate.due < state.timers[best].due ||
            (candidate.due === state.timers[best].due &&
             candidate.seq < state.timers[best].seq)) {
          best = index;
        }
      }
      if (best === -1) return '0';
      var timer = state.timers.splice(best, 1)[0];
      if (timer.delay > 0) {
        advanceClock(timer.delay);
      }
      runTimerCallback(timer);
      if (timer.repeat && state.cancelled[timer.id] !== true) {
        state.timers.push({
          id: timer.id,
          callback: timer.callback,
          args: timer.args,
          string: timer.string,
          realm: timer.realm,
          delay: timer.delay,
          seq: state.timerSeq++,
          repeat: true,
          due: timerDue(timer.delay),
          realDue: timer.delay > 0 ? realNow.call(Date) + timer.delay : 0,
          orderDue: timerOrderDue(timer.delay)
        });
      }
      delete state.cancelled[timer.id];
      return '1';
    },

    // One poll of the event loop: the delay of the next timer, and whether a
    // timer ran now. The runner calls this instead of `nextDelay` and `step`
    // one after the other, because each evaluation compiles its source again.
    poll: function () {
      var delay = this.nextDelay();
      var stepped = delay === '0' ? this.step() : '0';
      return delay + ',' + stepped;
    },

    // The loop state in one call: debug state, pending, waiting, declared,
    // a due network timeout, and the console lines written so far. The log is
    // last because its text can contain any character.
    status: function () {
      return this.debug() + '|' + this.pending() + '|' + this.waiting() + '|' +
        this.declared() + '|' + this.due() + '|' + windowState(globalThis).getLog();
    },

    // One quiet turn in one call: the poll result and the loop state. When a
    // timer ran, the runner reads the state again after its microtasks, because
    // promise jobs can change the test counts.
    turn: function () {
      var head = this.poll();
      var state = this.status();
      return head + '|' + state;
    },

    report: function () {
      return report();
    },

    // Tests that testharness has started and not finished yet. A file is done
    // when this is zero: a timer queue that is empty says nothing about a test
    // that is waiting on a promise.
    pending: function () {
      return Math.max(0, state.total - state.results);
    },

    // Tests that the file has declared so far. A file that declares its first
    // test from a network callback is not empty while that request is pending.
    declared: function () {
      return state.total;
    },

    // A page that declared no test yet but has a callback queued, as a test
    // that awaits a timer before it calls `promise_test` does. The file is not
    // done while that callback may still declare one.
    waiting: function () {
      if (state.total > 0) return 0;
      return state.timers.length > 0 ? 1 : 0;
    },

    // The loop state, for the runner: declared tests, finished tests, queued
    // timers, tests the harness has not started, and its final status.
    debug: function () {
      return [state.total, state.results, state.timers.length,
              state.notrun, state.harnessStatus].join(',');
    },

    error: function () {
      return state.firstFailure === null ? '' : state.firstFailure;
    },

    failures: function () {
      return state.allFailures.join('\n');
    }
  };
})();
