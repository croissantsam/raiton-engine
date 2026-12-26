use zip_dom::{Document, NodeId};

/// One parser script's write buffer and the nodes inserted for it before the
/// parser tokens the text.
struct WriteState {
    buffer: String,
    script: Option<NodeId>,
    inserted: Vec<NodeId>,
    created_body: Option<NodeId>,
    executed_scripts: usize,
    generation: u64,
}

thread_local! {
    /// Text that a parser script writes with `document.write`.
    static PARSER_WRITES: std::cell::RefCell<Vec<WriteState>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

/// Starts collecting the text one parser script writes.
pub(super) fn begin_parser_writes(script: Option<NodeId>) {
    PARSER_WRITES.with(|cell| {
        cell.borrow_mut().push(WriteState {
            buffer: String::new(),
            script,
            inserted: Vec::new(),
            created_body: None,
            executed_scripts: 0,
            generation: 0,
        });
    });
}

/// Notes the parser script that is running for the current write buffer.
pub(crate) fn set_parser_write_script(node: NodeId) {
    PARSER_WRITES.with(|cell| {
        if let Some(state) = cell.borrow_mut().last_mut() {
            state.script = Some(node);
        }
    });
}

/// Returns the parser script of the current write buffer.
pub(crate) fn parser_write_script() -> Option<NodeId> {
    PARSER_WRITES.with(|cell| cell.borrow().last().and_then(|state| state.script))
}

/// Sets the parser script of the current write buffer.
pub(crate) fn restore_parser_write_script(script: Option<NodeId>) {
    PARSER_WRITES.with(|cell| {
        if let Some(state) = cell.borrow_mut().last_mut() {
            state.script = script;
        }
    });
}

/// Adds one write to the current buffer and advances its generation.
pub(crate) fn note_parser_write() -> u64 {
    PARSER_WRITES.with(|cell| {
        let mut cell = cell.borrow_mut();
        let Some(state) = cell.last_mut() else {
            return 0;
        };
        state.generation += 1;
        state.generation
    })
}

/// Returns the current write generation.
pub(crate) fn parser_write_generation() -> u64 {
    PARSER_WRITES.with(|cell| {
        cell.borrow()
            .last()
            .map(|state| state.generation)
            .unwrap_or(0)
    })
}

/// Returns how many written inline scripts ran synchronously.
pub(crate) fn executed_written_scripts() -> usize {
    PARSER_WRITES.with(|cell| {
        cell.borrow()
            .last()
            .map(|state| state.executed_scripts)
            .unwrap_or(0)
    })
}

/// Notes that one written inline script ran synchronously.
pub(crate) fn note_written_script_executed() {
    PARSER_WRITES.with(|cell| {
        if let Some(state) = cell.borrow_mut().last_mut() {
            state.executed_scripts += 1;
        }
    });
}

/// Adds text to the write buffer of the parser script that is running.
///
/// Returns `false` when no parser script is running.
pub(crate) fn capture_parser_write(text: &str) -> bool {
    PARSER_WRITES.with(|cell| {
        let mut cell = cell.borrow_mut();
        let Some(state) = cell.last_mut() else {
            return false;
        };
        if text.contains('\r') {
            let mut after_cr = false;
            for ch in text.chars() {
                if ch == '\r' {
                    state.buffer.push('\n');
                    after_cr = true;
                } else if ch == '\n' && after_cr {
                    after_cr = false;
                } else {
                    after_cr = false;
                    state.buffer.push(ch);
                }
            }
        } else {
            state.buffer.push_str(text);
        }
        true
    })
}

/// Returns the written text and the running script of the parser write.
pub(crate) fn parser_write_state() -> Option<(String, Option<NodeId>)> {
    PARSER_WRITES.with(|cell| {
        cell.borrow()
            .last()
            .map(|state| (state.buffer.clone(), state.script))
    })
}

/// Records the nodes that were inserted into the tree for one write.
pub(crate) fn record_parser_write_nodes(nodes: Vec<NodeId>, created_body: Option<NodeId>) {
    PARSER_WRITES.with(|cell| {
        if let Some(state) = cell.borrow_mut().last_mut() {
            if created_body.is_some() {
                state.created_body = created_body;
            }
            state.inserted.extend(nodes);
        }
    });
}

/// Removes the nodes inserted for the current write, so the parser can build
/// the final tree from the written text after the script ends. A nested write
/// keeps the speculative `body` element, so the write target stays in the tree.
pub(crate) fn discard_parser_writes(document: &mut Document, remove_body: bool) {
    PARSER_WRITES.with(|cell| {
        let mut cell = cell.borrow_mut();
        let Some(state) = cell.last_mut() else {
            return;
        };
        for node in state.inserted.drain(..).rev() {
            if let Some(parent) = document.node(node).and_then(|node| node.parent()) {
                let _ = document.remove_child(parent, node);
            }
        }
        if remove_body && let Some(body) = state.created_body.take() {
            if let Some(parent) = document.node(body).and_then(|node| node.parent()) {
                let _ = document.remove_child(parent, body);
            }
        }
    });
}

/// Ends collection and returns the text the parser script wrote and how many
/// written inline scripts ran synchronously.
pub(super) fn take_parser_writes() -> (Option<String>, usize) {
    PARSER_WRITES.with(|cell| {
        cell.borrow_mut()
            .pop()
            .map(|state| (Some(state.buffer), state.executed_scripts))
            .unwrap_or((None, 0))
    })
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
