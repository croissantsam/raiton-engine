//! The JavaScript prelude installed before the page document is parsed.

/// The prelude installed before the page document is parsed.
///
/// It mirrors the window surface that a browser gives a reftest: a timer queue
/// on a virtual clock, frame callbacks, the load hooks of the engine, and the
/// two helpers `__zipReftest.load` and `__zipReftest.tick` that the runner
/// calls. Errors in page callbacks are swallowed, as a browser reports them
/// without stopping the page.
pub(super) const PRELUDE: &str = r#"
(function () {
  'use strict';
  var WINDOW_STATE_KEY = Symbol.for('zip.window.state');
  function windowState(object) {
    if (object === null || object === undefined) return {};
    var existing = object[WINDOW_STATE_KEY];
    if (existing && typeof existing === 'object') return existing;
    var record = {};
    try { Object.defineProperty(object, WINDOW_STATE_KEY, { value: record, writable: true, configurable: true }); } catch (error) {}
    return record;
  }
  var state = {
    timers: [],
    frames: [],
    nextTimer: 1,
    nextFrame: 1,
    sequence: 0,
    time: 0,
    loadHandlers: [],
    error: ''
  };
  function recordError(error) {
    if (state.error) return;
    try {
      var text = error && error.name && error.message
        ? String(error.name) + ': ' + String(error.message)
        : String(error);
      state.error = text.split('\n')[0].slice(0, 200);
    } catch (ignored) {
      state.error = 'script error';
    }
  }
  function guardResult(result) {
    if (result && typeof result.then === 'function') {
      try {
        result.then(undefined, function (error) { recordError(error); });
      } catch (error) {
        recordError(error);
      }
    }
    return result;
  }
  var realDateNow = Date.now;
  Date.now = function () { return 1600000000000 + state.time; };
  if (!globalThis.performance) globalThis.performance = {};
  try {
    globalThis.performance.now = function () { return state.time; };
  } catch (error) {}
  function addTimer(callback, delay, repeat) {
    var id = state.nextTimer++;
    if (typeof callback === 'function') {
      var wait = Math.max(0, Number(delay) || 0);
      state.timers.push({
        id: id,
        callback: callback,
        delay: wait,
        due: state.time + wait,
        repeat: repeat,
        seq: state.sequence++
      });
    }
    return id;
  }
  globalThis.setTimeout = function (callback, delay) {
    return addTimer(callback, delay, false);
  };
  globalThis.setInterval = function (callback, delay) {
    return addTimer(callback, delay, true);
  };
  globalThis.clearTimeout = function (id) {
    for (var index = state.timers.length - 1; index >= 0; index -= 1) {
      if (state.timers[index].id === id) state.timers.splice(index, 1);
    }
  };
  globalThis.clearInterval = globalThis.clearTimeout;
  globalThis.requestAnimationFrame = function (callback) {
    var id = state.nextFrame++;
    if (typeof callback === 'function') {
      state.frames.push({ id: id, callback: callback });
    }
    return id;
  };
  globalThis.cancelAnimationFrame = function (id) {
    for (var index = state.frames.length - 1; index >= 0; index -= 1) {
      if (state.frames[index].id === id) state.frames.splice(index, 1);
    }
  };
  globalThis.queueMicrotask = globalThis.queueMicrotask || function (callback) {
    Promise.resolve().then(callback);
  };
  if (!globalThis.navigator) {
    globalThis.navigator = { userAgent: 'Zip/0.1', platform: '', language: 'en' };
  }
  if (typeof globalThis.innerWidth !== 'number') globalThis.innerWidth = 800;
  if (typeof globalThis.innerHeight !== 'number') globalThis.innerHeight = 600;
  globalThis.self = globalThis;
  globalThis.window = globalThis;
  windowState(globalThis).harnessLoad = function (type, callback) {
    if (type === 'load' && typeof callback === 'function') {
      state.loadHandlers.push(callback);
    }
  };
  if (!windowState(globalThis).harness) {
    windowState(globalThis).harness = { scriptError: function () {} };
  }
  globalThis.__zipHarness = {
    scriptError: function (message) { recordError(message); }
  };
  var document_ = globalThis.document;
  try {
    if (document_) document_.__zipReadyState = 'loading';
  } catch (error) {}

  function dispatch(target, type, bubbles) {
    if (!target || typeof target.dispatchEvent !== 'function') return;
    try {
      var event = new Event(type, { bubbles: bubbles === true });
      if (typeof windowState(globalThis).trustEvent === 'function') {
        try { windowState(globalThis).trustEvent(event); } catch (ignored) {}
      }
      target.dispatchEvent(event);
    } catch (error) {}
  }

  windowState(globalThis).reftest = {
    load: function () {
      var doc = globalThis.document;
      windowState(globalThis).documentLoaded = true;
      try {
        if (doc) doc.__zipReadyState = 'interactive';
      } catch (error) {}
      if (typeof windowState(globalThis).primeFrames === 'function') {
        try { windowState(globalThis).primeFrames(doc); } catch (error) {}
      }
      dispatch(doc, 'readystatechange', false);
      dispatch(doc, 'DOMContentLoaded', true);
      Promise.resolve().then(function () {
        try {
          if (doc) doc.__zipReadyState = 'complete';
        } catch (error) {}
        dispatch(doc, 'readystatechange', false);
        if (typeof windowState(globalThis).smilScheduleTicker === 'function') {
          try { windowState(globalThis).smilScheduleTicker(); } catch (error) {}
        }
        var loadEvent;
        try { loadEvent = new Event('load'); } catch (error) { loadEvent = { type: 'load' }; }
        for (var index = 0; index < state.loadHandlers.length; index += 1) {
          try {
            guardResult(state.loadHandlers[index].call(globalThis, loadEvent));
          } catch (error) { recordError(error); }
        }
        var onload = globalThis.onload;
        if (typeof onload === 'function') {
          try {
            if (typeof windowState(globalThis).invokeEventHandler === 'function') {
              guardResult(windowState(globalThis).invokeEventHandler(onload, globalThis, loadEvent));
            } else {
              guardResult(onload.call(globalThis, loadEvent));
            }
          } catch (error) { recordError(error); }
        }
        dispatch(globalThis, 'pageshow', true);
        try {
          if (doc && doc.documentElement) {
            dispatch(doc.documentElement, 'TestRendered', false);
          }
        } catch (error) {}
        dispatch(globalThis, 'TestRendered', false);
        dispatch(doc, 'TestRendered', false);
      });
    },

    waiting: function () {
      var doc = globalThis.document;
      if (!doc) return '0';
      var root = doc.documentElement;
      if (!root || !root.classList) return '0';
      try {
        return root.classList.contains('reftest-wait') ? '1' : '0';
      } catch (error) {
        return '0';
      }
    },

    tick: function () {
      state.time += __FRAME_MILLIS__;
      var ran = false;
      for (var guard = 0; guard < 1000; guard += 1) {
        var best = -1;
        for (var index = 0; index < state.timers.length; index += 1) {
          var candidate = state.timers[index];
          if (candidate.due > state.time) continue;
          if (best === -1 || candidate.due < state.timers[best].due ||
              (candidate.due === state.timers[best].due &&
               candidate.seq < state.timers[best].seq)) {
            best = index;
          }
        }
        if (best === -1) break;
        var timer = state.timers[best];
        if (timer.repeat) {
          timer.due = state.time + Math.max(1, timer.delay);
          timer.seq = state.sequence++;
        } else {
          state.timers.splice(best, 1);
        }
        ran = true;
        try {
          guardResult(timer.callback());
        } catch (error) { recordError(error); }
      }
      var frames = state.frames;
      state.frames = [];
      if (frames.length > 0) {
        ran = true;
        for (var frame = 0; frame < frames.length; frame += 1) {
          try {
            guardResult(frames[frame].callback(state.time));
          } catch (error) { recordError(error); }
        }
      }
      // A timer due in a later frame is work the page still waits for, so the
      // clock must keep stepping even when this frame ran nothing.
      if (ran || state.timers.length > 0) return '1';
      return '0';
    },

    elapsed: function () {
      return String(state.time);
    },

    error: function () {
      return state.error;
    }
  };
})();
"#;
