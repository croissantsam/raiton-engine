use super::super::support::*;
use super::*;
use crate::dom;
use crate::with_session;
use crate::with_session_mut;
use v8::{FunctionCallbackArguments, Local, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

/// Runs `document.write`.
///
/// Only the page document has a parser, so a write on another document does
/// nothing.
pub(crate) fn document_write(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) {
    document_write_text(scope, arguments, return_value, false);
}

/// Runs `document.writeln`: `document.write` with a newline at the end.
pub(crate) fn document_writeln(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'_, Value>,
) {
    document_write_text(scope, arguments, return_value, true);
}

/// Runs `document.write` or `document.writeln`.
pub(crate) fn document_write_text(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
    newline: bool,
) {
    let mut text = String::new();
    let mut all_trusted = true;
    let is_trusted = crate::js_modules::lookup(scope, "__zipTTIsTrusted")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok());
    for index in 0..arguments.length() {
        let value = arguments.get(index);
        let mut trusted = false;
        if let Some(check) = is_trusted {
            let global = scope.get_current_context().global(scope);
            if let Some(kind) = v8::String::new(scope, "TrustedHTML")
                && let Some(result) = check.call(scope, global.into(), &[kind.into(), value])
            {
                trusted = result.boolean_value(scope);
            }
        }
        if !trusted {
            all_trusted = false;
        }
        text.push_str(&value.to_rust_string_lossy(scope));
    }
    if !all_trusted && arguments.length() > 0 {
        if let Some(sink) = crate::js_modules::lookup(scope, "__zipTTSink")
            .and_then(|value| Local::<v8::Function>::try_from(value).ok())
        {
            let global = scope.get_current_context().global(scope);
            let Some(kind) = string(scope, "TrustedHTML") else {
                return;
            };
            let Some(sink_name) = string(
                scope,
                if newline {
                    "Document writeln"
                } else {
                    "Document write"
                },
            ) else {
                return;
            };
            let Some(text_string) = string(scope, &text) else {
                return;
            };
            let Some(result) = sink.call(
                scope,
                global.into(),
                &[
                    arguments.this().into(),
                    kind.into(),
                    text_string.into(),
                    sink_name.into(),
                ],
            ) else {
                return;
            };
            text = result.to_rust_string_lossy(scope);
        }
    }
    if newline {
        text.push('\n');
    }
    let bytes = text.len();
    let global = scope.get_current_context().global(scope);
    if crate::js_modules::lookup(scope, "__zipIgnoreDestructiveWrites")
        .is_some_and(|value| value.boolean_value(scope))
    {
        return;
    }
    let page = with_session(|session| session.page);
    let root = root_of_receiver(scope, arguments.this());
    let is_page = root == page;
    let Some(root) = root else {
        return;
    };
    let is_html = with_session(|session| session.document.is_html_document(root)).unwrap_or(false);
    if !is_html {
        throw_dom_exception(
            scope,
            "InvalidStateError",
            "the document is not an HTML document",
        );
        return;
    }
    // A parser script writes into the input stream at its end tag. The parser
    // tokenizes the text after the script, so the tree gets it in its place.
    if is_page && crate::live_parser::capture_parser_write(&text) {
        crate::live_parser::note_parser_write();
        // Show the written nodes in the tree while the script runs, so a
        // script that reads the DOM right after `document.write` sees them.
        // The parser builds the final tree from the text after the script.
        let Some((snapshot, script)) = crate::live_parser::parser_write_state() else {
            return;
        };
        let (run_scripts, added_scripts) = with_session_mut(|session| {
            let document = &mut session.document;
            crate::live_parser::discard_parser_writes(document, false);
            let Some((target, context, created_body)) =
                parser_write_location(document, root, script)
            else {
                return (Vec::new(), Vec::new());
            };
            let before: Vec<NodeId> = document
                .node(target)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let _ = dom::write_html_at(document, target, &context, &snapshot);
            let mut added: Vec<NodeId> = document
                .node(target)
                .map(|node| node.children().to_vec())
                .unwrap_or_default()
                .into_iter()
                .filter(|child| !before.contains(child))
                .collect();
            let mut scripts = Vec::new();
            for node in &added {
                collect_scripts(document, *node, &mut scripts);
            }
            let already = crate::live_parser::executed_written_scripts();
            let mut run = Vec::new();
            for (index, node) in scripts.iter().enumerate() {
                if index < already {
                    continue;
                }
                if is_external_script(document, *node) {
                    // The parser blocks on an external script before it reads
                    // the markup that follows it.
                    if let Some(cut) = added
                        .iter()
                        .position(|top| contains_node(document, *top, *node))
                    {
                        for top in added.drain(cut..).collect::<Vec<_>>() {
                            if let Some(parent) = document.node(top).and_then(|node| node.parent())
                            {
                                let _ = document.remove_child(parent, top);
                            }
                        }
                        scripts.truncate(index);
                    }
                    break;
                }
                run.push(*node);
            }
            crate::live_parser::record_parser_write_nodes(added, created_body);
            (run, scripts)
        })
        .unwrap_or_default();
        let added_count = added_scripts.len();
        if let Some(key) = string(scope, "__zipParserWritePending") {
            for node in added_scripts {
                let object = crate::bindings::node_object(scope, node);
                object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
            }
        }
        let _ = added_count;
        for node in run_scripts {
            let generation = crate::live_parser::parser_write_generation();
            crate::live_parser::note_written_script_executed();
            crate::live_parser::run_written_inline_script(scope, node);
            if crate::live_parser::parser_write_generation() != generation {
                break;
            }
        }
        with_session_mut(|session| {
            session.writes += 1;
            session.bytes += bytes;
        });
        return;
    }

    let receiver = arguments.this();
    // A frame document runs its parser scripts after the parse, so a write of
    // one of them goes into the body of the document instead of replacing the
    // document: the scripts and nodes that follow stay in place.
    let parsing_scripts = !is_page
        && receiver
            .to_object(scope)
            .zip(string(scope, "__zipParsingScripts"))
            .and_then(|(object, key)| object.get(scope, key.into()))
            .is_some_and(|value| value.boolean_value(scope));
    let custom_changed = if is_page {
        false
    } else {
        with_session(|session| {
            let document = &session.document;
            let root_body = document.find_element_of(root, "body").unwrap_or(root);
            session
                .write_snapshots
                .get(&root)
                .is_some_and(|snapshot| dom::inner_html(document, root_body) != *snapshot)
        })
        .unwrap_or(false)
    };
    let allow_shadow = is_page
        || receiver
            .to_object(scope)
            .zip(string(scope, "__zipAllowDeclarativeShadowRoots"))
            .and_then(|(object, key)| object.get(scope, key.into()))
            .is_some_and(|value| value.boolean_value(scope));
    let frame_script = crate::realm::current_frame_script();
    let inactive = !is_page
        && receiver
            .to_object(scope)
            .zip(string(scope, "__zipNotFullyActive"))
            .and_then(|(object, key)| object.get(scope, key.into()))
            .is_some_and(|value| value.boolean_value(scope));
    if inactive {
        return;
    }
    let frame_loaded = if is_page {
        false
    } else {
        receiver
            .to_object(scope)
            .zip(string(scope, "__zipFrameLoaded"))
            .and_then(|(object, key)| object.get(scope, key.into()))
            .is_some_and(|value| value.boolean_value(scope))
    };
    let module_loading = !is_page
        && parsing_scripts
        && !frame_loaded
        && frame_script.is_some_and(|node| {
            with_session(|session| {
                session
                    .document
                    .node(node)
                    .and_then(|node| node.data().as_element())
                    .is_some_and(|element| {
                        element.attributes().iter().any(|attribute| {
                            attribute.name() == "type"
                                && attribute.value().trim().eq_ignore_ascii_case("module")
                        })
                    })
            })
            .unwrap_or(false)
        });
    if module_loading {
        return;
    }
    // A write from a frame mutation observer callback replaces the document.
    let frame_replace = !is_page && crate::realm::in_frame_mutation();
    let result = with_session_mut(|session| {
        session.writes += 1;
        session.bytes += bytes;
        if is_page {
            dom::write_html(&mut session.document, root, &text)
        } else if frame_replace {
            dom::write_document_html(&mut session.document, root, &text)
        } else if parsing_scripts {
            frame_write_html(&mut session.document, root, frame_script, &text)
        } else if custom_changed {
            let input = session.write_inputs.entry(root).or_default();
            input.push_str(&text);
            dom::write_document_html_incremental(&mut session.document, root, &text)
        } else {
            let input = session.write_inputs.entry(root).or_default();
            input.push_str(&text);
            let full = input.clone();
            dom::write_document_html(&mut session.document, root, &full)
        }
    });

    match result {
        Some(Ok(_)) => {
            if !is_page {
                let snapshot = with_session(|session| {
                    let document = &session.document;
                    let root_body = document.find_element_of(root, "body").unwrap_or(root);
                    dom::inner_html(document, root_body)
                })
                .unwrap_or_default();
                with_session_mut(|session| {
                    session.write_snapshots.insert(root, snapshot);
                });
                let nodes = with_session(|session| {
                    session
                        .document
                        .node(root)
                        .map(|node| node.children().to_vec())
                        .unwrap_or_default()
                })
                .unwrap_or_default();
                crate::custom_elements::upgrade_nodes(scope, &nodes);
                if let Some(key) = string(scope, "__zipDocumentConnected")
                    && let Some(hook) = global
                        .get(scope, key.into())
                        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
                {
                    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                    let try_catch = try_catch.init();
                    let _ = hook.call(&try_catch, global.into(), &[receiver.into()]);
                }
                if let Some(key) = string(scope, "__zipRunDocumentScripts")
                    && let Some(hook) = global
                        .get(scope, key.into())
                        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
                {
                    let defer = v8::Boolean::new(scope, true);
                    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                    let try_catch = try_catch.init();
                    hook.call(&try_catch, global.into(), &[receiver.into(), defer.into()]);
                }
                // A document with no browsing context never runs the scripts
                // its parser made, even after a tree moves one into a page.
                crate::connection::mark_subtree(root);
            }
            if allow_shadow && let Some(object) = receiver.to_object(scope) {
                crate::shadow::attach_initial_roots(scope, object);
            }
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Runs `document.open`.
///
/// Only an HTML document has an input stream to reopen. The nodes go, and a
/// fresh `html`, `head` and `body` take their place, so a write that follows
/// lands in the body as it would after a parser ran. The arguments that name a
/// URL, a name and features are ignored: navigation belongs to the host.
pub(crate) fn document_open(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = root_of_receiver(scope, arguments.this()) else {
        return;
    };
    let html = with_session(|session| session.document.is_html_document(root)).unwrap_or(false);
    if !html {
        throw_dom_exception(
            scope,
            "InvalidStateError",
            "the document is not an HTML document",
        );
        return;
    }
    let cleared = with_session_mut(|session| {
        session.write_inputs.remove(&root);
        session.write_snapshots.remove(&root);
        let document = &mut session.document;
        let children: Vec<NodeId> = document
            .node(root)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            document.remove_child(root, child).ok()?;
        }
        let html = document.create_element("html");
        document.append_child(root, html).ok()?;
        let head = document.create_element("head");
        document.append_child(html, head).ok()?;
        let body = document.create_element("body");
        document.append_child(html, body).ok()?;
        Some(())
    });
    if cleared.is_none() {
        return;
    }
    let receiver = arguments.this();
    let global = scope.get_current_context().global(scope);
    if let Some(hook) = crate::js_modules::lookup(scope, "__zipDocumentOpened")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    {
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        hook.call(&try_catch, global.into(), &[receiver.into()]);
    }
    return_value.set(receiver.into());
}

/// Runs `document.close`.
///
/// The harness parses a whole file before a script runs, so the input stream is
/// already closed and every HTML document accepts the call as a no-op. An XML
/// document keeps no input stream and throws, as the standard says.
pub(crate) fn document_close(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(root) = root_of_receiver(scope, arguments.this()) else {
        return;
    };
    let html = with_session(|session| session.document.is_html_document(root)).unwrap_or(false);
    if !html {
        throw_dom_exception(
            scope,
            "InvalidStateError",
            "the document is not an HTML document",
        );
    }
}

/// Runs `document.execCommand`.
///
/// The command API edits a design-mode document. `insertText` and `insertHTML`
/// write at the caret of the focused field through the bindings, which fire
/// `beforeinput` and `input`. `delete` removes the selection, or the character
/// before the caret of a text control, and `selectAll` selects the value of a
/// control or the body of a design-mode document. Every other command reports
/// `false` and changes nothing, as the standard allows for a command that the
/// document cannot run.
pub(crate) fn document_exec_command(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let command = arguments
        .get(0)
        .to_rust_string_lossy(scope)
        .to_ascii_lowercase();
    let document = arguments.this().into();
    let mut done = false;
    match command.as_str() {
        "inserttext" => {
            let text = arguments.get(2).to_rust_string_lossy(scope);
            done = insert_text(scope, document, &text);
        }
        "inserthtml" => {
            let raw_value = arguments.get(2);
            let html = if let Some(hook) = crate::js_modules::lookup(scope, "__zipTTSink")
                .and_then(|value| Local::<v8::Function>::try_from(value).ok())
            {
                let global = scope.get_current_context().global(scope);
                let Some(kind) = string(scope, "TrustedHTML") else {
                    return;
                };
                let Some(sink_name) = string(scope, "Document execCommand") else {
                    return;
                };
                let Some(result) = hook.call(
                    scope,
                    global.into(),
                    &[
                        arguments.this().into(),
                        kind.into(),
                        raw_value,
                        sink_name.into(),
                    ],
                ) else {
                    return;
                };
                result.to_rust_string_lossy(scope)
            } else {
                raw_value.to_rust_string_lossy(scope)
            };
            done = call_document_helper(scope, document, "__zipInsertHTML", Some(&html));
        }
        "delete" | "forwarddelete" => {
            done = call_document_helper(scope, document, "__zipDeleteSelection", None);
        }
        "selectall" => {
            done = call_document_helper(scope, document, "__zipSelectAll", None);
        }
        _ => {}
    }
    return_value.set(v8::Boolean::new(scope, done).into());
}

/// Calls one JavaScript helper of the document with its text argument.
///
/// The helper lives in the document classes, because the selection and the
/// text state belong to the realm. A missing helper reports `false`.
pub(crate) fn call_document_helper(
    scope: &mut PinScope<'_, '_>,
    document: v8::Local<'_, Value>,
    name: &str,
    text: Option<&str>,
) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, name)
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
    else {
        return false;
    };
    let result = match text {
        Some(text) => {
            let Some(value) = v8::String::new(scope, text) else {
                return false;
            };
            function.call(scope, global.into(), &[document, value.into()])
        }
        None => function.call(scope, global.into(), &[document]),
    };
    result.is_some_and(|value| value.is_true())
}

/// Inserts `text` at the caret of the focused field of a document.
///
/// The two helpers live in JavaScript: the active element belongs to the focus
/// state of `interfaces`, and the insertion belongs to the text state there.
pub(crate) fn insert_text(
    scope: &mut PinScope<'_, '_>,
    document: v8::Local<'_, Value>,
    text: &str,
) -> bool {
    let global = scope.get_current_context().global(scope);
    let Some(active_key) = v8::String::new(scope, "__zipActiveElement") else {
        return false;
    };
    let active = global
        .get(scope, active_key.into())
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok());
    let insert = crate::js_modules::lookup(scope, "__zipInsertText")
        .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok());
    let (Some(active), Some(insert)) = (active, insert) else {
        return false;
    };
    let Some(element) = active.call(scope, global.into(), &[document]) else {
        return false;
    };
    let Some(text_value) = v8::String::new(scope, text) else {
        return false;
    };
    insert
        .call(scope, global.into(), &[element, text_value.into()])
        .is_some_and(|value| value.is_true())
}

/// Returns the insertion point of a parser write, the fragment context and the
/// `body` element it created when the write opened the body.
fn parser_write_location(
    document: &mut zip_dom::Document,
    root: NodeId,
    script: Option<NodeId>,
) -> Option<(NodeId, String, Option<NodeId>)> {
    let name_of = |document: &zip_dom::Document, node: NodeId| -> Option<String> {
        document.element_name(node).map(str::to_owned)
    };
    let script_parent = script.and_then(|node| document.node(node)?.parent());
    let mut current = script_parent;
    let mut body_mode = false;
    let mut head_mode = false;
    while let Some(node) = current {
        if node == root {
            head_mode = true;
            break;
        }
        match name_of(document, node).as_deref() {
            Some("head") => {
                head_mode = true;
                break;
            }
            Some("html") => {
                head_mode = true;
                break;
            }
            Some("body") => {
                body_mode = true;
                break;
            }
            Some(_) => {
                body_mode = true;
                break;
            }
            None => {
                current = document.node(node).and_then(|node| node.parent());
            }
        }
    }
    if body_mode {
        let target = script_parent.filter(|node| {
            document
                .node(*node)
                .is_some_and(|node| node.data().as_element().is_some())
        })?;
        let context = dom::fragment_context(document, target);
        return Some((target, context, None));
    }
    if !head_mode {
        if let Some(target) = script_parent.filter(|node| {
            document
                .node(*node)
                .is_some_and(|node| node.data().as_element().is_some())
        }) {
            let context = dom::fragment_context(document, target);
            return Some((target, context, None));
        }
        if let Some(body) = document.find_element_of(root, "body") {
            return Some((body, "body".to_owned(), None));
        }
    }
    let html = match document.document_element_of(root) {
        Some(element) if name_of(document, element).as_deref() == Some("html") => element,
        _ => {
            let element = document.create_element("html");
            document.append_child(root, element).ok()?;
            element
        }
    };
    let existing_body = document.node(html).and_then(|node| {
        node.children()
            .iter()
            .copied()
            .find(|child| name_of(document, *child).as_deref() == Some("body"))
    });
    let (body, created) = match existing_body {
        Some(body) => (body, None),
        None => {
            let body = document.create_element("body");
            document.append_child(html, body).ok()?;
            (body, Some(body))
        }
    };
    Some((body, "body".to_owned(), created))
}

/// Writes `html` into a frame document at the position of the running script.
fn frame_write_html(
    document: &mut zip_dom::Document,
    root: NodeId,
    script: Option<NodeId>,
    html: &str,
) -> Result<usize, zip_dom::DomError> {
    let Some(script) = script.filter(|node| {
        document
            .node(*node)
            .is_some_and(|node| node.parent().is_some())
    }) else {
        return dom::write_html(document, root, html);
    };
    let mut target = None;
    let mut reference = None;
    let mut current = document.node(script).and_then(|node| node.parent());
    while let Some(node) = current {
        if node == root {
            break;
        }
        match document.element_name(node) {
            Some("head") | Some("html") => {
                let body = document.find_element_of(root, "body");
                if let Some(body) = body {
                    reference = document
                        .node(body)
                        .and_then(|node| node.children().first().copied());
                    target = Some(body);
                }
                break;
            }
            Some(_) => {
                target = Some(node);
                reference = document.node(script).and_then(|node| {
                    let parent = node.parent()?;
                    let children = document.node(parent)?.children().to_vec();
                    let index = children.iter().position(|child| *child == script)?;
                    children.get(index + 1).copied()
                });
                break;
            }
            None => current = document.node(node).and_then(|node| node.parent()),
        }
    }
    let Some(target) = target else {
        return dom::write_html(document, root, html);
    };
    let context = dom::fragment_context(document, target);
    dom::write_html_at_position(document, target, &context, html, reference)
}

/// Collects the `script` elements in the subtree of `root`, in tree order.
fn collect_scripts(document: &zip_dom::Document, root: NodeId, out: &mut Vec<NodeId>) {
    let Some(node) = document.node(root) else {
        return;
    };
    if node
        .data()
        .as_element()
        .is_some_and(|element| element.name() == "script")
    {
        out.push(root);
    }
    for child in node.children() {
        collect_scripts(document, *child, out);
    }
}

/// Reports whether a script element has a `src` attribute.
fn is_external_script(document: &zip_dom::Document, node: NodeId) -> bool {
    document
        .node(node)
        .and_then(|node| node.data().as_element())
        .is_some_and(|element| {
            element
                .attributes()
                .iter()
                .any(|attribute| attribute.name() == "src" && !attribute.value().trim().is_empty())
        })
}

/// Reports whether `target` is `root` or a descendant of it.
fn contains_node(document: &zip_dom::Document, root: NodeId, target: NodeId) -> bool {
    let mut current = Some(target);
    while let Some(node) = current {
        if node == root {
            return true;
        }
        current = document.node(node).and_then(|node| node.parent());
    }
    false
}
