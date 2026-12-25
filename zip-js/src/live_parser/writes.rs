use zip_dom::NodeId;

thread_local! {
    /// Text that a parser script writes with `document.write`.
    static PARSER_WRITES: std::cell::RefCell<Vec<String>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

/// Starts collecting the text one parser script writes.
pub(super) fn begin_parser_writes() {
    PARSER_WRITES.with(|cell| cell.borrow_mut().push(String::new()));
}

/// Adds text to the write buffer of the parser script that is running.
///
/// Returns `false` when no parser script is running.
pub(crate) fn capture_parser_write(text: &str) -> bool {
    PARSER_WRITES.with(|cell| {
        let mut cell = cell.borrow_mut();
        let Some(buffer) = cell.last_mut() else {
            return false;
        };
        buffer.push_str(text);
        true
    })
}

/// Ends collection and returns the text the parser script wrote.
pub(super) fn take_parser_writes() -> Option<String> {
    PARSER_WRITES.with(|cell| cell.borrow_mut().pop())
}

/// One child list write of the parser, with the siblings at write time.
pub(super) struct PendingMutation {
    pub(super) parent: NodeId,
    pub(super) added: Option<NodeId>,
    pub(super) removed: Option<NodeId>,
    pub(super) previous: Option<NodeId>,
    pub(super) next: Option<NodeId>,
}

/// The markers and target of a `<template for>` that the parser patches as it reads.
pub(super) struct TemplatePatch {
    pub(super) target: NodeId,
    pub(super) start: NodeId,
    pub(super) end: Option<NodeId>,
    pub(super) reference: Option<NodeId>,
    pub(super) contents: Option<NodeId>,
}
