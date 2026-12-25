//! The color spaces of relative color functions and their conversion to sRGB.

use super::convert::{
    A98_TO_XYZ, D50_TO_D65, D65_TO_D50, P3_TO_XYZ, PROPHOTO_TO_XYZ_D50, REC2020_TO_XYZ,
    SRGB_TO_XYZ, decode_a98, decode_prophoto, decode_rec2020, decode_srgb, encode_a98,
    encode_prophoto, encode_rec2020, encode_space, encode_srgb, hsl_to_rgb, hwb_to_rgb, inv,
    lab_to_lch, lab_to_xyz50, lch_to_lab, mul, oklab_to_xyz, rgb_to_hsl, rgb_to_hwb, xyz_to_oklab,
    xyz_to_srgb, xyz50_to_lab,
};

/// The color space a relative color function works in.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Space {
    /// `rgb()`: sRGB channels in 0 to 255.
    Rgb,
    /// `hsl()`: hue in degrees, saturation and lightness in 0 to 100.
    Hsl,
    /// `hwb()`: hue in degrees, whiteness and blackness in 0 to 100.
    Hwb,
    /// `lab()`: lightness 0 to 100, two axes in about -125 to 125.
    Lab,
    /// `lch()`: lightness 0 to 100, chroma about 0 to 150, hue in degrees.
    Lch,
    /// `oklab()`: lightness 0 to 1, two axes in about -0.4 to 0.4.
    Oklab,
    /// `oklch()`: lightness 0 to 1, chroma about 0 to 0.4, hue in degrees.
    Oklch,
    /// `color(srgb ...)`: sRGB channels as fractions.
    Srgb,
    /// `color(srgb-linear ...)`: linear sRGB channels.
    SrgbLinear,
    /// `color(display-p3 ...)`.
    DisplayP3,
    /// `color(a98-rgb ...)`.
    A98Rgb,
    /// `color(prophoto-rgb ...)`.
    ProphotoRgb,
    /// `color(rec2020 ...)`.
    Rec2020,
    /// `color(xyz-d50 ...)`.
    XyzD50,
    /// `color(xyz-d65 ...)`.
    XyzD65,
}

impl Space {
    /// Reads the name of a space, as a function name or after `color(`.
    pub(super) fn read(name: &str) -> Option<Self> {
        let spaces = [
            ("rgb", Self::Rgb),
            ("hsl", Self::Hsl),
            ("hwb", Self::Hwb),
            ("lab", Self::Lab),
            ("lch", Self::Lch),
            ("oklab", Self::Oklab),
            ("oklch", Self::Oklch),
            ("srgb", Self::Srgb),
            ("srgb-linear", Self::SrgbLinear),
            ("display-p3", Self::DisplayP3),
            ("a98-rgb", Self::A98Rgb),
            ("prophoto-rgb", Self::ProphotoRgb),
            ("rec2020", Self::Rec2020),
            ("xyz-d50", Self::XyzD50),
            ("xyz-d65", Self::XyzD65),
            ("xyz", Self::XyzD65),
        ];
        spaces
            .iter()
            .find(|(known, _)| known.eq_ignore_ascii_case(name))
            .map(|(_, space)| *space)
    }

    /// Returns the channel keywords of the space, in result order.
    pub(super) fn keywords(self) -> [&'static str; 3] {
        match self {
            Self::Rgb | Self::Srgb | Self::SrgbLinear | Self::DisplayP3 | Self::A98Rgb => {
                ["r", "g", "b"]
            }
            Self::ProphotoRgb | Self::Rec2020 => ["r", "g", "b"],
            Self::Hsl => ["h", "s", "l"],
            Self::Hwb => ["h", "w", "b"],
            Self::Lab | Self::Oklab => ["l", "a", "b"],
            Self::Lch | Self::Oklch => ["l", "c", "h"],
            Self::XyzD50 | Self::XyzD65 => ["x", "y", "z"],
        }
    }

    /// Returns, for each channel, the value a percentage of 100% means and the
    /// factor a bare number takes.
    pub(super) fn scales(self) -> [(f64, f64); 3] {
        match self {
            Self::Rgb => [(255.0, 1.0); 3],
            Self::Hsl => [(360.0, 1.0), (100.0, 1.0), (100.0, 1.0)],
            Self::Hwb => [(360.0, 1.0), (100.0, 1.0), (100.0, 1.0)],
            Self::Lab => [(100.0, 1.0), (125.0, 1.0), (125.0, 1.0)],
            Self::Lch => [(100.0, 1.0), (150.0, 1.0), (360.0, 1.0)],
            Self::Oklab => [(1.0, 1.0), (0.4, 1.0), (0.4, 1.0)],
            Self::Oklch => [(1.0, 1.0), (0.4, 1.0), (360.0, 1.0)],
            Self::Srgb
            | Self::SrgbLinear
            | Self::DisplayP3
            | Self::A98Rgb
            | Self::ProphotoRgb
            | Self::Rec2020
            | Self::XyzD50
            | Self::XyzD65 => [(1.0, 1.0); 3],
        }
    }

    /// Returns the channels of an 8-bit sRGB source in this space.
    pub(super) fn channels(self, source: [u8; 4]) -> [f64; 3] {
        let red = f64::from(source[0]) / 255.0;
        let green = f64::from(source[1]) / 255.0;
        let blue = f64::from(source[2]) / 255.0;
        let encoded = [red, green, blue];
        match self {
            Self::Rgb => [
                f64::from(source[0]),
                f64::from(source[1]),
                f64::from(source[2]),
            ],
            Self::Hsl => rgb_to_hsl(encoded),
            Self::Hwb => rgb_to_hwb(encoded),
            Self::Srgb => encoded,
            _ => {
                let linear = encoded.map(decode_srgb);
                let xyz = mul(SRGB_TO_XYZ, linear);
                match self {
                    Self::SrgbLinear => linear,
                    Self::DisplayP3 => encode_space(inv(P3_TO_XYZ), xyz, encode_srgb),
                    Self::A98Rgb => encode_space(inv(A98_TO_XYZ), xyz, encode_a98),
                    Self::Rec2020 => encode_space(inv(REC2020_TO_XYZ), xyz, encode_rec2020),
                    Self::ProphotoRgb => {
                        let xyz50 = mul(D65_TO_D50, xyz);
                        encode_space(inv(PROPHOTO_TO_XYZ_D50), xyz50, encode_prophoto)
                    }
                    Self::XyzD65 => xyz,
                    Self::XyzD50 => mul(D65_TO_D50, xyz),
                    Self::Lab => xyz50_to_lab(mul(D65_TO_D50, xyz)),
                    Self::Lch => lab_to_lch(xyz50_to_lab(mul(D65_TO_D50, xyz))),
                    Self::Oklab => xyz_to_oklab(xyz),
                    Self::Oklch => {
                        let lab = xyz_to_oklab(xyz);
                        [
                            lab[0],
                            lab[1].hypot(lab[2]),
                            lab[2].atan2(lab[1]).to_degrees().rem_euclid(360.0),
                        ]
                    }
                    _ => encoded,
                }
            }
        }
    }

    /// Converts the channels of this space back into sRGB from 0 to 1.
    pub(super) fn to_srgb(self, values: [f64; 3]) -> [f64; 3] {
        match self {
            Self::Rgb => values.map(|value| value / 255.0),
            Self::Hsl => hsl_to_rgb(values),
            Self::Hwb => hwb_to_rgb(values),
            Self::Srgb => values,
            Self::SrgbLinear => values.map(encode_srgb),
            Self::DisplayP3 => xyz_to_srgb(mul(P3_TO_XYZ, values.map(decode_srgb))),
            Self::A98Rgb => xyz_to_srgb(mul(A98_TO_XYZ, values.map(decode_a98))),
            Self::Rec2020 => xyz_to_srgb(mul(REC2020_TO_XYZ, values.map(decode_rec2020))),
            Self::ProphotoRgb => {
                let xyz50 = mul(PROPHOTO_TO_XYZ_D50, values.map(decode_prophoto));
                xyz_to_srgb(mul(D50_TO_D65, xyz50))
            }
            Self::XyzD65 => xyz_to_srgb(values),
            Self::XyzD50 => xyz_to_srgb(mul(D50_TO_D65, values)),
            Self::Lab => xyz_to_srgb(mul(D50_TO_D65, lab_to_xyz50(values))),
            Self::Lch => xyz_to_srgb(mul(D50_TO_D65, lab_to_xyz50(lch_to_lab(values)))),
            Self::Oklab => xyz_to_srgb(oklab_to_xyz(values)),
            Self::Oklch => xyz_to_srgb(oklab_to_xyz(lch_to_lab(values))),
        }
    }
}
