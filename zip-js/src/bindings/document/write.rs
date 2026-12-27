use super::super::support::*;
use super::*;
use crate::dom;
use crate::with_session;
use crate::with_session_mut;
use v8::{
    FunctionCallbackArguments, Local, Object, PinScope, PropertyAttribute, ReturnValue, Value,
};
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
        let (run_scripts, added_scripts, added_nodes) = with_session_mut(|session| {
            let document = &mut session.document;
            crate::live_parser::discard_parser_writes(document, false);
            let Some((target, context, created_body)) =
                parser_write_location(document, root, script)
            else {
                return (Vec::new(), Vec::new(), Vec::new());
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
            let added_nodes = added.clone();
            crate::live_parser::record_parser_write_nodes(added, created_body);
            (run, scripts, added_nodes)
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
        crate::custom_elements::upgrade_parser_nodes(scope, &added_nodes);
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
    let receiver_object = receiver.to_object(scope);
    let stream_open = receiver_object.is_some_and(|object| write_stream_is_open(scope, object));
    let stream_used = receiver_object.is_some_and(|object| write_stream_is_used(scope, object));
    let inactive = !is_page
        && receiver
            .to_object(scope)
            .zip(string(scope, "__zipNotFullyActive"))
            .and_then(|(object, key)| object.get(scope, key.into()))
            .is_some_and(|value| value.boolean_value(scope));
    if inactive && !stream_open && !stream_used {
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
    let receiver_open = receiver.to_object(scope).is_some_and(|object| {
        let open = write_stream_is_open(scope, object);
        if !is_page && !open && !parsing_scripts && !custom_changed && !frame_replace {
            if write_stream_is_used(scope, object) {
                with_session_mut(|session| {
                    session.write_inputs.remove(&root);
                    session.write_snapshots.remove(&root);
                    let document = &mut session.document;
                    let children: Vec<NodeId> = document
                        .node(root)
                        .map(|node| node.children().to_vec())
                        .unwrap_or_default();
                    for child in children {
                        let _ = document.remove_child(root, child);
                    }
                });
                update_document_url_from_entry(scope, receiver);
                set_document_string(scope, receiver, "__zipReadyState", "loading");
                set_document_string(scope, receiver, "__zipCompatMode", "CSS1Compat");
                set_write_stream_open(scope, object, true);
                set_write_stream_used(scope, object, true);
                true
            } else {
                update_document_url_from_entry(scope, receiver);
                false
            }
        } else {
            open
        }
    });
    let result: Option<Result<(usize, bool), zip_dom::DomError>> = with_session_mut(|session| {
        session.writes += 1;
        session.bytes += bytes;
        if is_page {
            dom::write_html(&mut session.document, root, &text).map(|copied| (copied, false))
        } else if frame_replace {
            dom::write_document_html(&mut session.document, root, &text)
                .map(|copied| (copied, false))
        } else if parsing_scripts {
            frame_write_html(&mut session.document, root, frame_script, &text)
                .map(|copied| (copied, false))
        } else if custom_changed {
            let input = session.write_inputs.entry(root).or_default();
            input.push_str(&text);
            dom::write_document_html_incremental(&mut session.document, root, &text)
                .map(|copied| (copied, false))
        } else if receiver_open {
            let input = session.write_inputs.entry(root).or_default();
            input.push_str(&text);
            if input.is_empty() {
                Ok((0, false))
            } else {
                let full = input.clone();
                dom::write_stream_document_html(&mut session.document, root, &full, false)
            }
        } else {
            let input = session.write_inputs.entry(root).or_default();
            input.push_str(&text);
            let full = input.clone();
            dom::write_document_html(&mut session.document, root, &full)
                .map(|copied| (copied, false))
        }
    });

    match result {
        Some(Ok((_, quirks))) => {
            if receiver_open {
                let compat = if quirks { "BackCompat" } else { "CSS1Compat" };
                set_document_string(scope, receiver, "__zipCompatMode", compat);
            }
            let nodes = with_session(|session| {
                session
                    .document
                    .node(root)
                    .map(|node| node.children().to_vec())
                    .unwrap_or_default()
            })
            .unwrap_or_default();
            if is_page {
                crate::custom_elements::upgrade_parser_nodes(scope, &nodes);
            } else {
                let snapshot = with_session(|session| {
                    let document = &session.document;
                    let root_body = document.find_element_of(root, "body").unwrap_or(root);
                    dom::inner_html(document, root_body)
                })
                .unwrap_or_default();
                with_session_mut(|session| {
                    session.write_snapshots.insert(root, snapshot);
                });
                crate::custom_elements::upgrade_parser_nodes(scope, &nodes);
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

/// Returns the `defaultView` of a document object, when it has one.
fn document_default_view<'s>(
    scope: &mut PinScope<'s, '_>,
    receiver: Local<'_, Object>,
) -> Option<Local<'s, Object>> {
    let key = string(scope, "defaultView")?;
    let value = receiver.get(scope, key.into())?;
    if value.is_null_or_undefined() {
        return None;
    }
    value.to_object(scope)
}

/// Returns whether a document is fully active, following its frame chain.
fn document_is_fully_active(scope: &mut PinScope<'_, '_>, receiver: Local<'_, Object>) -> bool {
    let Some(mut current) = document_default_view(scope, receiver) else {
        return false;
    };
    let not_active_key = match string(scope, "__zipNotFullyActive") {
        Some(key) => key,
        None => return false,
    };
    let document_key = match string(scope, "document") {
        Some(key) => key,
        None => return false,
    };
    let frame_key = match string(scope, "frameElement") {
        Some(key) => key,
        None => return false,
    };
    let parent_key = match string(scope, "parent") {
        Some(key) => key,
        None => return false,
    };
    let connected_key = match string(scope, "isConnected") {
        Some(key) => key,
        None => return false,
    };
    for _ in 0..32 {
        if let Some(document) = current
            .get(scope, document_key.into())
            .and_then(|value| value.to_object(scope))
            && document
                .get(scope, not_active_key.into())
                .is_some_and(|value| value.boolean_value(scope))
        {
            return false;
        }
        if let Some(frame) = current
            .get(scope, frame_key.into())
            .filter(|value| !value.is_null_or_undefined())
            .and_then(|value| value.to_object(scope))
            && frame
                .get(scope, connected_key.into())
                .is_some_and(|value| value.is_boolean() && !value.boolean_value(scope))
        {
            return false;
        }
        let parent = current
            .get(scope, parent_key.into())
            .and_then(|value| value.to_object(scope));
        let Some(parent) = parent else {
            break;
        };
        if parent == current {
            break;
        }
        current = parent;
    }
    true
}

/// Reads the URL of the document of the entry realm, and whether that document
/// is the receiver itself.
fn current_document_url(
    scope: &mut PinScope<'_, '_>,
    receiver: Local<'_, Object>,
) -> Option<(String, bool)> {
    let current_context = scope.get_current_context();
    let current_global = current_context.global(scope);
    let entered_global = crate::js_modules::lookup(scope, "__zipEnteredRealmGlobal")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
        .and_then(|hook| hook.call(scope, current_global.into(), &[]))
        .and_then(|value| value.to_object(scope));
    let global = match entered_global {
        Some(global) => global,
        None => scope.get_entered_or_microtask_context().global(scope),
    };
    let document_key = string(scope, "document")?;
    let document = global
        .get(scope, document_key.into())
        .and_then(|value| value.to_object(scope));
    let same_document = document.is_some_and(|document| document.strict_equals(receiver.into()));
    if let Some(document) = document {
        let url_key = string(scope, "URL")?;
        if let Some(url) = document.get(scope, url_key.into())
            && url.is_string()
        {
            let url = url.to_rust_string_lossy(scope);
            if !url.is_empty() {
                return Some((url, same_document));
            }
        }
    }
    let location_key = string(scope, "location")?;
    let location = global
        .get(scope, location_key.into())
        .and_then(|value| value.to_object(scope))?;
    let href_key = string(scope, "href")?;
    let href = location.get(scope, href_key.into())?;
    if href.is_string() {
        return Some((href.to_rust_string_lossy(scope), same_document));
    }
    None
}

/// Runs `document.open`.
///
/// Only an HTML document has an input stream to reopen. The nodes go, and a
/// fresh `html`, `head` and `body` take their place, so a write that follows
/// lands in the body as it would after a parser ran. Three arguments name a
/// popup window, as `window.open` does; a document without a window throws.
pub(crate) fn document_open(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let receiver_value = arguments.this();
    let Some(receiver) = receiver_value.to_object(scope) else {
        return;
    };
    let Some(root) = root_of_receiver(scope, receiver_value) else {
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
    if crate::custom_elements::throw_on_dynamic_markup_insertion() {
        throw_dom_exception(
            scope,
            "InvalidStateError",
            "the document is not allowed to open now",
        );
        return;
    }
    if arguments.length() >= 3 {
        let Some(view) = document_default_view(scope, receiver) else {
            throw_dom_exception(scope, "InvalidAccessError", "the document has no window");
            return;
        };
        let real_open_key = match string(scope, "__zipWindowOpenMethod") {
            Some(key) => key,
            None => return,
        };
        let open = view
            .get(scope, real_open_key.into())
            .and_then(|value| Local::<v8::Function>::try_from(value).ok())
            .or_else(|| {
                let open_key = string(scope, "open")?;
                view.get(scope, open_key.into())
                    .and_then(|value| Local::<v8::Function>::try_from(value).ok())
            });
        let Some(open) = open else {
            return_value.set(v8::null(scope).into());
            return;
        };
        let args = [arguments.get(0), arguments.get(1), arguments.get(2)];
        if let Some(opened) = open.call(scope, view.into(), &args) {
            return_value.set(opened);
        }
        return;
    }
    let is_page = with_session(|session| root == session.page).unwrap_or(false);
    if is_page && crate::live_parser::html_parser_active() {
        return_value.set(receiver.into());
        return;
    }
    let charset =
        noted_string(scope, receiver, "__zipCharset").or_else(|| declared_charset(scope, receiver));
    update_document_url_from_entry(scope, receiver);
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
        if root == session.page {
            document.set_quirks_mode(false);
        }
        Some(())
    });
    if cleared.is_none() {
        return;
    }
    set_document_string(scope, receiver, "__zipReadyState", "loading");
    set_document_string(scope, receiver, "__zipCompatMode", "CSS1Compat");
    if let Some(charset) = charset {
        set_document_string(scope, receiver, "__zipCharset", &charset);
    }
    set_write_stream_open(scope, receiver, true);
    set_write_stream_used(scope, receiver, true);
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
    let receiver_value = arguments.this();
    let Some(root) = root_of_receiver(scope, receiver_value) else {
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
    let Some(receiver) = receiver_value.to_object(scope) else {
        return;
    };
    if !write_stream_is_open(scope, receiver) {
        return;
    }
    set_write_stream_open(scope, receiver, false);
    let result = with_session_mut(|session| {
        let input = session.write_inputs.remove(&root).unwrap_or_default();
        dom::write_stream_document_html(&mut session.document, root, &input, true)
    });
    let is_page = with_session(|session| root == session.page).unwrap_or(false);
    match result {
        Some(Err(error)) => throw_dom_error(scope, error),
        Some(Ok((_, quirks))) => {
            if is_page {
                with_session_mut(|session| session.document.set_quirks_mode(quirks));
            }
            let compat = if quirks { "BackCompat" } else { "CSS1Compat" };
            set_document_string(scope, receiver, "__zipCompatMode", compat);
            set_document_string(scope, receiver, "__zipReadyState", "complete");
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
            crate::custom_elements::upgrade_parser_nodes(scope, &nodes);
        }
        None => {}
    }
}

/// Updates a document URL and frame location from the entry realm document.
fn update_document_url_from_entry(scope: &mut PinScope<'_, '_>, receiver: Local<'_, Object>) {
    let fully_active = document_is_fully_active(scope, receiver);
    let entry = current_document_url(scope, receiver);
    if fully_active && let Some((url, same_document)) = entry {
        // A document that opens from another document takes the entry URL
        // without its fragment; a document that reopens itself keeps its URL.
        let url = if same_document {
            url
        } else {
            url.split('#').next().unwrap_or("").to_owned()
        };
        set_document_string(scope, receiver, "__zipDocumentURL", &url);
        if let Some(view) = document_default_view(scope, receiver)
            && let Some(location_key) = string(scope, "location")
            && let Some(location) = view
                .get(scope, location_key.into())
                .and_then(|value| value.to_object(scope))
            && let Some(setter_key) = string(scope, "__zipSetCommittedURL")
            && let Some(setter) = location
                .get(scope, setter_key.into())
                .and_then(|value| Local::<v8::Function>::try_from(value).ok())
            && let Some(value) = string(scope, &url)
        {
            let _ = setter.call(scope, location.into(), &[value.into()]);
        }
    }
}

/// Defines a hidden string property on the document and its window's document.
fn set_document_string(
    scope: &mut PinScope<'_, '_>,
    receiver: Local<'_, Object>,
    name: &str,
    value: &str,
) {
    set_hidden_string(scope, receiver, name, value);
    if let Some(view) = document_default_view(scope, receiver)
        && let Some(document_key) = string(scope, "document")
        && let Some(view_document) = view
            .get(scope, document_key.into())
            .and_then(|value| value.to_object(scope))
    {
        set_hidden_string(scope, view_document, name, value);
    }
}

/// Defines a hidden string property on one object.
fn set_hidden_string(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    value: &str,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(value) = string(scope, value) else {
        return;
    };
    let attributes = PropertyAttribute::DONT_ENUM | PropertyAttribute::DONT_DELETE;
    let _ = object.define_own_property(scope, key.into(), value.into(), attributes);
}

/// Reads the open state of a document's input stream.
fn write_stream_is_open(scope: &mut PinScope<'_, '_>, receiver: Local<'_, Object>) -> bool {
    let Some(key) = string(scope, "__zipWriteStreamOpen") else {
        return false;
    };
    receiver
        .get(scope, key.into())
        .is_some_and(|value| value.boolean_value(scope))
}

/// Sets the open state of a document's input stream.
fn set_write_stream_open(scope: &mut PinScope<'_, '_>, receiver: Local<'_, Object>, open: bool) {
    set_hidden_bool(scope, receiver, "__zipWriteStreamOpen", open);
}

/// Reads whether a document has ever opened its input stream.
fn write_stream_is_used(scope: &mut PinScope<'_, '_>, receiver: Local<'_, Object>) -> bool {
    let Some(key) = string(scope, "__zipWriteStreamUsed") else {
        return false;
    };
    receiver
        .get(scope, key.into())
        .is_some_and(|value| value.boolean_value(scope))
}

/// Sets whether a document has ever opened its input stream.
fn set_write_stream_used(scope: &mut PinScope<'_, '_>, receiver: Local<'_, Object>, used: bool) {
    set_hidden_bool(scope, receiver, "__zipWriteStreamUsed", used);
}

/// Defines a hidden boolean property on an object.
fn set_hidden_bool(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    value: bool,
) {
    let Some(key) = string(scope, name) else {
        return;
    };
    let value = v8::Boolean::new(scope, value).into();
    let attributes = PropertyAttribute::DONT_ENUM | PropertyAttribute::DONT_DELETE;
    let _ = object.define_own_property(scope, key.into(), value, attributes);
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
