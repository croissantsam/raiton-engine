//! `Element.style` and `window.getComputedStyle` as a small
//! `CSSStyleDeclaration`.
//!
//! The feature-module contract is in [`super`]. The declaration is a live view
//! of the `style` attribute: every read parses the attribute text and every
//! write rewrites it through the attribute host functions, so a
//! `MutationObserver` and the cascade see the same string.
//!
//! There is no CSS value parser here. A value is stored as given, and only a
//! property name is checked against the property-name grammar. A property the
//! table does not name is not exposed as a camel-case accessor, as in a browser
//! that does not implement it; `setProperty` still accepts any valid name.

use crate::ScriptError;
use encoding_rs::{Encoding, UTF_8, UTF_16BE, UTF_16LE};
use v8::{ArrayBufferView, FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// Installs the `CSSStyleDeclaration` class and the `style` getter.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipDecodeCssSheet", decode_css_sheet);
    crate::js_modules::run(scope, "src/style/js/values/core.js")
}

/// Runs `__zipDecodeCssSheet`: decodes a stylesheet byte buffer with the CSS
/// encoding precedence rules.
fn decode_css_sheet(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Ok(view) = arguments.get(0).try_cast::<ArrayBufferView>() else {
        return;
    };
    let length = view.byte_length();
    let mut bytes = vec![0u8; length];
    let copied = view.copy_contents(&mut bytes);
    bytes.truncate(copied);
    let http_charset = arguments.get(1).to_rust_string_lossy(scope);
    let element_charset = arguments.get(2).to_rust_string_lossy(scope);
    let document_charset = arguments.get(3).to_rust_string_lossy(scope);
    let text = decode_css(&bytes, &http_charset, &element_charset, &document_charset);
    if let Some(value) = v8::String::new(scope, &text) {
        return_value.set(value.into());
    }
}

fn css_encoding(label: &str) -> Option<&'static Encoding> {
    let trimmed = label.trim();
    if trimmed.is_empty() {
        return None;
    }
    let encoding = Encoding::for_label(trimmed.as_bytes())?;
    if std::ptr::eq(encoding, UTF_16LE) || std::ptr::eq(encoding, UTF_16BE) {
        Some(UTF_8)
    } else {
        Some(encoding)
    }
}

fn decode_with(encoding: &'static Encoding, bytes: &[u8]) -> String {
    encoding.decode_without_bom_handling(bytes).0.into_owned()
}

fn charset_rule_encoding(bytes: &[u8]) -> Option<&'static Encoding> {
    if !bytes.starts_with(b"@charset \"") {
        return None;
    }
    let rest = &bytes[10..];
    let quote = rest.iter().position(|&byte| byte == b'"')?;
    if rest.get(quote + 1) != Some(&b';') {
        return None;
    }
    let label = std::str::from_utf8(&rest[..quote]).ok()?;
    css_encoding(label)
}

fn decode_css(
    bytes: &[u8],
    http_charset: &str,
    element_charset: &str,
    document_charset: &str,
) -> String {
    if bytes.starts_with(&[0xef, 0xbb, 0xbf]) {
        return decode_with(UTF_8, &bytes[3..]);
    }
    if bytes.starts_with(&[0xff, 0xfe]) {
        return decode_with(UTF_16LE, &bytes[2..]);
    }
    if bytes.starts_with(&[0xfe, 0xff]) {
        return decode_with(UTF_16BE, &bytes[2..]);
    }
    if let Some(encoding) = css_encoding(http_charset) {
        return decode_with(encoding, bytes);
    }
    if let Some(encoding) = charset_rule_encoding(bytes) {
        return decode_with(encoding, bytes);
    }
    if let Some(encoding) = css_encoding(element_charset) {
        return decode_with(encoding, bytes);
    }
    if let Some(encoding) = css_encoding(document_charset) {
        return decode_with(encoding, bytes);
    }
    decode_with(UTF_8, bytes)
}

/// Adds the style hooks to the `document` object.
///
/// The declaration hangs off `Element.prototype`, so the document needs no
/// method of its own.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}
