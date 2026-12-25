//! Item extents and shifts on a flex line.

use super::super::items::Item;
use crate::*;

/// Returns the end of the boxes and runs of one item.
///
/// The boxes of an item are contiguous, from its own box to the last box of its
/// descendants; the item after it starts at `boxes_end`. Shifting to the end of
/// the vector would move every later item too.
pub(crate) fn item_end(flow: &Flow<'_>, items: &[Item], index: usize) -> (usize, usize) {
    let start = items.get(index).map_or(0, |item| item.start);
    let run = items.get(index).map_or(0, |item| item.run);
    let boxes_end = items
        .iter()
        .map(|item| item.start)
        .filter(|&next| next > start)
        .min()
        .unwrap_or(flow.boxes.len());
    // An item that produced no runs leaves the run index where it was, so a
    // later item in the layout order can start at the same index. Only the
    // last item with that index owns the runs up to the next index or the end
    // of the flow.
    // Only items that are already laid out share a run index: an item not
    // laid out yet keeps its placeholder zero, which must not hide this
    // item's runs in a wrapping container laid out one line at a time.
    let shares_run = items
        .iter()
        .enumerate()
        .any(|(other, item)| other > index && item.run == run && item.start > start);
    let runs_end = if shares_run {
        run
    } else {
        items
            .iter()
            .map(|item| item.run)
            .filter(|&next| next > run)
            .min()
            .unwrap_or(flow.runs.len())
    };
    (boxes_end.max(start), runs_end.max(run))
}

/// Moves the boxes and the runs of one item, and nothing after them.
pub(crate) fn move_item(flow: &mut Flow<'_>, item: &Item, end: (usize, usize), dx: f32, dy: f32) {
    if dx == 0.0 && dy == 0.0 {
        return;
    }
    shift(&mut flow.boxes[item.start..end.0], dx, dy);
    shift_runs(&mut flow.runs[item.run..end.1], dx, dy);
}
