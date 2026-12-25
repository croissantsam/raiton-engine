use super::super::support::*;
use super::super::wrapper::*;
use super::*;
use crate::dom;
use crate::with_session;
use crate::with_session_mut;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Runs `document.adoptNode`.
///
/// Ownership follows the tree in this store, so adopting a node means taking
/// it out of its parent and noting the adopting document on the wrapper. A
/// detached node reports the document that adopted it.
pub(crate) fn document_adopt_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "adoptNode needs a node");
        return;
    };
    let shadow_root = arguments.get(0).to_object(scope).is_some_and(|object| {
        string(scope, "__zipShadowRoot").is_some_and(|key| {
            object
                .get(scope, key.into())
                .is_some_and(|value| value.is_true())
        })
    });
    if shadow_root {
        throw_dom_exception(
            scope,
            "HierarchyRequestError",
            "a shadow root cannot be adopted",
        );
        return;
    }
    if with_session(|session| session.document.is_document_root(node)).unwrap_or(false) {
        // The DOM standard says a document cannot be adopted, and reports it as
        // a not-supported error.
        throw_dom_exception(scope, "NotSupportedError", "a document cannot be adopted");
        return;
    }
    let receiver = arguments.this();
    let root = root_of_receiver(scope, receiver);
    let old_document = crate::realm::node_document_of(node);
    let target_document =
        node_from_object(scope, receiver).and_then(crate::realm::node_document_of);
    let adoption = match (old_document, target_document) {
        (Some(old), Some(target)) if old != target => {
            crate::realm::remember_adopted(scope, node, old);
            Some((old, target))
        }
        _ => None,
    };
    let mut detached = false;
    if root.is_some() {
        with_session_mut(|session| {
            let template_contents = session
                .document
                .node(node)
                .is_some_and(|node| matches!(node.data(), zip_dom::NodeData::TemplateContents));
            if let Some(parent) = session.document.node(node).and_then(|node| node.parent()) {
                // The content fragment of a template hangs below the template
                // only inside the store: adopting the fragment itself leaves
                // the template and its content together.
                if !template_contents {
                    let _ = session.document.remove_child(parent, node);
                    detached = true;
                }
            }
        });
    }
    if detached {
        crate::interfaces::focus_tree_removed(scope, &[node]);
    }
    // The adopted node leaves its tree, so its new document is the one that
    // adopted it: it notes that document on the wrapper, and a descendant reads
    // it by walking up to this node.
    in_realm_of(scope, receiver, |scope| {
        let object = node_object(scope, node);
        remember_owner(scope, object, receiver);
        // Adopting a template element runs the template adopting steps: every
        // template contents fragment below it follows the target document's
        // template-contents owner document.
        let is_template = with_session(|session| {
            session
                .document
                .node(node)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| element.name() == "template")
        })
        .unwrap_or(false);
        if is_template && let Some(target) = target_document {
            let mut templates = Vec::new();
            with_session(|session| {
                let mut stack = vec![node];
                while let Some(current) = stack.pop() {
                    if let Some(data) = session.document.node(current) {
                        if data
                            .data()
                            .as_element()
                            .is_some_and(|element| element.name() == "template")
                        {
                            templates.push(current);
                        }
                        for child in data.children() {
                            stack.push(*child);
                        }
                    }
                }
                Some(())
            });
            if let Some(inert) = crate::realm::template_contents_owner(target) {
                let inert_object = document_object_for(scope, inert);
                let contents: Vec<NodeId> = templates
                    .into_iter()
                    .filter_map(|template| {
                        with_session(|session| {
                            session.document.node(template).and_then(|node| {
                                node.children().iter().copied().find(|child| {
                                    dom::kind(&session.document, *child)
                                        == Some(dom::NodeKind::TemplateContents)
                                })
                            })
                        })
                        .flatten()
                    })
                    .collect();
                if let Some(key) = string(scope, "__zipOwner") {
                    for fragment in contents {
                        let wrapper = node_object(scope, fragment);
                        wrapper.define_own_property(
                            scope,
                            key.into(),
                            inert_object.into(),
                            crate::bindings::support::hidden_attribute(),
                        );
                    }
                }
            }
        }
        if let Some((old, new)) = adoption {
            crate::custom_elements::adopted(scope, node, old, new);
        }
        return_value.set(object.into());
    });
}

/// Runs `document.importNode`.
///
/// The copy belongs to this document and has no parent; the source keeps its
/// place in its own tree.
pub(crate) fn document_import_node(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "importNode needs a node");
        return;
    };
    if with_session(|session| session.document.is_document_root(node)).unwrap_or(false) {
        throw_dom_exception(scope, "NotSupportedError", "a document cannot be imported");
        return;
    }
    let shadow_root = arguments.get(0).to_object(scope).is_some_and(|object| {
        string(scope, "__zipShadowRoot").is_some_and(|key| {
            object
                .get(scope, key.into())
                .is_some_and(|value| value.is_true())
        })
    });
    if shadow_root {
        throw_dom_exception(
            scope,
            "NotSupportedError",
            "a shadow root cannot be imported",
        );
        return;
    }
    let deep = arguments.get(1).is_true();
    let receiver = arguments.this();
    let copy = with_session_mut(|session| dom::clone_node(&mut session.document, node, deep));
    in_realm_of(scope, receiver, |scope| match copy {
        Some(Ok(copy)) => {
            let doctype = with_session(|session| {
                session
                    .document
                    .node(copy)
                    .is_some_and(|node| matches!(node.data(), zip_dom::NodeData::Doctype(_)))
            })
            .unwrap_or(false);
            let object = if doctype {
                doctype_object(scope, copy)
            } else {
                node_object(scope, copy)
            };
            crate::shadow::clone_shadow(scope, node, copy);
            crate::interfaces::copy_clone_state(scope, node, copy);
            crate::custom_elements::upgrade_nodes(scope, &[copy]);
            remember_owner(scope, object, receiver);
            return_value.set(object.into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    });
}
