//! The `autocomplete` microsyntax of `input`, `select` and `textarea`.
//!
//! The field names and the token order follow `AutocompleteDetailsAny` of the
//! reference checker.

/// The autofill field names that the "any" detail token datatype accepts.
const FIELD_NAMES: &[&str] = &[
    "name",
    "honorific-prefix",
    "given-name",
    "additional-name",
    "family-name",
    "honorific-suffix",
    "nickname",
    "organization-title",
    "username",
    "new-password",
    "current-password",
    "one-time-code",
    "organization",
    "street-address",
    "address-line1",
    "address-line2",
    "address-line3",
    "address-level4",
    "address-level3",
    "address-level2",
    "address-level1",
    "country",
    "country-name",
    "postal-code",
    "cc-name",
    "cc-given-name",
    "cc-additional-name",
    "cc-family-name",
    "cc-number",
    "cc-exp",
    "cc-exp-month",
    "cc-exp-year",
    "cc-csc",
    "cc-type",
    "transaction-currency",
    "transaction-amount",
    "language",
    "bday",
    "bday-day",
    "bday-month",
    "bday-year",
    "sex",
    "url",
    "photo",
    "tel",
    "tel-country-code",
    "tel-national",
    "tel-area-code",
    "tel-local",
    "tel-local-prefix",
    "tel-local-suffix",
    "tel-extension",
    "email",
    "impp",
];

/// The contact detail names that may follow a contact type token.
const CONTACT_FIELD_NAMES: &[&str] = &[
    "tel",
    "tel-country-code",
    "tel-national",
    "tel-area-code",
    "tel-local",
    "tel-local-prefix",
    "tel-local-suffix",
    "tel-extension",
];

/// The contact type tokens.
const CONTACT_TYPES: &[&str] = &["home", "work", "mobile", "fax", "pager"];

/// Checks one `autocomplete` value.
/// Returns the message after `Bad autocomplete detail tokens (any): `.
pub(crate) fn check_autocomplete(value: &str) -> Option<String> {
    let trimmed = value.trim_matches(is_whitespace);
    if trimmed.is_empty() {
        return Some("Must not be empty.".to_owned());
    }
    if trimmed.eq_ignore_ascii_case("on") || trimmed.eq_ignore_ascii_case("off") {
        return None;
    }
    let mut tokens: Vec<String> = Vec::new();
    let mut builder = String::new();
    for c in trimmed.chars() {
        if is_whitespace(c) {
            if !builder.is_empty() {
                tokens.push(std::mem::take(&mut builder));
            }
        } else {
            builder.push(c.to_ascii_lowercase());
        }
    }
    if !builder.is_empty() {
        tokens.push(builder);
    }
    check_tokens(tokens)
}

/// Returns true for an HTML whitespace character.
fn is_whitespace(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\x0C' | '\n' | '\r')
}

/// Checks the list of detail tokens.
fn check_tokens(mut tokens: Vec<String>) -> Option<String> {
    if tokens.is_empty() {
        return None;
    }
    if tokens[0].starts_with("section-") {
        tokens.remove(0);
    }
    if let Some(first) = tokens.first() {
        if first == "shipping" || first == "billing" {
            tokens.remove(0);
        }
    }
    let mut is_contact = false;
    if let Some(first) = tokens.first() {
        if CONTACT_TYPES.contains(&first.as_str()) {
            tokens.remove(0);
            is_contact = true;
        }
    }
    let size = tokens.len();
    for (index, token) in tokens.iter().enumerate() {
        if token == "webauthn" {
            if size == 1 {
                return Some(
                    "The token “webauthn” must not be the only token in a list of autofill detail tokens."
                        .to_owned(),
                );
            } else if index == size - 1 {
                return None;
            }
            return Some(
                "The token “webauthn” must only appear as the very last token in a list of autofill detail tokens."
                    .to_owned(),
            );
        }
        if CONTACT_TYPES.contains(&token.as_str()) {
            return Some(format!(
                "The token “{token}” must only appear before any autofill field names."
            ));
        }
        if token.starts_with("section-") {
            return Some(
                "A “section-*” indicator must only appear as the first token in a list of autofill detail tokens."
                    .to_owned(),
            );
        }
        if token == "shipping" || token == "billing" {
            return Some(format!(
                "The token “{token}” must only appear as either the first token in a list of autofill detail tokens, or, if the first token is a “section-*” indicator, as the second token."
            ));
        }
        if !FIELD_NAMES.contains(&token.as_str()) {
            return Some(format!(
                "The string “{token}” is not a valid autofill field name."
            ));
        }
        if is_contact && !CONTACT_FIELD_NAMES.contains(&token.as_str()) {
            return Some(format!(
                "The autofill field name “{token}” is not allowed in this context."
            ));
        }
    }
    if tokens.len() > 1 {
        if tokens[1] != "webauthn" {
            return Some(
                "A list of autofill details tokens must not contain more than one autofill field name."
                    .to_owned(),
            );
        }
    } else if tokens.is_empty() {
        return Some(
            "A list of autofill details tokens must contain an autofill field name.".to_owned(),
        );
    }
    None
}
