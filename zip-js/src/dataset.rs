//! `DOMStringMap` and `Element.dataset`.
//!
//! The feature-module contract is in [`super`]. The map is a platform object
//! over the `data-*` attributes, so every read walks the element's attributes
//! and the map stays live. The named properties live in a V8 named property
//! handler: a JavaScript `Proxy` cannot ignore the `configurable` flag of a
//! data define, which WebIDL asks of a named property setter.
//!
//! The name conversion follows the HTML standard: an attribute name loses its
//! `data-` prefix and each `-` followed by an ASCII lower alpha becomes the
//! upper-case letter. Writing a key runs the conversion backwards, and the
//! local name it gives must be valid.

use super::bindings::error;
use super::namespaces;
use crate::ScriptError;
use crate::realm_local::RealmLocal;
use std::cell::RefCell;
use v8::{
    Array, Function, FunctionCallbackArguments, Global, Intercepted, Local, Name,
    NamedPropertyHandlerConfiguration, Object, ObjectTemplate, PinScope, PropertyCallbackArguments,
    PropertyDescriptor, ReturnValue, Value,
};

/// The template of a `DOMStringMap` in the open realm.
static DATASET_TEMPLATE: RealmLocal<RefCell<Option<Global<ObjectTemplate>>>> =
    RealmLocal::new(Default::default);

/// Drops the template with the realm that used it.
pub(crate) fn clear() {
    DATASET_TEMPLATE.clear_active();
}

/// The `DOMStringMap` class, its host helpers and the `dataset` getter.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  var MAPS = new WeakMap();
  var ELEMENTS = new WeakMap();

  function isUpper(character) {
    return character >= 'A' && character <= 'Z';
  }

  function isLower(character) {
    return character >= 'a' && character <= 'z';
  }

  // Attribute suffix to property name: each "-x" becomes "X".
  function propertyName(suffix) {
    var output = '';
    for (var index = 0; index < suffix.length; index++) {
      var character = suffix[index];
      if (character === '-' && index + 1 < suffix.length && isLower(suffix[index + 1])) {
        output += suffix[index + 1].toUpperCase();
        index++;
      } else {
        output += character;
      }
    }
    return output;
  }

  // Property name to attribute name: each "X" becomes "-x".
  function attributeName(name) {
    var output = '';
    for (var index = 0; index < name.length; index++) {
      var character = name[index];
      output += isUpper(character) ? '-' + character.toLowerCase() : character;
    }
    return 'data-' + output;
  }

  function elementOf(target) {
    var element = ELEMENTS.get(target);
    if (element === undefined) {
      throw new TypeError('Illegal invocation');
    }
    return element;
  }

  // The name-value pairs, in attribute order.
  function pairsOf(element) {
    var rows = zipHost.__zipAttributeList(element);
    if (rows === null || rows === undefined) {
      throw new TypeError('Illegal invocation');
    }
    var pairs = [];
    for (var index = 0; index < rows.length; index++) {
      var qualified = rows[index][0];
      var prefix = rows[index][2];
      if (prefix !== null || qualified.length < 5 || qualified.slice(0, 5) !== 'data-') {
        continue;
      }
      var suffix = qualified.slice(5);
      var upper = false;
      for (var offset = 0; offset < suffix.length; offset++) {
        if (isUpper(suffix[offset])) {
          upper = true;
          break;
        }
      }
      if (upper) {
        continue;
      }
      pairs.push([propertyName(suffix), rows[index][3]]);
    }
    return pairs;
  }

  function valueOfName(element, name) {
    var pairs = pairsOf(element);
    for (var index = 0; index < pairs.length; index++) {
      if (pairs[index][0] === name) {
        return pairs[index][1];
      }
    }
    return undefined;
  }

  function write(element, name, value) {
    for (var index = 0; index < name.length; index++) {
      if (name[index] === '-' && index + 1 < name.length && isLower(name[index + 1])) {
        throw new DOMException(
          "The property name ('" + name + "') contains a '-' followed by a lower case letter.",
          'SyntaxError'
        );
      }
    }
    var attribute = attributeName(name);
    if (!zipHost.__zipIsValidAttributeName(attribute)) {
      throw new DOMException(
        "The attribute name '" + attribute + "' is not a valid attribute name.",
        'InvalidCharacterError'
      );
    }
    zipHost.__zipAttributeSet(element, attribute, String(value));
  }

  // The named property operations, called by the host handler of the map.
  zipHost.__zipDatasetGet = function (map, key) {
    return valueOfName(elementOf(map), key);
  };
  zipHost.__zipDatasetHas = function (map, key) {
    return valueOfName(elementOf(map), key) !== undefined;
  };
  zipHost.__zipDatasetKeys = function (map) {
    var pairs = pairsOf(elementOf(map));
    var names = [];
    for (var index = 0; index < pairs.length; index++) {
      names.push(pairs[index][0]);
    }
    return names;
  };
  zipHost.__zipDatasetDescriptor = function (map, key) {
    var found = valueOfName(elementOf(map), key);
    if (found === undefined) {
      return undefined;
    }
    return { value: found, writable: true, enumerable: true, configurable: true };
  };
  zipHost.__zipDatasetSet = function (map, key, value) {
    write(elementOf(map), key, value);
    return true;
  };
  zipHost.__zipDatasetDefine = function (map, key, value) {
    write(elementOf(map), key, value);
    return true;
  };
  zipHost.__zipDatasetDelete = function (map, key) {
    for (var index = 0; index < key.length; index++) {
      if (key[index] === '-' && index + 1 < key.length && isLower(key[index + 1])) {
        return true;
      }
    }
    var attribute = attributeName(key);
    if (!zipHost.__zipIsValidAttributeName(attribute)) {
      return true;
    }
    zipHost.__zipAttributeRemove(elementOf(map), attribute, false);
    return true;
  };

  function DOMStringMap() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(DOMStringMap.prototype, 'constructor', {
    value: DOMStringMap, writable: true, configurable: true
  });
  Object.defineProperty(DOMStringMap.prototype, Symbol.toStringTag, {
    value: 'DOMStringMap', configurable: true
  });

  Object.defineProperty(Element.prototype, 'dataset', {
    get: function () {
      if (this === null || typeof this !== 'object') return undefined;
      var space = this.namespaceURI;
      if (space !== 'http://www.w3.org/1999/xhtml' &&
          space !== 'http://www.w3.org/2000/svg' &&
          space !== 'http://www.w3.org/1998/Math/MathML') {
        return undefined;
      }
      var map = MAPS.get(this);
      if (map !== undefined) {
        return map;
      }
      map = zipHost.__zipCreateDataset();
      ELEMENTS.set(map, this);
      MAPS.set(this, map);
      return map;
    },
    enumerable: true,
    configurable: true
  });

  globalThis.DOMStringMap = DOMStringMap;
})
"#;

/// Installs the `DOMStringMap` class, its host helpers and the getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipIsValidAttributeName", is_valid_attribute_name);
    crate::js_modules::set_function(scope, "__zipCreateDataset", create_dataset);
    crate::js_modules::run_with_host(scope, CLASSES)
        .ok_or_else(|| error("cannot install the dataset class"))
}

/// Adds nothing to `document`: the map is reached through `Element.dataset`.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Creates an empty `DOMStringMap` object with the named property handler.
fn create_dataset(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let template = dataset_template(scope);
    let Some(object) = template.new_instance(scope) else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    if let Some(key) = crate::bindings::string(scope, "DOMStringMap")
        && let Some(constructor) = global.get(scope, key.into())
        && let Some(constructor) = constructor.to_object(scope)
        && let Some(proto_key) = crate::bindings::string(scope, "prototype")
        && let Some(prototype) = constructor.get(scope, proto_key.into())
    {
        object.set_prototype(scope, prototype);
    }
    return_value.set(object.into());
}

/// Returns the template of a `DOMStringMap`, and makes it on first use.
fn dataset_template<'s>(scope: &mut PinScope<'s, '_>) -> Local<'s, ObjectTemplate> {
    if let Some(template) = DATASET_TEMPLATE.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|template| Local::new(scope, template))
    }) {
        return template;
    }
    let template = ObjectTemplate::new(scope);
    let configuration = NamedPropertyHandlerConfiguration::new()
        .getter(dataset_get)
        .setter(dataset_set)
        .query(dataset_query)
        .deleter(dataset_delete)
        .enumerator(dataset_keys)
        .definer(dataset_define)
        .descriptor(dataset_descriptor);
    template.set_named_property_handler(configuration);
    DATASET_TEMPLATE.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, template)));
    template
}

/// Calls one value helper of the map and sets its result when it is present.
fn helper_value(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    helper_name: &str,
    key: Option<&str>,
    mut return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper) = crate::js_modules::lookup(scope, helper_name) else {
        return Intercepted::kNo;
    };
    if !helper.is_function() {
        return Intercepted::kNo;
    }
    let function = helper.cast::<Function>();
    let mut call_arguments: Vec<Local<'_, Value>> = vec![holder.into()];
    if let Some(key) = key {
        let Some(argument) = crate::bindings::string(scope, key) else {
            return Intercepted::kNo;
        };
        call_arguments.push(argument.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let Some(result) = function.call(&try_catch, global.into(), &call_arguments) else {
        return Intercepted::kNo;
    };
    if result.is_undefined() {
        return Intercepted::kNo;
    }
    return_value.set(result);
    Intercepted::kYes
}

/// Calls one boolean helper of the map, with an optional key and value.
fn helper_bool(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    helper_name: &str,
    key: &str,
    value: Option<Local<'_, Value>>,
    rethrow: bool,
) -> Option<bool> {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let helper = crate::js_modules::lookup(scope, helper_name)?;
    if !helper.is_function() {
        return None;
    }
    let argument = crate::bindings::string(scope, key)?;
    let function = helper.cast::<Function>();
    let mut call_arguments: Vec<Local<'_, Value>> = vec![holder.into(), argument.into()];
    if let Some(value) = value {
        call_arguments.push(value);
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let mut try_catch = try_catch.init();
    let result = function.call(&try_catch, global.into(), &call_arguments)?;
    if try_catch.has_caught() {
        if rethrow {
            try_catch.rethrow();
        }
        return None;
    }
    Some(result.is_true())
}

/// Answers one named property of a map.
fn dataset_get(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    helper_value(
        scope,
        arguments,
        "__zipDatasetGet",
        Some(&key),
        return_value,
    )
}

/// Writes one named property of a map through its setter.
fn dataset_set(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    value: Local<'_, Value>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    match helper_bool(scope, arguments, "__zipDatasetSet", &key, Some(value), true) {
        Some(result) => {
            return_value.set_bool(result);
            Intercepted::kYes
        }
        None => Intercepted::kNo,
    }
}

/// Reports whether one named property of a map exists.
fn dataset_query(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Integer>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    if helper_bool(scope, arguments, "__zipDatasetHas", &key, None, false) != Some(true) {
        return Intercepted::kNo;
    }
    // Writable, enumerable and configurable: no attribute bit is set.
    return_value.set_int32(0);
    Intercepted::kYes
}

/// Deletes one named property of a map.
fn dataset_delete(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    let _ = helper_bool(scope, arguments, "__zipDatasetDelete", &key, None, false);
    return_value.set_bool(true);
    Intercepted::kYes
}

/// Lists the supported named properties of a map.
fn dataset_keys(
    scope: &mut PinScope<'_, '_>,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Array>,
) {
    let holder = arguments.holder();
    let context = holder
        .get_creation_context(scope)
        .unwrap_or_else(|| scope.get_current_context());
    let global = context.global(scope);
    let Some(helper) = crate::js_modules::lookup(scope, "__zipDatasetKeys") else {
        return_value.set(Array::new(scope, 0));
        return;
    };
    if !helper.is_function() {
        return_value.set(Array::new(scope, 0));
        return;
    }
    let function = helper.cast::<Function>();
    let result = function.call(scope, global.into(), &[holder.into()]);
    if let Some(value) = result
        && let Some(object) = value.to_object(scope)
    {
        return_value.set(object.cast::<Array>());
        return;
    }
    return_value.set(Array::new(scope, 0));
}

/// Returns the descriptor of one named property of a map.
fn dataset_descriptor(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    arguments: PropertyCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    let key = name.to_rust_string_lossy(scope);
    if key.starts_with("__zip") {
        return Intercepted::kNo;
    }
    helper_value(
        scope,
        arguments,
        "__zipDatasetDescriptor",
        Some(&key),
        return_value,
    )
}

/// Defines one named property of a map. An accessor is refused; the
/// descriptor flags are ignored, as a named property setter asks.
fn dataset_define(
    scope: &mut PinScope<'_, '_>,
    name: Local<'_, Name>,
    descriptor: &PropertyDescriptor,
    arguments: PropertyCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, v8::Boolean>,
) -> Intercepted {
    if !name.is_string() {
        return Intercepted::kNo;
    }
    if descriptor.has_get() || descriptor.has_set() {
        return_value.set_bool(false);
        return Intercepted::kYes;
    }
    if !descriptor.has_value() {
        return_value.set_bool(true);
        return Intercepted::kYes;
    }
    let key = name.to_rust_string_lossy(scope);
    match helper_bool(
        scope,
        arguments,
        "__zipDatasetDefine",
        &key,
        Some(descriptor.value()),
        true,
    ) {
        Some(result) => {
            return_value.set_bool(result);
            Intercepted::kYes
        }
        None => Intercepted::kNo,
    }
}

/// Reports whether a name is a valid attribute local name.
///
/// It must match the XML `Name` production and hold no colon, which would make
/// it a qualified name.
fn is_valid_attribute_name(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let valid = namespaces::is_valid_name(&name) && !name.contains(':');
    return_value.set(v8::Boolean::new(scope, valid).into());
}
