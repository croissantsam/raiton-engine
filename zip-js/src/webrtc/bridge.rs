//! The `RTCIceTransport` host bridge: calls into [`IceBridge`] and event
//! delivery on the realm pump.

use super::*;
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Integer, PinScope, ReturnValue, Value};

/// The field separator the script side shares with the candidate encoder.
const FIELD_SEPARATOR: char = '\u{1f}';
/// The separator between the two candidates of a selected pair.
const PAIR_SEPARATOR: char = '\u{1e}';

fn bridge() -> Option<std::rc::Rc<dyn IceBridge>> {
    crate::ice_bridge()
}

/// Installs the WebRTC ICE bridge into one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/webrtc.js")?;
    crate::js_modules::set_function(scope, "__zipIceCreate", ice_create);
    crate::js_modules::set_function(scope, "__zipIceGather", ice_gather);
    crate::js_modules::set_function(scope, "__zipIceStart", ice_start);
    crate::js_modules::set_function(
        scope,
        "__zipIceAddRemoteCandidate",
        ice_add_remote_candidate,
    );
    crate::js_modules::set_function(scope, "__zipIceStop", ice_stop);
    Ok(())
}

/// Reads the transport identifier from the first argument.
fn argument_id(
    scope: &mut PinScope<'_, '_>,
    arguments: &FunctionCallbackArguments<'_>,
) -> Option<u64> {
    let value = arguments.get(0).number_value(scope)?;
    if value.is_finite() && value > 0.0 {
        Some(value as u64)
    } else {
        None
    }
}

/// Runs `__zipIceCreate`: creates one transport and returns its identifier.
pub(crate) fn ice_create(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let id = bridge().map_or(0, |bridge| bridge.create());
    return_value.set(Integer::new(scope, id as i32).into());
}

/// Runs `__zipIceGather`: starts gathering for one transport.
pub(crate) fn ice_gather(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(id) = argument_id(scope, &arguments) else {
        return;
    };
    let policy = arguments.get(1).to_rust_string_lossy(scope);
    if let Some(bridge) = bridge() {
        bridge.gather(id, &policy);
    }
}

/// Runs `__zipIceStart`: starts connectivity checks for one transport.
pub(crate) fn ice_start(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(id) = argument_id(scope, &arguments) else {
        return;
    };
    let local = IceParameters {
        username_fragment: arguments.get(1).to_rust_string_lossy(scope),
        password: arguments.get(2).to_rust_string_lossy(scope),
        ice_lite: false,
    };
    let remote = IceParameters {
        username_fragment: arguments.get(3).to_rust_string_lossy(scope),
        password: arguments.get(4).to_rust_string_lossy(scope),
        ice_lite: arguments.get(5).is_true(),
    };
    let role = arguments.get(6).to_rust_string_lossy(scope);
    if let Some(bridge) = bridge() {
        bridge.start(id, local, remote, &role);
    }
}

/// Runs `__zipIceAddRemoteCandidate`: adds one remote candidate.
pub(crate) fn ice_add_remote_candidate(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(id) = argument_id(scope, &arguments) else {
        return_value.set(v8::Boolean::new(scope, false).into());
        return;
    };
    let encoded = arguments.get(1).to_rust_string_lossy(scope);
    let accepted = match decode_candidate(&encoded) {
        Some(candidate) => match bridge() {
            Some(bridge) => bridge.add_remote_candidate(id, candidate),
            None => true,
        },
        None => false,
    };
    return_value.set(v8::Boolean::new(scope, accepted).into());
}

/// Runs `__zipIceStop`: stops one transport.
pub(crate) fn ice_stop(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(id) = argument_id(scope, &arguments) else {
        return;
    };
    if let Some(bridge) = bridge() {
        bridge.stop(id);
    }
}

/// Advances the transports and hands every pending ICE event to the realm.
///
/// The script side queues the events and dispatches one per microtask, so
/// page continuations run between two events of the same pump.
pub(crate) fn pump(scope: &mut PinScope<'_, '_>) -> usize {
    let Some(bridge) = bridge() else {
        return 0;
    };
    bridge.poll();
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipIceEvent")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return 0;
    };
    let mut count = 0;
    while let Some(event) = bridge.take_event() {
        let (transport, kind, data) = encode_event(&event);
        let Some(data_value) = v8::String::new(scope, &data) else {
            break;
        };
        let id_value = Integer::new(scope, transport as i32);
        let kind_value = Integer::new(scope, kind);
        let arguments = [id_value.into(), kind_value.into(), data_value.into()];
        function.call(scope, global.into(), &arguments);
        count += 1;
    }
    count
}

/// Turns one host event into the `(transport, kind, data)` triple the script
/// dispatcher reads.
fn encode_event(event: &IceEvent) -> (u64, i32, String) {
    match event {
        IceEvent::Candidate {
            transport,
            candidate: Some(candidate),
        } => (*transport, 0, encode_candidate(candidate)),
        IceEvent::Candidate {
            transport,
            candidate: None,
        } => (*transport, 1, String::new()),
        IceEvent::GatheringState { transport, state } => (*transport, 2, state.clone()),
        IceEvent::State { transport, state } => (*transport, 3, state.clone()),
        IceEvent::SelectedPair {
            transport,
            local,
            remote,
        } => (
            *transport,
            4,
            format!(
                "{}{PAIR_SEPARATOR}{}",
                encode_candidate(local),
                encode_candidate(remote)
            ),
        ),
        IceEvent::Error { transport, message } => (*transport, 5, message.clone()),
    }
}

/// Encodes one candidate as the field-separated string the script decodes.
pub(crate) fn encode_candidate(candidate: &IceCandidate) -> String {
    let related_port = candidate
        .related_port
        .map_or_else(String::new, |port| port.to_string());
    [
        candidate.foundation.as_str(),
        &candidate.component.to_string(),
        candidate.protocol.as_str(),
        &candidate.priority.to_string(),
        candidate.address.as_str(),
        &candidate.port.to_string(),
        candidate.kind.as_str(),
        candidate.related_address.as_deref().unwrap_or(""),
        related_port.as_str(),
        "",
        candidate.username_fragment.as_deref().unwrap_or(""),
        candidate.candidate.as_str(),
    ]
    .join(&FIELD_SEPARATOR.to_string())
}

/// Decodes the field-separated string the script encodes for a candidate.
pub(crate) fn decode_candidate(encoded: &str) -> Option<IceCandidate> {
    let parts: Vec<&str> = encoded.split(FIELD_SEPARATOR).collect();
    if parts.len() < 12 {
        return None;
    }
    let optional = |value: &str| (!value.is_empty()).then(|| value.to_owned());
    Some(IceCandidate {
        foundation: parts[0].to_owned(),
        component: parts[1].parse().ok()?,
        protocol: parts[2].to_owned(),
        priority: parts[3].parse().ok()?,
        address: parts[4].to_owned(),
        port: parts[5].parse().ok()?,
        kind: parts[6].to_owned(),
        related_address: optional(parts[7]),
        related_port: match parts[8] {
            "" => None,
            value => Some(value.parse().ok()?),
        },
        username_fragment: optional(parts[10]),
        candidate: parts[11].to_owned(),
    })
}
