use super::*;

/// Reads a numeric attribute value, when it parses as a number.
pub(super) fn attribute_number(element: &Element, name: &str) -> Option<f64> {
    element
        .attribute(name)
        .and_then(|value| value.trim().parse::<f64>().ok())
}

/// Reads a positive table cell span attribute, defaulting to one.
pub(super) fn cell_span(cell: &Element, name: &str) -> usize {
    cell.attribute(name)
        .and_then(|value| value.trim().parse::<usize>().ok())
        .filter(|&value| value > 0)
        .unwrap_or(1)
}

/// Returns true when two table cells of one table cover the same grid slot.
pub(super) fn table_cells_overlap(document: &Document, id: NodeId) -> bool {
    let mut rows: Vec<Vec<&Element>> = Vec::new();
    pub(super) fn collect_rows<'a>(
        document: &'a Document,
        id: NodeId,
        rows: &mut Vec<Vec<&'a Element>>,
    ) {
        let Some(node) = document.node(id) else {
            return;
        };
        for &child in node.children() {
            let Some(element) = document.node(child).and_then(|node| node.as_element()) else {
                continue;
            };
            match element.name() {
                "tr" => rows.push(row_cells(document, child)),
                "thead" | "tbody" | "tfoot" => collect_rows(document, child, rows),
                _ => {}
            }
        }
    }
    collect_rows(document, id, &mut rows);
    let mut occupied: Vec<(usize, usize)> = Vec::new();
    for (row_index, row) in rows.iter().enumerate() {
        let mut col = 0usize;
        for cell in row {
            while occupied.contains(&(row_index, col)) {
                col += 1;
            }
            let rowspan = cell_span(cell, "rowspan");
            let colspan = cell_span(cell, "colspan");
            for r in row_index..row_index + rowspan {
                for c in col..col + colspan {
                    if occupied.contains(&(r, c)) {
                        return true;
                    }
                    occupied.push((r, c));
                }
            }
            col += colspan;
        }
    }
    false
}

/// Returns the error for content that follows a `figcaption` in `figure`.
pub(super) fn figure_trailing_content(document: &Document, children: &[NodeId]) -> Option<String> {
    let mut after_caption = false;
    for &child in children {
        let Some(node) = document.node(child) else {
            continue;
        };
        if let Some(element) = node.as_element() {
            if element.name() == "figcaption" {
                after_caption = true;
            } else if after_caption {
                return Some(format!(
                    "Element “{}” not allowed as child of element “figure” in this context. (Suppressing further errors from this subtree.)",
                    element.name()
                ));
            }
        } else if let Some(text) = node.data().as_text() {
            if after_caption && !text.trim().is_empty() {
                return Some("Text not allowed in element “figure” in this context.".to_owned());
            }
        }
    }
    None
}

/// Returns true when one of the children has non-whitespace text.
pub(super) fn has_non_whitespace_text(document: &Document, children: &[NodeId]) -> bool {
    children.iter().any(|&child| {
        document.node(child).is_some_and(|node| {
            node.data()
                .as_text()
                .is_some_and(|text| !text.trim().is_empty())
        })
    })
}

/// Returns the XHTML table structure messages for one table.
pub(super) fn xhtml_table_messages(document: &Document, id: NodeId) -> Vec<String> {
    let mut messages = Vec::new();
    let Some(node) = document.node(id) else {
        return messages;
    };
    // Collect row groups: (name, rows, implicit).
    let mut groups: Vec<(String, Vec<NodeId>, bool)> = Vec::new();
    let direct = child_rows(document, id);
    if !direct.is_empty() {
        groups.push(("tbody".to_owned(), direct, true));
    }
    for &child in node.children() {
        if let Some(element) = document.node(child).and_then(|node| node.as_element()) {
            if matches!(element.name(), "thead" | "tbody" | "tfoot") {
                groups.push((
                    element.name().to_owned(),
                    child_rows(document, child),
                    false,
                ));
            }
        }
    }
    let mut all_columns: Vec<bool> = Vec::new();
    for (group_name, rows, implicit) in &groups {
        let mut occupied: Vec<(usize, usize)> = Vec::new();
        let mut clipped = false;
        for (row_index, &row_id) in rows.iter().enumerate() {
            let cells = row_cells(document, row_id);
            if cells.is_empty() && *implicit && rows.len() > 1 {
                messages.push(format!(
                    "Row {} of an implicit row group has no cells beginning on it.",
                    row_index + 1
                ));
            }
            let mut col = 0usize;
            for cell in cells {
                while occupied.contains(&(row_index, col)) {
                    col += 1;
                }
                if all_columns.len() <= col {
                    all_columns.resize(col + 1, false);
                }
                all_columns[col] = true;
                let rowspan = cell_span(cell, "rowspan");
                let colspan = cell_span(cell, "colspan");
                if row_index + rowspan > rows.len() {
                    clipped = true;
                }
                for r in row_index..(row_index + rowspan).min(rows.len()) {
                    for c in col..col + colspan {
                        occupied.push((r, c));
                    }
                }
                col += colspan;
            }
        }
        if clipped {
            messages.push(format!(
                "Table cell spans past the end of its row group established by a “{group_name}” element; clipped to the end of the row group."
            ));
        }
    }
    if all_columns.iter().any(|&began| !began) {
        let column = all_columns.iter().position(|&began| !began).unwrap_or(0) + 1;
        messages.push(format!(
            "Table column {column} established by element “td” has no cells beginning in it."
        ));
    }
    messages
}

/// Returns the direct `tr` children of one table or row group.
pub(super) fn child_rows(document: &Document, id: NodeId) -> Vec<NodeId> {
    let Some(node) = document.node(id) else {
        return Vec::new();
    };
    node.children()
        .iter()
        .copied()
        .filter(|&child| {
            document
                .node(child)
                .and_then(|node| node.as_element())
                .is_some_and(|element| element.name() == "tr")
        })
        .collect()
}

/// Returns the direct `td` and `th` children of one row.
pub(super) fn row_cells(document: &Document, row: NodeId) -> Vec<&Element> {
    let mut cells = Vec::new();
    if let Some(node) = document.node(row) {
        for &child in node.children() {
            if let Some(element) = document.node(child).and_then(|node| node.as_element()) {
                if matches!(element.name(), "td" | "th") {
                    cells.push(element);
                }
            }
        }
    }
    cells
}
