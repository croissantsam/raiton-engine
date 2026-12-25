//! The snapshot of the append-only outputs of the flow.

use super::types::Flow;

/// The entries of the flow that one layout pass can append to.
///
/// A clamped block lays its subtree out once to count its lines, and again to
/// apply the clamp when it overflows. The snapshot removes what the first
/// pass appended before the second one runs.
pub(super) struct FlowSnapshot {
    boxes: usize,
    runs: usize,
    rules: usize,
    image_urls: usize,
    svg: usize,
}

impl FlowSnapshot {
    /// Records the current lengths of the append-only outputs of the flow.
    pub(super) fn capture(flow: &Flow<'_>) -> Self {
        Self {
            boxes: flow.boxes.len(),
            runs: flow.runs.len(),
            rules: flow.rules.len(),
            image_urls: flow.image_urls.len(),
            svg: flow.svg.len(),
        }
    }

    /// Drops every output added after the snapshot.
    pub(super) fn restore(self, flow: &mut Flow<'_>) {
        flow.boxes.truncate(self.boxes);
        flow.runs.truncate(self.runs);
        flow.rules.truncate(self.rules);
        flow.image_urls.truncate(self.image_urls);
        flow.svg.truncate(self.svg);
    }
}
