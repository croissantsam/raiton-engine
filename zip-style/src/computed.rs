//! The computed values of one element.

use crate::property::PropertyId;
use std::borrow::Cow;

/// Computed values of one element.
///
/// Every property holds the text that won the cascade, or its initial value.
/// The values borrow the stylesheet text when they can, and own a string when
/// `var()` substitution or a similar rewrite produced one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ComputedStyle<'a> {
    values: [Cow<'a, str>; PropertyId::COUNT],
}

impl<'a> ComputedStyle<'a> {
    /// Returns a style in which every property holds its initial value.
    pub fn initial() -> Self {
        let mut style = Self {
            values: std::array::from_fn(|_| Cow::Borrowed("")),
        };
        for property in PropertyId::ALL {
            style.set_borrowed(property, property.initial());
        }
        style
    }

    /// Returns the computed value of one property.
    pub fn get(&self, property: PropertyId) -> &str {
        &self.values[property.index()]
    }

    /// Returns an owned or borrowed copy of one computed value.
    pub(crate) fn value(&self, property: PropertyId) -> Cow<'a, str> {
        self.values[property.index()].clone()
    }

    /// Sets the computed value of one property.
    pub(crate) fn set(&mut self, property: PropertyId, value: Cow<'a, str>) {
        self.values[property.index()] = value;
    }

    /// Sets a computed value that borrows the stylesheet text.
    pub(crate) fn set_borrowed(&mut self, property: PropertyId, value: &'a str) {
        self.values[property.index()] = Cow::Borrowed(value);
    }
}
