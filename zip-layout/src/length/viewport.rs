//! The units that resolve against the size of the viewport.

use zip_base::ViewportSize;

/// One unit that needs the size of the viewport.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ViewportUnit {
    /// `vw`: one percent of the viewport width.
    Width,
    /// `vh`: one percent of the viewport height.
    Height,
    /// `vmin`: one percent of the smaller side.
    Min,
    /// `vmax`: one percent of the larger side.
    Max,
}

impl ViewportUnit {
    /// Reads a viewport unit, with the factor that precedes it.
    ///
    /// The suffixes come longest first, so `vmin` is not read as `in`.
    pub(crate) fn read(value: &str) -> Option<(Self, f32)> {
        for (suffix, unit) in [
            ("vmin", Self::Min),
            ("vmax", Self::Max),
            ("vw", Self::Width),
            ("vh", Self::Height),
        ] {
            if let Some(number) = value.strip_suffix(suffix) {
                let factor = number.trim().parse::<f32>().ok()?;
                return factor.is_finite().then_some((unit, factor));
            }
        }
        None
    }

    /// Returns the length in CSS pixels, from the size of the viewport.
    ///
    /// A zero side gives a zero length rather than a division.
    pub(crate) fn resolve(self, factor: f32, viewport: ViewportSize) -> f32 {
        let across = viewport.width() as f32 / 100.0;
        let down = viewport.height() as f32 / 100.0;
        let side = match self {
            Self::Width => across,
            Self::Height => down,
            Self::Min => across.min(down),
            Self::Max => across.max(down),
        };
        side * factor
    }
}
