//! `navigator.locks`: the Web Locks API shared by the page and its workers.
//!
//! The lock table lives in one JavaScript object of the realm state, so a
//! page, its frames and its workers see one set of locks. A worker that ends
//! releases the locks it holds.

use crate::ScriptError;
use v8::PinScope;

const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';
  var bus = zipHost.__zipLocksBus();
  if (bus === null || bus === undefined) return;
  if (bus.__zipLocksInit !== true) {
    bus.__zipLocksInit = true;
    bus.states = new Map();
    bus.stateFor = function (name) {
      var state = bus.states.get(name);
      if (state === undefined) {
        state = { mode: null, holders: new Map(), queue: [] };
        bus.states.set(name, state);
      }
      return state;
    };
    bus.canGrant = function (state, mode) {
      if (state.mode === null) return true;
      return state.mode === 'shared' && mode === 'shared';
    };
    bus.pumping = false;
    bus.pump = function (name) {
      if (typeof console !== 'undefined' && console.log) console.error('LOCKPUMP ' + name);
      var state = bus.stateFor(name);
      while (state.queue.length > 0) {
        var entry = state.queue[0];
        if (!bus.canGrant(state, entry.mode)) {
          if (entry.ifAvailable === true) {
            state.queue.shift();
            entry.run(null);
            continue;
          }
          break;
        }
        state.queue.shift();
        state.mode = entry.mode;
        state.holders.set(entry.owner, (state.holders.get(entry.owner) || 0) + 1);
        if (typeof console !== 'undefined' && console.log) console.error('LOCKGRANT ' + name + ' ' + entry.mode + ' owner=' + entry.owner);
        entry.run({ name: name, mode: entry.mode });
      }
    };
    bus.release = function (name, owner) {
      var state = bus.stateFor(name);
      var count = state.holders.get(owner) || 0;
      if (count > 0) {
        if (count === 1) state.holders.delete(owner);
        else state.holders.set(owner, count - 1);
      }
      if (state.holders.size === 0) state.mode = null;
      bus.pump(name);
    };
    bus.releaseOwner = function (owner) {
      var names = Array.from(bus.states.keys());
      for (var index = 0; index < names.length; index += 1) {
        var name = names[index];
        var state = bus.stateFor(name);
        if (state.holders.has(owner)) {
          state.holders.delete(owner);
          if (state.holders.size === 0) state.mode = null;
        }
        for (var q = state.queue.length - 1; q >= 0; q -= 1) {
          if (state.queue[q].owner === owner) state.queue.splice(q, 1);
        }
        bus.pump(name);
      }
    };
  }
  zipHost.__zipLocksSetRelease(bus.releaseOwner);
  function requestLock(name, options, callback) {
    var lockName = String(name);
    var mode = 'exclusive';
    var ifAvailable = false;
    if (typeof options === 'function') {
      callback = options;
    } else if (options !== null && typeof options === 'object') {
      if (options.mode !== undefined) {
        mode = String(options.mode);
        if (mode !== 'exclusive' && mode !== 'shared') {
          return Promise.reject(new TypeError("The provided value is not a valid LockMode."));
        }
      }
      ifAvailable = options.ifAvailable === true;
    }
    if (typeof callback !== 'function') {
      return Promise.reject(new TypeError('The callback must be a function.'));
    }
    var owner = Number(zipHost.__zipLockOwnerId());
    if (typeof console !== 'undefined' && console.log) console.error('LOCKREQ ' + lockName + ' ' + mode + ' ' + ifAvailable + ' owner=' + owner);
    return new Promise(function (resolve, reject) {
      var state = bus.stateFor(lockName);
      if (ifAvailable === true && !bus.canGrant(state, mode)) {
        Promise.resolve().then(function () { return callback(null); }).then(resolve, reject);
        return;
      }
      var done = false;
      var entry = {
        owner: owner,
        mode: mode,
        ifAvailable: ifAvailable,
        run: function (lock) {
          if (lock === null) {
            Promise.resolve().then(function () { return callback(null); }).then(resolve, reject);
            return;
          }
          var result;
          try {
            result = callback(lock);
          } catch (error) {
            bus.release(lockName, owner);
            reject(error);
            return;
          }
          Promise.resolve(result).then(function (value) {
            bus.release(lockName, owner);
            resolve(value);
          }, function (error) {
            bus.release(lockName, owner);
            reject(error);
          });
          done = true;
        }
      };
      state.queue.push(entry);
      bus.pump(lockName);
    });
  }
  var lockManager = {
    request: function request(name, options, callback) {
      return requestLock(name, options, callback);
    },
    query: function query() {
      return Promise.resolve({ held: [], pending: [] });
    }
  };
  if (globalThis.navigator === undefined || globalThis.navigator === null) {
    globalThis.navigator = {};
  }
  try {
    Object.defineProperty(globalThis.navigator, 'locks', {
      get: function () { return lockManager; },
      configurable: true,
      enumerable: true
    });
  } catch (error) {
    globalThis.navigator.locks = lockManager;
  }
})
"#;

/// Runs `__zipLocksBus`: returns the shared lock state object.
fn locks_bus_callback(
    scope: &mut PinScope<'_, '_>,
    _arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    if let Some(handle) = crate::worker::locks_bus(scope) {
        return_value.set(v8::Local::new(scope, &handle).into());
    }
}

/// Runs `__zipLockOwnerId`: returns the agent that owns the current realm.
fn locks_owner_callback(
    scope: &mut PinScope<'_, '_>,
    _arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let owner = crate::worker::locks_owner(scope);
    return_value.set(v8::Number::new(scope, owner as f64).into());
}

/// Runs `__zipLocksSetRelease`: stores the function that releases one owner.
fn locks_set_release_callback(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    _return_value: v8::ReturnValue<'_, v8::Value>,
) {
    if let Ok(function) = v8::Local::<v8::Function>::try_from(arguments.get(0)) {
        crate::worker::locks_set_release(scope, function);
    }
}

/// Installs `navigator.locks` in one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipLocksBus", locks_bus_callback);
    crate::js_modules::set_function(scope, "__zipLockOwnerId", locks_owner_callback);
    crate::js_modules::set_function(scope, "__zipLocksSetRelease", locks_set_release_callback);
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the lock manager".to_owned(),
    };
    crate::js_modules::run_with_host(scope, CLASSES).ok_or_else(error)
}
