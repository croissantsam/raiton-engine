use std::collections::HashMap;

use zip_dom::NodeId;

/// One child-list write that the patch made, for mutation observers.
pub(crate) struct PatchEvent {
    /// The parent whose children changed.
    pub(crate) parent: NodeId,
    /// The child that was inserted, when the event is an insertion.
    pub(crate) added: Option<NodeId>,
    /// The child that was removed, when the event is a removal.
    pub(crate) removed: Option<NodeId>,
    /// The previous sibling at the time of the write.
    pub(crate) previous: Option<NodeId>,
    /// The next sibling at the time of the write.
    pub(crate) next: Option<NodeId>,
}

/// What one template patch did.
pub(crate) struct PatchOutcome {
    /// The script elements that the patch inserted outside a template.
    pub(crate) scripts: Vec<NodeId>,
    /// The mutations the patch made, in write order.
    pub(crate) events: Vec<PatchEvent>,
}

/// Options that depend on the caller.
#[derive(Clone, Copy)]
pub(crate) struct PatchOptions {
    /// Redirect a template directly in the document body to the `html` scope.
    pub(crate) redirect_body: bool,
    /// Let a valid declarative shadow root template keep its shadow root mode.
    pub(crate) shadowrootmode_wins: bool,
    /// The fragment context is a MathML integration point that refuses patches.
    pub(crate) fragment_target_refuses: bool,
}

/// Marker lookup state for one parse or one set of fragment writes.
#[derive(Default)]
pub(crate) struct PatchIndex {
    pub(crate) scopes: HashMap<NodeId, HashMap<String, Vec<NodeId>>>,
}

impl PatchIndex {
    /// Creates an empty index.
    pub(crate) fn new() -> Self {
        Self::default()
    }

    /// Drops every cached scope.
    pub(crate) fn clear(&mut self) {
        self.scopes.clear();
    }
}

/// A marker found for a template.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum MarkerKind {
    Point,
    Start,
}
