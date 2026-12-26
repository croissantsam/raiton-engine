use crate::bindings::{node_object, string};
use v8::{Array, Local, PinScope};
use zip_dom::NodeId;

/// Tells the connection module that an attribute of an image or a `source`
/// element changed, so the element selects its source again and loads it.
///
/// Only the attributes that take part in source selection reach the
/// JavaScript hook; every other attribute write returns after the name check.
pub(crate) fn image_attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if !(name.eq_ignore_ascii_case("src")
        || name.eq_ignore_ascii_case("srcset")
        || name.eq_ignore_ascii_case("sizes")
        || name.eq_ignore_ascii_case("loading")
        || name.eq_ignore_ascii_case("media")
        || name.eq_ignore_ascii_case("type")
        || name.eq_ignore_ascii_case("href")
        || name.eq_ignore_ascii_case("xlink:href"))
    {
        return;
    }
    let is_image = crate::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                matches!(element.name(), "img" | "source" | "audio" | "video")
                    || (element.name() == "image" && element.namespace() == zip_dom::Namespace::Svg)
                    || (element.name() == "use" && element.namespace() == zip_dom::Namespace::Svg)
            })
    })
    .unwrap_or(false);
    if !is_image {
        return;
    }
    let media = crate::with_session(|session| {
        let document = &session.document;
        let element = document
            .node(node)
            .and_then(|node| node.data().as_element())?;
        if matches!(element.name(), "audio" | "video") {
            return Some(node);
        }
        if element.name() == "source" {
            let parent = document.node(node)?.parent()?;
            let parent_element = document.node(parent)?.data().as_element()?;
            if matches!(parent_element.name(), "audio" | "video") {
                return Some(parent);
            }
        }
        None
    })
    .flatten();
    if let Some(media_node) = media {
        let global = scope.get_current_context().global(scope);
        let Some(hook) = crate::js_modules::lookup(scope, "__zipStartMediaLoad")
            .and_then(|value| Local::<v8::Function>::try_from(value).ok())
        else {
            return;
        };
        let object = node_object(scope, media_node);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        hook.call(&try_catch, global.into(), &[object.into()]);
        return;
    }
    let global = scope.get_current_context().global(scope);
    let is_use = crate::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                element.name() == "use" && element.namespace() == zip_dom::Namespace::Svg
            })
    })
    .unwrap_or(false);
    let hook_name = if is_use {
        "__zipUseSourceChanged"
    } else if name.eq_ignore_ascii_case("loading") {
        "__zipImageResume"
    } else {
        "__zipImageSourceChanged"
    };
    let Some(hook) = crate::js_modules::lookup(scope, hook_name)
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the connection module that `name` or `content` of a meta element
/// changed, so a connected `<meta name=referrer>` updates its document policy.
///
/// Only a meta element reaches the JavaScript hook, so ordinary attribute
/// writes pay one session lookup.
pub(crate) fn meta_attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if !name.eq_ignore_ascii_case("name")
        && !name.eq_ignore_ascii_case("content")
        && !name.eq_ignore_ascii_case("http-equiv")
    {
        return;
    }
    let is_meta = crate::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| element.name() == "meta")
    })
    .unwrap_or(false);
    if !is_meta {
        return;
    }
    invoke_meta_hook(scope, node);
}

/// Calls the parser element hook with the wrapper of one node.
pub(crate) fn parser_element_connected(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipParserElementConnected")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Calls the JavaScript meta hook with the wrapper of one node.
pub(crate) fn invoke_meta_hook(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipMetaAttributeChanged")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, global.into(), &[object.into()]);
}

/// Tells the connection module that an attribute of a script element changed.
///
/// The standard prepares a script when its `src`, `type` or `language`
/// attribute changes, including removal. Only a script element reaches the
/// JavaScript hook, so ordinary attribute writes pay one session lookup.
pub(crate) fn script_attribute_changed(scope: &mut PinScope<'_, '_>, node: NodeId, name: &str) {
    if name.eq_ignore_ascii_case("nonce") {
        let global = scope.get_current_context().global(scope);
        if let Some(hook) = crate::js_modules::lookup(scope, "__zipSyncNonceFromAttribute")
            .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok())
        {
            let object = node_object(scope, node);
            let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
            let try_catch = try_catch.init();
            let _ = hook.call(&try_catch, global.into(), &[object.into()]);
        }
    }
    if !name.eq_ignore_ascii_case("src")
        && !name.eq_ignore_ascii_case("type")
        && !name.eq_ignore_ascii_case("language")
        && !name.eq_ignore_ascii_case("href")
        && !name.eq_ignore_ascii_case("xlink:href")
    {
        return;
    }
    let is_script = crate::with_session(|session| {
        session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| element.name() == "script")
    })
    .unwrap_or(false);
    if !is_script {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipScriptAttributeChanged")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let object = node_object(scope, node);
    let Some(name_value) = string(scope, name) else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(
        &try_catch,
        global.into(),
        &[object.into(), name_value.into()],
    );
}

/// Prepares the scripts of the nodes one insertion put in the tree.
pub(crate) fn prepare_scripts(scope: &mut PinScope<'_, '_>, nodes: &[NodeId]) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipPrepareScripts")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(&try_catch, global.into(), &[array.into()]);
}

/// Runs the post-connection steps of a tree write.
///
/// `parent` is the node the write landed in, and `nodes` are the nodes that
/// landed, in tree order. A frame with no script hook does nothing.
/// Reports whether one subtree can hold a node with post-connection work.
pub(crate) fn subtree_needs_connection(
    document: &zip_dom::Document,
    root: NodeId,
    custom_or_shadow: bool,
) -> bool {
    let mut stack = vec![root];
    while let Some(current) = stack.pop() {
        let Some(node) = document.node(current) else {
            return true;
        };
        if matches!(node.data(), zip_dom::NodeData::TemplateContents) {
            continue;
        }
        if matches!(node.data(), zip_dom::NodeData::ProcessingInstruction(_)) {
            return true;
        }
        if let Some(element) = node.data().as_element() {
            if custom_or_shadow {
                return true;
            }
            if element
                .attributes()
                .iter()
                .any(|attribute| attribute.name() == "style")
            {
                return true;
            }
            let name = element.name();
            if matches!(
                name,
                "script"
                    | "iframe"
                    | "frame"
                    | "meta"
                    | "link"
                    | "img"
                    | "style"
                    | "audio"
                    | "video"
                    | "source"
                    | "track"
                    | "option"
                    | "selectedcontent"
                    | "select"
            ) {
                return true;
            }
            if matches!(name, "image" | "use") && element.namespace() == zip_dom::Namespace::Svg {
                return true;
            }
            if name == "template" {
                continue;
            }
        }
        for child in node.children() {
            stack.push(*child);
        }
    }
    false
}

/// Reports whether a tree write can need the JavaScript post-connection hook.
pub(crate) fn needs_post_connection(parent: NodeId, nodes: &[NodeId]) -> bool {
    let custom_or_shadow = crate::custom_elements::active() || crate::shadow::active();
    crate::with_session(|session| {
        let document = &session.document;
        let parent_needs_hook = document
            .node(parent)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| matches!(element.name(), "script" | "style"));
        if parent_needs_hook {
            return true;
        }
        nodes
            .iter()
            .any(|node| subtree_needs_connection(document, *node, custom_or_shadow))
    })
    .unwrap_or(true)
}

pub(crate) fn post_connection(scope: &mut PinScope<'_, '_>, parent: NodeId, nodes: &[NodeId]) {
    if !needs_post_connection(parent, nodes) {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(hook) = crate::js_modules::lookup(scope, "__zipPostConnection")
        .and_then(|value| Local::<v8::Function>::try_from(value).ok())
    else {
        return;
    };
    let parent_object = node_object(scope, parent);
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    hook.call(
        &try_catch,
        global.into(),
        &[parent_object.into(), array.into()],
    );
}
