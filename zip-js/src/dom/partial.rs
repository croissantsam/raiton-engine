use super::*;
use zip_dom::{Document, DomError, NodeData, NodeId};

/// Where a partial-update method puts the nodes it parses.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Insertion {
    /// After the children of the receiver.
    Append,
    /// Before the first child of the receiver.
    Prepend,
    /// Before the receiver.
    Before,
    /// After the receiver.
    After,
    /// In the place of the receiver.
    ReplaceWith,
}

impl Insertion {
    /// Reads the position out of a method name such as `replaceWithHTMLUnsafe`.
    pub(crate) fn from_method_name(name: &str) -> Option<Self> {
        let position = name
            .strip_suffix("HTMLUnsafe")
            .or_else(|| name.strip_suffix("HTML"))?;
        match position {
            "append" => Some(Self::Append),
            "prepend" => Some(Self::Prepend),
            "before" => Some(Self::Before),
            "after" => Some(Self::After),
            "replaceWith" => Some(Self::ReplaceWith),
            _ => None,
        }
    }

    /// Returns `true` for the two positions of a node inside itself.
    pub(crate) fn is_inside(self) -> bool {
        matches!(self, Self::Append | Self::Prepend)
    }
}

/// Parses `html` and puts it where `insertion` says, relative to `receiver`.
///
/// The markup parses as HTML in every document, because the standard names the
/// HTML parser for this family of methods. The context is the receiver for the
/// two inside positions and the parent for the three sibling positions, so a
/// `<td>` survives inside a `<tr>` and is dropped inside a `<div>`.
///
/// A `safe` call drops every script from the parsed tree, and `removed` names
/// further elements the caller's sanitizer refuses.
///
/// Returns `Ok(None)` when a sibling position names a node with no parent or a
/// safe call meets a script: the standard returns there without a change and
/// without an exception. Otherwise it returns the inserted top-level nodes, in
/// document order, and whether their scripts may run.
///
/// The caller walks the nodes for a declarative shadow root and runs their
/// scripts. It needs the nodes in both cases, so the rule that keeps a script
/// quiet belongs to `runs_scripts`, not to an empty list.
pub(crate) fn partial_update(
    document: &mut Document,
    receiver: NodeId,
    insertion: Insertion,
    html: &str,
    filter: &FragmentSanitizer,
) -> Result<Option<Update>, DomError> {
    let safe = filter.safe;
    let parent = match insertion {
        Insertion::Append | Insertion::Prepend => Some(receiver),
        _ => document.node(receiver).and_then(|node| node.parent()),
    };
    let Some(mut parent) = parent else {
        return Ok(None);
    };
    // A safe call that would write into, or next to a child of, a script element
    // is a silent no-op: the markup of a script is not parsed, so the script
    // never runs (HTML standard, "HTML parsing methods").
    if safe
        && is_script_element(
            document,
            if insertion.is_inside() {
                receiver
            } else {
                parent
            },
        )
    {
        return Ok(None);
    }
    // The children of a template live in its contents fragment, so an append to
    // the template element lands there. A script that lands in that fragment
    // does not run, whether the call inserts inside it or next to one of its
    // children.
    if insertion.is_inside()
        && let Some(contents) = template_contents(document, receiver)
    {
        parent = contents;
    }
    let runs_scripts = !is_template_contents(document, parent);
    reject_partial_parent(document, parent, insertion)?;
    // An inside position parses in the context of the receiver, and a sibling
    // position in the context of the parent: `<td>` survives next to a `<td>`
    // of a `<tr>`, and drops next to one of a `<div>`.
    let context = if insertion.is_inside() {
        context_of(document, receiver).or_else(|| context_of(document, parent))
    } else {
        context_of(document, parent).or_else(|| context_of(document, receiver))
    }
    .unwrap_or_else(|| "div".to_owned());
    let reference = match insertion {
        Insertion::Append => None,
        Insertion::Prepend => document
            .node(parent)
            .and_then(|node| node.children().first().copied()),
        Insertion::Before => Some(receiver),
        Insertion::After => next_sibling(document, receiver),
        Insertion::ReplaceWith => Some(receiver),
    };
    let holder = parse_into_fragment(document, &context, html, filter)?;
    let inserted: Vec<NodeId> = document
        .node(holder)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    insert_before(document, parent, holder, reference)?;
    if insertion == Insertion::ReplaceWith {
        remove(document, receiver)?;
    }
    Ok(Some(Update {
        inserted,
        runs_scripts,
    }))
}

/// What one partial-update call inserted.
///
/// `inserted` holds the top-level nodes in document order, and `runs_scripts`
/// says whether the parser may run their scripts: a script that lands in the
/// contents of a template never runs.
pub(crate) struct Update {
    /// The top-level nodes the call inserted, in document order.
    pub(crate) inserted: Vec<NodeId>,
    /// Whether the caller may run the scripts of `inserted`.
    pub(crate) runs_scripts: bool,
}

/// The result of one `insertAdjacentHTML` call.
pub(crate) enum AdjacentHtml {
    /// The nodes that the call inserted, in document order.
    Done(Vec<NodeId>),
    /// The receiver has no parent, or its parent is a document.
    NoPlace,
    /// The markup is not well-formed XML.
    NotWellFormed,
}

/// Parses `html` in the context of `receiver` and inserts it at `insertion`.
///
/// `insertAdjacentHTML` parses with the receiver as context in all four
/// positions, unlike the partial-update family, which parses a sibling position
/// with the parent as context. A sibling position on a node with no parent, or
/// on a node whose parent is a document, has nowhere to insert: the call
/// returns [`AdjacentHtml::NoPlace`] and the binding throws
/// `NoModificationAllowedError`.
///
/// An XML document parses the markup as XML, and a markup error returns
/// [`AdjacentHtml::NotWellFormed`].
///
/// The fragment goes in as one holder, so each parsed text node stays a node of
/// its own and never merges with the text it lands next to.
pub(crate) fn insert_adjacent_html(
    document: &mut Document,
    receiver: NodeId,
    insertion: Insertion,
    html: &str,
) -> Result<AdjacentHtml, DomError> {
    let parent = match insertion {
        Insertion::Append | Insertion::Prepend => Some(receiver),
        _ => document.node(receiver).and_then(|node| node.parent()),
    };
    let Some(parent) = parent else {
        return Ok(AdjacentHtml::NoPlace);
    };
    let sibling = matches!(insertion, Insertion::Before | Insertion::After);
    if sibling
        && document
            .node(parent)
            .is_some_and(|node| matches!(node.data(), NodeData::Document))
    {
        return Ok(AdjacentHtml::NoPlace);
    }
    let reference = match insertion {
        Insertion::Append => None,
        Insertion::Prepend => document
            .node(receiver)
            .and_then(|node| node.children().first().copied()),
        Insertion::Before => Some(receiver),
        Insertion::After => next_sibling(document, receiver),
        Insertion::ReplaceWith => return Ok(AdjacentHtml::NoPlace),
    };
    let xml = document
        .document_of(receiver)
        .is_some_and(|root| !document.is_html_document(root));
    let holder = if xml {
        let bindings = in_scope_namespaces(document, receiver);
        let Some(parsed) = zip_dom::xml::parse_xml_fragment(html, &bindings) else {
            return Ok(AdjacentHtml::NotWellFormed);
        };
        let holder = create_fragment(document);
        let source_root = parsed.root();
        let children: Vec<NodeId> = parsed
            .node(source_root)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        let mut copied = 0;
        for child in children {
            import_xml_node(&parsed, child, document, holder, &mut copied)?;
        }
        holder
    } else {
        let context = element_context(document, receiver).unwrap_or_else(|| "div".to_owned());
        parse_into_fragment(document, &context, html, &FragmentSanitizer::none())?
    };
    let inserted = document
        .node(holder)
        .map(|node| node.children().to_vec())
        .unwrap_or_default();
    insert_before(document, parent, holder, reference)?;
    Ok(AdjacentHtml::Done(inserted))
}
