//! Finite units used across engine boundaries.

use std::fmt;

/// A length in CSS pixels.
///
/// Values are always finite. Construct with [`CssPx::new`] to validate input.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub struct CssPx(f32);

impl CssPx {
    /// Zero CSS pixels.
    pub const ZERO: Self = Self(0.0);

    /// Creates a CSS pixel value.
    ///
    /// Returns `None` for NaN and infinities.
    pub fn new(value: f32) -> Option<Self> {
        if value.is_finite() {
            Some(Self(value))
        } else {
            None
        }
    }

    /// Returns the raw value.
    pub const fn get(self) -> f32 {
        self.0
    }
}

impl Default for CssPx {
    fn default() -> Self {
        Self::ZERO
    }
}

/// A length in device pixels.
///
/// Values are always finite. Construct with [`DevicePx::new`] to validate
/// input.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub struct DevicePx(f32);

impl DevicePx {
    /// Zero device pixels.
    pub const ZERO: Self = Self(0.0);

    /// Creates a device pixel value.
    ///
    /// Returns `None` for NaN and infinities.
    pub fn new(value: f32) -> Option<Self> {
        if value.is_finite() {
            Some(Self(value))
        } else {
            None
        }
    }

    /// Returns the raw value.
    pub const fn get(self) -> f32 {
        self.0
    }
}

impl Default for DevicePx {
    fn default() -> Self {
        Self::ZERO
    }
}

/// The size of a page viewport in device-independent pixels.
///
/// A zero width or height is allowed. It represents a hidden or minimized
/// viewport; layout must not divide by these values.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct ViewportSize {
    width: u32,
    height: u32,
}

impl ViewportSize {
    /// Creates a viewport size.
    pub const fn new(width: u32, height: u32) -> Self {
        Self { width, height }
    }

    /// Returns the viewport width.
    pub const fn width(self) -> u32 {
        self.width
    }

    /// Returns the viewport height.
    pub const fn height(self) -> u32 {
        self.height
    }
}

impl Default for ViewportSize {
    fn default() -> Self {
        Self::new(1280, 720)
    }
}

impl fmt::Display for ViewportSize {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}x{}", self.width, self.height)
    }
}
