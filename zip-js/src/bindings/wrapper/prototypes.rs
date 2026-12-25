use crate::bindings::support::*;
use crate::dom;
use crate::realm;
use v8::{Local, Object, PinScope, Value};
use zip_dom::NodeId;
/// Reads the prototype of one node kind from the class table.
pub(crate) fn prototype<'s>(
    scope: &PinScope<'s, '_>,
    kind: dom::NodeKind,
) -> Option<Local<'s, v8::Value>> {
    let prototypes = prototypes_object(scope)?;
    let key = string(scope, kind.prototype_name())?;
    prototypes.get(scope, key.into())
}
/// Reads one prototype object from the class table.
pub(crate) fn prototype_object<'s>(
    scope: &PinScope<'s, '_>,
    name: &str,
) -> Option<Local<'s, Object>> {
    let prototypes = prototypes_object(scope)?;
    let key = string(scope, name)?;
    prototypes.get(scope, key.into())?.to_object(scope)
}
/// Reads the table that maps a prototype name to its object.
pub(crate) fn prototypes_object<'s>(scope: &PinScope<'s, '_>) -> Option<Local<'s, Object>> {
    crate::js_modules::lookup_static(scope, "__zipPrototypes")?.to_object(scope)
}
/// Reads the wrapper of one node from the cache.
pub(crate) fn cached_node<'s>(scope: &PinScope<'s, '_>, node: NodeId) -> Option<Local<'s, Object>> {
    realm::node_wrapper(scope, node)
}
/// Reads a node argument. A null or undefined value gives `None`.
pub(crate) fn node_argument(scope: &PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    if value.is_null_or_undefined() {
        return None;
    }
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}
/// Reads the node identifier stored on a wrapper.
///
/// The brand check is strict: only the wrapper itself carries `__node` as an
/// own data property, and a Proxy around a wrapper is not a platform object.
/// An object that inherits from a wrapper (`Object.create(node)`) and a Proxy
/// therefore give `None`, so the member throws the `TypeError` of its realm.
pub(crate) fn node_from_object(
    scope: &PinScope<'_, '_>,
    object: Local<'_, Object>,
) -> Option<NodeId> {
    let key = string(scope, "__node")?;
    if object.is_proxy() || object.has_own_property(scope, key.into()) != Some(true) {
        return None;
    }
    let value = object.get(scope, key.into())?;
    if value.is_proxy() {
        return None;
    }
    let number = value.number_value(scope)?;
    NodeId::from_raw(number as u32)
}
