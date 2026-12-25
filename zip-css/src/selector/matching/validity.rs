use super::ElementFacts;

/// Returns true when the element fails constraint validation, for `:invalid`.
pub(super) fn is_invalid<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    let Some(name) = facts.local_name(node).map(str::to_ascii_lowercase) else {
        return false;
    };
    match name.as_str() {
        "fieldset" | "form" => {
            let mut child = facts.first_child(node);
            while let Some(current) = child {
                if is_invalid_descendant(facts, current) {
                    return true;
                }
                child = facts.next_sibling(current);
            }
            false
        }
        "input" | "select" | "textarea" => {
            !is_disabled(facts, node) && invalid_control(facts, node, &name)
        }
        _ => false,
    }
}

/// Returns true when `node` or one of its descendants is an invalid control.
fn is_invalid_descendant<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    if let Some(name) = facts.local_name(node).map(str::to_ascii_lowercase)
        && matches!(name.as_str(), "input" | "select" | "textarea")
        && !is_disabled(facts, node)
        && invalid_control(facts, node, &name)
    {
        return true;
    }
    let mut child = facts.first_child(node);
    while let Some(current) = child {
        if is_invalid_descendant(facts, current) {
            return true;
        }
        child = facts.next_sibling(current);
    }
    false
}

/// Returns true when one form control fails its constraints.
fn invalid_control<F: ElementFacts>(facts: &F, node: F::Node, name: &str) -> bool {
    if facts.attribute(node, "required").is_none() {
        return false;
    }
    match name {
        "input" => {
            let kind = facts
                .attribute(node, "type")
                .unwrap_or("text")
                .to_ascii_lowercase();
            match kind.as_str() {
                "hidden" | "submit" | "reset" | "button" | "image" => false,
                "checkbox" | "radio" => !is_checked(facts, node),
                _ => facts.attribute(node, "value").unwrap_or("").is_empty(),
            }
        }
        "select" => {
            let mut child = facts.first_child(node);
            while let Some(current) = child {
                if facts
                    .local_name(current)
                    .is_some_and(|local| local.eq_ignore_ascii_case("option"))
                    && facts.attribute(current, "selected").is_some()
                {
                    return false;
                }
                if let Some(option) = first_option_descendant(facts, current)
                    && facts.attribute(option, "selected").is_some()
                {
                    return false;
                }
                child = facts.next_sibling(current);
            }
            true
        }
        "textarea" => facts.is_empty(node),
        _ => false,
    }
}

/// Returns the first `option` descendant of `node`.
fn first_option_descendant<F: ElementFacts>(facts: &F, node: F::Node) -> Option<F::Node> {
    if facts
        .local_name(node)
        .is_some_and(|name| name.eq_ignore_ascii_case("option"))
    {
        return Some(node);
    }
    let mut child = facts.first_child(node);
    while let Some(current) = child {
        if let Some(found) = first_option_descendant(facts, current) {
            return Some(found);
        }
        child = facts.next_sibling(current);
    }
    None
}

/// Returns true when the element is a control that knows `:disabled`.
///
/// The set is the one of the HTML standard for the disabled state: `button`,
/// `input`, `select`, `textarea`, `optgroup`, `option` and `fieldset`.
pub(super) fn is_form_control<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    facts.local_name(node).is_some_and(|name| {
        matches!(
            name.to_ascii_lowercase().as_str(),
            "button" | "input" | "select" | "textarea" | "optgroup" | "option" | "fieldset"
        )
    })
}

/// Returns true when the element is disabled.
///
/// A control is disabled by its own `disabled` attribute, by a disabled
/// `fieldset` ancestor, or by a disabled `optgroup` parent for an `option`. A
/// control inside the first `legend` child of a disabled fieldset escapes it,
/// as the HTML standard says.
pub(super) fn is_disabled<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    if !is_form_control(facts, node) {
        return false;
    }
    if facts.attribute(node, "disabled").is_some() {
        return true;
    }
    let own_name = facts.local_name(node).map(str::to_ascii_lowercase);
    if own_name.as_deref() == Some("option") {
        let mut seen_optgroup = false;
        let mut ancestor = facts.parent(node);
        while let Some(current) = ancestor {
            let name = facts.local_name(current).map(str::to_ascii_lowercase);
            match name.as_deref() {
                Some("optgroup") => {
                    if seen_optgroup {
                        break;
                    }
                    seen_optgroup = true;
                    if facts.attribute(current, "disabled").is_some() {
                        return true;
                    }
                }
                Some("select") => {
                    if facts.attribute(current, "disabled").is_some() {
                        return true;
                    }
                    break;
                }
                Some("option" | "hr" | "datalist" | "selectedcontent") => break,
                _ => {}
            }
            ancestor = facts.parent(current);
        }
    } else if own_name.as_deref() == Some("optgroup") {
        let mut ancestor = facts.parent(node);
        while let Some(current) = ancestor {
            let name = facts.local_name(current).map(str::to_ascii_lowercase);
            match name.as_deref() {
                Some("select") => {
                    if facts.attribute(current, "disabled").is_some() {
                        return true;
                    }
                    break;
                }
                Some("optgroup" | "option" | "hr" | "datalist" | "selectedcontent") => break,
                _ => {}
            }
            ancestor = facts.parent(current);
        }
    }
    let mut ancestor = facts.parent(node);
    while let Some(current) = ancestor {
        let is_disabled_fieldset = facts
            .local_name(current)
            .is_some_and(|name| name.eq_ignore_ascii_case("fieldset"))
            && facts.attribute(current, "disabled").is_some();
        if is_disabled_fieldset && !inside_first_legend(facts, node, current) {
            return true;
        }
        ancestor = facts.parent(current);
    }
    false
}

/// Returns true when `node` sits inside the first `legend` child of `fieldset`.
fn inside_first_legend<F: ElementFacts>(facts: &F, node: F::Node, fieldset: F::Node) -> bool {
    let mut current = node;
    let mut child = None;
    while let Some(parent) = facts.parent(current) {
        if parent == fieldset {
            child = Some(current);
            break;
        }
        current = parent;
    }
    let Some(child) = child else {
        return false;
    };
    if !facts
        .local_name(child)
        .is_some_and(|name| name.eq_ignore_ascii_case("legend"))
    {
        return false;
    }
    let mut sibling = facts.previous_sibling(child);
    while let Some(previous) = sibling {
        if facts
            .local_name(previous)
            .is_some_and(|name| name.eq_ignore_ascii_case("legend"))
        {
            return false;
        }
        sibling = facts.previous_sibling(previous);
    }
    true
}

/// Returns true when the element is a form control that takes `required` and
/// carries the attribute, for `:required`.
pub(super) fn is_required<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    takes_required(facts, node) && facts.attribute(node, "required").is_some()
}

/// Returns true when the element is a form control that takes `required` and
/// omits it, for `:optional`.
pub(super) fn is_optional<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    takes_required(facts, node) && facts.attribute(node, "required").is_none()
}

/// Returns true when the element takes the `required` attribute: a `select`, a
/// `textarea`, or an `input` whose type supports constraint validation.
fn takes_required<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    let Some(name) = facts.local_name(node) else {
        return false;
    };
    if name.eq_ignore_ascii_case("select") || name.eq_ignore_ascii_case("textarea") {
        return true;
    }
    if !name.eq_ignore_ascii_case("input") {
        return false;
    }
    let kind = facts
        .attribute(node, "type")
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    !matches!(
        kind.as_str(),
        "hidden" | "range" | "color" | "submit" | "reset" | "button" | "image"
    )
}

/// Returns true when the element is a checked `input` or a selected `option`.
pub(super) fn is_checked<F: ElementFacts>(facts: &F, node: F::Node) -> bool {
    match facts
        .local_name(node)
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("input") => facts.attribute(node, "checked").is_some(),
        Some("option") => facts.attribute(node, "selected").is_some(),
        _ => false,
    }
}
