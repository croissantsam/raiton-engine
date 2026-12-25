//! Matrix, transfer and color space conversions for relative colors.

pub(crate) type Matrix = [[f64; 3]; 3];

/// Applies a linear-to-encoded conversion to a vector in a space, given the
/// inverse of its matrix to XYZ.
pub(crate) fn encode_space(
    linear_matrix: Matrix,
    xyz: [f64; 3],
    encode: fn(f64) -> f64,
) -> [f64; 3] {
    mul(linear_matrix, xyz).map(encode)
}

/// Converts XYZ relative to D65 into encoded sRGB from 0 to 1.
pub(crate) fn xyz_to_srgb(xyz: [f64; 3]) -> [f64; 3] {
    mul(inv(SRGB_TO_XYZ), xyz).map(encode_srgb)
}

/// Multiplies a 3 by 3 matrix by a column vector.
pub(crate) fn mul(matrix: Matrix, vector: [f64; 3]) -> [f64; 3] {
    [
        matrix[0][0] * vector[0] + matrix[0][1] * vector[1] + matrix[0][2] * vector[2],
        matrix[1][0] * vector[0] + matrix[1][1] * vector[1] + matrix[1][2] * vector[2],
        matrix[2][0] * vector[0] + matrix[2][1] * vector[1] + matrix[2][2] * vector[2],
    ]
}

/// Inverts a 3 by 3 matrix; a singular matrix gives zeroes, never a panic.
pub(crate) fn inv(m: Matrix) -> Matrix {
    let a = m[0][0];
    let b = m[0][1];
    let c = m[0][2];
    let d = m[1][0];
    let e = m[1][1];
    let f = m[1][2];
    let g = m[2][0];
    let h = m[2][1];
    let i = m[2][2];
    let det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if det.abs() < f64::MIN_POSITIVE {
        return [[0.0; 3]; 3];
    }
    let scale = 1.0 / det;
    [
        [
            (e * i - f * h) * scale,
            (c * h - b * i) * scale,
            (b * f - c * e) * scale,
        ],
        [
            (f * g - d * i) * scale,
            (a * i - c * g) * scale,
            (c * d - a * f) * scale,
        ],
        [
            (d * h - e * g) * scale,
            (b * g - a * h) * scale,
            (a * e - b * d) * scale,
        ],
    ]
}

/// Linear sRGB to XYZ relative to D65.
pub(crate) const SRGB_TO_XYZ: Matrix = [
    [0.4123907992659595, 0.357584339383878, 0.1804807884018343],
    [0.21263900587151036, 0.715168678767756, 0.07219231536073371],
    [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];
/// Linear display-p3 to XYZ relative to D65.
pub(crate) const P3_TO_XYZ: Matrix = [
    [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
    [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
    [0.0, 0.04511338185890264, 1.043944368900976],
];
/// Linear a98-rgb to XYZ relative to D65.
pub(crate) const A98_TO_XYZ: Matrix = [
    [0.5766690429101305, 0.1855582379065463, 0.1882286462349947],
    [0.29734497525053605, 0.6273635662554661, 0.07529145849399788],
    [0.02703136138641234, 0.07068885253582723, 0.9913375368376388],
];
/// Linear rec2020 to XYZ relative to D65.
pub(crate) const REC2020_TO_XYZ: Matrix = [
    [0.6369580483012914, 0.14461690358620832, 0.1688809751641721],
    [0.2627002120112671, 0.6779980715188708, 0.05930171646986196],
    [0.0, 0.028072693049087428, 1.060985057710791],
];
/// Linear ProPhoto RGB to XYZ relative to D50.
pub(crate) const PROPHOTO_TO_XYZ_D50: Matrix = [
    [0.7977604896723027, 0.13518583717574031, 0.0313493495815248],
    [
        0.2880711282292934,
        0.7118432178101014,
        0.00008565396060525902,
    ],
    [0.0, 0.0, 0.8251046025104601],
];
/// Bradford adaptation from XYZ relative to D65 to XYZ relative to D50.
pub(crate) const D65_TO_D50: Matrix = [
    [
        1.0479298208405488,
        0.022946793341019088,
        -0.05019222954313557,
    ],
    [
        0.029627815688159344,
        0.990434484573249,
        -0.01707382502938514,
    ],
    [
        -0.009243058152591178,
        0.015055144896577895,
        0.7518742899580008,
    ],
];
/// Bradford adaptation from XYZ relative to D50 back to XYZ relative to D65.
pub(crate) const D50_TO_D65: Matrix = [
    [
        0.9554734527042182,
        -0.023098536874261423,
        0.0632593086610217,
    ],
    [
        -0.028369706963208136,
        1.0099954580058226,
        0.021041398966943008,
    ],
    [
        0.012314001688319899,
        -0.020507696433477912,
        1.3303659366080753,
    ],
];
/// The whitepoint of D50, as CSS Color 4 states it.
pub(crate) const WHITE_D50: [f64; 3] = [0.9642956764295677, 1.0, 0.8251046025104602];

/// The linear part of the sRGB transfer, decoding an encoded channel.
pub(crate) fn decode_srgb(value: f64) -> f64 {
    if value.abs() <= 0.04045 {
        value / 12.92
    } else {
        value.signum() * ((value.abs() + 0.055) / 1.055).powf(2.4)
    }
}

/// Encodes a linear sRGB channel with the sRGB transfer.
pub(crate) fn encode_srgb(value: f64) -> f64 {
    if value.abs() <= 0.0031308 {
        12.92 * value
    } else {
        value.signum() * (1.055 * value.abs().powf(1.0 / 2.4) - 0.055)
    }
}

/// Decodes an a98-rgb channel, whose transfer is a pure power.
pub(crate) fn decode_a98(value: f64) -> f64 {
    value.signum() * value.abs().powf(563.0 / 256.0)
}

/// Encodes a linear a98-rgb channel.
pub(crate) fn encode_a98(value: f64) -> f64 {
    value.signum() * value.abs().powf(256.0 / 563.0)
}

/// Decodes a rec2020 channel.
pub(crate) fn decode_rec2020(value: f64) -> f64 {
    value.signum() * value.abs().powf(2.4)
}

/// Encodes a linear rec2020 channel.
pub(crate) fn encode_rec2020(value: f64) -> f64 {
    value.signum() * value.abs().powf(1.0 / 2.4)
}

/// Decodes a ProPhoto RGB channel.
pub(crate) fn decode_prophoto(value: f64) -> f64 {
    if value.abs() <= 16.0 / 512.0 {
        value / 16.0
    } else {
        value.signum() * value.abs().powf(1.8)
    }
}

/// Encodes a linear ProPhoto RGB channel.
pub(crate) fn encode_prophoto(value: f64) -> f64 {
    if value.abs() >= 1.0 / 512.0 {
        value.signum() * value.abs().powf(1.0 / 1.8)
    } else {
        16.0 * value
    }
}

/// Converts XYZ relative to D50 into CIELAB with the D50 whitepoint.
pub(crate) fn xyz50_to_lab(xyz: [f64; 3]) -> [f64; 3] {
    const EPSILON: f64 = 216.0 / 24389.0;
    const KAPPA: f64 = 24389.0 / 27.0;
    let scaled = [
        xyz[0] / WHITE_D50[0],
        xyz[1] / WHITE_D50[1],
        xyz[2] / WHITE_D50[2],
    ];
    let f = scaled.map(|value| {
        if value > EPSILON {
            value.cbrt()
        } else {
            (KAPPA * value + 16.0) / 116.0
        }
    });
    [
        116.0 * f[1] - 16.0,
        500.0 * (f[0] - f[1]),
        200.0 * (f[1] - f[2]),
    ]
}

/// Converts CIELAB with the D50 whitepoint into XYZ relative to D50.
pub(crate) fn lab_to_xyz50(lab: [f64; 3]) -> [f64; 3] {
    const EPSILON: f64 = 216.0 / 24389.0;
    const KAPPA: f64 = 24389.0 / 27.0;
    let f1 = (lab[0] + 16.0) / 116.0;
    let f0 = f1 + lab[1] / 500.0;
    let f2 = f1 - lab[2] / 200.0;
    let x = if f0.powi(3) > EPSILON {
        f0.powi(3)
    } else {
        (116.0 * f0 - 16.0) / KAPPA
    };
    let y = if lab[0] > KAPPA * EPSILON {
        f1.powi(3)
    } else {
        lab[0] / KAPPA
    };
    let z = if f2.powi(3) > EPSILON {
        f2.powi(3)
    } else {
        (116.0 * f2 - 16.0) / KAPPA
    };
    [x * WHITE_D50[0], y * WHITE_D50[1], z * WHITE_D50[2]]
}

/// Converts CIELAB into CIELCH.
pub(crate) fn lab_to_lch(lab: [f64; 3]) -> [f64; 3] {
    let chroma = lab[1].hypot(lab[2]);
    let hue = if chroma == 0.0 {
        0.0
    } else {
        lab[2].atan2(lab[1]).to_degrees().rem_euclid(360.0)
    };
    [lab[0], chroma, hue]
}

/// Converts CIELCH into CIELAB.
pub(crate) fn lch_to_lab(lch: [f64; 3]) -> [f64; 3] {
    let radians = lch[2].to_radians();
    [lch[0], lch[1] * radians.cos(), lch[1] * radians.sin()]
}

/// Converts XYZ relative to D65 into OKLab.
pub(crate) fn xyz_to_oklab(xyz: [f64; 3]) -> [f64; 3] {
    const XYZ_TO_LMS: Matrix = [
        [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
        [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
        [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
    ];
    const LMS_TO_OKLAB: Matrix = [
        [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
        [1.9779985324311684, -2.42859224204858, 0.450593709617411],
        [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
    ];
    let lms = mul(XYZ_TO_LMS, xyz).map(f64::cbrt);
    mul(LMS_TO_OKLAB, lms)
}

/// Converts OKLab into XYZ relative to D65.
pub(crate) fn oklab_to_xyz(lab: [f64; 3]) -> [f64; 3] {
    const OKLAB_TO_LMS: Matrix = [
        [1.0, 0.3963377773761749, 0.2158037573099136],
        [1.0, -0.1055613458156586, -0.0638541728258133],
        [1.0, -0.0894841775298119, -1.2914855480194092],
    ];
    const LMS_TO_XYZ: Matrix = [
        [1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
        [-0.0405757452148008, 1.112286803280317, -0.0717110580655164],
        [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
    ];
    let lms = mul(OKLAB_TO_LMS, lab).map(|value| value.powi(3));
    mul(LMS_TO_XYZ, lms)
}

/// Converts sRGB from 0 to 1 into HSL, with saturation and lightness in 0 to 100.
pub(crate) fn rgb_to_hsl(rgb: [f64; 3]) -> [f64; 3] {
    let [red, green, blue] = rgb;
    let high = red.max(green).max(blue);
    let low = red.min(green).min(blue);
    let delta = high - low;
    let lightness = (high + low) / 2.0;
    let hue = if delta == 0.0 {
        0.0
    } else if high == red {
        ((green - blue) / delta).rem_euclid(6.0) * 60.0
    } else if high == green {
        ((blue - red) / delta + 2.0) * 60.0
    } else {
        ((red - green) / delta + 4.0) * 60.0
    };
    let saturation = if delta == 0.0 {
        0.0
    } else {
        delta / (1.0 - (2.0 * lightness - 1.0).abs())
    };
    [hue, saturation * 100.0, lightness * 100.0]
}

/// Converts HSL, with hue in degrees and saturation and lightness in 0 to 100,
/// into sRGB from 0 to 1.
pub(crate) fn hsl_to_rgb(hsl: [f64; 3]) -> [f64; 3] {
    let hue = hsl[0].rem_euclid(360.0);
    let saturation = hsl[1].clamp(0.0, 100.0) / 100.0;
    let lightness = hsl[2].clamp(0.0, 100.0) / 100.0;
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let sector = hue / 60.0;
    let second = chroma * (1.0 - (sector.rem_euclid(2.0) - 1.0).abs());
    let (red, green, blue) = match sector as u32 {
        0 => (chroma, second, 0.0),
        1 => (second, chroma, 0.0),
        2 => (0.0, chroma, second),
        3 => (0.0, second, chroma),
        4 => (second, 0.0, chroma),
        _ => (chroma, 0.0, second),
    };
    let base = lightness - chroma / 2.0;
    [red + base, green + base, blue + base]
}

/// Converts sRGB from 0 to 1 into HWB, with hue in degrees and whiteness and
/// blackness in 0 to 100.
pub(crate) fn rgb_to_hwb(rgb: [f64; 3]) -> [f64; 3] {
    let [red, green, blue] = rgb;
    let high = red.max(green).max(blue);
    let low = red.min(green).min(blue);
    let delta = high - low;
    let hue = if delta == 0.0 {
        0.0
    } else if high == red {
        ((green - blue) / delta).rem_euclid(6.0) * 60.0
    } else if high == green {
        ((blue - red) / delta + 2.0) * 60.0
    } else {
        ((red - green) / delta + 4.0) * 60.0
    };
    [hue, low * 100.0, (1.0 - high) * 100.0]
}

/// Converts HWB into sRGB from 0 to 1.
pub(crate) fn hwb_to_rgb(hwb: [f64; 3]) -> [f64; 3] {
    let hue = hwb[0].rem_euclid(360.0);
    let white = hwb[1].max(0.0) / 100.0;
    let black = hwb[2].max(0.0) / 100.0;
    if white + black >= 1.0 {
        let grey = white / (white + black);
        return [grey, grey, grey];
    }
    let pure = hsl_to_rgb([hue, 100.0, 50.0]);
    let factor = 1.0 - white - black;
    pure.map(|channel| channel * factor + white)
}
