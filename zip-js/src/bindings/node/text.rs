use crate::bindings::{support::*, wrapper::*};
use crate::dom;
use crate::with_session;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
/// Runs `__zipWholeText`: the data of this text node and of every text node
/// next to it, joined in document order.
pub(crate) fn node_whole_text(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let text = with_session(|session| {
        let document = &session.document;
        let mut before: Vec<String> = Vec::new();
        let mut cursor = dom::sibling(document, node, false);
        while let Some(current) = cursor {
            if dom::kind(document, current) != Some(dom::NodeKind::Text) {
                break;
            }
            before.push(
                dom::character_data(document, current)
                    .unwrap_or("")
                    .to_owned(),
            );
            cursor = dom::sibling(document, current, false);
        }
        before.reverse();
        let mut after = String::new();
        let mut cursor = dom::sibling(document, node, true);
        while let Some(current) = cursor {
            if dom::kind(document, current) != Some(dom::NodeKind::Text) {
                break;
            }
            after.push_str(dom::character_data(document, current).unwrap_or(""));
            cursor = dom::sibling(document, current, true);
        }
        let mut text = before.concat();
        text.push_str(dom::character_data(document, node).unwrap_or(""));
        text.push_str(&after);
        text
    })
    .unwrap_or_default();
    if let Some(text) = string(scope, &text) {
        return_value.set(text.into());
    }
}
