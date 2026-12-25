use super::*;
use crate::bindings::{node_from_object, node_object, string, throw_type_error};
use crate::with_session_mut;
use html5lib_parser::{
    FragmentContext, FragmentStream, Namespace as ParserNamespace, ParseOptions,
};
use v8::{FunctionCallbackArguments, Object, PinScope, ReturnValue, Value};
use zip_dom::{Namespace, NodeData, NodeId};

// ------------------------------------------------------------------- state --

pub(super) fn stream_create<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'s, Value>,
) {
    let value = arguments.get(0);
    let Some(object) = value.to_object(scope) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(receiver) = node_from_object(scope, object) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let name = arguments.get(1).to_rust_string_lossy(scope);
    let options = arguments.get(2);
    let safe = !name.ends_with("Unsafe");
    let run_scripts = !safe && option_flag(scope, options, "runScripts");

    let is_shadow = object
        .get(
            scope,
            match string(scope, "__zipShadowRoot") {
                Some(key) => key.into(),
                None => {
                    return_undefined(scope, return_value);
                    return;
                }
            },
        )
        .is_some_and(|value| value.boolean_value(scope));

    let inside = matches!(
        name.as_str(),
        "streamHTML"
            | "streamHTMLUnsafe"
            | "streamAppendHTML"
            | "streamAppendHTMLUnsafe"
            | "streamPrependHTML"
            | "streamPrependHTMLUnsafe"
    );
    let replace_method = name.starts_with("streamReplaceWithHTML");
    let clear = name == "streamHTML" || name == "streamHTMLUnsafe";

    // Work out the structural parent and context. Hierarchy errors come before
    // script-context errors and sanitizer validation.
    let mut error: Option<StreamError> = None;
    let mut target = receiver;
    let mut context = receiver;
    let mut insertion_parent: Option<NodeId> = None;
    let mut reference: Option<NodeId> = None;
    let mut remove_receiver = false;
    let mut inert_target = false;
    let mut clear_target = None;

    let setup = with_session_mut(|session| {
        let document = &mut session.document;
        let receiver_kind_element = document
            .node(receiver)
            .and_then(|node| node.data().as_element())
            .is_some();
        if inside {
            if is_shadow {
                let host = {
                    let object = node_object(scope, receiver);
                    let Some(key) = string(scope, "host") else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    let Some(host_value) = object.get(scope, key.into()) else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    let Some(host_object) = host_value.to_object(scope) else {
                        return Err(StreamError::dom(
                            "NotSupportedError",
                            "the shadow root has no host",
                        ));
                    };
                    node_from_object(scope, host_object)
                };
                let Some(host) = host else {
                    return Err(StreamError::dom(
                        "NotSupportedError",
                        "the shadow root has no host",
                    ));
                };
                target = receiver;
                context = host;
                if (name.starts_with("streamAppendHTML") || name.starts_with("streamPrependHTML"))
                    && is_html_element(document, host)
                {
                    return Err(StreamError::dom(
                        "HierarchyRequestError",
                        "cannot insert into the html element",
                    ));
                }
            } else {
                if !receiver_kind_element {
                    return Err(StreamError::type_error("target is not an element"));
                }
                let is_template = document
                    .node(receiver)
                    .and_then(|node| node.data().as_element())
                    .is_some_and(|element| {
                        element.namespace() == Namespace::Html && element.name() == "template"
                    });
                let contents = if is_template {
                    template_content(document, receiver).or_else(|| {
                        let fragment = document.create_template_contents();
                        document.append_child(receiver, fragment).ok()?;
                        Some(fragment)
                    })
                } else {
                    None
                };
                if let Some(contents) = contents {
                    target = contents;
                    context = receiver;
                    inert_target = true;
                } else {
                    target = receiver;
                    context = receiver;
                }
                let html = is_html_element(document, context);
                if html
                    && (name.starts_with("streamAppendHTML")
                        || name.starts_with("streamPrependHTML"))
                {
                    return Err(StreamError::dom(
                        "HierarchyRequestError",
                        "cannot append or prepend to the html element",
                    ));
                }
            }
            if clear {
                clear_target = Some(target);
            }
            if name.starts_with("streamPrependHTML") {
                reference = document
                    .node(target)
                    .and_then(|node| node.children().first().copied());
            }
        } else {
            // Sibling positions on an element or character data node.
            let parent = document.node(receiver).and_then(|node| node.parent());
            let Some(parent) = parent else {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the node has no parent",
                ));
            };
            if document
                .node(parent)
                .is_some_and(|node| matches!(node.data(), NodeData::Document))
            {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a document",
                ));
            }
            if is_plain_document_fragment(scope, document, parent) {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a document fragment",
                ));
            }
            if is_html_element(document, parent) {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is the html element",
                ));
            }
            if document
                .node(parent)
                .and_then(|node| node.data().as_element())
                .is_some_and(|element| {
                    element.namespace() == Namespace::Html && element.name() == "template"
                })
            {
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the parent is a template element",
                ));
            }
            target = parent;
            context = parent;
            let parent_is_contents = document
                .node(parent)
                .is_some_and(|node| matches!(node.data(), NodeData::TemplateContents));
            if parent_is_contents {
                let grandparent = document.node(parent).and_then(|node| node.parent());
                let template_parent = grandparent.is_some_and(|grandparent| {
                    document
                        .node(grandparent)
                        .and_then(|node| node.data().as_element())
                        .is_some_and(|element| {
                            element.namespace() == Namespace::Html && element.name() == "template"
                        })
                });
                if template_parent {
                    if let Some(grandparent) = grandparent {
                        context = grandparent;
                    }
                } else {
                    let object = node_object(scope, parent);
                    let is_shadow = string(scope, "__zipShadowRoot").is_some_and(|key| {
                        object
                            .get(scope, key.into())
                            .is_some_and(|value| value.boolean_value(scope))
                    });
                    if is_shadow
                        && let Some(key) = string(scope, "host")
                        && let Some(host_value) = object.get(scope, key.into())
                        && let Some(host_object) = host_value.to_object(scope)
                        && let Some(host) = node_from_object(scope, host_object)
                    {
                        context = host;
                    }
                }
            }
            insertion_parent = Some(parent);
            if name.starts_with("streamBeforeHTML") {
                reference = Some(receiver);
            } else if name.starts_with("streamAfterHTML") {
                let children = document
                    .node(parent)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                reference = children
                    .iter()
                    .position(|&item| item == receiver)
                    .and_then(|index| children.get(index + 1).copied());
            } else if replace_method {
                let children = document
                    .node(parent)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default();
                reference = children
                    .iter()
                    .position(|&item| item == receiver)
                    .and_then(|index| children.get(index + 1).copied());
                remove_receiver = true;
            }
            // Keep the insertion target in `reference` when present; otherwise
            // appends go to the end of the parent.
        }
        let _ = insertion_parent;
        Ok(())
    })
    .unwrap_or_else(|| Err(StreamError::type_error("no open session")));
    if let Err(err) = setup {
        error = Some(err);
    }

    // Script context: a streaming setter whose parse context is an HTML or SVG
    // script element is not supported, and this is checked before the options.
    if error.is_none() {
        let script_context =
            with_session_mut(|session| is_script_element(&session.document, context))
                .unwrap_or(false);
        if script_context {
            error = Some(StreamError::dom(
                "NotSupportedError",
                "cannot stream into a script element",
            ));
        }
    }

    let sanitizer = if error.is_none() {
        match parse_sanitizer_option(scope, options, safe) {
            Ok(sanitizer) => sanitizer,
            Err(err) => {
                error = Some(err);
                Sanitizer::none()
            }
        }
    } else {
        Sanitizer::none()
    };

    if let Some(error) = error {
        return_error(scope, return_value, error);
        return;
    }

    let handle = NEXT_HANDLE.with(|cell| {
        let mut cell = cell.borrow_mut();
        let value = *cell;
        *cell = cell.wrapping_add(1).max(1);
        value
    });
    let connected = target_is_connected(scope, target);
    let mut sink = HtmlStreamSink::new(target, inert_target, connected, run_scripts, sanitizer);
    sink.handle = handle;
    sink.reference = reference;
    if context != target {
        sink.context_alias = Some(context);
    }
    let context_info = with_session_mut(|session| {
        let (name, namespace) = element_name_and_ns(&session.document, context)?;
        let contents = if namespace == ParserNamespace::Html && name == "template" {
            template_content(&session.document, context)
        } else {
            None
        };
        Some((name, namespace, contents))
    })
    .flatten();
    let Some((context_name, context_ns, contents)) = context_info else {
        return_error(
            scope,
            return_value,
            StreamError::type_error("invalid parse context"),
        );
        return;
    };
    let context_scripting = scripting_enabled_for_context(scope, context);
    let run_scripts = run_scripts && context_scripting;
    let parse_options = ParseOptions {
        scripting: context_scripting,
        quirks: quirks_mode_for_context(scope, context),
    };
    let parser = FragmentStream::new(
        sink,
        FragmentContext {
            namespace: context_ns,
            name: context_name,
            node: context,
            contents,
        },
        parse_options,
    );
    let template_target = inert_target;
    let intended_document = crate::realm::node_document_of(target);
    stream_state_put(StreamState {
        parser,
        handle,
        safe,
        run_scripts,
        finished: false,
        template_target,
        intended_document,
        queued_input: std::collections::VecDeque::new(),
        blocked: None,
        tasks: HashMap::new(),
        next_task: 0,
        deferred: Vec::new(),
        close_requested: false,
        abort_requested: false,
    });

    let result = Object::new(scope);
    if let Some(key) = string(scope, "handle") {
        result.set(
            scope,
            key.into(),
            v8::Number::new(scope, handle as f64).into(),
        );
    }
    if let Some(key) = string(scope, "clear") {
        result.set(scope, key.into(), v8::Boolean::new(scope, clear).into());
    }
    if let Some(key) = string(scope, "clearTarget") {
        match clear_target {
            Some(node) => {
                let target_object = node_object(scope, node);
                result.set(scope, key.into(), target_object.into());
            }
            None => {
                result.set(scope, key.into(), v8::null(scope).into());
            }
        }
    }
    if let Some(key) = string(scope, "removeReceiver") {
        result.set(
            scope,
            key.into(),
            v8::Boolean::new(scope, remove_receiver).into(),
        );
    }
    return_value.set(result.into());
}
