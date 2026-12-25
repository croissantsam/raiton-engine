//! Positioning the laid-out grid items in their cells.

use super::is_grid;
use super::items::ItemBox;
use super::stretch::stacking_stretches;
use super::tracks::{mapped, span_size};
use crate::grid_style::{self, Align};
use crate::*;
use zip_dom::Document;
use zip_style::{ComputedStyle, ComputedStyles, PropertyId};

/// Returns the baseline of one grid item, relative to the top of its border box.
fn item_baseline_in_box(flow: &Flow<'_>, item: &ItemBox, box_top: f32, last: bool) -> f32 {
    let runs = &flow.runs[item.run_start..item.run_end];
    let found = if last {
        runs.iter()
            .rev()
            .find(|run| run.height > 0.0 && run.width > 0.0)
    } else {
        runs.iter().find(|run| run.height > 0.0 && run.width > 0.0)
    };
    if let Some(run) = found {
        let ratio = run
            .glyph
            .map_or(0.8_f32, |glyph| flow.fonts.ascent_ratio(glyph.font));
        return (run.y - box_top) + run.height * ratio;
    }
    flow.boxes.get(item.start).map_or(0.0, |block| block.height)
}

/// Returns the baseline offsets of the baseline-aligned items, by item index.
#[allow(clippy::too_many_arguments)]
pub(super) fn baseline_offsets(
    styles: &ComputedStyles<'_>,
    flow: &Flow<'_>,
    boxes: &[ItemBox],
    row_positions: &[f32],
    row_sizes: &[f32],
    column_sizes: &[f32],
    col_map: &[usize],
    row_map: &[usize],
    column_gap: f32,
    vertical_writing: bool,
    align_items: grid_style::Alignment,
    content: ContentRect,
) -> Vec<Option<f32>> {
    let mut baseline_offsets: Vec<Option<f32>> = vec![None; boxes.len()];
    if !vertical_writing {
        let mut targets = vec![f32::NEG_INFINITY; row_sizes.len().max(1)];
        let mut infos: Vec<Option<(usize, f32)>> = vec![None; boxes.len()];
        for (index, item) in boxes.iter().enumerate() {
            let placed = item.placed;
            let child_style = styles.get(placed.node);
            let align = grid_style::align_self(child_style, align_items).align;
            if !matches!(align, Align::Baseline | Align::LastBaseline) {
                continue;
            }
            let Some(block) = flow.boxes.get(item.start) else {
                continue;
            };
            let cell_col = mapped(col_map, placed.col);
            let cell_row = mapped(row_map, placed.row);
            let cell_width = span_size(column_sizes, cell_col, placed.col_span, column_gap);
            let cell_y = row_positions.get(cell_row).copied().unwrap_or(content.y);
            let margin_top = vertical_margin(child_style, PropertyId::MarginTop, cell_width);
            let baseline = item_baseline_in_box(flow, item, block.y, align == Align::LastBaseline);
            let base = cell_y + margin_top + baseline;
            infos[index] = Some((cell_row, base));
            if cell_row < targets.len() {
                targets[cell_row] = targets[cell_row].max(base);
            }
        }
        for (index, info) in infos.iter().enumerate() {
            if let Some((row, base)) = info
                && *row < targets.len()
                && targets[*row].is_finite()
            {
                baseline_offsets[index] = Some(targets[*row] - base);
            }
        }
    }
    baseline_offsets
}

/// Moves every laid-out item to its grid cell.
#[allow(clippy::too_many_arguments)]
pub(super) fn place_items(
    document: &Document,
    styles: &ComputedStyles<'_>,
    style: Option<&ComputedStyle<'_>>,
    flow: &mut Flow<'_>,
    boxes: &[ItemBox],
    column_sizes: &[f32],
    row_sizes: &[f32],
    col_map: &[usize],
    row_map: &[usize],
    column_gap: f32,
    row_gap: f32,
    column_positions: &[f32],
    row_positions: &[f32],
    vertical_writing: bool,
    block_right: bool,
    rtl: bool,
    column_lanes: bool,
    row_lanes: bool,
    fill_reverse: bool,
    track_reverse: bool,
    align_items: grid_style::Alignment,
    justify_items: grid_style::Alignment,
    baseline_offsets: &[Option<f32>],
    content: ContentRect,
    viewport: Option<zip_base::ViewportSize>,
) {
    for (item_index, item) in boxes.iter().enumerate() {
        let placed = item.placed;
        let child_style = styles.get(placed.node);
        let cell_col = mapped(col_map, placed.col);
        let cell_row = mapped(row_map, placed.row);
        let (cell_x, cell_y, cell_width, cell_height) = if vertical_writing {
            let width = span_size(row_sizes, cell_row, placed.row_span, row_gap);
            let height = span_size(column_sizes, cell_col, placed.col_span, column_gap);
            (
                row_positions.get(cell_row).copied().unwrap_or(content.x),
                column_positions.get(cell_col).copied().unwrap_or(content.y),
                width,
                height,
            )
        } else {
            let width = span_size(column_sizes, cell_col, placed.col_span, column_gap);
            let height = span_size(row_sizes, cell_row, placed.row_span, row_gap);
            (
                column_positions.get(cell_col).copied().unwrap_or(content.x),
                row_positions.get(cell_row).copied().unwrap_or(content.y),
                width,
                height,
            )
        };
        // Percentage sizes and `min`/`max` percentages of an item resolve
        // against its grid area, which is only known now.
        {
            let metrics = horizontal_in(child_style, cell_width, 0.0, viewport);
            let edges_x = metrics.horizontal_edges();
            let edges_y = metrics.vertical_edges();
            if let Some(block) = flow.boxes.get_mut(item.start) {
                let width_decl = length(child_style, PropertyId::Width);
                let width_auto = matches!(width_decl, None | Some(Length::Auto));
                let auto_margin_x = matches!(
                    length(child_style, PropertyId::MarginLeft),
                    Some(Length::Auto)
                ) || matches!(
                    length(child_style, PropertyId::MarginRight),
                    Some(Length::Auto)
                );
                let shrink = width_auto
                    && (vertical_writing || !is_grid(child_style))
                    && (auto_margin_x
                        || if vertical_writing {
                            grid_style::align_self(child_style, align_items).align != Align::Stretch
                        } else {
                            grid_style::justify_self(child_style, justify_items).align
                                != Align::Stretch
                        });
                let mut width_metrics = metrics;
                width_metrics.content_width = if shrink {
                    let available = cell_width.max(0.0);
                    let preferred = text::max_content_width(
                        document,
                        styles,
                        item.placed.node,
                        available,
                        flow.fonts,
                    );
                    let minimum = text::min_content_width(
                        document,
                        styles,
                        item.placed.node,
                        available,
                        flow.fonts,
                    );
                    let fit_width = minimum.max(available).min(preferred);
                    (fit_width - edges_x).max(0.0)
                } else {
                    (block.width - edges_x).max(0.0)
                };
                if matches!(width_decl, Some(Length::Percent(_))) {
                    let fraction = match width_decl {
                        Some(Length::Percent(fraction)) => fraction,
                        _ => 1.0,
                    };
                    let raw = (cell_width * fraction).max(0.0);
                    width_metrics.content_width = if border_box(child_style) {
                        (raw - edges_x).max(0.0)
                    } else {
                        raw
                    };
                }
                crate::flow::clamp_width(child_style, cell_width, &mut width_metrics);
                block.width = width_metrics.content_width + edges_x;
                let stretch_x = if vertical_writing {
                    grid_style::align_self(child_style, align_items).align == Align::Stretch
                } else {
                    grid_style::justify_self(child_style, justify_items).align == Align::Stretch
                };
                if width_auto
                    && !shrink
                    && !auto_margin_x
                    && stretch_x
                    && crate::aspect::read(child_style).is_some()
                {
                    block.width = cell_width.max(0.0);
                }
                let height_decl = length(child_style, PropertyId::Height);
                let mut content_height = (block.height - edges_y).max(0.0);
                if !matches!(
                    height_decl,
                    None | Some(Length::Auto | Length::Px(_) | Length::Viewport { .. })
                ) && let Some(used) = used_height_in(child_style, Some(cell_height), viewport)
                {
                    content_height = used;
                }
                content_height = crate::flow::clamp_height(
                    child_style,
                    Some(cell_height),
                    cell_width,
                    content_height,
                );
                block.height = (content_height + edges_y).max(0.0);
            }
        }
        let Some(block) = flow.boxes.get(item.start).copied() else {
            continue;
        };
        let box_width = block.width;
        let mut box_height = block.height;
        let margins = horizontal_in(child_style, cell_width, 0.0, viewport);
        let auto_left = matches!(
            length(child_style, PropertyId::MarginLeft),
            Some(Length::Auto)
        );
        let auto_right = matches!(
            length(child_style, PropertyId::MarginRight),
            Some(Length::Auto)
        );
        let _ = &margins;
        let mut margin_left = if auto_left {
            0.0
        } else {
            margin_px(child_style, PropertyId::MarginLeft, cell_width)
        };
        let margin_right = if auto_right {
            0.0
        } else {
            margin_px(child_style, PropertyId::MarginRight, cell_width)
        };
        let _ = margins;
        let swap = |align: Align| match align {
            Align::Start | Align::Stretch => Align::End,
            Align::End => Align::Start,
            Align::Center => Align::Center,
            Align::Baseline => Align::End,
            Align::LastBaseline => Align::End,
        };
        let mut justify_self = grid_style::justify_self(child_style, justify_items);
        let mut align_self = grid_style::align_self(child_style, align_items);
        // `flow-start` and `flow-end` follow the lane flow, which the lane
        // axis and the stacking axis can both reverse.
        let flow_x_reverse = (column_lanes && track_reverse) ^ (row_lanes && fill_reverse);
        if vertical_writing {
            if align_self.flow && flow_x_reverse {
                align_self.align = swap(align_self.align);
            }
        } else if justify_self.flow && flow_x_reverse {
            justify_self.align = swap(justify_self.align);
        }
        let flow_y_reverse = (column_lanes && fill_reverse) ^ (row_lanes && track_reverse);
        if vertical_writing {
            if justify_self.flow && flow_y_reverse {
                justify_self.align = swap(justify_self.align);
            }
        } else if align_self.flow && flow_y_reverse {
            align_self.align = swap(align_self.align);
        }
        let transform_x = |align: Align| {
            if vertical_writing {
                if block_right { swap(align) } else { align }
            } else if rtl {
                swap(align)
            } else {
                align
            }
        };
        let align = transform_x(if vertical_writing {
            align_self.align
        } else {
            justify_self.align
        });
        let start_align_x = transform_x(Align::Start);
        let free_x = cell_width - margin_left - box_width - margin_right;
        if auto_left && auto_right {
            margin_left = (free_x / 2.0).max(0.0);
        } else if auto_left {
            margin_left = free_x.max(0.0);
        }
        let align = if auto_left || auto_right {
            Align::Start
        } else if (if vertical_writing {
            align_self.safe
        } else {
            justify_self.safe
        }) && free_x < -0.001
        {
            start_align_x
        } else {
            align
        };
        let offset_x = if auto_left || auto_right {
            0.0
        } else {
            match align {
                Align::Center => free_x / 2.0,
                Align::End => free_x,
                Align::Start | Align::Stretch | Align::Baseline | Align::LastBaseline => 0.0,
            }
        };
        let margin_top = vertical_margin(child_style, PropertyId::MarginTop, cell_width);
        let margin_bottom = vertical_margin(child_style, PropertyId::MarginBottom, cell_width);
        let mut logical_height = if vertical_writing {
            justify_self
        } else {
            align_self
        };
        // A reversed lane axis swaps the physical start and end of the item
        // alignment along that axis. A reversed column stacking axis has
        // mirrored alignment cells, so its start stays at the top.
        if row_lanes && track_reverse {
            logical_height.align = match logical_height.align {
                Align::Start => Align::End,
                Align::End => Align::Start,
                other => other,
            };
        }
        let align_y = if vertical_writing && rtl {
            swap(logical_height.align)
        } else {
            logical_height.align
        };
        let start_align_y = if vertical_writing && rtl {
            swap(Align::Start)
        } else {
            Align::Start
        };
        // An auto-height item stretches to fill its cell under `stretch`. An
        // intrinsic keyword such as `max-content` is not `auto`, so it keeps
        // its own size.
        let height_auto = child_style.is_none_or(|style| {
            let text = style.get(PropertyId::Height).trim();
            text.is_empty() || text.eq_ignore_ascii_case("auto")
        });
        if logical_height.align == Align::Stretch
            && (!column_lanes || stacking_stretches(child_style, style))
            && height_auto
            && (clips(child_style)
                || crate::aspect::read(child_style).is_some()
                || cell_height - margin_top - margin_bottom > box_height)
        {
            box_height = (cell_height - margin_top - margin_bottom).max(0.0);
            if let Some(block) = flow.boxes.get_mut(item.start) {
                block.height = box_height;
            }
        }
        let free_y = cell_height - margin_top - box_height - margin_bottom;
        // In a reversed column stacking axis, `normal`/`stretch` keeps the
        // item at the end edge of its mirrored cell when it does not stretch,
        // and falls back to the start when the item overflows the cell.
        let align_y =
            if column_lanes && fill_reverse && matches!(logical_height.align, Align::Stretch) {
                if free_y < -0.001 {
                    Align::Start
                } else {
                    Align::End
                }
            } else if !matches!(logical_height.align, Align::Baseline | Align::LastBaseline)
                && logical_height.safe
                && free_y < -0.001
            {
                start_align_y
            } else {
                align_y
            };
        let offset_y = match align_y {
            Align::Center => free_y / 2.0,
            Align::End => free_y,
            Align::Baseline | Align::LastBaseline => baseline_offsets[item_index].unwrap_or(0.0),
            Align::Start | Align::Stretch => 0.0,
        };
        let mut dx = cell_x + margin_left + offset_x - block.x;
        let mut dy = cell_y + margin_top - content.y + offset_y;
        if scheme(child_style) == Scheme::Relative {
            let offsets = offsets(child_style, cell_width, Some(cell_height));
            let (rx, ry) = relative_delta(&offsets);
            dx += rx;
            dy += ry;
        }
        shift(&mut flow.boxes[item.start..item.end], dx, dy);
        shift_runs(&mut flow.runs[item.run_start..item.run_end], dx, dy);
        if clips(child_style)
            && let Some(block) = flow.boxes.get(item.start).copied()
        {
            let block_clip = [
                block.x + block.border_width,
                block.y + block.border_width,
                block.x + block.width - block.border_width,
                block.y + block.height - block.border_width,
            ];
            crate::clip_runs(&mut flow.runs[item.run_start..item.run_end], block_clip);
        }
    }
}
